import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { useAudioPreferences } from '../services/audioPreferences';
import { platform, platformBridge } from '../platform/platformBridge';
import { usePlayerStore } from '../store/usePlayerStore';
import { useAuthStore } from '../store/useAuthStore';

export function useAudioEnhancements({ audioElementRef, audioCtxRef, preampGainRef, inputGainRef, currentTrack, isPlaying, togglePlay, handleNext, handlePrevious, seekTo, userQueue, queue, isRepeat, playTrack, setUserQueue, fxState, is8DActive, persistCurrentPlayback }) {
  const latest = useRef({});
  latest.current = { currentTrack, isPlaying, togglePlay, handleNext, handlePrevious, seekTo, userQueue, queue, isRepeat, playTrack, setUserQueue, fxState, is8DActive, persistCurrentPlayback };
  const nativeActive = useRef(false);
  useEffect(() => {
    const action = name => {
      const p = latest.current;
      if (name === 'playpause') p.togglePlay();
      if (name === 'play' && !p.isPlaying) p.togglePlay();
      if (name === 'pause' && p.isPlaying) p.togglePlay();
      if (name === 'nexttrack') p.handleNext();
      if (name === 'previoustrack') p.handlePrevious();
    };
    const unsub = platformBridge.onMediaAction?.(action);
    if ('mediaSession' in navigator) {
      for (const name of ['play', 'pause', 'nexttrack', 'previoustrack']) navigator.mediaSession.setActionHandler(name, () => action(name));
      navigator.mediaSession.setActionHandler('seekto', e => latest.current.seekTo(e.seekTime * 1000));
      for (const [name, delta] of [['seekbackward', -10], ['seekforward', 10]]) navigator.mediaSession.setActionHandler(name, () => { const audio = audioElementRef.current; if (audio) latest.current.seekTo(Math.max(0, audio.currentTime + delta) * 1000); });
    }
    return () => { unsub?.(); if ('mediaSession' in navigator) for (const name of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'seekbackward', 'seekforward']) navigator.mediaSession.setActionHandler(name, null); };
  }, []);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = currentTrack ? new MediaMetadata({ title: currentTrack.name, artist: currentTrack.artist, artwork: currentTrack.album_art ? [{ src: currentTrack.album_art }] : [] }) : null;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [currentTrack, isPlaying]);
  useEffect(() => {
    const timer = setInterval(() => {
      const preferences = useAudioPreferences.getState(), audio = audioElementRef.current;
      if (preferences.sleepUntil && Date.now() >= preferences.sleepUntil) { audio?.pause(); if (nativeActive.current) platformBridge.nativeAudio.pause(); preferences.setSleep('off'); }
      if (audio && Number.isFinite(audio.duration) && audio.duration > 0 && 'mediaSession' in navigator) {
        try { navigator.mediaSession.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: Math.min(audio.duration, audio.currentTime) }); } catch {}
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  // Transfer audio ownership only after pausing the previous engine.
  useEffect(() => {
    if (!platform.isAndroid) return;
    let disposed = false, chain = Promise.resolve(), foreground = true, handoff;
    const supportsBackground = track => ['offline', 'audius'].includes(track?.source);
    const report = error => window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message }));
    const change = active => {
      foreground = active;
      chain = chain.catch(() => {}).then(async () => {
        if (disposed || foreground !== active) return;
        const audio = audioElementRef.current, player = latest.current;
        if (!audio) return;
        if (active) {
          if (!handoff) return;
          const previous = handoff;
          const sourceBeforePause = audio.getAttribute('src');
          handoff = null;
          let status;
          try { status = await platformBridge.nativeAudio.pause(); }
          finally { nativeActive.current = false; }
          if (disposed || !foreground || !status?.hasItem) return;
          const next = status.index > 0 ? previous.queue[status.index - 1] : previous.track;
          if (!next || latest.current.currentTrack?.id !== previous.track.id || audio.getAttribute('src') !== sourceBeforePause) return;
          const position = (status.position || 0) / 1000;
          if (status.index > 0) {
            const played = await player.playTrack(next, { position, paused: !status.wasPlaying });
            if (played) player.setUserQueue(items => items.filter(item => !previous.queue.slice(0, status.index).some(played => played.queueId && played.queueId === item.queueId)));
          } else {
            audio.currentTime = position;
            usePlayerStore.getState().setProgressMs(status.position || 0);
            player.persistCurrentPlayback(position, next);
            if (status.wasPlaying) await audio.play();
          }
          return;
        }
        if (audio.paused || !supportsBackground(player.currentTrack)) return;
        const prefs = useAudioPreferences.getState();
        const fx = player.fxState;
        const advanced = player.is8DActive || prefs.crossfade > 0 || fx.isEnabled &&
          (fx.preamp !== 1 || fx.bass || fx.mid || fx.treble || fx.air ||
            fx.filterType !== 'allpass' || fx.echoWet || fx.reverbWet || fx.distortion);
        const position = audio.currentTime;
        audio.pause();
        player.persistCurrentPlayback(position, player.currentTrack);
        if (advanced) {
          report(Error('Playback paused. The selected Remixer effects require Musify to stay open.'));
          return;
        }
        const candidates = player.userQueue.length ? player.userQueue : player.queue.slice(player.queue.findIndex(item => item.id === player.currentTrack.id) + 1);
        const queue = [];
        for (const item of candidates) {
          if (queue.length >= 5 || !supportsBackground(item) || !item.audio_stream) break;
          queue.push({ ...item, url: item.audio_stream });
        }
        const track = player.currentTrack;
        nativeActive.current = true;
        try {
          await platformBridge.nativeAudio.play({
            url: audio.src, title: track.name, artist: track.artist, artwork: track.album_art,
            position: position * 1000, volume: audio.volume, sleepUntil: prefs.sleepUntil || 0,
            sleepEndOfTrack: prefs.sleepEndOfTrack, equalizer: prefs.eqEnabled ? prefs.equalizer : Array(10).fill(0),
            rate: audio.playbackRate, preservesPitch: audio.preservesPitch, queue, repeat: player.isRepeat,
          });
          handoff = { track, queue };
        } catch (error) {
          nativeActive.current = false;
          report(error);
        }
      }).catch(report);
    };
    const pause = App.addListener('pause', () => change(false));
    const resume = App.addListener('resume', () => change(true));
    return () => {
      disposed = true;
      void pause.then(handle => handle.remove());
      void resume.then(handle => handle.remove());
    };
  }, []);
  // Keep the outgoing voice on the same EQ/8D graph while the main element loads the next track.
  useEffect(() => {
    let outgoing, gain, source, timer, lastId, disposed = false, generation = 0;
    const cleanup = () => { generation++; clearInterval(timer); outgoing?.pause(); outgoing?.removeAttribute('src'); source?.disconnect(); gain?.disconnect(); outgoing = null; if (inputGainRef.current && audioCtxRef.current) { inputGainRef.current.gain.cancelScheduledValues(audioCtxRef.current.currentTime); inputGainRef.current.gain.setValueAtTime(1, audioCtxRef.current.currentTime); } };
    const tick = () => {
      const audio = audioElementRef.current, ctx = audioCtxRef.current, p = latest.current, prefs = useAudioPreferences.getState();
      if (nativeActive.current) { cleanup(); return; }
      if (!audio || audio.hybrid?.embedded || !audio.src || !ctx || !preampGainRef.current || audio.paused || !Number.isFinite(audio.duration)) return;
      const remaining = audio.duration - audio.currentTime;
      const hasNext = p.userQueue?.length || (p.queue?.findIndex(t => t.id === p.currentTrack?.id) >= 0 && p.queue?.findIndex(t => t.id === p.currentTrack?.id) < p.queue.length - 1);
      if (!prefs.crossfade || prefs.sleepEndOfTrack || p.isRepeat || !hasNext || !useAuthStore.getState().isLoggedIn || p.currentTrack?.isAd || remaining > prefs.crossfade || remaining < .3 || lastId === p.currentTrack?.id) return;
      lastId = p.currentTrack.id; cleanup();
      const operation = generation, sourceTrackId = p.currentTrack.id;
      outgoing = new Audio(); outgoing.crossOrigin = 'anonymous'; outgoing.src = audio.src; outgoing.currentTime = audio.currentTime; outgoing.volume = audio.volume;
      source = ctx.createMediaElementSource(outgoing); gain = ctx.createGain(); source.connect(gain); gain.connect(preampGainRef.current);
      const duration = Math.min(prefs.crossfade, remaining);
      outgoing.play().then(() => {
        if (disposed || operation !== generation) return;
        if (latest.current.currentTrack?.id !== sourceTrackId) { cleanup(); return; }
        gain.gain.setValueAtTime(1, ctx.currentTime); gain.gain.linearRampToValueAtTime(0, ctx.currentTime + duration);
        const incomingGain = inputGainRef.current;
        // The next song starts at full target gain; only the outgoing tail fades.
        incomingGain?.gain.cancelScheduledValues(ctx.currentTime);
        incomingGain?.gain.setValueAtTime(1, ctx.currentTime);
        p.handleNext();
        const began = performance.now();
        timer = setInterval(() => {
          if (performance.now() - began >= duration * 1000) { cleanup(); }
        }, 40);
      }).catch(() => { if (operation === generation) cleanup(); });
    };
    const poll = setInterval(tick, 250);
    return () => { disposed = true; clearInterval(poll); cleanup(); };
  }, []);
}
