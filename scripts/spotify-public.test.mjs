import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fetchSpotifyPublic, parseSpotifyEmbed, spotifyReference } from '../server/spotifyPublic.mjs';
import { spotifyAvailability } from '../server/spotify.mjs';
import { createServer } from '../server/index.mjs';

const id = '1234567890123456789012', songId = '1234567890123456789013';
const song = { uri: `spotify:track:${songId}`, title: 'Public song', subtitle: 'Artist', duration: 187123 };
const entity = (type = 'playlist') => ({ type, id, title: 'Public collection', coverArt: { sources: [{ url: 'https://i.scdn.co/cover.jpg' }] }, ...(type === 'track' ? { ...song, id, uri: `spotify:track:${id}`, artists: [{ name: 'Artist' }] } : { trackList: [song] }) });
const html = e => `<script type="application/json" id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { state: { data: { entity: e } } } } })}</script>`;

test('public Spotify references accept canonical playlist/album/track links and reject SSRF inputs', () => {
  for (const type of ['playlist', 'album', 'track']) {
    assert.deepEqual(spotifyReference(`https://open.spotify.com/${type}/${id}?si=shared`), { type, id });
    assert.deepEqual(spotifyReference(`spotify:${type}:${id}`), { type, id });
    assert.deepEqual(spotifyReference(`https://open.spotify.com/intl-en/${type}/${id}`), { type, id });
  }
  for (const value of [`http://open.spotify.com/playlist/${id}`, `https://open.spotify.com:8443/playlist/${id}`, `https://user:secret@open.spotify.com/playlist/${id}`, `https://open.spotify.com.evil.test/playlist/${id}`, 'https://127.0.0.1/playlist/' + id, 'https://open.spotify.com/playlist/not-an-id']) assert.throws(() => spotifyReference(value), { status: 400 });
});

test('embed metadata maps each content type into lazily matched Musify tracks without preview streams', () => {
  for (const type of ['playlist', 'album', 'track']) {
    const result = parseSpotifyEmbed(html(entity(type)), { type, id });
    assert.equal(result.playlist.tracks.length, 1);
    const track = result.playlist.tracks[0];
    assert.equal(track.name, 'Public song'); assert.equal(track.artist, 'Artist'); assert.equal(track.duration_ms, 187123);
    assert.equal(track.album_art, 'https://i.scdn.co/cover.jpg'); assert.equal(track.source, 'spotify-import'); assert.equal(track.matchPending, true);
    assert(!track.url && !track.streamUrl); assert.equal(result.playlist.importProvider, 'spotify-public');
  }
});

test('embed parser reports unavailable, changed, mismatched and limited pages without silently claiming completeness', () => {
  assert.throws(() => parseSpotifyEmbed('<html>Changed page</html>', { type: 'playlist', id }), { status: 502 });
  assert.throws(() => parseSpotifyEmbed(html(null), { type: 'playlist', id }), { status: 422 });
  assert.throws(() => parseSpotifyEmbed(html(entity('album')), { type: 'playlist', id }), { status: 502 });
  const e = entity(); e.trackList.push(null, { uri: 'spotify:episode:' + songId, title: 'Podcast' }); e.trackCount = 500;
  const result = parseSpotifyEmbed(html(e), { type: 'playlist', id });
  assert.match(result.warning, /only part/); assert.match(result.warning, /2 unavailable/); assert.equal(result.playlist.tracks.length, 1);
  const incomplete = parseSpotifyEmbed(html({ ...entity(), trackList: Array(100).fill(song) }), { type: 'playlist', id });
  assert.match(incomplete.warning, /only part/);
});

