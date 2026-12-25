import { test, expect } from '@playwright/test';
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
async function setup(page, { cloud = false, transcribe, tier = 'musify' } = {}) {
  const profile = { _id: 'voice-owner', email: 'voice@example.test', name: 'Voice', provider: 'email', subscriptionTier: tier, currentPlan: tier }, session = { accessToken: 'jwt', refreshToken: 'refresh', profile };
  await page.addInitScript(value => {
    sessionStorage.setItem('session', JSON.stringify(value));
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext { constructor(options) { super({ ...options, sinkId: { type: 'none' } }); } };
    window.recognitionInstances = [];
    window.SpeechRecognition = class {
      constructor() { this.index = 0; window.recognitionInstances.push(this); }
      start() { this.starts = (this.starts || 0) + 1; queueMicrotask(() => this.onstart?.()); }
      abort() { this.aborted = true; }
      emit(text) { const result = Object.assign([{ transcript: text }], { isFinal: true }), results = Array(this.index + 1); results[this.index] = result; this.onresult?.({ resultIndex: this.index++, results }); }
    };
  }, session);
  await page.route('http://127.0.0.1:8787/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let body = {};
    if (path === '/auth/refresh') body = session;
    if (path === '/me') body = profile;
    if (path === '/library') body = { value: { playlists: [{ id: 'mine', name: 'Night Drive', tracks: [] }] }, revision: 1 };
    if (path === '/music/search') body = [];
    if (path === '/voice/capabilities') body = { cloud, configured: cloud };
    if (path === '/voice/transcribe') { transcribe?.(req.postDataJSON()); body = { text: 'Musify volume 42' }; }
    return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/'); await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'voiceAgent' } })));
}

for (const width of [375, 1440]) test(`Voice Command Hub executes real controls and fills templates at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 }); await setup(page);
  await expect(page.getByRole('heading', { name: 'Voice Command Hub' })).toBeVisible();
  await expect(page.getByText('Voice Wake Phrases & Test Triggers')).toHaveCount(0);
  for (const demo of ['Midnight City Lights', 'Shape of You', 'Bohemian Rhapsody']) await expect(page.getByRole('button', { name: new RegExp(demo) })).toHaveCount(0);
  await page.getByRole('button', { name: 'Play [song name]', exact: true }).click(); await expect(page.getByLabel('Voice command', { exact: true })).toHaveValue('Musify play ');
  await page.getByRole('button', { name: 'Bass Boost', exact: true }).click();
  await expect.poll(() => page.evaluate(async () => (await import('/src/services/audioPreferences.js')).useAudioPreferences.getState().eqPreset)).toBe('Bass Boost');
  await page.getByLabel('Voice command', { exact: true }).fill('Musify volume 37'); await page.getByRole('button', { name: 'Run voice command' }).click();
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.37');
  await expect(page.getByText('Volume 37%.').last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.locator('h3').filter({ hasText: 'Voice Command Hub' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `test-results/voice-hub-${width}.png`, fullPage: true });
});

test('wake-only, next utterance, eight-second expiry and one-shot wake share the same command path', async ({ page }) => {
  await page.clock.install(); await setup(page);
  await page.getByRole('checkbox', { name: 'Keep listening for “Musify”' }).check();
  await expect(page.getByRole('status').filter({ hasText: /^standby$/i })).toBeVisible();
  expect(await page.evaluate(() => window.recognitionInstances.at(-1).lang)).toBe('en-IN');
  await page.evaluate(() => window.recognitionInstances.at(-1).emit('Musify'));
  await expect(page.getByRole('status').filter({ hasText: /^listening$/i })).toBeVisible();
  await page.evaluate(() => window.recognitionInstances.at(-1).emit('volume 31'));
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.31');
  await page.clock.fastForward(8100); await expect(page.getByRole('status').filter({ hasText: /^standby$/i })).toBeVisible();
  await page.evaluate(() => window.recognitionInstances.at(-1).emit('volume 80'));
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.31');
  await page.evaluate(() => window.recognitionInstances.at(-1).emit('Musify volume 65'));
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.65');
  await page.getByRole('button', { name: 'Stop listening' }).click(); expect(await page.evaluate(() => window.recognitionInstances.at(-1).aborted)).toBe(true);
});

test('real AudioWorklet VAD sends a bounded WAV to cloud transcription and releases its generated mic stream', async ({ page }) => {
  let uploaded;
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const context = new AudioContext({ sinkId: { type: 'none' } }), oscillator = context.createOscillator(), gain = context.createGain(), destination = context.createMediaStreamDestination();
      gain.gain.value = 0; oscillator.connect(gain); gain.connect(destination); oscillator.start(); await context.resume();
      const stream = destination.stream, track = stream.getAudioTracks()[0], stop = track.stop.bind(track); track.stop = () => { stop(); void context.close(); };
      window.voiceGeneratedMic = { gain, stream }; return stream;
    } });
  });
  await setup(page, { cloud: true, transcribe: value => { uploaded = value; } });
  await page.getByRole('button', { name: 'Listen for a command' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^listening$/i })).toBeVisible();
  await page.evaluate(() => { window.voiceGeneratedMic.gain.gain.value = .25; }); await page.waitForTimeout(550);
  await page.evaluate(() => { window.voiceGeneratedMic.gain.gain.value = 0; });
  await expect.poll(() => !!uploaded, { timeout: 10000 }).toBe(true);
  expect(uploaded.mimeType).toBe('audio/wav'); expect(Buffer.from(uploaded.audio, 'base64').subarray(0, 4).toString()).toBe('RIFF');
  await expect(page.getByLabel('Volume', { exact: true }).last()).toHaveValue('0.42');
  await page.getByRole('button', { name: 'Stop listening' }).click();
  expect(await page.evaluate(() => window.voiceGeneratedMic.stream.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
});

test('Search keeps working without preset genre/mood chips', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'search' } })));
  await expect(page.getByRole('heading', { name: 'Search & Browse', exact: true })).toBeVisible();
  for (const label of ['Synthwave', 'Lo-Fi Chill', 'Classic Rock', 'Deep Focus', 'Top Hits']) await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  await page.getByLabel('Search songs or artists').fill('Kesariya');
  await expect(page.getByLabel('Search songs or artists')).toHaveValue('Kesariya');
});

test('basic voice capture cannot bypass the existing paid Remixer entitlement', async ({ page }) => {
  await setup(page, { tier: 'free' });
  await page.getByRole('switch', { name: 'Voice listener' }).check();
  await expect.poll(() => page.evaluate(() => window.recognitionInstances.length)).toBeGreaterThan(0);
  await page.evaluate(() => window.recognitionInstances.at(-1).emit('Musify filter bass boost'));
  await expect(page.getByText(/Audio Remixer and EQ filters require Pro or Musify/).first()).toBeVisible();
  expect(await page.evaluate(async () => (await import('/src/services/audioPreferences.js')).useAudioPreferences.getState().eqEnabled)).toBe(false);
});
