import { createLyricsResolver } from '../../shared/lyricsResolver.mjs';
import { fetchSpotifyPublic } from '../../shared/spotifyPublic.mjs';
import Sanscript from '@indic-transliteration/sanscript';
import { catalogWords, normalizeQuery, rankCatalog, uniqueRecordings } from './catalogRanking.mjs';
import { matchAndroidRecording } from './androidTrackCapabilities.mjs';
import { audiusPage, audiusArtistTracks, searchAudius } from './audiusCatalog.mjs';

import { normalizeAndroidPlayback, youtubeReference } from './androidPlaybackSource.mjs';

export function createAndroidBackend(native, { searchYouTube } = {}) {
  let localState = 'Not started', searchStatus = 'Not queried', lastSearchError = '';

  const read = async (bucket, key) => {
    if (localState !== 'Ready') return null;
    try {
      const { value } = await native.localRead({ bucket, key });
      return value ? JSON.parse(value) : null;
    } catch { return null; }
  };
  const write = async (bucket, key, value) => {
    if (localState === 'Ready') await native.localWrite({ bucket, key, value: value == null ? null : JSON.stringify(value) });
  };
  const fetchPublic = async (url, { signal } = {}) => {
    signal?.throwIfAborted();
    const id = crypto.randomUUID();
    const abort = () => void native.cancelPublicMetadata?.({ id }).catch(() => {});
    signal?.addEventListener('abort', abort, { once: true });
    let status, body;
    try { ({ status, body } = await native.publicMetadata({ id, url: String(url) })); }
    finally { signal?.removeEventListener('abort', abort); }
    signal?.throwIfAborted();
    if (status < 200 || status > 599) throw Error('Invalid provider response.');
    return new Response(status === 204 || status === 304 ? null : body, { status });
  };
  const lyricsResolver = createLyricsResolver({ fetcher: fetchPublic });

  const emptyPage = { tracks: [], next: null, providers: {} };
  const romanized = query => /\p{Script=Devanagari}/u.test(query)
    ? Sanscript.t(query, 'devanagari', 'iast').replace(/([b-df-hj-np-tv-zṭḍṇśṣ])a\b/gi, '$1')
    : query;
  const timed = (signal, milliseconds) => signal
    ? AbortSignal.any([signal, AbortSignal.timeout(milliseconds)]) : AbortSignal.timeout(milliseconds);

  async function searchPage(query, { signal, cursor, fresh = false } = {}) {
    const reference = String(query || '').trim();
    const term = normalizeQuery(reference);
    if (!term) return emptyPage;
    signal?.throwIfAborted();
    const id = youtubeReference(reference);
    if (id) return { ...emptyPage, tracks: [{
      id, videoId: id, source: 'youtube', name: 'Shared YouTube video', artist: 'YouTube',
      thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
    }] };
    if (/^https?:\/\//i.test(reference)) return emptyPage;
    const alternate = romanized(term);
    const audioTerm = cursor?.audioTerm ?? term;
    const audioOffset = cursor ? cursor.audio : 0;
    const youtubeToken = cursor ? cursor.youtube : undefined;
    const key = 'v3:' + JSON.stringify([term.toLowerCase(), cursor || null]);
    const cached = await read('search', key);
    signal?.throwIfAborted();
    if (!fresh && cached?.page && Date.now() - cached.savedAt < (cached.page.providers.youtube === 'ready' ? 600000 : 60000)) return cached.page;
    const audioSearch = async () => {
      const budget = timed(signal, 5500);
      const tracks = await audiusPage(fetchPublic, audioTerm, audioOffset, budget);
      if (cursor || rankCatalog(tracks.tracks, term).length >= 12) return { ...tracks, term: audioTerm };
      if (alternate !== term && !tracks.tracks.length) {
        try {
          const alias = catalogWords(alternate).join(' ');
          const fallback = await audiusPage(fetchPublic, alias, 0, budget);
          if (fallback.tracks.length) return { ...fallback, term: alias };
        } catch { signal?.throwIfAborted(); }
      }
      try { tracks.tracks.push(...await audiusArtistTracks(fetchPublic, term, budget)); }
      catch { signal?.throwIfAborted(); }
      return { ...tracks, term: audioTerm };
    };

    const [audio, video] = await Promise.allSettled([
      audioOffset === null ? null : audioSearch(),
      !searchYouTube || youtubeToken === null ? null : searchYouTube(term, { signal: timed(signal, 6500), page: youtubeToken }),
    ]);
    signal?.throwIfAborted();
    const a = audio.status === 'fulfilled' ? audio.value : null;
    const y = video.status === 'fulfilled' ? video.value : null;
    const providers = {
      audius: audioOffset === null ? 'complete' : a ? 'ready' : 'unavailable',
      youtube: youtubeToken === null ? 'complete' : y?.status || (searchYouTube ? 'unavailable' : 'unconfigured'),
    };
    const tracks = uniqueRecordings([
      ...rankCatalog([...(a?.tracks || []), ...(Array.isArray(y?.tracks) ? y.tracks.map(normalizeAndroidPlayback).filter(track => track?.source === 'youtube') : [])], term),
      ...(alternate === term ? [] : rankCatalog(a?.tracks || [], alternate)),
    ]);
    const audioNext = a?.next ?? null, youtubeNext = y?.nextPage ?? null;
    const next = audioNext !== null || youtubeNext !== null
      ? { audio: audioNext, audioTerm: a?.term || audioTerm, youtube: youtubeNext } : null;
    const page = { tracks, next, providers };
    searchStatus = [providers.audius === 'ready' && 'Audius responded',
      providers.youtube === 'ready' && 'YouTube Data API responded'].filter(Boolean).join(' · ') || 'Catalog unavailable';
    lastSearchError = providers.audius === 'unavailable' || providers.youtube === 'unavailable' ? 'SEARCH_UPSTREAM' : '';
    if (tracks.length || providers.audius === 'ready') {
      await write('search', key, { page, savedAt: Date.now() }).catch(() => {});
    }
    signal?.throwIfAborted();
    return !fresh && !tracks.length && providers.audius === 'unavailable' && cached?.page?.tracks.length ? cached.page : page;
  }

  async function search(query, options) {
    const page = await searchPage(query, options);
    if (!page.tracks.length && page.providers.audius === 'unavailable' && page.providers.youtube !== 'ready') {
      throw Object.assign(new Error('Music search is temporarily unavailable.'), { code: 'SEARCH_UPSTREAM' });
    }
    return page.tracks;
  }

  return {
    async initialize(owner) {
      localState = 'Starting';
      try {
        if (!(await native.initialize({ owner })).ready) throw Error('Local storage is unavailable.');
        localState = 'Ready';
      } catch (error) { localState = 'Initialization failed'; throw error; }
    },
    get ready() { return localState === 'Ready'; },
    get state() { return localState; },
    get searchStatus() { return searchStatus; },
    get lastSearchError() { return lastSearchError; },
    async checkCatalog(signal) {
      try {
        await searchAudius(fetchPublic, 'Disclosure', signal);
        return 'Audius responded';
      } catch (error) {
        lastSearchError = /^SEARCH_[A-Z_]+$/.test(error.code || '') ? error.code : 'SEARCH_UPSTREAM';
        return error.status ? 'Audius HTTP ' + error.status : 'Audius unavailable';
      }
    },
    readLibrary: () => read('library', 'state'),
    writeLibrary: value => write('library', 'state', value),
    search,
    searchPage,
    match: (tracks, input) => tracks.filter(track => matchAndroidRecording(track, input)),
    importSpotify: url => fetchSpotifyPublic(url, { fetcher: fetchPublic }),
    async lyrics(input, signal) {
      const query = JSON.stringify([input.title.slice(0, 300), input.artist.slice(0, 200), Math.round(input.duration)]);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(query));
      const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const cached = await read('lyrics', key);
      signal?.throwIfAborted();
      if (cached) return cached;
      const result = await lyricsResolver(input);
      signal?.throwIfAborted();
      if (result.syncedLyrics || result.plainLyrics || result.instrumental) await write('lyrics', key, result).catch(() => {});
      return result;
    },
  };
}
