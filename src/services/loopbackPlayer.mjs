// Electron uses the same isolated HTTP player in development and production. The native app's
// main-frame identity, storage and OAuth callbacks remain unchanged.
export async function loopbackPlayerAPI(localEndpoint) {
  const endpoint = localEndpoint || await window.electronAPI.getYouTubeEmbedHost();
  return { loopback: true, Player: class {
    constructor(mount, options) {
      this.acks = new Map(); this.options = options; this.channel = crypto.randomUUID(); this.clockAt = performance.now(); this.rate = 1; this.data = { time: 0, duration: 0, state: -1, videoId: '' };
      const frame = this.frame = document.createElement('iframe');
      if (!localEndpoint) frame.tabIndex = -1;
      frame.src = endpoint.url + '#channel=' + this.channel; frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture'; frame.title = 'YouTube music player';
      this.listener = event => {
        if (event.source !== frame.contentWindow || event.origin !== endpoint.origin || event.data?.musifyPlayer !== this.channel) return;
        const value = event.data;
        if (Number.isFinite(value.time)) this.clockAt = performance.now();
        for (const key of ['time', 'duration', 'state', 'videoId']) if (value[key] !== undefined) this.data[key] = value[key];
        if (value.type === 'audio-owner') { const task = this.acks.get(value.requestId); if (task) { clearTimeout(task.timer); this.acks.delete(value.requestId); value.error ? task.reject(Error(value.error)) : task.resolve(); } }
        if (value.type === 'ready') options.events.onReady({ target: this });
        if (value.type === 'state') options.events.onStateChange({ target: this, data: value.value });
        if (value.type === 'error') options.events.onError({ target: this, data: value.code });
        if (value.type === 'blocked') options.events.onAutoplayBlocked?.({ target: this });
      };
      window.addEventListener('message', this.listener); mount.replaceWith(frame);
    }
    command(command, ...args) { this.frame.contentWindow?.postMessage({ musifyPlayer: this.channel, command, args }, endpoint.origin); }
    getCurrentTime() { return Math.min(this.data.duration || Infinity, this.data.time + (this.data.state === 1 ? Math.max(0, performance.now() - this.clockAt) / 1000 * this.rate : 0)); } getDuration() { return this.data.duration; } getPlayerState() { return this.data.state; } getVideoData() { return { video_id: this.data.videoId }; }
    loadVideoById(value) { this.data.videoId = value.videoId; this.data.time = value.startSeconds || 0; this.command('loadVideoById', value); }
    cueVideoById(value) { this.data.videoId = value.videoId; this.command('cueVideoById', value); }
    playVideo() { this.command('playVideo'); } pauseVideo() { this.command('pauseVideo'); }
    seekTo(time, ahead) { this.clockAt = performance.now(); this.data.time = time; this.command('seekTo', time, ahead); }
    setVolume(value) { this.command('setVolume', value); } setPlaybackRate(value) { this.data.time = this.getCurrentTime(); this.clockAt = performance.now(); this.rate = value; this.command('setPlaybackRate', value); } setPlaybackQuality(value) { this.command('setPlaybackQuality', value); }
    mute() { this.command('mute'); } unMute() { this.command('unMute'); }
    setAudioEnabled(enabled) {
      const requestId = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { this.acks.delete(requestId); reject(Error('YouTube audio handoff timed out.')); }, 2500);
        this.acks.set(requestId, { resolve, reject, timer }); this.command('setAudioEnabled', enabled, requestId);
      });
    }
    destroy() { for (const task of this.acks.values()) { clearTimeout(task.timer); task.reject(new DOMException('Player closed', 'AbortError')); } this.acks.clear(); window.removeEventListener('message', this.listener); this.frame.remove(); }
  } };
}
