// Live, opt-in network check. Start Vite first; uses isolated temporary app data.
import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const packaged = process.argv.includes('--asar');
const app = await electron.launch({ args: [packaged ? 'release/win-unpacked/resources/app.asar' : '.'], env: { ...process.env, ...(packaged && { NODE_ENV: 'production' }), MUSIFY_TEST_USER_DATA: await mkdtemp(join(tmpdir(), 'musify-video-smoke-')) } });
try {
  await expect.poll(() => app.windows().some(page => page.url().includes(packaged ? 'index.html' : ':5173') && !page.url().includes('#notch')), { timeout: 30000 }).toBe(true);
  const page = app.windows().find(page => !page.url().includes('#notch'));
  await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  assert.equal((await page.evaluate(() => window.electronAPI.getYouTubeVideoStreams('invalid'))).success, false);
  const result = await page.evaluate(id => window.electronAPI.getYouTubeVideoStreams(id), process.env.MUSIFY_LIVE_VIDEO_ID || 'fHI8X4OXluQ');
  assert.equal(result.success, true, result.error);
  const stream = Object.values(result.qualities).flat().find(stream => stream.codec === 'vp9') || Object.values(result.qualities).flat()[0];
  assert(stream.streamUrl.startsWith('musify-media://video/'));
  await page.evaluate(async stream => {
    const video = document.createElement('video'); video.muted = true; video.src = stream.streamUrl;
    document.body.append(video); window.liveVideo = video; await video.play();
  }, stream);
  await expect.poll(() => page.evaluate(() => window.liveVideo.currentTime), { timeout: 20000 }).toBeGreaterThan(.5);
  await page.evaluate(() => { window.liveVideo.currentTime = 30; });
  await expect.poll(() => page.evaluate(() => window.liveVideo.currentTime), { timeout: 20000 }).toBeGreaterThan(30.5);
  await page.evaluate(() => {
    const button = document.createElement('button'); button.textContent = 'Fullscreen test video';
    button.style.cssText = 'position:fixed;top:100px;left:100px;z-index:99999';
    button.onclick = () => window.liveVideo.requestFullscreen().catch(() => {}); document.body.append(button);
  });
  await page.getByRole('button', { name: 'Fullscreen test video' }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === window.liveVideo)).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  console.log('Native video playback, seeking and fullscreen passed:', await page.evaluate(() => ({ width: window.liveVideo.videoWidth, height: window.liveVideo.videoHeight })));
} finally { await app.close(); }
