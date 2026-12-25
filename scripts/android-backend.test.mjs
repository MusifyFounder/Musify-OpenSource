import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubePlaybackError } from '../src/services/hybridPlayer.mjs';
import { androidEndpoint } from '../src/platform/androidEndpoints.mjs';
import { androidTrackCapabilities } from '../src/platform/androidTrackCapabilities.mjs';
import { normalizeAndroidPlayback, savedPlaybackTracks, youtubeReference } from '../src/platform/androidPlaybackSource.mjs';
import { createAndroidBackend } from '../src/platform/androidBackend.mjs';

test('Android cloud configuration only accepts explicit HTTPS service URLs', () => {
  for (const value of ['', 'http://example.com', 'https://127.0.0.1:8787', 'https://10.0.2.2', 'https://[::1]', 'https://backend.local', 'https://user:pass@example.com', 'https://example.com/?secret=value']) {
    assert.equal(androidEndpoint(value), '');
  }
  assert.equal(androidEndpoint('https://api.example.com/musify/'), 'https://api.example.com/musify');
});

test('Android merges both providers, paginates without losing tracks, and caches per account', async () => {
  let owner, requests = 0;
  const rows = new Map();
  const native = {
    async initialize(input) { owner = input.owner; return { ready: true }; },
    async localRead({ bucket, key }) { return { value: rows.get(owner + bucket + key) }; },
    async localWrite({ bucket, key, value }) { rows.set(owner + bucket + key, value); },
    async publicMetadata({ url }) {
      requests++;
      const offset = Number(new URL(url).searchParams.get('offset'));
      const data = Array.from({ length: offset ? 1 : 24 }, (_, index) => ({
        id: 'Audio' + (index + offset), title: 'Test Song',
        user: { name: 'Test Artist' }, duration: 200, is_streamable: true,
      }));
      return { status: 200, body: JSON.stringify({ data }) };
    },
  };
  const backend = createAndroidBackend(native, { async searchYouTube(_term, { page }) {
    return { status: 'ready', nextPage: page ? null : 'NextPage', tracks: [
      { id: page ? 'bcdefghijkl' : 'abcdefghijk', source: 'youtube', name: 'Test Song', artist: 'Example', duration_ms: 200000 }
    ] };
  } });
  await backend.initialize('first');
  const result = await backend.searchPage('Test Song');
  assert.equal(result.tracks.length, 25);
  assert.deepEqual(await backend.searchPage('test song'), result);
  assert.equal(requests, 1);
  const more = await backend.searchPage('Test Song', { cursor: result.next });
  assert.deepEqual(more.tracks.map(track => track.id), ['audius:Audio24', 'bcdefghijkl']);
  assert.equal(more.next, null);
  await backend.initialize('second');
  await backend.search('Test Song');
  assert.equal(requests, 3);
});

test('shared YouTube links work without cloud services and reject spoofed hosts', async () => {
  let requested;
  const backend = createAndroidBackend({ async publicMetadata({ url }) {
    requested = new URL(url);
    return { status: 200, body: '{"data":[]}' };
  } });
  const [track] = await backend.search('https://youtu.be/abcdefghijk?si=fixture');
  assert.equal(track.videoId, 'abcdefghijk');
  assert.equal(requested, undefined);
  assert.deepEqual(await backend.search('https://youtu.be.example.com/abcdefghijk'), []);
  assert.equal(requested, undefined);
});

test('guest catalog returns public provider recordings and rejects gated or invalid media', async () => {
  const available = { id: 'Track123', title: 'Real Song', user: { name: 'Artist' }, duration: 200, is_streamable: true };
  const native = {
    async publicMetadata({ url, id }) {
      assert.match(id, /^[\w-]{36}$/);
      assert.equal(new URL(url).searchParams.get('query'), 'Real Song');
      if (new URL(url).pathname.endsWith('/users/search')) return { status: 200, body: '{"data":[]}' };
      return { status: 200, body: JSON.stringify({ data: [
        available, { ...available, id: 'Restricted', stream_conditions: { price: 1 } },
        { ...available, id: 'Hidden', is_unlisted: true },
        { ...available, id: 'https://example.com' },
      ] }) };
    },
  };
  const tracks = await createAndroidBackend(native).search('Real Song');
  assert.deepEqual(tracks.map(track => track.audio_stream), ['https://api.audius.co/v1/tracks/Track123/stream?app_name=Musify']);
  assert.equal(tracks[0].source, 'audius');
  assert.equal(tracks[0].duration_ms, 200000);
});

