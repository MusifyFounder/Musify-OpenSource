import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSpotifyPublic } from '../server/spotifyPublic.mjs';
const collection = 'a'.repeat(22), id = index => String(index).padStart(22, '0');
const page = tracks => `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { type: 'playlist', id: collection, title: 'Collection', coverArt: { sources: [{ url: 'https://i.scdn.co/playlist' }] }, trackList: tracks } } } } } })}</script>`;
const row = index => ({ uri: `spotify:track:${id(index)}`, title: `Song ${index}`, subtitle: 'Artist', duration: 180000 });
test('each missing track cover uses its own keyless oEmbed, bounded concurrency, cache and safe fallbacks', async () => {
  const rows = Array.from({ length: 18 }, (_, i) => row(i));
  rows[0].album = { images: [{ url: 'https://i.scdn.co/embedded-track' }] };
  rows.push(row(1)); // Repeated playlist entries share one artwork lookup.
  let active = 0, peak = 0, calls = 0;
  const fetcher = async (url, options) => {
    if (url.includes('/embed/')) return new Response(page(rows));
    assert(!options.headers.Authorization && !options.headers.Cookie); assert.equal(options.redirect, 'error');
    const trackId = new URL(new URL(url).searchParams.get('url')).pathname.split('/').at(-1);
    calls++; active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 3)); active--;
    if (trackId === id(17)) return new Response('{}', { status: 404 });
    return Response.json({ thumbnail_url: `https://i.scdn.co/${trackId}` });
  };
  const result = await fetchSpotifyPublic(`spotify:playlist:${collection}`, { fetcher });
  assert.equal(result.playlist.cover, 'https://i.scdn.co/playlist');
  assert.equal(result.playlist.tracks[0].thumbnail, 'https://i.scdn.co/embedded-track');
  assert.equal(result.playlist.tracks[1].thumbnail, `https://i.scdn.co/${id(1)}`);
  assert.equal(result.playlist.tracks[1].coverUrl, result.playlist.tracks[1].album_art);
  assert.equal(result.playlist.tracks[17].artworkSource, 'playlist');
  assert.equal(calls, 17); assert(peak <= 8 && peak > 1);
  await fetchSpotifyPublic(`spotify:playlist:${collection}`, { fetcher }); assert.equal(calls, 18, 'Only failed artwork retries; successes use the public cache');
});
test('malformed or non-HTTPS artwork never prevents import and cancellation stays cancellable', async () => {
  for (const thumbnail_url of ['file:///private', 'https://user:password@example.test/image', undefined]) {
    const result = await fetchSpotifyPublic(`spotify:playlist:${collection}`, { fetcher: async url => url.includes('/embed/') ? new Response(page([row(1)])) : Response.json({ thumbnail_url }) });
    assert.equal(result.playlist.tracks[0].artworkSource, 'playlist');
  }
  const controller = new AbortController();
  await assert.rejects(fetchSpotifyPublic(`spotify:playlist:${collection}`, { signal: controller.signal, fetcher: async url => {
    if (url.includes('/embed/')) return new Response(page([row(1)]));
    controller.abort(); throw controller.signal.reason;
  } }), { name: 'AbortError' });
});
