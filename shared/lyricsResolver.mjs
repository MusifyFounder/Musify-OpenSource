import { cleanLyricsMetadata } from './lyrics.mjs';
import { readProviderText } from './providerBody.mjs';
const normalize = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
function similarity(a, b) {
  a = normalize(a); b = normalize(b); if (!a || !b) return 0; if (a === b) return 1;
  const left = new Set(a.split(' ')), right = new Set(b.split(' '));
  return 2 * [...left].filter(word => right.has(word)).length / (left.size + right.size);
}
export function rankLyrics(rows, target) {
  return (Array.isArray(rows) ? rows : []).map(row => {
    const title = similarity(row.trackName || row.name, target.title), artist = target.artist ? similarity(row.artistName, target.artist) : 1;
    const delta = target.duration && Number(row.duration) ? Math.abs(Number(row.duration) - target.duration) : 0;
    return { row, title, artist, score: title * .65 + artist * .25 + .1 * Math.max(0, 1 - delta / Math.max(8, target.duration * .08 || 8)) };
  }).filter(item => item.title >= .5 && (!target.artist || item.artist >= .25) && item.score >= .63 && (item.row.instrumental || item.row.syncedLyrics || item.row.plainLyrics)).sort((a, b) => b.score - a.score || Number(!!b.row.syncedLyrics) - Number(!!a.row.syncedLyrics)).map(item => item.row);
}
export function createLyricsResolver({ fetcher = fetch, now = Date.now } = {}) {
  const cache = new Map(), pending = new Map();
  const get = async url => {
    const response = await fetcher(url, { headers: { 'User-Agent': 'Musify/1.0 (music player)', Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) { await response.body?.cancel(); if (response.status === 404) return null; throw Error(`Lyrics provider HTTP ${response.status}`); }
    return JSON.parse(await readProviderText(response, 2 * 1024 * 1024));
  };
  return async input => {
    const target = { ...cleanLyricsMetadata(input.title, input.artist), duration: Number(input.duration) || 0 };
    if (!target.title) return { type: 'none', title: '', artist: target.artist };
    const key = JSON.stringify([input.videoId || '', normalize(target.title), normalize(target.artist), Math.round(target.duration)]);
    if (cache.get(key)?.until > now()) return structuredClone(cache.get(key).data);
    if (pending.has(key)) return pending.get(key).then(structuredClone);
    const task = (async () => {
      let found, unavailable = false;
      if (target.artist) try {
        const params = new URLSearchParams({ track_name: target.title, artist_name: target.artist });
        if (target.duration) params.set('duration', String(Math.round(target.duration)));
        found = await get('https://lrclib.net/api/get?' + params);
      } catch { unavailable = true; }
      if (!found || (!found.instrumental && !found.syncedLyrics && !found.plainLyrics)) try { found = rankLyrics(await get('https://lrclib.net/api/search?' + new URLSearchParams({ q: `${target.title} ${target.artist}`.trim() })), target)[0]; } catch { unavailable = true; }
      let source = 'LRCLIB';
      if (!found && target.artist) try {
        const fallback = await get(`https://api.lyrics.ovh/v1/${encodeURIComponent(target.artist)}/${encodeURIComponent(target.title)}`);
        if (typeof fallback?.lyrics === 'string' && fallback.lyrics.trim()) { found = { plainLyrics: fallback.lyrics }; source = 'lyrics.ovh'; }
      } catch { unavailable = true; }
      const data = { title: target.title, artist: target.artist, instrumental: !!found?.instrumental, syncedLyrics: typeof found?.syncedLyrics === 'string' ? found.syncedLyrics : null, plainLyrics: typeof found?.plainLyrics === 'string' ? found.plainLyrics : null, source: found ? source : null, unavailable: !found && unavailable };
      cache.delete(key); cache.set(key, { data, until: now() + (found ? 6 * 3600000 : 300000) });
      while (cache.size > 500) cache.delete(cache.keys().next().value);
      return data;
    })();
    pending.set(key, task);
    try { return structuredClone(await task); } finally { if (pending.get(key) === task) pending.delete(key); }
  };
}