test('Hindi search uses native script and also finds Romanized recordings through Audius', async () => {
  const terms = [];
  const backend = createAndroidBackend({ async publicMetadata({ url }) {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, 'https://api.audius.co');
    const term = endpoint.searchParams.get('query'); terms.push(term);
    const data = term === 'tum hi ho' ? [{ id: 'Hindi1', title: 'Tum Hi Ho', user: { name: 'Artist' },
      is_streamable: true, duration: 180 }] : [];
    return { status: 200, body: JSON.stringify({ data }) };
  } }, { async searchYouTube() { throw Error('Provider unavailable'); } });
  const page = await backend.searchPage('तुम ही हो');
  assert.deepEqual(terms, ['तुम ही हो', 'tum hi ho']);
  assert.deepEqual(page.tracks.map(track => track.id), ['audius:Hindi1']);
  assert.equal(page.providers.youtube, 'unavailable');
});

test('catalog capability and Android automatic matching preserve recording versions', () => {
  const backend = createAndroidBackend({});
  const target = { title: 'Montagem Alquimia (Super Slowed)', artist: 'Example Artist', duration_ms: 130000 };
  const source = { id: 'audius:Exact125', audiusId: 'Exact125', source: 'audius', name: target.title, artist: target.artist, duration_ms: 131000 };
  const catalog = { id: 'apple:123', source: 'apple', name: target.title, artist: target.artist, duration_ms: 130000 };
  assert.deepEqual(androidTrackCapabilities(catalog), { playback: 'catalog' });
  assert.deepEqual(backend.match([
    catalog,
    { ...source, name: 'Montagem Alquimia (Slowed)' },
    { ...source, name: 'Montagem Alquimia (Sped Up)' },
    { ...source, name: 'Montagem Alquimia (Super Slowed Remix)' },
    { ...source, artist: 'Different Artist' },
    { ...source, duration_ms: 145000 },
    { ...source, duration_ms: 0 },
    source,
  ], target), [source]);
});

test('cancelling a search aborts the native metadata request', async () => {
  let pending, finish, aborted;
  const native = {
    publicMetadata({ id }) { pending = id; return new Promise(resolve => { finish = resolve; }); },
    async cancelPublicMetadata({ id }) { aborted = id; finish({ status: 200, body: '{"data":[]}' }); },
  };
  const controller = new AbortController();
  const result = createAndroidBackend(native).search('An artist', { signal: controller.signal });
  await Promise.resolve();
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.ok(pending && aborted === pending);
});

test('desktop and legacy references normalize to portable IDs without inheriting previews or extractor URLs', () => {
  const video = 'i0xYbzeXLvM';
  const source = { provider: 'youtube', id: video };
  assert.equal(youtubeReference('https://www.youtube.com/shorts/' + video), video);
  assert.equal(youtubeReference('https://www.youtube.com.evil.test/watch?v=' + video), null);
  const linked = normalizeAndroidPlayback({ id: 'apple:7', name: 'MONTAGEM ALQUIMIA (SUPER SLOWED)',
    source: 'apple', playbackSource: source, preview_url: 'https://example.com/preview.mp3' });
  assert.equal(linked.id, 'apple:7');
  assert.equal(linked.videoId, video);
  assert.equal(linked.source, 'youtube');
  assert.equal(linked.preview_url, undefined);
  assert.equal(normalizeAndroidPlayback({ id: video, source: 'apple' }), null);
  assert.equal(normalizeAndroidPlayback({ videoId: video, playbackSource: { provider: 'youtube', id: 'w9diSR548YQ' } }), null);
  const desktop = normalizeAndroidPlayback({ id: 'legacy-like', uri: 'youtube:video:' + video,
    title: linked.name, artist: 'h6itam', duration: 125, audio_stream: 'https://example.test/cache' });
  assert.equal(desktop.duration_ms, 125000);
  assert.equal(desktop.audio_stream, undefined);
  assert.deepEqual(savedPlaybackTracks({ playlists: [{ tracks: [desktop, { source: 'apple', id: 'apple:8' }] }] }), [desktop]);
});

test('saved matching accepts channel and official-title formatting while rejecting different edits', () => {
  const backend = createAndroidBackend({});
  const target = { title: 'Montagem Alquimia (Super Slowed)', artist: 'h6itam', duration_ms: 125000 };
  const exact = { source: 'youtube', videoId: 'i0xYbzeXLvM',
    name: 'H6itam - Montagem Alquimia (Super Slowed) [Official Audio]', artist: 'h6itam - Topic', duration_ms: 126000 };
  const unrelated = { ...exact, name: 'H6itam - Montagem Alquimia (Super Slowed + Reverb)', videoId: 'w9diSR548YQ' };
  assert.deepEqual(backend.match([unrelated, exact], target), [exact]);
});

test('Android retains specific IFrame failure reasons', () => {
  for (const [code, cause] of [[5, /decoded/], [100, /private or has been removed/],
    [101, /disabled embedded playback/], [150, /disabled embedded playback/], [153, /identification/]]) {
    const error = youtubePlaybackError(code);
    assert.equal(error.code, 'YOUTUBE_' + code);
    assert.match(error.message, cause);
  }
});
