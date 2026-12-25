import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Innertube, UniversalCache, Platform, Log } from 'youtubei.js';
import { getQuickJS } from 'quickjs-emscripten';
import { rankTracks } from './matcher.mjs';
import { createYtDlpManager } from './ytDlp.mjs';
const VIDEO_ID = /^[\w-]{11}$/;
Log.setLevel(Log.Level.NONE);
const CLIENTS = ['IOS', 'MWEB', 'WEB_EMBEDDED', 'ANDROID_VR', 'TV', 'ANDROID', 'WEB'];
const VIDEO_HEIGHTS = [1440, 1080, 720, 480, 360];
export function normalizeVideoQuality(value = 'auto') {
  const quality = String(value).replace(/p$/, '');
  if (quality !== 'auto' && !VIDEO_HEIGHTS.includes(Number(quality))) throw Object.assign(Error('Unsupported video quality.'), { status: 400 });
  return quality;
}
export function videoFormatGroups(formats) {
  const groups = Object.fromEntries(VIDEO_HEIGHTS.map(height => [`${height}p`, []]));
  for (const format of formats || []) {
    if (!format.has_video || format.has_audio || format.drm_families?.length || format.drm_track_type || format.fair_play_key_uri || format.is_type_otf) continue;
    const mime = format.mime_type || '';
    if (!(/video\/mp4.*avc1/i.test(mime) || /video\/webm.*(?:vp9|vp09)/i.test(mime))) continue;
    if (groups[`${format.height}p`]) groups[`${format.height}p`].push(format);
  }
  for (const group of Object.values(groups)) group.sort((a, b) => Number(/avc1/i.test(b.mime_type)) - Number(/avc1/i.test(a.mime_type)) || (b.fps || 0) - (a.fps || 0) || (b.bitrate || 0) - (a.bitrate || 0));
  return groups;
}
// Provider code runs in a bounded WASM VM without Node, filesystem or network capabilities.
export async function evaluatePlayerScript(data, args = {}) {
  const QuickJS = await getQuickJS();
  const runtime = QuickJS.newRuntime(); runtime.setMemoryLimit(32 * 1024 * 1024);
  const deadline = Date.now() + 2000; runtime.setInterruptHandler(() => Date.now() > deadline);
  const context = runtime.newContext();
  try {
    // Current ytjs embeds arguments in output; also support the shim's explicit argument contract.
    for (const key of ['n', 'sp', 'sig']) if (typeof args[key] === 'string') {
      const value = context.newString(args[key]); context.setProp(context.global, key, value); value.dispose();
    }
    const result = context.evalCode(`(function(){${data.output}\n})()`);
    if (result.error) { const detail = context.dump(result.error); result.error.dispose(); throw Error(detail.message || 'Decipher failed'); }
    const value = context.dump(result.value); result.value.dispose(); return value;
  } finally { context.dispose(); runtime.dispose(); }
}
Platform.shim.eval = evaluatePlayerScript;
function text(value) {
  if (typeof value === 'string') return value;
  if (!value) return '';
  if (Array.isArray(value.runs)) return value.runs.map(run => text(run?.text)).join('');
  if (typeof value.text === 'string') return value.text;
  if (typeof value.simpleText === 'string') return value.simpleText;
  return typeof value.toString === 'function' && value.toString !== Object.prototype.toString ? value?.toString?.() ?? '' : '';
}
function durationSeconds(value) {
  const seconds = Number(value?.seconds ?? value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const label = text(value?.text ?? value);
  return /^\d+(?::\d{2}){1,2}$/.test(label) ? label.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : 0;
}
export function normalizeVideos(videos) {
  const seen = new Set();
  return (Array.isArray(videos) ? videos : []).flatMap(video => {
    const id = [video?.id, video?.video_id, video?.videoId].find(value => typeof value === 'string' && VIDEO_ID.test(value));
    if (!id || seen.has(id) || video.is_playable === false || video.is_upcoming === true) return [];
    seen.add(id);
    const artist = text(video.author?.name) || text(video.author) || text(video.artist?.name) || text(video.artist)
      || (Array.isArray(video.artists) ? video.artists.map(artist => text(artist?.name) || text(artist)).filter(Boolean).join(', ') : '');
    return [{ id, videoId: id, name: text(video.title) || text(video.name) || 'Untitled track', artist,
      album_art: text(video.thumbnails?.[0]?.url) || text(video.thumbnail?.thumbnails?.[0]?.url) || text(video.thumbnail?.url),
      duration_ms: durationSeconds(video.duration ?? video.length_seconds) * 1000,
      uri: `youtube:video:${id}`, source: 'youtube' }];
  });
}
const searchThumbnail = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
function searchTrack(id, title, artist, duration) {
  if (!VIDEO_ID.test(id) || !title) return null;
  const seconds = durationSeconds(duration);
  return { id, videoId: id, title, name: title, artist: artist || 'YouTube', duration: seconds,
    duration_ms: seconds * 1000, thumbnail: searchThumbnail(id), album_art: searchThumbnail(id), uri: `youtube:video:${id}`, source: 'youtube' };
}
function embeddedJSON(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const open = html.indexOf('{', start + marker.length);
  if (open < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = open; i < html.length; i++) {
    const char = html[i];
    if (quoted) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') quoted = false; }
    else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return JSON.parse(html.slice(open, i + 1));
  }
  return null;
}
export function extractSearchVideos(data) {
  const tracks = [], seen = new Set(), stack = [data];
  while (stack.length && tracks.length < 40) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) { for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]); continue; }
    const classic = node.videoRenderer;
    const lockup = node.lockupViewModel;
    let track;
    if (classic) track = searchTrack(classic.videoId, text(classic.title), text(classic.ownerText) || text(classic.longBylineText) || text(classic.shortBylineText), text(classic.lengthText) || text(classic.thumbnailOverlays?.[0]?.thumbnailOverlayTimeStatusRenderer?.text));
    if (lockup?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
      const metadata = lockup.metadata?.lockupMetadataViewModel;
      const rows = metadata?.metadata?.contentMetadataViewModel?.metadataRows;
      const parts = Array.isArray(rows) ? rows.flatMap(row => Array.isArray(row?.metadataParts) ? row.metadataParts : []) : [];
      const artist = parts.map(part => text(part?.text?.content)).find(value => value && !/\b(?:views?|watching|ago|premieres?|subscribers?)\b/i.test(value)) || '';
      const overlays = lockup.contentImage?.thumbnailViewModel?.overlays;
      const duration = Array.isArray(overlays) ? overlays.map(item => text(item?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text)).find(Boolean) : '';
      track = searchTrack(lockup.contentId, text(metadata?.title?.content), artist, duration);
    }
    if (track && !seen.has(track.videoId)) { seen.add(track.videoId); tracks.push(track); }
    for (const value of Object.values(node).reverse()) if (value && typeof value === 'object') stack.push(value);
  }
  return tracks;
}
function mediaUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.googlevideo.com') || url.username || url.password || (url.port && url.port !== '443')) throw Error('Invalid media origin.');
  return url.href;
}

