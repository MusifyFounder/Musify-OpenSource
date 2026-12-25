// Isolated YouTube document. It does not have Capacitor or Electron privileges.
const channel = new URLSearchParams(location.hash.slice(1)).get('channel');
const android = location.origin === 'https://com.reyansh.musify';
const parentOrigin = android ? 'https://localhost' : '*';
const controls = android ? 1 : 0;
let player, ready = false, closed = false, audioEnabled = false, level = 100, ownership = 0;
const send = (type, extra = {}) => parent.postMessage({ musifyPlayer: channel, type, ...extra }, parentOrigin);
const snapshot = () => ({ time: player?.getCurrentTime?.() || 0, duration: player?.getDuration?.() || 0, state: player?.getPlayerState?.() ?? -1, videoId: player?.getVideoData?.()?.video_id || '' });
const commands = new Set(['loadVideoById', 'cueVideoById', 'playVideo', 'pauseVideo', 'seekTo', 'setVolume', 'setPlaybackRate', 'setPlaybackQuality', 'mute', 'unMute', 'setAudioEnabled']);
window.addEventListener('message', event => {
  if (event.source !== parent || android && event.origin !== parentOrigin || event.data?.musifyPlayer !== channel || !commands.has(event.data?.command) || !Array.isArray(event.data.args)) return;
  const { command, args } = event.data;
  if (command === 'setAudioEnabled') {
    const [enabled, requestId] = args; if (typeof enabled !== 'boolean' || typeof requestId !== 'string') return;
    if (!ready || closed) { send('audio-owner', { requestId, ...(enabled && { error: 'YouTube player is not ready.' }) }); return; }
    const token = ++ownership, began = Date.now(); audioEnabled = enabled;
    player.setVolume(enabled ? level : 0); enabled ? player.unMute() : player.mute();
    const confirm = () => {
      if (closed) return;
      if (token !== ownership) return send('audio-owner', { requestId, error: 'Audio handoff superseded.' });
      if (player.isMuted() === !enabled) return send('audio-owner', { requestId });
      if (Date.now() - began > 2000) return send('audio-owner', { requestId, error: 'YouTube mute confirmation timed out.' });
      setTimeout(confirm, 15);
    }; confirm(); return;
  }
  if (command === 'setVolume') { level = Math.max(0, Math.min(100, Number(args[0]) || 0)); player?.setVolume?.(audioEnabled ? level : 0); return; }
  if (command === 'unMute' && !audioEnabled) return;
  try { player?.[command]?.(...args); } catch { send('error', { code: 5 }); }
});
window.onYouTubeIframeAPIReady = () => {
  const frame = document.createElement('iframe');
  frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
  frame.title = 'YouTube music player';
  frame.tabIndex = -1;
  frame.src = 'https://www.youtube.com/embed/?enablejsapi=1&playsinline=1&controls=' + controls + '&autoplay=0&rel=0&origin=' + encodeURIComponent(location.origin) + '&widget_referrer=' + encodeURIComponent('https://com.reyansh.musify/');
  frame.addEventListener('load', () => { player = new YT.Player(frame, { width: '100%', height: '100%', playerVars: { origin: location.origin, widget_referrer: 'https://com.reyansh.musify/', playsinline: 1, controls }, events: {
    onReady: event => { if (closed) return; player = event.target; ready = true; player.mute(); player.setVolume(0); send('ready', snapshot()); }, onStateChange: event => send('state', { ...snapshot(), value: event.data }),
    onError: event => send('error', { code: event.data }), onAutoplayBlocked: () => send('blocked'),
  } }); }, { once: true });
  document.getElementById('player').replaceWith(frame);
};
const script = document.createElement('script'); script.src = 'https://www.youtube.com/iframe_api'; script.onerror = () => send('error', { code: 'network' }); document.head.append(script);
const clock = setInterval(() => { if (ready && !closed) { if (!audioEnabled) { player.mute(); player.setVolume(0); } send('time', snapshot()); } }, 200);
window.addEventListener('pagehide', () => { closed = true; ready = false; clearInterval(clock); player?.destroy?.(); });
