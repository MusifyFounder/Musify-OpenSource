import { loopbackPlayerAPI } from './loopbackPlayer.mjs';
import { APP_REFERER } from '../../shared/youtubeEmbed.mjs';
let apiPromise;
const youtubeErrors = {
  5: 'The video could not be decoded.',
  100: 'The video is private or has been removed.',
  101: 'The owner has disabled embedded playback.',
  150: 'The owner has disabled embedded playback.',
  153: 'YouTube did not accept the player identification.',
  network: 'The YouTube player could not connect.',
};
export function youtubePlaybackError(code) {
  return Object.assign(new Error('YouTube player ' + code + '. ' + (youtubeErrors[code] || 'Playback is unavailable.')), {
    code: 'YOUTUBE_' + String(code).toUpperCase(),
  });
}
export function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  if (window.electronAPI?.getYouTubeEmbedHost) return apiPromise = loopbackPlayerAPI().catch(error => { apiPromise = null; throw error; });
  apiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(() => finish(Error('YouTube player could not connect. Check your connection.')), 12000);
    const finish = error => {
      clearTimeout(timer);
      if (error) { apiPromise = null; script.remove(); reject(error); }
      else resolve(window.YT);
    };
    window.onYouTubeIframeAPIReady = () => { previous?.(); finish(); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api'; script.async = true;
    script.onerror = () => finish(Error('YouTube player script is unavailable.'));
    document.head.append(script);
  });
  return apiPromise;
}