test('keyless fetch sends no credentials, forbids redirects and bounds HTTP/body failures', async () => {
  await fetchSpotifyPublic(`https://open.spotify.com/playlist/${id}?si=ignored`, { fetcher: async (url, options) => {
    assert.equal(url, `https://open.spotify.com/embed/playlist/${id}`); assert.equal(options.redirect, 'error');
    assert.match(options.headers['User-Agent'], /Mozilla\/5\.0/);
    assert(!options.headers.Authorization && !options.headers.Cookie);
    return new Response(html(entity()));
  } });
  await assert.rejects(fetchSpotifyPublic(`spotify:playlist:${id}`, { fetcher: async () => new Response('', { status: 404 }) }), { status: 422 });
  await assert.rejects(fetchSpotifyPublic(`spotify:playlist:${id}`, { fetcher: async () => new Response('x', { headers: { 'Content-Length': '9999999' } }) }), { status: 413 });
  await assert.rejects(fetchSpotifyPublic(`spotify:playlist:${id}`, { fetcher: async () => new Response('x'.repeat(5 * 1024 * 1024 + 1)) }), { status: 413 });
});

test('fallback reads balanced entity JSON and escaped JSON without executing page code', () => {
  const e = entity(); e.trackList[0] = { ...song, title: 'Quoted "title" with } braces' };
  globalThis.spotifyParserExecuted = false;
  for (const body of [`window.anything={"entity":${JSON.stringify(e)}};globalThis.spotifyParserExecuted=true;`, `window.anything=JSON.parse(${JSON.stringify(JSON.stringify({ data: { entity: e } }))});`]) {
    const result = parseSpotifyEmbed(`<script>${body}</script>`, { type: 'playlist', id });
    assert.equal(result.playlist.tracks[0].name, 'Quoted "title" with } braces');
  }
  assert.equal(globalThis.spotifyParserExecuted, false); delete globalThis.spotifyParserExecuted;
});

test('HTML fallback imports visible titles/artists/durations with stable Musify IDs and cover art', () => {
  const page = `<title>Public collection | Spotify</title><meta content="https://i.scdn.co/cover.jpg" property="og:image"><li data-testid="tracklist-row-0"><h3>Song &amp; More</h3><h4>Artist A &amp; Artist B</h4><div data-testid="duration-cell">03:12</div></li>`;
  const first = parseSpotifyEmbed(page, { type: 'playlist', id });
  const again = parseSpotifyEmbed(page, { type: 'playlist', id });
  assert.equal(first.playlist.name, 'Public collection'); assert.equal(first.playlist.cover, 'https://i.scdn.co/cover.jpg');
  const t = first.playlist.tracks[0];
  assert.equal(t.name, 'Song & More'); assert.equal(t.artist, 'Artist A & Artist B'); assert.equal(t.duration_ms, 192000);
  assert.equal(t.id, again.playlist.tracks[0].id); assert(!t.spotifyId); assert.equal(t.matchPending, true);
});

test('private messages require explicit visibility evidence, while transport errors remain retryable', async () => {
  assert.throws(() => parseSpotifyEmbed('<script id="__NEXT_DATA__">{"props":{"pageProps":{"isPrivate":true}}}</script>', { type: 'playlist', id }), /private/);
  await assert.rejects(fetchSpotifyPublic(`spotify:playlist:${id}`, { fetcher: async () => new Response('', { status: 429 }) }), /Wait a moment/);
  await assert.rejects(fetchSpotifyPublic(`spotify:playlist:${id}`, { fetcher: async () => { throw Error('Network unavailable'); } }), /Try again shortly/);
});

test('Spotify login availability is public configuration only and can be disabled independently of imports', () => {
  assert.equal(spotifyAvailability({}).available, false);
  assert.equal(spotifyAvailability({ SPOTIFY_CLIENT_ID: 'configured' }).available, true);
  assert.equal(spotifyAvailability({ SPOTIFY_CLIENT_ID: 'configured', SPOTIFY_OAUTH_ENABLED: 'false' }).available, false);
  assert.equal(spotifyAvailability({ SPOTIFY_CLIENT_ID: 'configured', SPOTIFY_CALLBACK_URL: 'http://attacker.test/' }).available, false);
});

