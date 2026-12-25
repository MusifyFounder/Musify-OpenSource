import { test, expect } from '@playwright/test';

test('Settings and Voice have no retired integration, background polling or audio capture; old account keys are pruned', async ({ page }) => {
  const requests = [], errors = [];
  page.on('request', request => { if (/\/discord\//.test(request.url())) requests.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    if (window !== window.top) return;
    sessionStorage.setItem('session', JSON.stringify({ accessToken: 'fixture-token', refreshToken: 'fixture-refresh', profile: { _id: 'cleanup-owner', email: 'cleanup@example.test', name: 'Listener', subscriptionTier: 'musify', provider: 'email' } }));
    localStorage.setItem('musify_user_a:discord-options', 'old');
    localStorage.setItem('musify_user_b:direct-broadcast', 'old');
    localStorage.setItem('musify_user_b:audio-preferences', JSON.stringify({ eqPreset: 'Vocal' }));
    localStorage.setItem('musify_user_a:musify_app_state', JSON.stringify({ playlists: [{ name: 'Keep my songs', tracks: [] }], discordStatus: 'connected' }));
    window.forbiddenCaptures = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.forbiddenCaptures++; throw Error('Settings must not capture a microphone'); };
    AudioContext.prototype.createMediaStreamDestination = () => { window.forbiddenCaptures++; throw Error('Playback must not create an output mixer'); };
  });
  await page.route('http://127.0.0.1:8787/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem('session')));
    const body = path === '/auth/refresh' ? session : path === '/me' ? session.profile : path === '/library' ? { value: {}, revision: 0 } : path === '/voice/capabilities' ? { cloud: false } : [];
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization' }, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/');
  await page.locator('.app-sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByText(/Discord|VB-Cable|Virtual Output Device|DM & VC/)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'voiceAgent' } })));
  await expect(page.getByRole('heading', { name: 'Voice Command Hub' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Broadcast/ })).toHaveCount(0);
  await page.getByLabel('Voice command', { exact: true }).fill('Musify volume 43');
  await page.getByRole('button', { name: 'Run voice command', exact: true }).click();
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.43');
  await page.waitForTimeout(3200);
  const state = await page.evaluate(() => ({ captures: window.forbiddenCaptures, removedA: localStorage.getItem('musify_user_a:discord-options'), removedB: localStorage.getItem('musify_user_b:direct-broadcast'), library: JSON.parse(localStorage.getItem('musify_user_a:musify_app_state')), eq: JSON.parse(localStorage.getItem('musify_user_b:audio-preferences')) }));
  expect(state).toMatchObject({ captures: 0, removedA: null, removedB: null, library: { playlists: [{ name: 'Keep my songs' }] }, eq: { eqPreset: 'Vocal' } });
  expect(state.library).not.toHaveProperty('discordStatus');
  expect(requests).toEqual([]); expect(errors).toEqual([]);
});
