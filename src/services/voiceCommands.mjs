const clean = value => String(value || '').slice(0, 2000).normalize('NFKC').trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
export const stripWake = value => clean(value).replace(/^(?:hey\s+)?(?:musify|म्यूसिफाई|मुसिफाई|म्यूसिफाई)(?=$|[\s,:;.!-])[\s,:;.!-]*/i, '').trim();
const normalize = value => clean(value).toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, '').trim();
export function parseVoiceCommand(value) {
  const text = stripWake(value), lower = text.toLowerCase();
  let m;
  if ((m = text.match(/^(?:play\s+)?playlist\s+(.+)$/i))) return { type: 'playlist', query: m[1] };
  if ((m = text.match(/^(?:queue|add to (?:the )?queue)\s+(.+)$/i))) return { type: 'queue', query: m[1] };
  if ((m = text.match(/^(?:filter|preset|equalizer)(?:\s+(.+))?$/i))) return { type: 'filter', name: m[1]?.toLowerCase() || 'flat' };
  if (/^(?:reset|off)(?: (?:filters|effects|equalizer))?$/.test(lower)) return { type: 'filter', name: 'reset' };
  if (/^(?:video mode|switch to video)$/.test(lower)) return { type: 'mode', mode: 'video' };
  if (/^(?:song mode|audio mode|switch to (?:song|audio))$/.test(lower)) return { type: 'mode', mode: 'song' };
  if (/^(?:fullscreen|full screen|enter fullscreen)$/.test(lower)) return { type: 'fullscreen', enabled: true };
  if (/^(?:exit fullscreen|exit full screen)$/.test(lower)) return { type: 'fullscreen', enabled: false };
  if ((m = lower.match(/^(shuffle|repeat|loop)(?: (on|off))?$/))) return { type: m[1] === 'shuffle' ? 'shuffle' : 'repeat', enabled: m[2] ? m[2] === 'on' : undefined };
  if (/^(?:like|save)(?: (?:this )?song)?$/.test(lower)) return { type: 'like', enabled: true };
  if (/^unlike(?: (?:this )?song)?$/.test(lower)) return { type: 'like', enabled: false };
  if (/^(?:mute|unmute)$/.test(lower)) return { type: 'mute', enabled: lower === 'mute' };
  if (/^volume (?:up|down)$/.test(lower)) return { type: 'volume', delta: lower.endsWith('up') ? .1 : -.1 };
  if ((m = lower.match(/^volume (.+?)(?: percent|%)?$/))) {
    const words = { zero: 0, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
    const volume = /^\d{1,3}$/.test(m[1]) ? Number(m[1]) : words[m[1]];
    if (volume !== undefined && volume <= 100) return { type: 'volume', value: volume / 100 };
    return { type: 'invalid', message: 'Choose a volume from 0 to 100.' };
  }
  const actions = { pause: 'pause', 'pause music': 'pause', resume: 'resume', continue: 'resume', 'resume music': 'resume', stop: 'stop', next: 'next', skip: 'next', previous: 'previous', back: 'previous', restart: 'restart' };
  if (actions[lower]) return { type: actions[lower] };
  if ((m = text.match(/^(?:play|stream|listen to)\s+(.+)$/i))) return { type: 'play', query: m[1].replace(/\s+(?:on youtube|on musify|please)$/i, '').trim() };
  return { type: 'unknown' };
}
export function findPlaylist(playlists, query) {
  const target = normalize(query);
  if (!target) return null;
  const exact = playlists.find(p => normalize(p.name) === target); if (exact) return exact;
  const score = name => {
    name = normalize(name);
    if (name.includes(target) || target.includes(name)) return Math.min(name.length, target.length) / Math.max(name.length, target.length) + .2;
    let previous = Array.from({ length: target.length + 1 }, (_, i) => i);
    for (let i = 1; i <= name.length; i++) { const row = [i]; for (let j = 1; j <= target.length; j++) row[j] = Math.min(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + (name[i - 1] === target[j - 1] ? 0 : 1)); previous = row; }
    return 1 - previous[target.length] / Math.max(name.length, target.length, 1);
  };
  return playlists.map(playlist => ({ playlist, score: score(playlist.name) })).filter(p => p.score >= .6).sort((a, b) => b.score - a.score)[0]?.playlist || null;
}
export async function runVoiceCommand(command, { player: p, preferences, bridge, setMode, fullscreen, current = () => true }) {
  const check = () => { if (!current()) throw new DOMException('Command superseded', 'AbortError'); };
  check();
  const search = async query => { const results = await bridge.searchYouTube(query); check(); if (!results?.length) throw Error(`No playable match found for ${query}.`); return results[0]; };
  switch (command.type) {
    case 'play': { const track = await search(command.query); const played = await p.playTrack(track); check(); if (played === false) throw Error('Playback could not start. Try another match.'); return `Playing ${track.name || command.query}.`; }
    case 'queue': { const track = await search(command.query); p.addToQueue(track); return `Queued ${track.name || command.query}.`; }
    case 'playlist': {
      const playlist = findPlaylist(p.playlists || [], command.query);
      if (!playlist) throw Error(`No saved playlist matches ${command.query}.`);
      if (!playlist.tracks?.length) throw Error('That playlist has no tracks.');
      let first = playlist.tracks[0]; if (first.source === 'spotify-import') { first = await bridge.matchTrack(first); check(); }
      const played = await p.playTrack(first); check(); if (played === false) throw Error('The playlist could not start.');
      p.clearQueue(); playlist.tracks.slice(1).forEach(track => p.addToQueue(track)); return `Playing playlist ${playlist.name}.`;
    }
    case 'pause': if (p.audioElementRef?.current) p.audioElementRef.current.pause(); else if (p.isPlaying) p.togglePlay(); return 'Paused.';
    case 'resume': if (!p.isPlaying) p.togglePlay(); return 'Resumed.';
    case 'stop': if (p.audioElementRef?.current) p.audioElementRef.current.pause(); else if (p.isPlaying) p.togglePlay(); await p.seekTo(0); return 'Stopped.';
    case 'next': p.handleNext(); return 'Next track.';
    case 'previous': p.handlePrevious(); return 'Previous track.';
    case 'restart': await p.seekTo(0); return 'Restarted track.';
    case 'like': if (!p.currentTrack) throw Error('Play a track first.'); if (p.isSongLiked(p.currentTrack) !== command.enabled) p.toggleLike(p.currentTrack); return command.enabled ? 'Song saved.' : 'Song removed from likes.';
    case 'shuffle': p.setIsShuffle(command.enabled ?? !p.isShuffle); return `Shuffle ${(command.enabled ?? !p.isShuffle) ? 'on' : 'off'}.`;
    case 'repeat': p.setIsRepeat(command.enabled ?? !p.isRepeat); return `Repeat ${(command.enabled ?? !p.isRepeat) ? 'on' : 'off'}.`;
    case 'volume': { const value = Math.max(0, Math.min(1, command.value ?? p.volume + command.delta)); p.changeVolume(value); return `Volume ${Math.round(value * 100)}%.`; }
    case 'mute': if (p.isMuted !== command.enabled) p.toggleMute(); return command.enabled ? 'Muted.' : 'Unmuted.';
    case 'mode': setMode(command.mode); return `${command.mode === 'video' ? 'Video' : 'Song'} mode.`;
    case 'fullscreen': await fullscreen(command.enabled); return command.enabled ? 'Fullscreen on.' : 'Fullscreen off.';
    case 'filter': {
      const name = normalize(command.name).replace(/\s/g, '');
      if (['flat', 'reset', 'off'].includes(name)) { p.resetFx(); preferences.resetEQ(); preferences.setEQEnabled(false); if (p.is8DActive) p.toggle8DAudio(); return 'Effects reset.'; }
      if (name === '8d') { if (!p.is8DActive) p.toggle8DAudio(); return '8D enabled.'; }
      const eq = { bassboost: 'Bass Boost', lofi: 'Lo-Fi', vocal: 'Vocal', electronic: 'Electronic' }[name];
      if (eq) { preferences.selectEQPreset(eq); preferences.setEQEnabled(true); return `${eq} enabled.`; }
      const fx = { slowed: 'Slowed + Reverb', reverb: 'Arena Reverb', nightcore: 'Nightcore' }[name];
      const preset = p.fxPresets.find(item => item.name === fx || normalize(item.name).replace(/\s/g, '') === name);
      if (!preset) throw Error('Unknown filter. Try Bass Boost, Lo-Fi, Slowed, Reverb, Nightcore, Vocal, Electronic, 8D or Reset.');
      p.applyFxPreset(preset); return `${preset.name} enabled.`;
    }
    case 'invalid': throw Error(command.message);
    default: throw Error('Try play [song], playlist [name], pause, filter [name] or volume [0–100].');
  }
}
export function createWakeGate({ onWake, onCommand, now = Date.now, windowMs = 8000 }) {
  let until = 0;
  return {
    arm() { until = now() + windowMs; onWake?.(until); },
    reset() { until = 0; },
    get until() { return until; },
    accept(value, { final = true, at = now(), manual = false } = {}) {
      const text = clean(value), rest = stripWake(text), woke = rest !== text || /^(?:hey\s+)?(?:musify|म्यूसिफाई|मुसिफाई|म्यूसिफाई)$/i.test(text);
      if (woke && (at > until || !until)) { until = now() + windowMs; onWake?.(until); }
      if (!final) return false;
      if (woke && !rest) return false;
      if (manual || woke || (until > 0 && at <= until)) { if (rest) { onCommand(rest); return true; } }
      return false;
    },
  };
}
