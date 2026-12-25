import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';

const videoID = /^[\w-]{11}$/;
const pageToken = /^[\w=-]{1,150}$/;
const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', dateStyle: 'short' });
const period = 10 * 60_000;
const params = z.object({
  q: z.string().trim().min(2).max(200),
  page: z.string().regex(pageToken).optional(),
  region: z.string().regex(/^[A-Z]{2}$/).optional(),
}).strict();
const empty = status => ({ tracks: [], nextPage: null, status });

const durationMs = duration => {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(duration || '');
  return match ? (Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0)) * 1000 : 0;
};

export function createYouTubeCatalog(key, { fetcher = fetch, now = Date.now, searchBudget = 90 } = {}) {
  const cache = new Map(), pending = new Map();
  let date, requests = 0, cooldownUntil = 0;
  const get = async (path, query) => {
    const response = await fetcher('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams(query), {
      headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(3000), redirect: 'error',
    });
    if (!response.ok) {
      if ([401, 403, 429].includes(response.status)) cooldownUntil = now() + 60_000;
      throw new Error('YouTube catalog upstream unavailable');
    }
    return response.json();
  };
  async function load(input) {
    const today = clock.format(now());
    if (date !== today) { date = today; requests = 0; }
    if (requests >= searchBudget) return empty('quota');
    if (cooldownUntil > now()) return empty('unavailable');
    requests++;
    const result = await get('search', {
      part: 'snippet', type: 'video', videoCategoryId: '10', videoEmbeddable: 'true',
      videoSyndicated: 'true', maxResults: '24', order: 'relevance', q: input.q,
      ...(input.region && { regionCode: input.region }), ...(input.page && { pageToken: input.page }),
    });
    if (!Array.isArray(result.items)) throw Error('Invalid YouTube search response');
    const ids = [...new Set(result.items.map(item => item.id?.videoId).filter(id => typeof id === 'string' && videoID.test(id)))];
    const videos = ids.length ? (await get('videos', { part: 'snippet,status,contentDetails', id: ids.join(',') })).items : [];
    if (!Array.isArray(videos)) throw Error('Invalid YouTube video response');
    const byId = new Map(videos.map(video => [video.id, video]));
    const tracks = ids.flatMap(id => {
      const video = byId.get(id), snippet = video?.snippet, region = video?.contentDetails?.regionRestriction;
      const duration = durationMs(video?.contentDetails?.duration);
      if (!duration || video.status?.embeddable !== true || video.status.privacyStatus !== 'public' ||
          snippet?.liveBroadcastContent !== 'none' || typeof snippet.title !== 'string' || typeof snippet.channelTitle !== 'string' ||
          video.contentDetails.contentRating?.ytRating === 'ytAgeRestricted' ||
          (input.region && (region?.blocked?.includes(input.region) || region?.allowed && !region.allowed.includes(input.region)))) return [];
      return [{ id, videoId: id, source: 'youtube', name: snippet.title,
        artist: snippet.channelTitle, duration_ms: duration, thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' }];
    });
    return { tracks, nextPage: typeof result.nextPageToken === 'string' && pageToken.test(result.nextPageToken) ? result.nextPageToken : null, status: 'ready' };
  }
  return async function search(input) {
    if (!key) return empty('unconfigured');
    const query = input.q.normalize('NFKC').replace(/\s+/gu, ' ');
    const cacheKey = JSON.stringify([query.toLowerCase(), input.region, input.page]);
    const cached = cache.get(cacheKey);
    if (cached?.until > now()) return cached.result;
    if (pending.has(cacheKey)) return pending.get(cacheKey);
    if (pending.size >= 4) return empty('unavailable');
    const task = load({ ...input, q: query }).then(result => {
      if (result.status === 'ready') {
        cache.delete(cacheKey);
        if (cache.size >= 250) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, { result, until: now() + period });
      }
      return result;
    }).catch(() => empty('unavailable')).finally(() => pending.delete(cacheKey));
    pending.set(cacheKey, task);
    return task;
  };
}

export function installYouTubeCatalog(app, key) {
  const search = createYouTubeCatalog(key);
  app.get('/catalog/youtube', rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false }), async (req, res) => {
    const input = params.safeParse(req.query);
    if (!input.success) return res.status(400).json({ error: 'Invalid music search query.' });
    res.set('Cache-Control', 'no-store').json(await search(input.data));
  });
}
