import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { mockAPI } from '../tests/support/youtubeFixture.mjs';

const userData = await mkdtemp(join(tmpdir(), 'musify-microphone-'));
const binary = process.argv.includes('--binary');
const app = await electron.launch({ ...(binary && { executablePath: join(process.cwd(), 'release/win-unpacked/Musify.exe') }), args: [...(binary ? [`--user-data-dir=${userData}`] : ['.']), '--use-fake-device-for-media-stream'], env: { ...process.env, MUSIFY_TEST_USER_DATA: userData }, timeout: 30000 });
try {
  assert.equal((await app.evaluate(({ app }) => app.getPath('userData'))).toLowerCase(), userData.toLowerCase(), 'Must use an isolated app profile');
  const mainPage = () => app.windows().find(page => page.url().includes(binary ? 'index.html' : ':5173') && !page.url().includes('#notch'));
  await expect.poll(() => !!mainPage(), { timeout: 30000 }).toBe(true);
  const page = mainPage();
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({ contentType: 'application/javascript', body: mockAPI + '\nwindow.onYouTubeIframeAPIReady?.();' }));
  await page.reload();
  await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  const result = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
    const live = stream.getAudioTracks()[0].readyState === 'live'; stream.getTracks().forEach(track => track.stop());
    let deniedVideo = false;
    try { const camera = await navigator.mediaDevices.getUserMedia({ video: true }); camera.getTracks().forEach(track => track.stop()); }
    catch (error) { deniedVideo = error.name === 'NotAllowedError'; }
    return { audioPermission: live, stopped: stream.getTracks().every(track => track.readyState === 'ended'), deniedVideo };
  });
  assert.deepEqual(result, { audioPermission: true, stopped: true, deniedVideo: true });
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.id = 'permission-test'; frame.src = 'about:blank'; document.body.append(frame); });
  const frame = await (await page.$('#permission-test')).contentFrame();
  const iframeDenied = await frame.evaluate(async () => {
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.getTracks().forEach(track => track.stop()); return false; }
    catch (error) { return error.name === 'NotAllowedError'; }
  });
  assert(iframeDenied, 'Embedded frames must not capture audio');
  console.log(JSON.stringify({ ...result, iframeDenied, fakeCaptureDevice: true, isolatedProfile: true }));
} finally { await app.close(); }
