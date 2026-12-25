import { test, expect } from '@playwright/test';
import { mockAPI } from './support/youtubeFixture.mjs';
test('warm track switches dispatch immediately, keep one player and abort the previous HTTP resolver', async ({ page }) => {
  await page.addInitScript(mockAPI);
  const held = new Map(), failed = [];
  page.on('requestfailed', request => { if (request.url().includes('/music/resolve/')) failed.push(request.url()); });
  await page.route('http://127.0.0.1:8787/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type,authorization' } });
    if (path.startsWith('/music/resolve/')) return new Promise(resolve => held.set(path.split('/').at(-1), async () => {
      await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify({ success: true, streamUrl: '/fixture-stream', duration_ms: 120000 }) }).catch(() => {}); resolve();
    }));
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '[]' });
  });
  await page.goto('/'); await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await expect.poll(() => page.evaluate(() => window.ytInstances?.length)).toBe(1);
  const first = await page.evaluate(() => {
    const started = performance.now(); window.firstPlay = window.__musifyPlayTrack({ id: 'aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', name: 'First', source: 'youtube' });
    return { elapsed: performance.now() - started, id: window.ytInstances[0].videoId };
  });
  expect(first.id).toBe('aaaaaaaaaaa'); expect(first.elapsed).toBeLessThan(400);
  await expect.poll(() => held.has('aaaaaaaaaaa')).toBe(true);
  const next = await page.evaluate(() => {
    const player = window.ytInstances[0], started = performance.now();
    window.secondPlay = window.__musifyPlayTrack({ id: 'bbbbbbbbbbb', videoId: 'bbbbbbbbbbb', name: 'Second', source: 'youtube' });
    return { elapsed: performance.now() - started, id: player.videoId, players: window.ytInstances.length };
  });
  expect(next.id).toBe('bbbbbbbbbbb'); expect(next.players).toBe(1); expect(next.elapsed).toBeLessThan(400);
  await expect.poll(() => failed.some(url => url.endsWith('/aaaaaaaaaaa'))).toBe(true);
  await held.get('aaaaaaaaaaa')();
  await expect.poll(() => held.has('bbbbbbbbbbb')).toBe(true); await held.get('bbbbbbbbbbb')();
  await page.evaluate(() => window.secondPlay);
  expect(await page.evaluate(() => window.ytInstances[0].videoId)).toBe('bbbbbbbbbbb');
});

test('Electron bridge forwards cancellation by request token and rejects a late native response', async ({ page }) => {
  await page.route('**/playback-bridge-test.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
  await page.goto('/playback-bridge-test.html');
  const result = await page.evaluate(async () => {
    const requests = [], cancellations = [];
    window.electronAPI = {
      getYouTubeStream: (id, token) => new Promise(resolve => requests.push({ id, token, resolve })),
      cancelYouTubeStream: token => { cancellations.push(token); return Promise.resolve({ success: true }); },
    };
    const { platformBridge } = await import('/src/platform/platformBridge.js');
    const abort = new AbortController();
    const first = platformBridge.getYouTubeStream('aaaaaaaaaaa', { signal: abort.signal }).catch(error => error.name);
    const second = platformBridge.getYouTubeStream('bbbbbbbbbbb');
    abort.abort(); await Promise.resolve();
    requests[0].resolve({ success: true, streamId: 'old', streamUrl: 'https://example.test/old' });
    requests[1].resolve({ success: true, streamId: 'new', streamUrl: 'https://example.test/new' });
    const oldResult = await first, next = await second;
    const data = { oldResult, nextId: next.streamId, differentTokens: requests[0].token !== requests[1].token, cancelledOldOnly: cancellations.length === 1 && cancellations[0] === requests[0].token, retainedToken: next.requestId === requests[1].token };
    delete window.electronAPI; return data;
  });
  expect(result).toEqual({ oldResult: 'AbortError', nextId: 'new', differentTokens: true, cancelledOldOnly: true, retainedToken: true });
});


test('Pause before cold iframe readiness prevents late autoplay', async ({ page }) => {
  await page.addInitScript(mockAPI.replace('queueMicrotask(()=>options.events.onReady({target:this}))', 'window.finishColdPlayer=()=>options.events.onReady({target:this})'));
  await page.route('http://127.0.0.1:8787/**', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '[]' }));
  await page.goto('/'); await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.finishColdPlayer)).toBe('function');
  const result = await page.evaluate(async () => {
    const play = window.__musifyPlayTrack({ id: 'aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', name: 'Cold song', source: 'youtube' });
    window.__musifyPause(); window.finishColdPlayer(); await play;
    return { loads: window.ytInstances[0].loads || 0, state: window.ytInstances[0].state, muted: window.ytInstances[0].muted };
  });
  expect(result).toEqual({ loads: 0, state: 2, muted: true });
});

test('uncached playback with effects never starts an audible dry iframe', async ({ page }) => {
  await page.addInitScript(mockAPI);
  await page.route('http://127.0.0.1:8787/**', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '[]' }));
  await page.goto('/'); await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await expect.poll(() => page.evaluate(() => window.ytInstances?.length)).toBe(1);
  const result = await page.evaluate(async () => {
    const source=await(await fetch('/src/context/SpotifyContext.jsx')).text();
    const { useAudioPreferences } = await import(source.match(/from "([^"]*services\/audioPreferences[^"]*)"/)[1]);
    useAudioPreferences.setState({ eqEnabled: true });
    const started = performance.now();
    const play = window.__musifyPlayTrack({ id: 'bbbbbbbbbbb', videoId: 'bbbbbbbbbbb', name: 'Effects song', source: 'youtube' });
    const result = { id: window.ytInstances[0].videoId, elapsed: performance.now() - started }; await play; return result;
  });
  expect(result.id).not.toBe('bbbbbbbbbbb'); expect(result.elapsed).toBeLessThan(400);
});
