export function chooseVideoStream(qualities, quality, { canPlayType, height = 720, saveData = false, downlink } = {}) {
  const available = Object.entries(qualities || {}).map(([label, group]) => ({ label, stream: group.find(stream => canPlayType(stream.mimeType)) }))
    .filter(item => item.stream).sort((a, b) => a.stream.height - b.stream.height);
  if (quality !== 'auto') return (available.find(item => item.label === quality) || available.filter(item => item.stream.height <= Number(quality.replace(/p$/, ''))).at(-1))?.stream || null;
  const cap = saveData || downlink < 1.5 ? 480 : downlink < 4 ? 720 : 1440;
  const candidates = available.filter(item => item.stream.height <= cap);
  return (candidates.find(item => item.stream.height >= height) || candidates.at(-1) || available[0])?.stream || null;
}

export function attachVideoSync(audio, video, { onClock = () => {}, onPlayError = () => {} } = {}) {
  let disposed = false, starting = false, waiting = false, clockTime = 0;
  video.muted = true; video.defaultMuted = true; video.volume = 0;
  const sync = (force = false) => {
    if (disposed) return;
    video.muted = true; video.defaultMuted = true; video.volume = 0;
    video.playbackRate = audio.playbackRate;
    if (video.readyState >= 1 && Number.isFinite(audio.currentTime)) {
      const target = Math.min(audio.currentTime, Number.isFinite(video.duration) ? Math.max(0, video.duration - .05) : Infinity);
      if (force || Math.abs(video.currentTime - target) > .25) video.currentTime = target;
    }
    if (audio.paused || audio.ended || audio.seeking || waiting) video.pause();
    else if (video.paused && video.readyState >= 2 && !starting) {
      starting = true;
      Promise.resolve(video.play()).catch(error => { if (!disposed && error.name !== 'AbortError') onPlayError(error); }).finally(() => { starting = false; if (disposed || audio.paused || waiting) video.pause(); });
    }
    if (performance.now() - clockTime > 200 || force) {
      onClock({ time: audio.currentTime || 0, duration: Number.isFinite(audio.duration) ? audio.duration : 0, paused: audio.paused });
      clockTime = performance.now();
    }
  };
  const update = () => sync(), seek = () => sync(true);
  const stall = () => { waiting = true; sync(); };
  const resume = () => { waiting = false; sync(true); };
  const audioEvents = { play: update, playing: resume, pause: update, ended: update, seeking: seek, seeked: seek, ratechange: update, timeupdate: update, waiting: stall, emptied: stall, loadedmetadata: resume };
  for (const [name, listener] of Object.entries(audioEvents)) audio.addEventListener(name, listener);
  video.addEventListener('volumechange', update); video.addEventListener('loadedmetadata', seek); video.addEventListener('canplay', update);
  const timer = setInterval(update, 100);
  sync(true);
  return () => {
    disposed = true; clearInterval(timer);
    for (const [name, listener] of Object.entries(audioEvents)) audio.removeEventListener(name, listener);
    video.removeEventListener('volumechange', update); video.removeEventListener('loadedmetadata', seek); video.removeEventListener('canplay', update);
    video.pause();
  };
}
