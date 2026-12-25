import { test, expect } from '@playwright/test';
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS' };
for (const ownArtwork of [true, false]) {
  test(`Spotify matching ${ownArtwork ? 'keeps individual artwork' : 'replaces playlist fallback with YouTube artwork'} in this account`, async ({ page }) => {
    const session = { accessToken: 'jwt-art', refreshToken: 'refresh-art', profile: { _id: 'art-owner', email: 'art@example.test', provider: 'email', name: 'Art', subscriptionTier: 'free' } };
    const cover = ownArtwork ? 'https://i.scdn.co/individual.jpg' : 'https://i.scdn.co/playlist.jpg';
    const track = { id: 'spotify:track-one', spotifyId: 'track-one', name: 'Individual song', artist: 'Artist', album_art: cover, thumbnail: cover, coverUrl: cover, artworkSource: ownArtwork ? 'spotify-oembed' : 'playlist', duration_ms: 180000, source: 'spotify-import' };
    const playlist = { id: 'playlist', cover: 'https://i.scdn.co/playlist.jpg', name: 'Imported', tracks: [track] };
    await page.addInitScript(value => sessionStorage.setItem('session', JSON.stringify(value)), session);
    let saved;
    await page.route('http://127.0.0.1:8787/**', route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      let body = {};
      if (path === '/auth/refresh') body = session;
      if (path === '/me') body = session.profile;
      if (path === '/library') {
        if (request.method() === 'PUT') { saved = { auth: request.headers().authorization, ...request.postDataJSON() }; body = { revision: 2 }; }
        else body = { revision: 1, value: { playlists: [playlist], likedSongs: [track] } };
      }
      if (path === '/music/match') body = [{ id: 'abcdefghijk', videoId: 'abcdefghijk', name: 'Video title', artist: 'Channel', album_art: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg', duration_ms: 180000 }];
      return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('/');
    await page.waitForSelector('.app-sidebar');
    const matched = await page.evaluate(async track => {
      const { platformBridge } = await import('/src/platform/platformBridge.js');
      return platformBridge.matchTrack(track);
    }, track);
    const expected = ownArtwork ? cover : 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg';
    expect(matched.thumbnail).toBe(expected); expect(matched.coverUrl).toBe(expected); expect(matched.album_art).toBe(expected);
    expect(matched.name).toBe(track.name); expect(matched.artist).toBe(track.artist);
    await expect.poll(() => saved?.value.playlists[0].tracks[0].thumbnail).toBe(expected);
    expect(saved.auth).toBe('Bearer jwt-art'); expect(saved.value.likedSongs[0].thumbnail).toBe(expected);
    expect(saved.value.playlists[0].cover).toBe('https://i.scdn.co/playlist.jpg');
  });
}
