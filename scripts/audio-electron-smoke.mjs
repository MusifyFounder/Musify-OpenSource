import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const packaged = process.argv.includes('--asar');
const emptyPath = process.argv.includes('--empty-path');
const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !emptyPath || !['path', 'yt_dlp_path'].includes(key.toLowerCase())));
const app = await electron.launch({ args: [packaged ? 'release/win-unpacked/resources/app.asar' : '.'], env: { ...inherited, ...(emptyPath && { PATH: '', YT_DLP_PATH: '' }), ...(packaged && { NODE_ENV: 'production' }), MUSIFY_TEST_USER_DATA: await mkdtemp(join(tmpdir(), 'musify-audio-smoke-')) } });
try {
  await expect.poll(() => app.windows().some(page => page.url().includes(packaged ? 'index.html' : ':5173') && !page.url().includes('#notch')), { timeout: 30000 }).toBe(true);
  const page = app.windows().find(page => !page.url().includes('#notch'));
  await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  const source = await page.evaluate(() => window.electronAPI.getYouTubeStream('fHI8X4OXluQ'));
  assert.equal(source.success, true, source.error);
  await page.evaluate(async source => {
    const audio = new Audio(); audio.crossOrigin = 'anonymous'; audio.volume = 0; audio.src = source.localStreamUrl || source.streamUrl;
    window.liveAudio = audio; await audio.play();
  }, source);
  await expect.poll(() => page.evaluate(() => window.liveAudio.currentTime), { timeout: 20000 }).toBeGreaterThan(.5);
  await page.evaluate(() => { window.liveAudio.currentTime = 30; });
  await expect.poll(() => page.evaluate(() => window.liveAudio.currentTime), { timeout: 20000 }).toBeGreaterThan(30.5);
  const cached = await fetch(source.localStreamUrl);
  assert.equal(cached.status, 200);
  assert.equal((await cached.arrayBuffer()).byteLength, source.contentLength);
  await page.evaluate(() => window.liveAudio.pause());
  console.log('Native audio playback, seeking and complete cache passed.', packaged ? 'Production ASAR.' : 'Development sources.');
} finally { await app.close(); }
