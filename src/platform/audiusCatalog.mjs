import { catalogWords } from './catalogRanking.mjs';

const apiRoot = 'https://api.audius.co/v1';

export function audiusStreamUrl(id) {
  return /^[A-Za-z0-9]{3,32}$/.test(id || '') ? apiRoot + '/tracks/' + id + '/stream?app_name=Musify' : '';
}

async function fetchAudius(fetchPublic, path, params, signal) {
  const url = apiRoot + path + '?' + new URLSearchParams({ ...params, app_name: 'Musify' });
  const response = await fetchPublic(url, { signal });
  if (!response.ok) throw Object.assign(new Error('Audius search returned HTTP ' + response.status + '.'), { code: 'SEARCH_UPSTREAM', status: response.status });
  const { data } = await response.json();
  if (!Array.isArray(data)) throw Object.assign(new Error('Audius sent an invalid search response.'), { code: 'SEARCH_UPSTREAM' });
  return data;
}

function streamableTracks(data) {
  return data.flatMap(track => {
    const url = audiusStreamUrl(track?.id);
    if (!url || track.is_streamable !== true || track.is_unlisted || track.is_delete || track.is_available === false ||
        Object.keys(track.stream_conditions || {}).length || typeof track.title !== 'string' || !track.title.trim() ||
        typeof track.user?.name !== 'string' || !track.user.name.trim()) return [];
    const art = track.artwork?.['480x480'] || track.artwork?.['150x150'];
    const thumbnail = typeof art === 'string' && art.startsWith('https://') ? art : '';
    return [{
      id: 'audius:' + track.id, audiusId: track.id, source: 'audius', name: track.title.slice(0, 500),
      artist: track.user.name.slice(0, 500), providerDownloadable: track.is_downloadable === true, duration_ms: Math.min(86400000, Math.max(0, Number(track.duration) || 0) * 1000),
      thumbnail, album_art: thumbnail, audio_stream: url,
      genre: typeof track.genre === 'string' ? track.genre.slice(0, 100) : '',
      providerUrl: typeof track.permalink === 'string' && /^\/[A-Za-z0-9_/-]+$/.test(track.permalink) ? 'https://audius.co' + track.permalink : '',
    }];
  });
}

export async function audiusPage(fetchPublic, term, offset = 0, signal) {
  const data = await fetchAudius(fetchPublic, '/tracks/search', { query: term, limit: 24, offset }, signal);
  return { tracks: streamableTracks(data), next: data.length >= 24 && offset < 96 ? offset + 24 : null };
}

export async function searchAudius(fetchPublic, term, signal) {
  return (await audiusPage(fetchPublic, term, 0, signal)).tracks;
}

export async function audiusArtistTracks(fetchPublic, term, signal) {
  const query = catalogWords(term).join(' ');
  const users = await fetchAudius(fetchPublic, '/users/search', { query: term, limit: 4 }, signal);
  const matches = users.filter(user => audiusStreamUrl(user.id) && user.is_available !== false &&
    [user.name, user.handle].some(name => catalogWords(name).join(' ') === query));
  const artist = matches.find(user => user.is_verified === true) || (matches.length === 1 ? matches[0] : undefined);
  if (!artist) return [];
  const tracks = await fetchAudius(fetchPublic, '/users/' + artist.id + '/tracks', { limit: 12 }, signal);
  return streamableTracks(tracks);
}