test('Atlas public import needs no Spotify grant and persists only to the authenticated owner', { skip: !process.env.MUSIFY_TEST_MONGODB_URI }, async t => {
  const realFetch = globalThis.fetch;
  let embedRequests = 0;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'open.spotify.com' && url.pathname === '/oembed') return Response.json({ thumbnail_url: 'https://i.scdn.co/individual-song.jpg' });
    if (url.hostname === 'open.spotify.com') { embedRequests++; assert(!options.headers.Authorization); return new Response(html(entity(url.pathname.split('/')[2]))); }
    assert(!['api.spotify.com', 'accounts.spotify.com'].includes(url.hostname), 'Public import must not use Spotify API/OAuth');
    return realFetch(input, options);
  });
  const state = await createServer({ MONGODB_URI: process.env.MUSIFY_TEST_MONGODB_URI, MONGODB_DATABASE: `musify_test_${randomBytes(10).toString('hex')}`, JWT_SECRET: randomBytes(48).toString('hex'), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') });
  t.after(async () => { await state.closeSpotify(); await state.db.dropDatabase(); await state.close(); });
  const listener = state.app.listen(0, '127.0.0.1'); await new Promise(r => listener.once('listening', r));
  t.after(() => { listener.closeAllConnections(); listener.close(); });
  const call = async (path, body, token) => {
    const res = await fetch(`http://127.0.0.1:${listener.address().port}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) });
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await call('/api/auth/providers')).data.spotify.available, false);
  const a = (await call('/auth/register', { email: 'a@example.test', name: 'A', password: 'strong test password 123' })).data;
  const b = (await call('/auth/register', { email: 'b@example.test', name: 'B', password: 'strong test password 123' })).data;
  const url = `https://open.spotify.com/playlist/${id}`;
  assert.equal((await call('/api/spotify/import', { url })).status, 401);
  assert.equal((await call('/spotify/import', { url, ownerId: b.profile._id }, a.accessToken)).status, 400);
  const imported = await Promise.all([call('/api/spotify/import', { url }, a.accessToken), call('/spotify/import', { url }, a.accessToken)]);
  assert(imported.every(r => r.status === 200)); assert.equal(embedRequests, 1);
  assert.equal(imported[0].data.library.value.playlists[0].ownerId, a.profile._id);
  assert.equal(imported[0].data.playlist.ownerId, a.profile._id);
  assert.equal(imported[0].data.playlist.id, imported[0].data.playlists[0].id);
  assert.equal(imported[0].data.library.value.playlists[0].tracks[0].source, 'spotify-import');
  assert.deepEqual((await call('/library', null, b.accessToken)).data.value, {});
  assert.equal(await state.db.collection('api_providers').countDocuments(), 0);
  const own = await state.db.collection('api_libraries').findOne({ email: 'a@example.test' });
  assert.equal(String(own.ownerId), a.profile._id);
  assert.equal(own.value.playlists[0].tracks[0].thumbnail, 'https://i.scdn.co/individual-song.jpg');
  assert.equal(own.value.playlists[0].tracks[0].coverUrl, own.value.playlists[0].tracks[0].album_art);
  await call('/spotify/import', { url }, b.accessToken);
  assert.equal((await call('/library', null, b.accessToken)).data.value.playlists[0].ownerId, b.profile._id);
  assert.equal((await call('/library', null, a.accessToken)).data.value.playlists.length, 1);
  for (const type of ['album', 'track']) {
    const importedType = await call('/spotify/import', { url: `https://open.spotify.com/${type}/${id}` }, a.accessToken);
    assert.equal(importedType.status, 200); assert.equal(importedType.data.playlist.spotifyType, type); assert.equal(importedType.data.playlist.ownerId, a.profile._id);
  }
  assert.equal((await call('/library', null, a.accessToken)).data.value.playlists.length, 3);
  assert.equal((await call('/library', null, b.accessToken)).data.value.playlists.length, 1);
});
