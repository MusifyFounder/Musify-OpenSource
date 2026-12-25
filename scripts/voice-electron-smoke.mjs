import { _electron as electron, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const userData = await mkdtemp(join(tmpdir(), 'musify-voice-smoke-'));
const profile = { _id: 'voice-fixture', email: 'voice@example.test', name: 'Voice fixture', provider: 'email', subscriptionTier: 'musify', currentPlan: 'Musify' };
const session = { accessToken: 'test-access', refreshToken: 'test-refresh', profile };
let uploads = 0;
const server = createServer(async (req, res) => {
  let body = {}; const chunks = []; for await (const chunk of req) chunks.push(chunk); if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString());
  let result = req.url === '/me' ? profile : req.url === '/auth/refresh' ? session : req.url === '/library' ? { value: {}, revision: 0 } : req.url.startsWith('/music/search') ? [] : req.url === '/voice/capabilities' ? { cloud: true } : {};
  if (req.url === '/voice/transcribe') { assert.equal(body.mimeType, 'audio/wav'); assert.equal(Buffer.from(body.audio, 'base64').subarray(0, 4).toString(), 'RIFF'); uploads++; result = { text: 'Musify volume 43' }; }
  res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }); res.end(JSON.stringify(result));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const binary = process.argv.includes('--binary'), production = binary || process.argv.includes('--production');
const app = await electron.launch({ ...(binary && { executablePath: join(process.cwd(), 'release/win-unpacked/Musify.exe') }), args: binary ? [`--user-data-dir=${userData}`, '--mute-audio'] : ['.', '--mute-audio'], env: { ...process.env, ...(production && { NODE_ENV: 'production' }), MUSIFY_TEST_USER_DATA: userData, MUSIFY_API_URL: `http://127.0.0.1:${server.address().port}` } });
try {
  assert.equal((await app.evaluate(({ app }) => app.getPath('userData'))).toLowerCase(), userData.toLowerCase());
  const mainPage = () => app.windows().find(page => page.url().includes(production ? 'index.html' : ':5173') && !page.url().includes('#notch'));
  await expect.poll(() => !!mainPage(), { timeout: 30000 }).toBe(true);
  const page = mainPage();
  const rendererErrors = []; page.on('pageerror', error => rendererErrors.push(error.stack));
  await page.route('http://127.0.0.1:8787/**', route => {
    const url = new URL(route.request().url()); return route.continue({ url: `http://127.0.0.1:${server.address().port}${url.pathname}${url.search}` });
  });
  await page.evaluate(value => window.electronAPI.secureSet('session', JSON.stringify(value)), session);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const ctx = new AudioContext({ sinkId: { type: 'none' } }), oscillator = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      gain.gain.value = 0; oscillator.connect(gain); gain.connect(dest); oscillator.start(); await ctx.resume();
      const stream = dest.stream, track = stream.getAudioTracks()[0], stop = track.stop.bind(track); track.stop = () => { stop(); void ctx.close(); }; window.voiceFixtureMic = { gain, stream }; return stream;
    } });
  });
  await page.reload(); await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible({ timeout: 15000 }).catch(async error => { console.log('VOICE_BOOT', JSON.stringify({ url: page.url(), body: (await page.locator('body').innerText()).slice(0, 1200), native: await page.evaluate(() => window.electronAPI.accountSession) })); throw error; });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'voiceAgent' } })));
  await expect(page.getByRole('heading', { name: 'Voice Command Hub' })).toBeVisible();
  await page.getByRole('button', { name: 'Listen for a command' }).click(); await expect(page.getByText('LISTENING', { exact: true })).toBeVisible();
  await page.evaluate(() => { window.voiceFixtureMic.gain.gain.value = .25; }); await page.waitForTimeout(550); await page.evaluate(() => { window.voiceFixtureMic.gain.gain.value = 0; });
  await expect.poll(() => uploads, { timeout: 15000 }).toBeGreaterThan(0);
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.43');
  await page.getByRole('button', { name: 'Stop listening' }).click(); assert(await page.evaluate(() => window.voiceFixtureMic.stream.getTracks().every(track => track.readyState === 'ended')));
  assert.deepEqual(rendererErrors, []);
  console.log(JSON.stringify({ isolatedProfile: true, electronAudioWorkletCapture: true, boundedWavUpload: true, realPlayerVolume: .43, micTracksStopped: true, rendererErrors: 0 }));
} finally { await app.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
