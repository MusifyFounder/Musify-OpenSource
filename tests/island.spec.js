import { test, expect } from '@playwright/test';

const art = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path fill="#706c82" d="M0 0h64v64H0z"/><path fill="#bbb7c8" d="m12 46 20-32 20 32z"/></svg>');
async function fixture(page, desktop) {
  const searches = [];
  await page.route('**/music/search**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET' } });
    searches.push(new URL(route.request().url()).searchParams.get('q'));
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([{ id: 'fHI8X4OXluQ', videoId: 'fHI8X4OXluQ', name: 'Midnight City', artist: 'M83', duration_ms: 240000, album_art: art, source: 'youtube' }]) });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await page.evaluate(async ({ desktop, art }) => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js');
    const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
    const { default: IslandPlayer } = await import('/src/components/IslandPlayer.jsx');
    document.getElementById('root').remove();
    const host = document.createElement('div'); document.body.append(host);
    window.islandActions = []; window.islandPosition = 12;
    function Fixture() {
      const [player, setPlayer] = React.useState({ currentTrack: { id: 'fHI8X4OXluQ', videoId: 'fHI8X4OXluQ', name: 'Midnight City', artist: 'M83', album_art: art, duration_ms: 240000, source: 'youtube' }, userQueue: [], isPlaying: true, volume: .8, activeThemeColor: '#706c82', mediaMode: 'song' });
      return React.createElement(IslandPlayer, { desktop, player, readPosition: () => window.islandPosition, readLevels: () => [.3, .8, .5], onAction: (action, payload) => {
        window.islandActions.push({ action, payload });
        if (action === 'addToQueue') setPlayer(previous => ({ ...previous, userQueue: [...previous.userQueue, { ...payload, queueId: 'test-queue' }] }));
        if (action === 'playQueued' || action === 'removeQueued') setPlayer(previous => ({ ...previous, userQueue: previous.userQueue.filter(item => item.queueId !== payload) }));
        if (action === 'togglePlay') setPlayer(previous => ({ ...previous, isPlaying: !previous.isPlaying }));
        if (action === 'volume') setPlayer(previous => ({ ...previous, volume: payload, isMuted: payload === 0 }));
        if (action === 'seek') window.islandPosition = payload / 1000;
        if (action === 'setMediaMode') setPlayer(previous => ({ ...previous, mediaMode: payload }));
      } });
    }
    ReactDOM.createRoot(host).render(React.createElement(Fixture));
  }, { desktop, art });
  searches.length = 0;
  return searches;
}

for (const desktop of [false, true]) test(`${desktop ? 'desktop notch' : 'mobile island'} search, queue and playback parity`, async ({ page }) => {
  await page.setViewportSize({ width: desktop ? 900 : 375, height: 812 });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const searches = await fixture(page, desktop);
  const searchField = page.getByRole('searchbox', { name: desktop ? 'Search YouTube' : 'Search songs' });
  const surface = page.locator('.hardware-surface');
  await expect(surface).toHaveAttribute('data-expanded', 'false');
  await expect(page.locator('.hardware-body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.getByRole('button', { name: desktop ? 'Expand desktop player' : 'Expand Dynamic Island' }).click();
  await expect(surface).toHaveAttribute('data-expanded', 'true');
  await searchField.fill('Midnight');
  await expect(page.getByRole('button', { name: 'Queue Midnight City', exact: true })).toBeVisible();
  expect(searches).toEqual(['Midnight']);
  await page.getByRole('button', { name: 'Queue Midnight City', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Queued Midnight City', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Queue (1)', exact: true }).click();
  await expect(page.getByLabel('Upcoming tracks')).toBeVisible();
  await page.getByLabel('Upcoming tracks').getByRole('button', { name: 'Midnight City M83' }).click();
  await expect(page.getByText('Queue is empty', { exact: true })).toBeVisible();
  await searchField.fill('Midnight');
  await page.getByLabel('Search results').getByRole('button', { name: 'Midnight City M83', exact: true }).click();
  await expect(searchField).toHaveValue('');
  expect(await page.evaluate(() => window.islandActions.some(item => item.action === 'playTrack' && item.payload.id === 'fHI8X4OXluQ'))).toBe(true);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.getByLabel('Seek track', { exact: true }).focus(); await page.keyboard.press('Home');
  await page.getByLabel('Volume', { exact: true }).focus(); await page.keyboard.press('Home');
  await expect.poll(() => page.evaluate(() => window.islandActions.some(item => item.action === 'seek' && item.payload === 0))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.islandActions.some(item => item.action === 'volume' && item.payload === 0))).toBe(true);
  await page.getByRole('button', { name: 'More audio controls' }).click();
  await page.getByRole('button', { name: '8D audio', exact: true }).click();
  await page.screenshot({ path: `test-results/${desktop ? 'desktop-notch' : 'mobile-island'}.png` });
  if (!desktop) {
    await searchField.fill('Midnight');
    await page.setViewportSize({ width: 375, height: 330 });
    await expect.poll(() => surface.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(330);
    await expect(searchField).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Collapse Dynamic Island', exact: true }).click({ position: { x: 5, y: 320 } });
    await expect(surface).toHaveAttribute('data-expanded', 'false');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Expand Dynamic Island' }).click();
    const header = page.locator('.island-header strong');
    await header.dispatchEvent('touchstart', { touches: [{ identifier: 0, clientX: 150, clientY: 150 }] });
    await header.dispatchEvent('touchend', { changedTouches: [{ identifier: 0, clientX: 150, clientY: 50 }] });
    await expect(surface).toHaveAttribute('data-expanded', 'false');
    await page.getByRole('button', { name: 'Expand Dynamic Island' }).click();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('musify:back')));
    await expect(surface).toHaveAttribute('data-expanded', 'false');
    await page.getByRole('button', { name: 'Expand Dynamic Island' }).click();
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    await expect(surface).toHaveAttribute('data-expanded', 'false');
  } else {
    await page.keyboard.press('Escape');
    await expect(surface).toHaveAttribute('data-expanded', 'false');
  }
  expect(errors).toEqual([]);
});

test('island is present on mobile/touch layouts and absent on desktop web', async ({ page }) => {
  await page.route('**/music/search**', route => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '[]' }));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/'); await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await expect(page.getByRole('button', { name: 'Expand Dynamic Island' })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('button', { name: 'Expand Dynamic Island' })).toHaveCount(0);
});
