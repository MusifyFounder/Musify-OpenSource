// Local desktop IPC only: no bot, OAuth, account token, voice or backend service.
const DEFAULT_CLIENT_ID = '';
const CLIENT_ID = process.env.DISCORD_RPC_CLIENT_ID || DEFAULT_CLIENT_ID;
const text = (value, fallback) => Array.from(String(value || fallback).trim() || fallback).slice(0, 128).join('').padEnd(2, ' ');
function validatePresence(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !['title', 'artist', 'cover', 'currentTime', 'duration', 'playing', 'filterMode'].includes(k))) throw Error('Invalid presence payload');
  for (const k of ['title', 'artist', 'cover', 'filterMode']) if (value[k] !== undefined && (typeof value[k] !== 'string' || value[k].length > (k === 'filterMode' ? 80 : 2048))) throw Error('Invalid presence text');
  if (typeof value.playing !== 'boolean' || !Number.isFinite(value.currentTime) || !Number.isFinite(value.duration) || value.currentTime < 0 || value.duration < 0 || value.duration > 864000 || value.currentTime > 864000) throw Error('Invalid presence clock');
  let cover = '';
  try { const url = new URL(value.cover); if (url.protocol === 'https:' && !url.username && !url.password) cover = url.href; } catch {}
  return { title: value.title || '', artist: value.artist || '', cover, filterMode: value.filterMode?.trim() || '', currentTime: value.currentTime, duration: value.duration, playing: value.playing, observedAt: Date.now() };
}
function activityFor(snapshot, sessionStartedAt, now = Date.now()) {
  const base = {
    name: 'Musify', type: 2, smallImageKey: 'musify_logo', smallImageText: 'Musify',
  };
  if (!snapshot?.title) return { ...base, details: 'Musify', state: 'Browsing & Discovering Music', startTimestamp: sessionStartedAt, largeImageKey: 'musify_logo', largeImageText: 'Musify Desktop' };
  const title = text(snapshot.title, 'Musify'), artist = text(snapshot.artist, 'Unknown artist');
  const artwork = { largeImageKey: snapshot.cover || 'musify_logo', largeImageText: text(`${title} • Listening on Musify`, 'Musify') };
  if (!snapshot.playing) return { ...base, ...artwork, details: title, state: text(`Paused • ${artist}`, 'Paused') };
  const suffix = snapshot.filterMode ? ` • ${snapshot.filterMode}` : '';
  const state = text(Array.from(artist).slice(0, 128 - Array.from(suffix).length).join('') + suffix, 'Unknown artist');
  const position = Math.max(0, Math.min(snapshot.duration, snapshot.currentTime + Math.max(0, now - snapshot.observedAt) / 1000));
  const timing = snapshot.duration > 0 ? { startTimestamp: Math.floor(now - position * 1000), endTimestamp: Math.floor(now + Math.max(0, snapshot.duration - position) * 1000) } : {};
  return { ...base, ...artwork, details: title, state, ...timing };
}
function bounded(promise, ms = 2000) {
  let timer;
  return Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, ms); timer.unref?.(); })]).finally(() => clearTimeout(timer));
}
function createDiscordPresence({ clientId = CLIENT_ID, sessionStartedAt = Date.now(), createClient = id => new (require('@xhayper/discord-rpc').Client)({ clientId: id }), onStatus = () => {}, retryMs = 15000, throttleMs = 500 } = {}) {
  let enabled = true, active = true, closed = false, client, retry, pending, lastSent = 0, sending = false, snapshot = null, connected = false;
  const status = () => ({ enabled, connected, configured: /^\d{17,20}$/.test(clientId) });
  const publish = () => { try { onStatus(status()); } catch {} };
  function scheduleRetry() {
    if (!retry && enabled && active && !closed && status().configured) { retry = setTimeout(() => { retry = null; void connect(); }, retryMs); retry.unref?.(); }
  }
  async function dispose(target, clear = true) {
    if (!target) return;
    if (clear) { try { await bounded(target.user?.clearActivity()); } catch {} }
    try { await bounded(target.destroy()); } catch {}
  }
  function lost(target) {
    if (client !== target) return;
    client = null; connected = false; clearTimeout(pending); pending = null; publish();
    void dispose(target, false); scheduleRetry();
  }
  async function connect() {
    if (client || closed || !enabled || !active || !status().configured) return;
    let target;
    try {
      target = createClient(clientId); client = target;
      target.on('error', () => lost(target));
      target.on('disconnected', () => lost(target));
      await target.login();
      if (client !== target || closed || !enabled || !active) { await dispose(target); return; }
      connected = true; lastSent = 0; publish(); schedule();
    } catch { if (target) lost(target); else scheduleRetry(); }
  }
  async function flush() {
    pending = null;
    if (!connected || !client?.user || closed || !enabled || !active || sending) return;
    const target = client, sent = snapshot; sending = true; lastSent = Date.now();
    try { await target.user.setActivity(activityFor(snapshot, sessionStartedAt)); }
    catch { lost(target); }
    finally { sending = false; if (snapshot !== sent || target !== client) schedule(); }
  }
  function schedule() {
    if (!connected || pending || closed || !enabled || !active) return;
    pending = setTimeout(() => { void flush(); }, Math.max(0, throttleMs - (Date.now() - lastSent))); pending.unref?.();
  }
  async function suspend() {
    clearTimeout(retry); retry = null; clearTimeout(pending); pending = null;
    const target = client; client = null; connected = false; publish(); await dispose(target);
  }
  return {
    status,
    start: () => { void connect(); },
    update(value) { snapshot = validatePresence(value); schedule(); return status(); },
    reset() { snapshot = null; void suspend().then(() => connect()); },
    async setEnabled(value) { if (typeof value !== 'boolean') throw Error('Invalid presence setting'); enabled = value; if (!enabled) await suspend(); else { publish(); void connect(); } return status(); },
    setActive(value) { active = value; if (active) void connect(); else void suspend(); },
    async close() { closed = true; await suspend(); },
  };
}
module.exports = { DEFAULT_CLIENT_ID, validatePresence, activityFor, createDiscordPresence };
