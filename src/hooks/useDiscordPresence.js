import { useEffect, useEffectEvent } from 'react';
import { platformBridge, platform } from '../platform/platformBridge';
import { usePlayerStore } from '../store/usePlayerStore';
import { useAudioPreferences } from '../services/audioPreferences';

// Metadata only. This observer never changes the playback engine or audio graph.
export function useDiscordPresence({ currentTrack, isPlaying, audioElementRef, activeRemixerPreset }) {
  const publish = useEffectEvent(() => {
    if (!platform.isElectron || !platformBridge.updateDiscordPresence) return;
    const audio = audioElementRef.current;
    const duration = Number.isFinite(audio?.duration) && audio.duration > 0 ? audio.duration : (currentTrack?.duration_ms || 0) / 1000;
    const player = usePlayerStore.getState(), eq = useAudioPreferences.getState();
    const filterMode = player.mediaMode === 'video' ? 'Video Mode' : activeRemixerPreset || (player.is8DActive ? '8D Audio' : '') || (eq.eqEnabled && eq.eqPreset !== 'Flat' ? eq.eqPreset : '');
    void platformBridge.updateDiscordPresence({
      title: currentTrack?.name || '', artist: currentTrack?.artist || '',
      cover: currentTrack?.thumbnail || currentTrack?.coverUrl || currentTrack?.album_art || '',
      currentTime: Math.max(0, Number.isFinite(audio?.currentTime) ? audio.currentTime : (usePlayerStore.getState().progressMs / 1000 || 0)),
      duration: Math.max(0, duration), playing: !!(currentTrack && isPlaying), filterMode,
    }).catch(() => {});
  });
  useEffect(() => { publish(); }, [currentTrack, isPlaying, activeRemixerPreset]);
  useEffect(() => {
    if (!platform.isElectron) return;
    // The shared clock emits seeked for both direct audio and embedded playback.
    let audio;
    const changed = () => publish();
    let live = true;
    // Player initialization runs in a later effect on the same mount.
    queueMicrotask(() => {
      if (!live) return;
      audio = audioElementRef.current;
      for (const event of ['seeking', 'seeked', 'ratechange', 'loadedmetadata']) audio?.addEventListener(event, changed);
      publish();
    });
    // Native seek controls also write the unified store. Ignore ordinary clock ticks.
    let previousAt = performance.now();
    const unsubscribe = usePlayerStore.subscribe((next, previous) => {
      if (next.mediaMode !== previous.mediaMode || next.is8DActive !== previous.is8DActive || next.activePreset !== previous.activePreset) { publish(); return; }
      if (next.progressMs === previous.progressMs) return;
      const now = performance.now(), delta = Math.abs(next.progressMs - previous.progressMs);
      if (delta > Math.max(1500, (now - previousAt) * 2 + 500)) publish();
      previousAt = now;
    });
    const unsubscribeEQ = useAudioPreferences.subscribe((next, previous) => {
      if (next.eqEnabled !== previous.eqEnabled || next.eqPreset !== previous.eqPreset) publish();
    });
    return () => {
      live = false; unsubscribe(); unsubscribeEQ();
      for (const event of ['seeking', 'seeked', 'ratechange', 'loadedmetadata']) audio?.removeEventListener(event, changed);
    };
  }, [audioElementRef]);
}
