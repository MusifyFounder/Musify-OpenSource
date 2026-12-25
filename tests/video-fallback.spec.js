import { test, expect } from '@playwright/test';
import { mockAPI } from './support/youtubeFixture.mjs';
test('slow direct video reveals a muted iframe at 2.5s without an error card or audio restart', async ({ page }) => {
  await page.addInitScript(mockAPI);
  const data = Buffer.alloc(44 + 32000 * 30); data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(16000, 24); data.writeUInt32LE(32000, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  await page.route('**/__video_master.wav', route => route.fulfill({ contentType: 'audio/wav', body: data }));
  await page.route('http://127.0.0.1:8787/**', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '[]' }));
  await page.goto('/');
  await page.evaluate(async () => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js');
    const source = await (await fetch('/src/main.jsx')).text();
    const { default: ReactDOM } = await import(source.match(/from "([^"]*react-dom_client[^"]*)"/)[1]);
    const { default: Media } = await import('/src/components/NowPlayingMedia.jsx');
    const { platformBridge } = await import('/src/platform/platformBridge.js');
    const { createHybridPlayer } = await import('/src/services/hybridPlayer.mjs');
    window.videoQualityRequests = [];
    platformBridge.getVideoStreams = async (_id, { quality }) => { window.videoQualityRequests.push(quality); return new Promise(() => {}); };
    const audio = window.videoMaster = new Audio('/__video_master.wav'); audio.volume = .55; window.masterStarts = 0; audio.addEventListener('play', () => window.masterStarts++);
    createHybridPlayer(audio); await audio.hybrid.warm();
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:50px;z-index:9999;background:#0e0e10'; document.body.append(host);
    ReactDOM.createRoot(host).render(React.createElement(React.Fragment, null,
      React.createElement('button', { onClick: () => audio.play() }, 'Start master audio'),
      React.createElement(Media, { track: { id: 'abcdefghijk', videoId: 'abcdefghijk', name: 'Visual fixture', source: 'youtube', duration_ms: 30000 }, audioElementRef: { current: audio }, togglePlay: () => audio.paused ? audio.play() : audio.pause(), seekTo: ms => { audio.currentTime = ms / 1000; } }, React.createElement('p', null, 'Cover art'))));
  });
  await page.getByRole('button', { name: 'Start master audio', exact: true }).click();
  await page.getByRole('button', { name: 'Video', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.videoMaster.hybrid.videoOnly), { timeout: 5000 }).toBe(true);
  await expect(page.locator('.youtube-player-visible')).toBeVisible();
  await expect(page.getByText('Loading video…', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry video', exact: true })).toHaveCount(0);
  const state = await page.evaluate(() => { const p = window.ytInstances.at(-1), box = document.querySelector('.youtube-player-visible').getBoundingClientRect(); return { muted: p.isMuted(), volume: p.volume, starts: window.masterStarts, width: box.width, height: box.height, playing: !window.videoMaster.paused }; });
  expect(state).toMatchObject({ muted: true, volume: 0, starts: 1, playing: true }); expect(state.width).toBeGreaterThan(200); expect(state.height).toBeGreaterThan(100);
  await page.getByLabel('Video quality', { exact: true }).selectOption('1080p');
  await expect.poll(() => page.evaluate(() => window.videoQualityRequests.at(-1))).toBe('1080p');
  await expect(page.getByRole('button', { name: 'Retry video', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Song', exact: true }).click();
  expect(await page.evaluate(() => ({ starts: window.masterStarts, playing: !window.videoMaster.paused, volume: window.videoMaster.volume }))).toEqual({ starts: 1, playing: true, volume: .55 });
});