// Decorate the real media element so transport, media keys, notch, lyrics and sleep
// controls share one clock. The DSP source remains the original HTMLAudioElement.
export function createHybridPlayer(audio, { loadAPI = loadYouTubeAPI, visibleOnly = false } = {}) {
  const names = ['currentTime', 'duration', 'paused', 'volume', 'playbackRate'];
  const native = Object.fromEntries(names.map(name => [name, Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name)]));
  const play = audio.play.bind(audio), pause = audio.pause.bind(audio), getAttribute = audio.getAttribute.bind(audio);
  let player, ready, readyTimer, rejectReady, playerReady = false, embedded = false, videoOnly = false, destroyed = false, id, position = 0, duration = 0, paused = true, pending, sequence = 0, videoSequence = 0;
  let volume = native.volume.get.call(audio), rate = native.playbackRate.get.call(audio), directReady = Promise.resolve();
  const abort = () => new DOMException('Playback superseded', 'AbortError');
  const setAudible = async enabled => {
    // A warming player has never loaded media and starts muted. Do not block
    // native playback on a command sent before the iframe is ready to receive it.
    if (!player || !playerReady) return;
    if (player.setAudioEnabled) return player.setAudioEnabled(enabled);
    player.setVolume(enabled ? volume * 100 : 0); enabled ? player.unMute() : player.mute();
    const began = performance.now();
    while (player.isMuted?.() !== !enabled) {
      if (destroyed || performance.now() - began > 2000) throw Error('Audio ownership could not be confirmed. Retry playback.');
      await new Promise(resolve => setTimeout(resolve, 15));
    }
  };
  const openDirect = async () => { const request = sequence; await directReady; if (destroyed || embedded || request !== sequence) throw abort(); native.volume.set.call(audio, volume); audio.muted = false; };
  const host = document.createElement('div'); host.className = 'youtube-player-host';
  let mount = document.createElement('div'); host.append(mount); document.body.append(host);
  let visibleStage = false;
  const canStart = () => !visibleOnly || visibleStage && !document.hidden;
  const waitForStage = signal => {
    signal?.throwIfAborted();
    if (canStart()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const complete = error => {
        clearTimeout(deadline);
        host.removeEventListener('stage-visible', show);
        signal?.removeEventListener('abort', cancel);
        if (error) reject(error); else resolve();
      };
      const show = () => { if (canStart()) complete(); };
      const cancel = () => complete(abort());
      const deadline = setTimeout(() => complete(Error('Open Now Playing to start the YouTube player.')), 10000);
      host.addEventListener('stage-visible', show);
      signal?.addEventListener('abort', cancel, { once: true });
    });
  };
  const emit = name => audio.dispatchEvent(new Event(name));
  const settle = error => { if (!pending) return; clearTimeout(pending.timer); const task = pending; pending = null; if (error) task.reject(error); else task.resolve(); };
  const waitPlaying = () => {
    settle(new DOMException('Playback superseded', 'AbortError'));
    return new Promise((resolve, reject) => {
      pending = { resolve, reject, timer: setTimeout(() => settle(Error('YouTube playback did not start. Tap Play to retry.')), 12000) };
    });
  };
  const prepare = () => ready ||= loadAPI().then(YT => new Promise((resolve, reject) => {
    if (destroyed || visibleOnly && !host.isConnected) return reject(new DOMException('Player closed', 'AbortError'));
    rejectReady = reject;
    readyTimer = setTimeout(() => reject(Error('YouTube player readiness timed out.')), 12000);
    player = new YT.Player(mount, { host: 'https://www.youtube.com', width: 480, height: 270,
      playerVars: { playsinline: 1, controls: 0, rel: 0, iv_load_policy: 3, autoplay: 1, widget_referrer: APP_REFERER, ...(location.origin !== 'null' && { origin: location.origin }) },
      events: {
        onReady: () => { clearTimeout(readyTimer); rejectReady = null; if (destroyed) { player.destroy(); return; } playerReady = true; player.mute(); player.setVolume(0); resolve(player); },
        onStateChange: event => {
          if (videoOnly && !destroyed && (event.data === 1 || native.paused.get.call(audio) && [2, 5].includes(event.data))) audio.dispatchEvent(new Event('hybrid-video-playing'));
          if (!embedded || destroyed || (player.getVideoData?.()?.video_id && player.getVideoData().video_id !== id)) return;
          position = player.getCurrentTime() || 0; duration = player.getDuration() || 0;
          if (event.data === 1) { if (!canStart()) { player.pauseVideo(); return; } paused = false; emit('play'); emit('playing'); settle(); }
          if (event.data === 2) { paused = true; emit('pause'); }
          if (event.data === 3) emit('waiting');
          if (event.data === 0) { paused = true; emit('ended'); }
          emit('timeupdate');
        },
        onError: event => {
          if (visibleOnly && event.target !== player) return;
          const error = youtubePlaybackError(event.data);
          audio.dispatchEvent(new CustomEvent('hybrid-error', { detail: event.data }));
          if (visibleOnly && !playerReady) { reject(error); return; }
          if (embedded && !pending) window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message }));
          if (embedded) { paused = true; settle(error); emit('pause'); }
        },
        onAutoplayBlocked: () => {
          if (visibleOnly) audio.dispatchEvent(new Event('hybrid-user-gesture'));
          settle(new DOMException('Tap Play on the YouTube player to start this recording.', 'NotAllowedError'));
        },
      },
    });
  })).catch(error => { clearTimeout(readyTimer); rejectReady = null; playerReady = false; player?.destroy(); player = null; if (!destroyed) { mount = document.createElement('div'); host.replaceChildren(mount); } ready = null; throw error; });
  const tick = setInterval(() => {
    if (videoOnly && player && !destroyed) {
      player.mute(); player.setVolume(0);
      const time = native.currentTime.get.call(audio), playing = !native.paused.get.call(audio);
      player.setPlaybackRate?.(native.playbackRate.get.call(audio));
      if (Math.abs((player.getCurrentTime() || 0) - time) > .25) player.seekTo(time, true);
      if (playing && player.getPlayerState() !== 1 && player.getPlayerState() !== 3) player.playVideo();
      if (!playing && player.getPlayerState() === 1) player.pauseVideo();
    }
    if (!embedded || !player || destroyed) return;
    position = player.getCurrentTime() || 0; duration = player.getDuration() || duration; emit('timeupdate');
  }, 100);
  for (const name of names) Object.defineProperty(audio, name, { configurable: true,
    get: () => embedded ? ({ currentTime: player?.getCurrentTime?.() ?? position, duration, paused, volume, playbackRate: rate })[name] : native[name].get.call(audio),
    ...(native[name].set && { set: value => {
      if (name === 'volume') { volume = value; native.volume.set.call(audio, value); player?.setVolume?.(embedded ? value * 100 : 0); }
      if (name === 'playbackRate') { rate = value; if (!visibleOnly) player?.setPlaybackRate?.(value); }
      if (!embedded) native[name].set.call(audio, value);
      else if (name === 'currentTime') { position = value; player?.seekTo(value, true); emit('seeking'); emit('timeupdate'); }
    } }),
  });
  audio.play = () => {
    if (!embedded) return openDirect().then(() => play());
    if (!canStart()) return Promise.reject(Error('Open Now Playing to resume YouTube.'));
    if (!paused && player?.getPlayerState() === 1) return Promise.resolve();
    const task = waitPlaying(); player?.setVolume(volume * 100); if (visibleOnly) player?.unMute(); player?.playVideo(); return task;
  };
  audio.pause = () => { if (!embedded) return pause(); paused = true; player?.pauseVideo(); settle(new DOMException('Playback paused', 'AbortError')); emit('pause'); };
  audio.getAttribute = name => name === 'src' && embedded ? `youtube:${id}` : getAttribute(name);
  const controller = {
    host, get videoReady() { const state = player?.getPlayerState(); return state === 1 || audio.paused && [2, 5].includes(state); }, get embedded() { return embedded; }, get videoOnly() { return videoOnly; },
    warm: () => prepare(),
    waitForStage,
    get stageVisible() { return canStart(); },
    async playDirect(timeout = 1000) {
      let timer; const request = sequence;
      try { await openDirect(); await Promise.race([play(), new Promise((_, reject) => { timer = setTimeout(() => { reject(Error('Direct audio did not start in time.')); if (request === sequence && !embedded) pause(); }, timeout); })]); }
      finally { clearTimeout(timer); }
    },
    async useEmbedded(videoId, start = audio.currentTime || 0, shouldPlay = true, canPlay = () => true) {
      if (!/^[\w-]{11}$/.test(videoId)) throw Error('Invalid YouTube recording.');
      const request = ++sequence; ++videoSequence;
      if (!playerReady) await prepare();
      if (destroyed || request !== sequence) throw new DOMException('Playback superseded', 'AbortError');
      if (!canStart()) throw Error('YouTube playback requires a visible player.');
      if (!canPlay()) throw Error('Selected effects require processed audio.');
      pause(); audio.muted = true; player.pauseVideo(); videoOnly = false; embedded = true; id = videoId; position = start; paused = !shouldPlay;
      const ownership = setAudible(true);
      host.dataset.active = 'true';
      player.setVolume(volume * 100);
      const task = shouldPlay ? waitPlaying() : null; task?.catch(() => {});
      if (shouldPlay) { player.loadVideoById({ videoId, startSeconds: start }); player.playVideo(); }
      else { player.cueVideoById({ videoId, startSeconds: start }); emit('timeupdate'); }
      await ownership;
      if (destroyed || request !== sequence) throw abort();
      return task;
    },
    async useVideoOnly(videoId) {
      const request = ++videoSequence; await prepare();
      if (destroyed || embedded || request !== videoSequence) throw new DOMException('Playback superseded', 'AbortError');
      await directReady; await setAudible(false);
      if (destroyed || embedded || request !== videoSequence) throw abort();
      videoOnly = true; host.dataset.active = 'true';
      const load = native.paused.get.call(audio) ? 'cueVideoById' : 'loadVideoById';
      player[load]({ videoId, startSeconds: native.currentTime.get.call(audio) || 0 });
    },
    stopVideoOnly() { ++videoSequence; if (videoOnly) { videoOnly = false; player.mute(); player.setVolume(0); player.pauseVideo(); host.dataset.active = 'false'; } },
    interrupt() { ++sequence; ++videoSequence; videoOnly = false; paused = true; pause(); audio.muted = true; player?.mute(); player?.pauseVideo(); settle(abort()); },
    useDirect() {
      const request = ++sequence; ++videoSequence; videoOnly = false; audio.muted = true; pause();
      settle(abort()); player?.pauseVideo(); embedded = false; host.dataset.active = 'false';
      directReady = setAudible(false).then(() => { if (destroyed || request !== sequence || embedded) throw abort(); native.volume.set.call(audio, volume); audio.muted = false; });
      directReady.catch(() => {}); return directReady;
    },
    attachStage(stage) {
      if (visibleOnly) {
        // Moving an existing iframe unloads its browsing context. Mount it
        // before creation and destroy it before the stage is removed.
        stage.append(host);
        host.classList.add('youtube-player-inline');
        const conceal = () => { if (embedded) audio.pause(); };
        const update = entries => {
          visibleStage = stage.clientWidth >= 200 && stage.clientHeight >= 200 &&
            entries[0].intersectionRatio > .5;
          if (canStart()) host.dispatchEvent(new Event('stage-visible')); else if (!paused) conceal();
        };
        const visibility = () => { if (canStart()) host.dispatchEvent(new Event('stage-visible')); else conceal(); };
        const observer = new IntersectionObserver(update, { threshold: [.5, .51, 1] });
        observer.observe(stage);
        document.addEventListener('visibilitychange', visibility);
        return () => {
          observer.disconnect(); document.removeEventListener('visibilitychange', visibility);
          visibleStage = false;
          if (embedded) { position = audio.currentTime; audio.pause(); embedded = false; }
          ++sequence; ++videoSequence; host.dataset.active = 'false';
          rejectReady?.(abort()); clearTimeout(readyTimer); rejectReady = null;
          player?.destroy(); player = null; ready = null; playerReady = false;
          mount = document.createElement('div'); host.replaceChildren(mount); host.remove();
        };
      }
      const place = () => { const r = stage.getBoundingClientRect(); Object.assign(host.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: stage.closest('.now-playing-sheet') ? '201' : '100' }); };
      host.classList.add('youtube-player-visible'); place();
      const observer = new ResizeObserver(place); observer.observe(stage);
      window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
      return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); host.classList.remove('youtube-player-visible'); host.removeAttribute('style'); };
    },
    setQuality(value) { player?.setPlaybackQuality?.(({ '1440p': 'hd1440', '1080p': 'hd1080', '720p': 'hd720', '480p': 'large', '360p': 'medium' })[value] || 'default'); },
    destroy() { pause(); audio.muted = true; player?.mute(); destroyed = true; ++sequence; ++videoSequence; clearInterval(tick); clearTimeout(readyTimer); rejectReady?.(new DOMException('Player closed', 'AbortError')); settle(new DOMException('Player closed', 'AbortError')); player?.destroy(); host.remove(); for (const name of names) delete audio[name]; audio.play = play; audio.pause = pause; audio.getAttribute = getAttribute; delete audio.hybrid; },
  };
  audio.hybrid = controller;
  return controller;
}
