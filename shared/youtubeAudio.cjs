const { Readable } = require('node:stream');

const UPSTREAM_CHUNK_SIZE = 1024 * 1024;
const MAX_BYTES = 1024 ** 3;

function isYouTubeMediaUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      (url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com'));
  } catch { return false; }
}

async function fetchYouTubeAudio(url, { signal, userAgent }) {
  const request = async (start, total) => {
    for (let redirects = 0; redirects <= 3; redirects++) {
      if (!isYouTubeMediaUrl(url)) throw new Error('Unexpected YouTube audio host');
      const end = Math.min(start + UPSTREAM_CHUNK_SIZE - 1, total > start ? total - 1 : Infinity);
      const response = await fetch(url, {
        signal, redirect: 'manual',
        headers: { 'Accept-Encoding': 'identity', Range: `bytes=${start}-${end}`, ...(userAgent && { 'User-Agent': userAgent }) },
      });
      if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
        await response.body?.cancel();
        url = new URL(response.headers.get('location'), url).href;
      } else { return response; }
    }
    throw new Error('Too many YouTube audio redirects');
  };
  const length = Number(new URL(url).searchParams.get('clen'));
  let response = await request(0, Number.isSafeInteger(length) && length <= MAX_BYTES ? length : 0);
  const range = /^bytes 0-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
  if (response.status !== 206 || !range) return response;
  const total = Number(range[2]);
  if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_BYTES) {
    await response.body?.cancel(); throw new Error('Invalid YouTube audio length');
  }
  // Present one continuous source to cache/download consumers. Some clients
  // reject full-file requests even though their small range probe succeeds.
  const headers = new Headers(response.headers);
  headers.delete('content-range'); headers.set('content-length', String(total));
  async function* chunks() {
    let position = 0;
    try {
      while (position < total) {
        const part = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
        const expected = part && Number(part[2]) - position + 1;
        if (response.status !== 206 || !response.body || !part || Number(part[1]) !== position || Number(part[3]) !== total || expected <= 0 || expected > UPSTREAM_CHUNK_SIZE || Number(part[2]) >= total) throw new Error(`Invalid YouTube audio range response (HTTP ${response.status})`);
        let received = 0;
        for await (const chunk of response.body) {
          received += chunk.length;
          if (received > expected) throw new Error('YouTube audio range exceeded its length');
          yield chunk;
        }
        if (received !== expected) throw new Error('Incomplete YouTube audio range');
        position += received;
        if (position < total) response = await request(position, total);
      }
    } finally { await response.body?.cancel().catch(() => {}); }
  }
  return new Response(Readable.toWeb(Readable.from(chunks())), { status: 200, headers });
}

module.exports.fetchYouTubeAudio = fetchYouTubeAudio;
module.exports.isYouTubeMediaUrl = isYouTubeMediaUrl;
