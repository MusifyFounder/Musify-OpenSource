import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import ffmpeg from 'ffmpeg-static';

let audioBytes, videoBytes;
test.beforeAll(() => {
  mkdirSync('test-results/media', { recursive: true });
  execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=8000', '-t', '60', 'test-results/media/audio.wav'], { windowsHide: true });
  execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x1c1c21:s=320x180:r=15', '-t', '60', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', 'test-results/media/video.mp4'], { windowsHide: true });
  audioBytes = readFileSync('test-results/media/audio.wav'); videoBytes = readFileSync('test-results/media/video.mp4');
});

for (const width of [375, 1440]) {
  test(`video follows audio, switches quality, enters fullscreen and unloads at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [], apiCalls = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/music/search**', route => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET' }, body: route.request().method() === 'OPTIONS' ? undefined : '[]' }));
    await page.route('**/music/video-streams/*', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET' } });
      apiCalls.push(route.request().url());
      return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ success: true, videoId: 'fHI8X4OXluQ', qualities: Object.fromEntries([1440, 1080, 720, 480, 360].map(height => [`${height}p`, [{ quality: `${height}p`, height, mimeType: 'video/mp4; codecs="avc1.640028"', streamUrl: `http://localhost:5173/__test/video.mp4?q=${height}` }]])) }) });
    });
    await page.route('**/__test/**', route => {
      const video = route.request().url().includes('video.mp4'), bytes = video ? videoBytes : audioBytes;
      const range = route.request().headers().range?.match(/bytes=(\d+)-(\d*)/);
      const start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
      return route.fulfill({ status: range ? 206 : 200, headers: { 'Content-Type': video ? 'video/mp4' : 'audio/wav', 'Accept-Ranges': 'bytes', ...(range && { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` }) }, body: bytes.subarray(start, end + 1) });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
    await page.evaluate(async width => {
      document.getElementById('root').remove();
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { default: NowPlayingMedia } = await import('/src/components/NowPlayingMedia.jsx');
      const audio = document.createElement('audio'); audio.src = '/__test/audio.wav'; document.body.append(audio); window.testAudio = audio;
      const start = document.createElement('button'); start.textContent = 'Start test audio'; start.onclick = () => audio.play();
      const fixture = document.createElement('div'); fixture.style.cssText = `position:fixed;inset:0;z-index:99999;background:#0e0e10;padding:16px;color:white;overflow:auto;`;
      const host = document.createElement('div'); host.style.cssText = `width:100%;max-width:${width < 768 ? 343 : 800}px;margin:24px auto;`;
      fixture.append(start, host); document.body.append(fixture);
      ReactDOM.createRoot(host).render(React.createElement(NowPlayingMedia, { track: { id: 'fHI8X4OXluQ', videoId: 'fHI8X4OXluQ', name: 'Test recording', source: 'youtube' }, audioElementRef: { current: audio }, togglePlay: () => audio.paused ? audio.play() : audio.pause(), seekTo: ms => { audio.currentTime = ms / 1000; } }, React.createElement('div', { style: { padding: '80px' } }, 'Song artwork')));
    }, width);
    await page.getByRole('button', { name: 'Start test audio' }).click();
    await expect.poll(() => page.evaluate(() => window.testAudio.currentTime)).toBeGreaterThan(.3);
    expect(apiCalls).toHaveLength(0);
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    const video = page.getByLabel('Test recording video', { exact: true });
    await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
    await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('.video-stage video').currentTime - window.testAudio.currentTime))).toBeLessThan(.25);
    await expect(video).toHaveJSProperty('muted', true);
    expect(apiCalls).toHaveLength(1);
    await page.evaluate(() => { document.querySelector('.video-stage video').currentTime = 0; window.testAudio.currentTime = 20; window.testAudio.playbackRate = 1.5; });
    await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('.video-stage video').currentTime - window.testAudio.currentTime))).toBeLessThan(.25);
    await expect(video).toHaveJSProperty('playbackRate', 1.5);
    await page.locator('.video-stage').hover();
    await page.getByLabel('Video quality', { exact: true }).selectOption('1080p');
    await expect(video).toHaveAttribute('src', /q=1080/);
    expect(await page.evaluate(() => window.testAudio.currentTime)).toBeGreaterThan(20);
    await page.getByRole('button', { name: 'Pause video playback', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.testAudio.paused)).toBe(true);
    await expect(video).toHaveJSProperty('paused', true);
    await page.getByRole('button', { name: 'Play video playback', exact: true }).click();
    await page.getByRole('button', { name: 'Fullscreen video', exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains('video-stage'))).toBe(true);
    await page.locator('.video-stage').hover({ position: { x: 20, y: 20 } });
    await expect(page.locator('.video-stage')).toHaveClass(/video-controls-hidden/, { timeout: 5000 });
    await page.mouse.move(70, 70);
    await expect(page.getByRole('button', { name: 'Exit fullscreen', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
    await page.screenshot({ path: `test-results/video-${width}.png` });
    const position = await page.evaluate(() => { window.oldVideo = document.querySelector('.video-stage video'); return window.testAudio.currentTime; });
    await page.getByRole('button', { name: 'Song', exact: true }).click();
    await expect(video).toHaveCount(0);
    expect(await page.evaluate(() => window.oldVideo.getAttribute('src'))).toBeNull();
    expect(await page.evaluate(() => window.oldVideo.paused)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.testAudio.currentTime)).toBeGreaterThan(position);
    expect(apiCalls).toHaveLength(2);
    expect(apiCalls[1]).toContain('quality=1080');
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    await expect(page.getByLabel('Video quality', {exact:true})).toHaveValue('1080p');
    await expect(page.getByLabel('Video quality', {exact:true}).locator('option')).toHaveCount(6);
    expect(errors).toEqual([]);
  });
}
