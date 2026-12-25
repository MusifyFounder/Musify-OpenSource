import { expect, test } from '@playwright/test';
import { mockAPI } from './support/youtubeFixture.mjs';

// No network media or personal libraries in the documentation.
const records = [
  ['Daybreak', 'Arden Vale', '#ff9c5f', '#772046'],
  ['Long Way Home', 'Kite Line', '#7fd6e9', '#24346a'],
  ['Drift Study', 'Field Unit', '#f6df98', '#245345'],
  ['Afterimage', 'Mono Garden', '#ffbcc3', '#812654'],
].map(([name, artist, ink, paper], index) => {
  const circles = Array.from({ length: 23 }, (_, i) =>
    '<circle cx="' + (55 + i * 2) + '" cy="86" r="' + (8 + i * 4) + '"/>').join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">' +
    '<rect width="160" height="160" fill="' + paper + '"/>' +
    '<g stroke="' + ink + '" fill="none" stroke-width="1.8" transform="rotate(' +
    index * 65 + ' 80 80)">' + circles + '</g></svg>';
  return { name, artist, id: 'sample-' + index, duration_ms: 185000, source: 'offline',
    thumbnail: 'data:image/svg+xml,' + encodeURIComponent(svg) };
});

test('library and remixer render with a synthetic collection', async ({ page }) => {
  const profile = { _id: 'preview', name: 'Sam', email: 'sam@example.test', provider: 'email', subscriptionTier: 'pro' };
  const session = { profile, accessToken: 'fixture', refreshToken: 'fixture-refresh' };
  const library = { recentlyPlayed: records, likedSongs: records.slice(1),
    playlists: [{ id: 'one', name: 'Early mornings', tracks: records.slice(0, 3) },
      { id: 'two', name: 'In transit', tracks: records.slice(2) }] };
  await page.addInitScript(mockAPI);
  await page.addInitScript(value => sessionStorage.setItem('session', JSON.stringify(value)), session);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://localhost:5173') return route.continue();
    if (url.origin !== 'http://127.0.0.1:8787') return route.abort();
    const responses = { '/auth/refresh': session, '/me': profile, '/library': { revision: 1, value: library } };
    return route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type,authorization',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS' }, json: responses[url.pathname] || { tracks: [] } });
  });
  await page.setViewportSize({ width: 1366, height: 865 });
  await page.goto('/');
  await expect(page.getByText('Back in rotation')).toBeVisible();
  await expect(page.locator('.record-art-button img')).toHaveCount(records.length);
  await expect(page.getByText('Agent Reply', { exact: true })).toBeHidden({ timeout: 8000 });
  await page.screenshot({ path: 'test-results/home.png', animations: 'disabled' });
  await page.locator('.app-sidebar').getByRole('button', { name: 'Audio Remixer' }).click();
  await expect(page.getByRole('heading', { name: 'Audio Remixer' })).toBeVisible();
  await page.screenshot({ path: 'test-results/remixer.png', animations: 'disabled' });
});
