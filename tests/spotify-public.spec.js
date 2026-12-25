import { test, expect } from '@playwright/test';

const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
for (const available of [false, true]) {
  test(`Spotify login stays removed even when server availability is ${available}`, async ({ page }) => {
    await page.route('http://127.0.0.1:8787/**', route => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, headers, contentType: 'application/json', body: JSON.stringify({ spotify: { available }, publicSpotifyImport: true }) }));
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Login with Spotify' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Login with Google' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Login with Email' })).toBeEnabled();
  });
}

test('email account imports a public Spotify URL from Library without Spotify login', async ({ page }) => {
  const session = { accessToken: 'jwt', refreshToken: 'refresh', profile: { _id: 'owner', email: 'user@example.test', name: 'User', provider: 'email', subscriptionTier: 'free' } };
  await page.addInitScript(session => sessionStorage.setItem('session', JSON.stringify(session)), session);
  let posted;
  const playlist = { id: 'spotify:1234567890123456789012', name: 'Public keyless playlist', ownerId: 'owner', tracks: [{ id: 'spotify:1234567890123456789013', name: 'Public song', artist: 'Artist', duration_ms: 180000, source: 'spotify-import', matchPending: true }] };
  await page.route('http://127.0.0.1:8787/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let body = {};
    if (path === '/auth/refresh') body = session;
    if (path === '/auth/providers') body = { spotify: { available: false }, publicSpotifyImport: true };
    if (path === '/me') body = session.profile;
    if (path === '/library') body = { revision: 0, value: {} };
    if (path === '/music/search') body = [];
    if (path === '/spotify/status') body = { connected: false };
    if (path === '/spotify/import') { posted = request.postDataJSON(); body = { success: true, playlists: [playlist], likedSongs: [], library: { revision: 1, value: { playlists: [playlist], likedSongs: [], recentlyPlayed: [] } } }; }
    return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/');
  await page.locator('.app-sidebar').getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Import Spotify Playlist', exact: true }).click();
  await expect(page.getByText(/No Spotify login or Premium required/)).toBeVisible();
  await page.getByPlaceholder('Paste a Spotify playlist, album or track link...').fill('https://open.spotify.com/playlist/1234567890123456789012');
  await page.getByRole('button', { name: 'Start Import' }).click();
  await expect.poll(() => posted).toEqual({ url: 'https://open.spotify.com/playlist/1234567890123456789012' });
  await expect(page.getByText('Public keyless playlist', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Public song', { exact: true }).first()).toBeVisible();
});

for (const [status, message] of [[422, 'This Spotify collection is private. Make it public, then paste its link again.'], [502, 'Spotify is temporarily unavailable. Please try again.']]) {
  test(`Spotify import shows a spinner then an inline ${status} message`, async ({ page }) => {
    const session = { accessToken: 'jwt', refreshToken: 'refresh', profile: { _id: 'owner', email: 'owner@example.test', provider: 'email', name: 'Owner', subscriptionTier: 'free' } };
    await page.addInitScript(value => sessionStorage.setItem('session', JSON.stringify(value)), session);
    let release;
    await page.route('http://127.0.0.1:8787/**', async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      let body = {};
      if (path === '/auth/refresh') body = session;
      if (path === '/me') body = session.profile;
      if (path === '/library') body = { value: {}, revision: 0 };
      if (path === '/music/search') body = [];
      if (path === '/spotify/import') { await new Promise(resolve => { release = resolve; }); return route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify({ error: message }) }); }
      return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('/');
    await page.locator('.app-sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sign in with Spotify' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Account & Security', exact: true }).click();
    await page.getByRole('button', { name: 'Import Spotify Playlist' }).click();
    await page.getByLabel('Public Spotify URL').fill('https://open.spotify.com/playlist/1234567890123456789012');
    await page.getByRole('button', { name: 'Start Import' }).click();
    await expect(page.getByRole('button', { name: 'Importing...' })).toBeDisabled();
    await expect(page.locator('form[aria-busy="true"]')).toBeVisible();
    await expect.poll(() => !!release).toBe(true); release();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.getByLabel('Public Spotify URL')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Public Spotify URL').fill('https://open.spotify.com/album/1234567890123456789012');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
