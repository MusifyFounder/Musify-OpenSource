import { readProviderText } from './providerBody.mjs';
const ID = /^[A-Za-z0-9]{22}$/;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

export function spotifyReference(value) {
  let match;
  if (typeof value === 'string' && value.length <= 2048) {
    match = value.trim().match(/^spotify:(playlist|album|track):([A-Za-z0-9]{22})$/);
    if (!match) {
      try {
        const url = new URL(value.trim());
        if (url.protocol === 'https:' && url.hostname === 'open.spotify.com' && !url.port && !url.username && !url.password) {
          match = url.pathname.match(/^\/(?:intl-[a-z-]+\/)?(playlist|album|track)\/([A-Za-z0-9]{22})\/?$/i);
        }
      } catch {}
    }
  }
  if (!match) throw fail(400, 'Use a public https://open.spotify.com/playlist/..., /album/... or /track/... URL.');
  return { type: match[1].toLowerCase(), id: match[2] };
}

function image(entity) {
  const images = [entity?.coverArt?.sources, entity?.albumOfTrack?.coverArt?.sources, entity?.visualIdentity?.image, entity?.album?.images, entity?.images, entity?.image?.sources].flatMap(value => Array.isArray(value) ? value : []);
  const url = (Array.isArray(images) ? [...images] : []).filter(Boolean).sort((a, b) => (b.width || b.maxWidth || 0) - (a.width || a.maxWidth || 0)).find(item => typeof item?.url === 'string' && item.url.startsWith('https://'))?.url;
  return url || '';
}

function track(item, cover) {
  const id = (typeof item?.uri === 'string' && item.uri.match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1]) || item?.id;
  const title = item?.title || item?.name;
  if (!ID.test(id || '') || typeof title !== 'string' || !title.trim() || (item.entityType && item.entityType !== 'track') || item.is_local) return null;
  const artists = Array.isArray(item.artists) ? item.artists.map(a => a?.name).filter(a => typeof a === 'string').join(', ') : '';
  const duration = Number(item.duration_ms ?? item.duration);
  const ownCover = image(item);
  return { id: `spotify:${id}`, spotifyId: id, name: title.slice(0, 500), artist: (artists || (typeof item.subtitle === 'string' && item.subtitle) || 'Unknown artist').slice(0, 500), duration_ms: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0, ...artwork(ownCover || cover, ownCover ? 'spotify-track' : 'playlist'), source: 'spotify-import', matchPending: true };
}

function artwork(url, artworkSource) {
  return { thumbnail: url, coverUrl: url, album_art: url, artworkSource };
}

// Public metadata only. Scope caches to the fetch implementation (also isolates test fixtures).
const artworkCaches = new WeakMap();
async function enrichArtwork(playlist, fetcher, parentSignal) {
  let cache = artworkCaches.get(fetcher);
  if (!cache) artworkCaches.set(fetcher, cache = new Map());
  const signal = AbortSignal.any([...(parentSignal ? [parentSignal] : []), AbortSignal.timeout(10000)]);
  const ids = [...new Set(playlist.tracks.filter(t => t.artworkSource === 'playlist' && ID.test(t.spotifyId || '')).map(t => t.spotifyId))];
  let next = 0;
  const results = new Map();
  await Promise.all(Array.from({ length: Math.min(8, ids.length) }, async () => {
    while (next < ids.length && !signal.aborted) {
      const id = ids[next++], cached = cache.get(id);
      if (cached?.expires > Date.now()) { results.set(id, cached.url); continue; }
      try {
        const response = await fetcher('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + id), {
          headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 Musify' }, redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
        });
        if (!response.ok || Number(response.headers.get('content-length')) > 65536) { await response.body?.cancel(); continue; }
        const url = JSON.parse(await readProviderText(response, 65536)).thumbnail_url;
        // Never fetch artwork here, and never persist credentials or non-HTTPS URLs.
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.href.length > 2048) continue;
        results.set(id, parsed.href);
        if (cache.size >= 2000) cache.delete(cache.keys().next().value);
        cache.set(id, { url: parsed.href, expires: Date.now() + 86400000 });
      } catch { /* Artwork failures must never prevent importing playable tracks. */ }
    }
  }));
  if (parentSignal?.aborted && parentSignal.reason?.name !== 'TimeoutError') throw parentSignal.reason;
  playlist.tracks = playlist.tracks.map(t => results.has(t.spotifyId) ? { ...t, ...artwork(results.get(t.spotifyId), 'spotify-oembed') } : t);
}

