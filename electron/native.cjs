const { app, ipcMain, safeStorage, shell, Tray, Menu, globalShortcut, protocol, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID, createHash } = require('node:crypto');
const { boundedMediaRange } = require('../shared/mediaRange.mjs');
protocol.registerSchemesAsPrivileged([{ scheme: 'musify-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }]);
let runtime = {};
try { runtime = require('./runtime-config.json'); } catch {}
const apiBase = process.env.MUSIFY_API_URL || runtime.apiUrl || 'http://127.0.0.1:8787';
let tray, quitting = false, callbackUrl = null;
const videoStreams = new Map();
const vaultPath = () => path.join(app.getPath('userData'), 'secure-vault.json');
const readVault = () => { try { return JSON.parse(fs.readFileSync(vaultPath(), 'utf8')); } catch { return {}; } };
const get = async key => { await vaultWrite; const encoded = readVault()[key]; return encoded ? (await safeStorage.decryptStringAsync(Buffer.from(encoded, 'base64'))).result : null; };
let vaultWrite = Promise.resolve();
const set = (key, value) => {
  const operation = vaultWrite.then(async () => {
  if (!['session', 'oauth'].includes(key)) throw Error('Invalid secure storage key.');
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw Error('Windows secure storage unavailable.');
  const data = readVault(); if (value == null) delete data[key]; else { if (typeof value !== 'string' || value.length > 2000000) throw Error('Invalid secure value.'); data[key] = (await safeStorage.encryptStringAsync(value)).toString('base64'); }
  const temporary = vaultPath() + '.tmp'; fs.writeFileSync(temporary, JSON.stringify(data)); fs.renameSync(temporary, vaultPath());
  });
  vaultWrite = operation.catch(() => {}); return operation;
};
async function serverRequest(route, body, method = 'POST') {
  const session = JSON.parse(await get('session') || 'null');
  if (!session?.accessToken) throw Error('Sign in to continue.');
  const response = await fetch(apiBase + route, { method, headers: { Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Server authorization failed. Sign in again.');
  return response.json();
}
function receiveCallback(value, window) {
  try { const url = new URL(value); if (url.protocol !== 'musify:' || url.hostname !== 'callback' || value.length > 8192) return; callbackUrl = value; window?.show(); window?.focus(); window?.webContents.send('auth:callback', value); } catch {}
}
module.exports = {
  get, set, serverRequest,
  videoStreams(result) {
    for (const [ticket, stream] of videoStreams) if (stream.expires < Date.now()) videoStreams.delete(ticket);
    const qualities = Object.fromEntries(Object.entries(result.qualities).map(([quality, group]) => [quality, group.map(stream => {
      const ticket = randomUUID();
      videoStreams.set(ticket, { ...stream, expires: result.expiresAt });
      return { ...stream, streamUrl: `musify-media://video/${ticket}` };
    })]));
    while (videoStreams.size > 64) videoStreams.delete(videoStreams.keys().next().value);
    return { ...result, qualities };
  },
  async profile(token) { const r = await fetch(apiBase + '/me', { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error('Unverified identity.'); return r.json(); },
  install({ getWindow, trusted, accept, getAccount, resolveStream, icon }) {
    const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => { if (!trusted(event)) throw Error('Untrusted IPC sender.'); return fn(...args); });
    handle('native:secure-get', key => { if (!['session', 'oauth'].includes(key)) throw Error('Invalid key'); return get(key); });
    handle('native:secure-set', set);
    handle('native:accept-session', async token => { const profile = await module.exports.profile(token); accept(profile); return true; });
    handle('native:auth-callback', () => { const url = callbackUrl; callbackUrl = null; return url; });
    handle('native:startup-get', () => app.getLoginItemSettings().openAtLogin);
    handle('native:startup-set', enabled => { if (typeof enabled !== 'boolean') throw Error('Invalid startup setting.'); app.setLoginItemSettings({ openAtLogin: enabled }); return enabled; });
    const directory = () => path.join(app.getPath('userData'), 'offline', createHash('sha256').update(getAccount()).digest('hex'));
    const readIndex = () => { try { return JSON.parse(fs.readFileSync(path.join(directory(), 'index.json'), 'utf8')); } catch { return []; } };
    const writeIndex = items => { const target = path.join(directory(), 'index.json'); fs.writeFileSync(target + '.tmp', JSON.stringify(items)); fs.renameSync(target + '.tmp', target); };
    handle('native:offline-list', () => readIndex().filter(item => fs.existsSync(path.join(directory(), item.file))).map(item => ({ ...item, audio_stream: `musify-media://offline/${item.file}` })));
    handle('native:offline-remove', id => { const items = readIndex(), item = items.find(t => t.id === id); if (!item) return; fs.unlinkSync(path.join(directory(), item.file)); writeIndex(items.filter(t => t.id !== id)); });
    handle('native:offline-download', async track => {
      const owner = getAccount(), dir = directory();
      const stream = await resolveStream(track.videoId || track.id);
      if (!stream.success) throw Error(stream.error || 'Track unavailable.');
      const response = await require('./sharedAudio.cjs').fetchYouTubeAudio(stream.streamUrl, { signal: AbortSignal.timeout(300000), userAgent: stream.httpHeaders?.['User-Agent'] });
      if (!response.ok) throw Error('Download unavailable.');
      fs.mkdirSync(dir, { recursive: true });
      const file = randomUUID() + '.mp3';
      await require('./downloadSong.cjs').encodeMp3(response, path.join(dir, file), () => {});
      if (owner !== getAccount()) { fs.unlinkSync(path.join(dir, file)); throw Error('Account changed during download.'); }
      const item = { id: 'offline:' + track.id, originalId: track.id, name: track.name, artist: track.artist, duration_ms: track.duration_ms, album_art: track.album_art, file, source: 'offline' };
      writeIndex([...readIndex(), item]); return { success: true, track: item };
    });
    app.setAsDefaultProtocolClient('musify', process.execPath, app.isPackaged ? undefined : [path.resolve(process.argv[1])]);
    app.on('second-instance', (_event, args) => receiveCallback(args.find(v => v.startsWith('musify://')) || '', getWindow()));
    app.on('open-url', (event, value) => { event.preventDefault(); receiveCallback(value, getWindow()); });
    callbackUrl = process.argv.find(v => v.startsWith('musify://')) || null;
    app.on('before-quit', () => { quitting = true; });
    app.whenReady().then(() => {
      protocol.handle('musify-media', async request => {
        const url = new URL(request.url), file = url.pathname.slice(1);
        if (url.hostname === 'video') {
          const stream = videoStreams.get(file);
          if (!stream || stream.expires < Date.now()) return new Response(null, { status: 410 });
          const headers = { ...stream.httpHeaders }, range = request.headers.get('range');
          headers.Range = boundedMediaRange(range, stream.contentLength);
          try {
            const response = await fetch(stream.streamUrl, { headers, signal: request.signal, redirect: 'error' });
            const output = new Headers({ 'Content-Type': stream.mimeType, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'private, no-store' });
            for (const key of ['content-length', 'content-range', 'accept-ranges']) if (response.headers.has(key)) output.set(key, response.headers.get(key));
            return new Response(response.body, { status: response.status, headers: output });
          } catch { return new Response(null, { status: 502 }); }
        }
        if (url.hostname !== 'offline' || !/^[a-f0-9-]+\.mp3$/.test(file) || !readIndex().some(t => t.file === file)) return new Response(null, { status: 404 });
        return net.fetch(pathToFileURL(path.join(directory(), file)).href, { headers: request.headers }).then(response => { const headers = new Headers(response.headers); headers.set('Access-Control-Allow-Origin', '*'); return new Response(response.body, { status: response.status, headers }); });
      });
      tray = new Tray(icon()); tray.setToolTip('Musify');
      const action = name => getWindow()?.webContents.send('native:media-action', name);
      const show = () => { getWindow()?.show(); getWindow()?.focus(); };
      tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Musify', click: show }, { label: 'Play / pause', click: () => action('playpause') }, { label: 'Next', click: () => action('nexttrack') }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]));
      tray.on('double-click', show);
      for (const [key, command] of [['MediaPlayPause', 'playpause'], ['MediaNextTrack', 'nexttrack'], ['MediaPreviousTrack', 'previoustrack']]) globalShortcut.register(key, () => action(command));
    });
    return window => { window.on('close', event => { if (!quitting) { event.preventDefault(); window.hide(); } }); window.on('minimize', () => window.hide()); };
  },
};