export function createResolver({ createClient = options => Innertube.create(options), runYtDlp, fetcher = fetch, env = process.env, logger = console, ytDlpFirst = true, now = Date.now } = {}) {
  const audioJobs = new Map(), activeChildren = new Map(), execute = promisify(execFile);
  const stopChild = async child => {
    if (!child?.pid || child.exitCode !== null) return;
    if (process.platform === 'win32') await new Promise(resolve => execFile(`${process.env.SystemRoot || 'C:\\Windows'}\\System32\\taskkill.exe`, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }, () => resolve()));
    else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
  };
  const managedExec = (path, args, options) => {
    const { signal, ...childOptions } = options || {};
    const task = execute(path, args, childOptions), child = task.child;
    const id = String(args.at(-1) || '').match(/[?&]v=([\w-]{11})/)?.[1];
    const cancel = () => { void stopChild(child); };
    if (id) { if (!activeChildren.has(id)) activeChildren.set(id, new Set()); activeChildren.get(id).add(child); }
    signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel();
    const cleanup = () => { signal?.removeEventListener('abort', cancel); if (id) { activeChildren.get(id)?.delete(child); if (!activeChildren.get(id)?.size) activeChildren.delete(id); } };
    task.then(cleanup, cleanup); return task;
  };
  const manager = runYtDlp ? null : createYtDlpManager({ env, exec: managedExec });
  const executeYtDlp = runYtDlp || ((_path, args, options) => manager.run(args, options));
  const inFlight = new Map(), cache = new Map(), searchCache = new Map(), searchJobs = new Map(), restricted = new Map();
  const cached = (mode, id, resolve) => {
    const key = `${mode}:${id}`, hit = cache.get(key);
    if (hit?.expires > now()) return Promise.resolve(structuredClone(hit.value));
    if (inFlight.has(key)) return inFlight.get(key).then(structuredClone);
    const promise = Promise.resolve().then(resolve).then(value => {
      const urls = mode === 'audio' ? [value.streamUrl] : Object.values(value.qualities).flat().map(s => s.streamUrl);
      let expires = now() + 30 * 60000;
      for (const url of urls) {
        const expiry = Number(new URL(url).searchParams.get('expire')) * 1000;
        if (expiry > 0) expires = Math.min(expires, expiry - 60000);
      }
      if (mode === 'video') value.expiresAt = expires;
      if (expires > now()) {
        cache.delete(key); cache.set(key, { value, expires });
        while (cache.size > 256) cache.delete(cache.keys().next().value);
      }
      return value;
    }).finally(() => { if (inFlight.get(key) === promise) inFlight.delete(key); });
    inFlight.set(key, promise);
    return promise.then(structuredClone);
  };
  const mediaHeaders = source => {
    const ua = source?.http_headers?.['User-Agent'];
    return typeof ua === 'string' && ua.length < 2048 && !/[\r\n]/.test(ua) ? { 'User-Agent': ua } : {};
  };
  let client;
  const getClient = () => client ||= Promise.resolve().then(() => createClient({ cache: new UniversalCache(false), generate_session_locally: true, retrieve_player: true, ...(env.YOUTUBE_COOKIE && { cookie: env.YOUTUBE_COOKIE }) })).catch(error => { client = null; throw error; });
  const clean = value => {
    let message = text(value);
    if (env.YOUTUBE_COOKIE) message = message.split(env.YOUTUBE_COOKIE).join('[redacted]');
    return message.replace(/https?:\/\/[^\s"'<>]+/g, '[url]').replace(/[\r\n\t]/g, ' ').slice(0, 1000);
  };
  const failure = (id, client, error, playability) => {
    const details = playability || error?.info?.playability_status || error?.info || {};
    const status = clean(details.status) || (/auth_required|sign.?in|login/i.test(error.message) ? 'AUTH_REQUIRED' : 'RESOLUTION_ERROR');
    const reason = clean(details.reason) || clean(details.error_screen?.reason) || clean(error.message);
    logger.warn('[YouTube resolver]', { videoId: id, client, status, reason });
    return `${client}: ${status}: ${reason}`;
  };
  const probe = async value => {
    const url = mediaUrl(value);
    const response = await fetcher(url, { method: 'GET', headers: { Range: 'bytes=0-0' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) throw Object.assign(new Error(`Media server returned HTTP ${response.status}`), { info: { status: `HTTP_${response.status}` } });
    return url;
  };
  const formatUrl = async (format, player) => {
    let directError;
    if (format?.url) {
      try { return await probe(format.url); } catch (error) { directError = error; }
    }
    let needsN = false;
    try { needsN = Boolean(new URL(format?.url).searchParams.get('n')); } catch {}
    if (format?.signature_cipher || format?.cipher || needsN) {
      if (!player || typeof format.decipher !== 'function') throw Error('Player script is unavailable for signature deciphering.');
      return probe(await format.decipher(player));
    }
    if (directError) throw directError;
    throw Error('Client supplied no stream URL or signature cipher.');
  };
  const isBotBlock = error => /sign.?in|not a bot|captcha|login.required|authentication required|http.?429|too many requests/i.test(`${error?.message || ''} ${error?.stderr || ''} ${error?.status || ''} ${error?.reason || ''} ${error?.info?.status || ''}`);
  const ytDlpInfo = async (id, selector, signal) => {
    signal?.throwIfAborted();
    // JSON retains per-format URL, codec and User-Agent for the local media proxy.
    const args = ['--force-ipv4', '--ignore-config', '--no-cache-dir', '--no-playlist', '--no-warnings', '--no-progress', '--skip-download', '--dump-single-json', '--socket-timeout', '6', '--retries', '0', '--extractor-retries', '0', '--format', selector];
    const { stdout } = await executeYtDlp(env.YT_DLP_PATH || 'yt-dlp', [...args, '--', `https://www.youtube.com/watch?v=${id}`], { windowsHide: true, shell: false, timeout: 20000, signal, maxBuffer: 8 * 1024 * 1024 });
    const result = JSON.parse(stdout);
    if (result.id !== id) throw Error('yt-dlp returned the wrong video.');
    return result;
  };
  async function searchTracks(query) {
    const target = typeof query === 'string' ? { title: query } : query || {};
    const term = `${text(target.title)} ${text(target.artist)}`.trim().slice(0, 200);
    if (!term) return [];
    const key = term.toLowerCase();
    const hit = searchCache.get(key);
    if (hit?.expiresAt > now()) return structuredClone(hit.tracks);
    if (searchJobs.has(key)) return structuredClone(await searchJobs.get(key));
    const job = (async () => {
      let tracks = [];
      try {
        const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(term)}&sp=EgIQAQ%3D%3D`;
        const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' } });
        if (response.ok) {
          const html = await response.text();
          const data = embeddedJSON(html, 'ytInitialData =') || embeddedJSON(html, 'ytInitialData=');
          tracks = extractSearchVideos(data);
        }
      } catch (error) { logger.warn('[YouTube search] Web results unavailable:', clean(error.message)); }
      if (!tracks.length) try {
        const yt = await getClient();
        const results = await yt.search(term, { type: 'video' });
        tracks = normalizeVideos(results?.videos || results?.contents || []).map(item => ({ ...item, title: item.name, duration: item.duration_ms / 1000, thumbnail: item.album_art || searchThumbnail(item.videoId), album_art: item.album_art || searchThumbnail(item.videoId) }));
      } catch (error) { logger.warn('[YouTube search] Innertube unavailable:', clean(error.message)); }
      if (!tracks.length) try {
        const { stdout } = await executeYtDlp(env.YT_DLP_PATH || 'yt-dlp', ['--force-ipv4', '--no-warnings', '--flat-playlist', '--dump-single-json', '--socket-timeout', '6', '--retries', '0', '--', `ytsearch12:${term}`], { windowsHide: true, shell: false, timeout: 12000, maxBuffer: 2 * 1024 * 1024 });
        const entries = JSON.parse(stdout).entries || [];
        tracks = entries.filter(Boolean).map(item => searchTrack(item.id || item.url, text(item.title), text(item.uploader) || text(item.channel), item.duration)).filter(Boolean);
      } catch (error) { logger.warn('[YouTube search] yt-dlp unavailable:', clean(error.message)); }
      const ranked = rankTracks(tracks, target);
      const result = (ranked.length ? ranked : tracks).slice(0, 20);
      if (result.length) {
        searchCache.delete(key); searchCache.set(key, { tracks: result, expiresAt: now() + 600_000 });
        while (searchCache.size > 256) searchCache.delete(searchCache.keys().next().value);
      }
      return result;
    })().finally(() => searchJobs.delete(key));
    searchJobs.set(key, job);
    return structuredClone(await job);
  }
  async function resolveTrack(input, { signal: callerSignal, scope, supersede = scope !== undefined } = {}) {
    let id = String(input || '').replace(/^youtube:video:/, '');
    if (!VIDEO_ID.test(id)) {
      const results = await searchTracks({ title: id });
      if (!results.length) throw new Error('No matching audio found.');
      id = results[0].videoId;
    }
    callerSignal?.throwIfAborted();
    if (restricted.get(id) > now()) return { success: false, fallbackToIframe: true, videoId: id, error: 'Direct playback is restricted on this network. Use permitted embedded playback or retry later.' };
    // Supersession must be scoped by the authenticated caller, never global across users.
    if (supersede && scope !== undefined) for (const [otherId, otherJob] of audioJobs) if (otherId !== id) for (const consumer of [...otherJob.consumers]) if (consumer.scope === scope) consumer.cancel();
    let job = audioJobs.get(id);
    if (!job || job.controller.signal.aborted) {
      job = { controller: new AbortController(), consumers: new Set() }; audioJobs.set(id, job);
      const signal = job.controller.signal;
      job.promise = cached('audio', id, async () => {
      const failures = [];
      let botBlocked = false;
      const fromYtDlp = async () => {
        try {
          const result = await ytDlpInfo(id, 'bestaudio/best', signal);
          signal.throwIfAborted();
          if (result.id !== id || !result.acodec || result.acodec === 'none') throw Error('yt-dlp did not return the requested audio stream.');
          if (result.vcodec !== 'none') throw Object.assign(Error('yt-dlp returned a combined audio/video stream.'), { fallbackToIframe: true });
          const streamUrl = mediaUrl(result.url);
          const mimeType = { webm: 'audio/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg' }[result.ext] || 'application/octet-stream';
          return { success: true, videoId: id, streamUrl, mimeType, httpHeaders: mediaHeaders(result), contentLength: Number(result.filesize) || Number(new URL(streamUrl).searchParams.get('clen')) || 0, duration_ms: durationSeconds(result.duration) * 1000 };
        } catch (error) {
          signal.throwIfAborted(); botBlocked ||= isBotBlock(error) || error.fallbackToIframe === true;
          const reason = error.code === 'ENOENT' ? 'yt-dlp is unavailable on this resolver host.' : error.killed ? 'yt-dlp timed out.' : clean(error.stderr || error.message);
          failures.push(failure(id, 'yt-dlp', Object.assign(new Error(reason), { info: error.info })));
        }
      };
      if (ytDlpFirst) { const result = await fromYtDlp(); if (result) return result; }
      if (botBlocked) throw Object.assign(Error('Direct playback requires authorization.'), { fallbackToIframe: true });
      signal.throwIfAborted();
      let yt;
      try { yt = await getClient(); signal.throwIfAborted(); } catch (error) { signal.throwIfAborted(); botBlocked ||= isBotBlock(error); failures.push(failure(id, 'Innertube session', error)); }
      if (yt) for (const client of CLIENTS) {
        signal.throwIfAborted();
        let info;
        try {
          info = await yt.getBasicInfo(id, { client });
          if (info.playability_status?.status && info.playability_status.status !== 'OK') throw Error('Video is not playable.');
          signal.throwIfAborted();
          const format = info.chooseFormat({ type: 'audio', quality: 'best' });
          const streamUrl = await formatUrl(format, yt.session?.player); signal.throwIfAborted();
          return { success: true, videoId: id, streamUrl, mimeType: format.mime_type, contentLength: Number(format.content_length) || Number(new URL(streamUrl).searchParams.get('clen')) || 0, duration_ms: durationSeconds(info.basic_info?.duration) * 1000 };
        } catch (error) { signal.throwIfAborted(); botBlocked ||= isBotBlock(error) || isBotBlock(info?.playability_status); failures.push(failure(id, client, error, info?.playability_status?.status !== 'OK' ? info?.playability_status : undefined)); if (botBlocked) break; }
      }
      if (!ytDlpFirst) { const result = await fromYtDlp(); if (result) return result; }

      throw Object.assign(new Error(`Audio could not be resolved. ${failures.join(' | ')}`), { status: 502, resolverFailures: failures, fallbackToIframe: botBlocked });
      }).finally(() => { if (audioJobs.get(id) === job) audioJobs.delete(id); });
      job.promise.catch(() => {});
    }
    return new Promise((accept, reject) => {
      const consumer = { scope };
      const cleanup = () => { callerSignal?.removeEventListener('abort', consumer.cancel); job.consumers.delete(consumer); };
      consumer.cancel = () => {
        cleanup(); reject(new DOMException('Playback superseded', 'AbortError'));
        if (!job.consumers.size) {
          job.controller.abort();
          if (audioJobs.get(id) === job) { audioJobs.delete(id); inFlight.delete('audio:' + id); }
        }
      };
      job.consumers.add(consumer); callerSignal?.addEventListener('abort', consumer.cancel, { once: true });
      if (callerSignal?.aborted) consumer.cancel();
      job.promise.then(accept, error => {
        if (!error.fallbackToIframe) return reject(error);
        restricted.set(id, now() + 120_000);
        while (restricted.size > 256) restricted.delete(restricted.keys().next().value);
        accept({ success: false, fallbackToIframe: true, videoId: id, error: 'Direct audio is unavailable. Use permitted embedded playback or retry later.' });
      }).finally(cleanup);
    });
  }
  async function resolveVideoStreams(id, requested = 'auto') {
    const quality = normalizeVideoQuality(requested), maxHeight = quality === 'auto' ? 1440 : Number(quality);
    if (!VIDEO_ID.test(id)) throw Object.assign(Error('Invalid YouTube video ID.'), { status: 400 });
    if (restricted.get(id) > now()) throw Object.assign(Error('Direct video is restricted on this network. Use permitted embedded video.'), { status: 502, fallbackToIframe: true });
    const all = cache.get(`video:${id}:auto`);
    if (quality !== 'auto' && all?.expires > now() && all.value.qualities[`${maxHeight}p`]?.length) {
      const result = structuredClone(all.value); result.requestedQuality = quality;
      for (const height of VIDEO_HEIGHTS) if (height > maxHeight) result.qualities[`${height}p`] = [];
      return result;
    }
    return cached('video', `${id}:${quality}`, async () => {
      const qualities = Object.fromEntries(VIDEO_HEIGHTS.map(height => [`${height}p`, []]));
      const failures = [];
      let yt, blocked = false;

      let duration_ms = 0;
      const appendFormats = async (formats, player, client) => {
        for (const [quality, group] of Object.entries(videoFormatGroups(formats))) {
          if (Number(quality.replace(/p$/, '')) > maxHeight) continue;
          for (const format of group) {
            const codec = /avc1/i.test(format.mime_type) ? 'h264' : 'vp9';
            if (qualities[quality].some(stream => stream.codec === codec)) continue;
            try {
              const streamUrl = client === 'yt-dlp' ? mediaUrl(format.url) : await formatUrl(format, player);
              qualities[quality].push({ quality, codec, itag: format.itag, height: format.height, width: format.width,
                httpHeaders: format.httpHeaders, fps: format.fps || 30, bitrate: format.bitrate || 0, contentLength: Number(format.content_length) || 0, mimeType: format.mime_type, streamUrl });
            } catch (error) { failure(id, `${client} ${quality} ${codec}`, error); }
          }
          qualities[quality].sort((a, b) => Number(b.codec === 'h264') - Number(a.codec === 'h264'));
        }
      };
      const fromYtDlp = async () => {
        try {
          const result = await ytDlpInfo(id, `bestvideo[height<=${maxHeight}]/best[height<=${maxHeight}]/best`);
          duration_ms ||= durationSeconds(result.duration) * 1000;
          const formats = (result.formats || [result]).filter(format => format.acodec === 'none' && format.vcodec && format.vcodec !== 'none').map(format => ({
            ...format, httpHeaders: mediaHeaders({ http_headers: { ...result.http_headers, ...format.http_headers } }), has_video: true, has_audio: false, mime_type: `video/${format.ext === 'mp4' ? 'mp4' : 'webm'}; codecs="${format.vcodec}"`,
            content_length: format.filesize, bitrate: (format.tbr || 0) * 1000,
          }));
          await appendFormats(formats, undefined, 'yt-dlp');
        } catch (error) { blocked ||= isBotBlock(error); failures.push(failure(id, 'video yt-dlp', new Error(clean(error.stderr || error.message)))); }
      };
      if (ytDlpFirst) await fromYtDlp();
      if (!blocked && !Object.values(qualities).some(streams => streams.length)) {
        try { yt = await getClient(); } catch (error) { failures.push(failure(id, 'video session', error)); }
      }
      if (yt) for (const client of CLIENTS) {
        let info;
        try {
          info = await yt.getBasicInfo(id, { client });
          if (info.playability_status?.status && info.playability_status.status !== 'OK') throw Error('Video is not playable.');
          duration_ms ||= durationSeconds(info.basic_info?.duration) * 1000;
          await appendFormats(info.streaming_data?.adaptive_formats, yt.session?.player, client);
          if ((quality !== 'auto' && qualities[`${maxHeight}p`].length) || VIDEO_HEIGHTS.filter(height => height >= 480 && height <= maxHeight).every(height => qualities[`${height}p`].length) && [1080, 720, 480].every(height => qualities[`${height}p`].some(stream => stream.codec === 'h264'))) break;
        } catch (error) { blocked ||= isBotBlock(error) || isBotBlock(info?.playability_status); failures.push(failure(id, `video ${client}`, error, info?.playability_status)); if (blocked) break; }
      }
      if (!ytDlpFirst && !blocked && !Object.values(qualities).some(streams => streams.length)) await fromYtDlp();
      if (blocked) { restricted.set(id, now() + 120_000); while (restricted.size > 256) restricted.delete(restricted.keys().next().value); }
      if (!Object.values(qualities).some(streams => streams.length)) throw Object.assign(Error('No compatible video streams are available for this track.'), { status: 502, resolverFailures: failures });
      return { success: true, videoId: id, duration_ms, requestedQuality: quality, qualities, expiresAt: now() + 30 * 60000 };
    });
  }
  return { searchTracks, resolveTrack, resolveVideoStreams };
}
export const { searchTracks, resolveTrack, resolveVideoStreams } = createResolver();