const decodeHTML = value => value.replace(/&(#x[\da-f]+|#\d+|quot|apos|amp|lt|gt|nbsp);/gi, (match, key) => {
  const named = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', nbsp: ' ' };
  if (key[0] !== '#') return named[key.toLowerCase()];
  const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
});
const plainText = html => decodeHTML(html.replace(/<[^>]*>/g, '')).trim();
function jsonValue(text, start) {
  const stack = []; let quoted = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === '{' || c === '[') { stack.push(c); if (stack.length > 48) return null; }
    else if (c === '}' || c === ']') {
      if (stack.pop() !== (c === '}' ? '{' : '[')) return null;
      if (!stack.length) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
    }
  }
  return null;
}
function findEntity(root, reference) {
  let visited = 0;
  function visit(value, depth) {
    if (!value || typeof value !== 'object' || depth > 32 || ++visited > 25000) return null;
    const identity = value.uri === `spotify:${reference.type}:${reference.id}` || (value.id === reference.id && value.type === reference.type);
    if (identity && (reference.type === 'track' || Array.isArray(value.trackList))) return { ...value, type: reference.type, id: reference.id };
    for (const child of Object.values(value)) { const entity = visit(child, depth + 1); if (entity) return entity; }
    return null;
  }
  return visit(root, 0);
}
function attributes(html) {
  return Object.fromEntries([...html.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)].map(m => [m[1].toLowerCase(), decodeHTML(m[2])]));
}
function htmlEntity(html, reference) {
  const rows = [...html.matchAll(/<li\b[^>]*data-testid=["']tracklist-row-\d+["'][^>]*>([\s\S]*?)<\/li>/gi)];
  if (!rows.length || reference.type === 'track') return null;
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => attributes(m[0]));
  const title = meta.find(m => m.property === 'og:title')?.content || plainText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s*\| Spotify$/, '');
  const cover = meta.find(m => m.property === 'og:image')?.content || [...html.matchAll(/<img\b[^>]*>/gi)].map(m => attributes(m[0]).src).find(src => /^https:\/\/(?:[^/]+\.)?(?:scdn\.co|spotifycdn\.com)\//.test(src || '')) || '';
  const trackList = rows.map((row, index) => {
    const name = plainText(row[1].match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1] || '');
    const artist = plainText(row[1].match(/<h4\b[^>]*>([\s\S]*?)<\/h4>/i)?.[1] || '');
    const time = plainText(row[1].match(/<[^>]*data-testid=["']duration-cell["'][^>]*>([\s\S]*?)<\//i)?.[1] || '');
    const duration = /^\d+:\d{2}(?::\d{2})?$/.test(time) ? time.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0) * 1000 : 0;
    const spotifyId = row[1].match(/spotify:track:([A-Za-z0-9]{22})|\/track\/([A-Za-z0-9]{22})/)?.slice(1).find(Boolean);
    const thumbnail = [...row[1].matchAll(/<img\b[^>]*>/gi)].map(m => attributes(m[0]).src).find(src => /^https:\/\//.test(src || '')) || '';
    return { name, artist, duration_ms: duration, spotifyId, index, thumbnail };
  }).filter(t => t.name);
  return { type: reference.type, id: reference.id, title: title || 'Spotify import', coverArt: { sources: [{ url: cover }] }, htmlTracks: trackList };
}

function fallbackEntity(html, reference) {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].slice(0, 128);
  for (const script of scripts) {
    const text = decodeHTML(script[1]);
    try { const entity = findEntity(JSON.parse(text), reference); if (entity) return entity; } catch {}
    // Extract balanced JSON only; never evaluate assignments or page JavaScript.
    for (const match of [...text.matchAll(/["']?entity["']?\s*[:=]\s*(\{)/g)].slice(0, 32)) {
      const entity = findEntity(jsonValue(text, match.index + match[0].lastIndexOf('{')), reference); if (entity) return entity;
    }
    for (const match of [...text.matchAll(/JSON\.parse\(\s*("(?:\\.|[^"\\])*")\s*\)/g)].slice(0, 16)) {
      try { const entity = findEntity(JSON.parse(JSON.parse(match[1])), reference); if (entity) return entity; } catch {}
    }
  }
  return htmlEntity(html, reference);
}

export function parseSpotifyEmbed(html, reference, idForRow = (record, row) => record.id + ":" + row.index) {
  const json = html.match(/<script\b[^>]*\bid\s*=\s*["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/i)?.[1];
  let page;
  try { page = JSON.parse(json).props?.pageProps; } catch {}
  if (page?.isPrivate || page?.status === 403) throw fail(422, 'This Spotify collection is private. Make it public, then paste its link again.');
  if (page?.status >= 400) throw fail(422, 'Spotify cannot share this collection. Check that the link is public and try again.');
  const entity = page?.state?.data?.entity || fallbackEntity(html, reference);
  if (!entity) throw fail(page ? 422 : 502, 'Spotify could not share the track list. Check that the collection is public, then try again.');
  if (entity.type !== reference.type || entity.id !== reference.id) throw fail(502, 'Spotify returned metadata for a different collection. Please retry.');
  const cover = image(entity), rows = entity.htmlTracks || (reference.type === 'track' ? [entity] : entity.trackList);
  if (!Array.isArray(rows) || rows.length > 10000) throw fail(502, 'Spotify did not expose a supported public track list.');
  const tracks = entity.htmlTracks ? rows.map(item => ({ id: item.spotifyId ? `spotify:${item.spotifyId}` : `spotify-public:${idForRow(reference, item)}`, ...(item.spotifyId && { spotifyId: item.spotifyId }), name: item.name, artist: item.artist || 'Unknown artist', duration_ms: item.duration_ms, ...artwork(item.thumbnail || cover, item.thumbnail ? 'spotify-track' : 'playlist'), source: 'spotify-import', matchPending: true })) : rows.map(item => track(item, cover)).filter(Boolean);
  if (!tracks.length) throw fail(422, 'No music tracks were exposed by this public Spotify page. Nothing was imported.');
  const total = Number(entity.trackCount ?? entity.tracks?.total ?? entity.totalCount);
  const limited = reference.type !== 'track' && (rows.length >= 100 || (Number.isFinite(total) && total > rows.length));
  const warnings = [];
  if (limited) warnings.push(`Spotify's public embed may show only part of this collection; ${tracks.length} exposed tracks were imported.`);
  if (tracks.length < rows.length) warnings.push(`${rows.length - tracks.length} unavailable or non-music entries were skipped.`);
  const id = reference.type === 'playlist' ? `spotify:${reference.id}` : `spotify:${reference.type}:${reference.id}`;
  return { playlist: { id, spotifyId: reference.id, spotifyType: reference.type, name: String(entity.title || entity.name || 'Spotify import').slice(0, 500), cover, tracks, importProvider: 'spotify-public', sourceUrl: `https://open.spotify.com/${reference.type}/${reference.id}` }, warning: warnings.join(' ') };
}

export async function fetchSpotifyPublic(value, { fetcher = fetch, signal, idForRow } = {}) {
  const reference = spotifyReference(value);
  let response;
  try {
    response = await fetcher(`https://open.spotify.com/embed/${reference.type}/${reference.id}`, {
      headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36' }, redirect: 'error',
      signal: signal || AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (signal?.aborted && signal.reason?.name !== 'TimeoutError') throw error;
    throw fail(502, 'The public Spotify page could not be reached. Try again shortly.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw fail(response.status === 404 ? 422 : response.status === 429 ? 429 : 502, response.status === 429 ? 'Spotify is busy. Wait a moment, then try importing again.' : 'Spotify could not share this page. Check that the link is public and try again.');
  }
  if (Number(response.headers.get('content-length')) > MAX_PAGE_BYTES) { await response.body?.cancel().catch(() => {}); throw fail(413, 'Spotify public page exceeds the import size limit.'); }
  let html;
  try { html = await readProviderText(response, MAX_PAGE_BYTES); }
  catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error.status === 413) throw fail(413, 'Spotify public page exceeds the import size limit.');
    throw fail(502, 'Spotify stopped sending this public page. Please try again.');
  }
  const result = parseSpotifyEmbed(html, reference, idForRow);
  await enrichArtwork(result.playlist, fetcher, signal);
  return result;
}
