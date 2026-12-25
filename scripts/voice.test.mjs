import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { parseVoiceCommand, runVoiceCommand, createWakeGate, findPlaylist } from '../src/services/voiceCommands.mjs';
import { encodeVoiceWav, createVoiceCapture } from '../src/services/voiceCapture.mjs';
import { createTranscriber, validateVoiceAudio } from '../server/voice.mjs';
import { createServer } from '../server/index.mjs';
const wav = () => encodeVoiceWav([Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 5) * .2)], 16000);

test('deterministic voice parser covers all controls and preserves Hindi / Indian-English search names', () => {
  const cases = { 'Musify play तुम ही हो': 'play', 'Musify queue Kesariya': 'queue', 'add to queue Raataan Lambiyan': 'queue', 'Musify playlist Night Drive': 'playlist', 'play playlist हिन्दी': 'playlist', pause: 'pause', resume: 'resume', continue: 'resume', stop: 'stop', skip: 'next', next: 'next', back: 'previous', previous: 'previous', restart: 'restart', 'like song': 'like', 'save this song': 'like', unlike: 'like', 'filter bass boost': 'filter', 'preset slowed': 'filter', 'equalizer vocal': 'filter', 'filter lo-fi': 'filter', 'video mode': 'mode', 'switch to video': 'mode', 'audio mode': 'mode', fullscreen: 'fullscreen', 'exit fullscreen': 'fullscreen', 'shuffle on': 'shuffle', 'repeat off': 'repeat', loop: 'repeat', 'volume up': 'volume', 'volume down': 'volume', 'volume 45': 'volume', 'volume fifty': 'volume', mute: 'mute', unmute: 'mute' };
  for (const [text, type] of Object.entries(cases)) assert.equal(parseVoiceCommand(text).type, type, text);
  assert.equal(parseVoiceCommand('Musify play तुम ही हो').query, 'तुम ही हो');
  assert.equal(parseVoiceCommand('play Stop by Sam Brown').type, 'play'); assert.equal(parseVoiceCommand('volume 101').type, 'invalid');
});

test('wake gate accepts one-shot or the next command inside 8 seconds and rejects unrelated/expired speech', () => {
  let now = 100, wakes = 0; const commands = [];
  const gate = createWakeGate({ now: () => now, onWake: () => wakes++, onCommand: text => commands.push(text) });
  assert(!gate.accept('pause')); gate.accept('Musify', { final: false }); gate.accept('Musify');
  assert.equal(wakes, 1); now += 7900; assert(gate.accept('pause')); now += 101; assert(!gate.accept('next'));
  assert(gate.accept('Hey Musify play Kesariya')); assert.equal(commands.at(-1), 'play Kesariya');
  gate.reset(); assert(!gate.accept('musifyyyy next')); assert(!gate.accept('pause')); assert(gate.accept('pause', { manual: true }));
});

test('executor controls the real adapters and never fabricates tracks or claims failed search playback', async () => {
  const calls = [], p = { isPlaying: true, volume: .5, isMuted: false, currentTrack: { id: 'track' }, playlists: [{ name: 'Night Drive', tracks: [{ id: 'one' }, { id: 'two' }] }], togglePlay: () => calls.push('toggle'), handlePrevious: () => calls.push('previous'), handleNext: () => calls.push('next'), seekTo: n => calls.push(['seek', n]), changeVolume: n => calls.push(['volume', n]), toggleMute: () => calls.push('mute'), isSongLiked: () => false, toggleLike: () => calls.push('like'), setIsShuffle: n => calls.push(['shuffle', n]), setIsRepeat: n => calls.push(['repeat', n]), playTrack: t => { calls.push(['play', t.id]); return true; }, clearQueue: () => calls.push('clear'), addToQueue: t => calls.push(['queue', t.id]) };
  const controls = { player: p, bridge: { searchYouTube: async () => [{ id: 'found', name: 'Found' }] }, preferences: {}, setMode: mode => calls.push(mode), fullscreen: value => calls.push(['fullscreen', value]) };
  for (const phrase of ['previous', 'next', 'restart', 'volume up', 'mute', 'like song', 'shuffle on', 'repeat off', 'video mode', 'fullscreen', 'play playlist nite drive', 'queue Tum Hi Ho']) await runVoiceCommand(parseVoiceCommand(phrase), controls);
  assert(calls.includes('previous')); assert(calls.some(c => c[0] === 'play' && c[1] === 'one')); assert(calls.some(c => c[0] === 'queue' && c[1] === 'two'));
  assert.equal(findPlaylist(p.playlists, 'Night Driv').name, 'Night Drive');
  controls.bridge.searchYouTube = async () => []; await assert.rejects(runVoiceCommand(parseVoiceCommand('play missing'), controls), /No playable match/);
  controls.bridge.searchYouTube = async () => [{ id: 'stale' }]; controls.current = () => false;
  await assert.rejects(runVoiceCommand(parseVoiceCommand('play stale'), controls), { name: 'AbortError' }); assert(!calls.some(c => c[1] === 'stale'));
});

test('filters update actual EQ/remixer adapters, including bypass and 8D', async () => {
  const calls = [], controls = { player: { fxPresets: [{ name: 'Nightcore' }, { name: 'Slowed + Reverb' }, { name: 'Arena Reverb' }], applyFxPreset: p => calls.push(p.name), resetFx: () => calls.push('reset'), is8DActive: false, toggle8DAudio: () => calls.push('8D') }, preferences: { selectEQPreset: p => calls.push(p), setEQEnabled: enabled => calls.push(enabled), resetEQ: () => calls.push('resetEQ') } };
  for (const name of ['bass boost', 'lo-fi', 'vocal', 'electronic', 'nightcore', 'slowed', 'reverb', '8d', 'reset']) await runVoiceCommand({ type: 'filter', name }, controls);
  for (const expected of ['Bass Boost', 'Lo-Fi', 'Vocal', 'Electronic', 'Nightcore', 'Slowed + Reverb', 'Arena Reverb', '8D', 'reset', false]) assert(calls.includes(expected), String(expected));
});

test('WAV encoding resamples valid mono PCM and transcription keeps keys server-side with Hindi text', async () => {
  const bytes = wav(); const input = validateVoiceAudio({ audio: Buffer.from(bytes).toString('base64'), mimeType: 'audio/wav' });
  assert.equal(input.readUInt32LE(24), 16000); assert.throws(() => validateVoiceAudio({ audio: 'bad', mimeType: 'audio/wav' }));
  const transcribe = createTranscriber({ GROQ_API_KEY: 'test-server-only-secret' }, async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/audio/transcriptions'); assert.equal(options.body.get('model'), 'whisper-large-v3-turbo'); assert(!options.body.has('language'));
    assert.equal(options.body.get('file').type, 'audio/wav'); return Response.json({ text: 'Musify play तुम ही हो' });
  });
  assert.equal((await transcribe(input)).text, 'Musify play तुम ही हो');
  const unavailable = createTranscriber({ GROQ_API_KEY: 'secret-should-redact' }, async () => Response.json({ error: { message: 'bad secret-should-redact' } }, { status: 401 }));
  await assert.rejects(unavailable(input), error => !error.message.includes('secret-should-redact') && error.message.includes('[redacted]'));
  await assert.rejects(createTranscriber({})(input), { status: 503 });
});

test('Web Speech uses en-IN, deduplicates final results and stops its restart loop on permission denial', async t => {
  let instance; const heard = [], states = [], errors = [];
  class Recognition { constructor() { instance = this; } start() { this.onstart?.(); } abort() {} }
  const previous = globalThis.SpeechRecognition; globalThis.SpeechRecognition = Recognition;
  t.after(() => { if (previous === undefined) delete globalThis.SpeechRecognition; else globalThis.SpeechRecognition = previous; });
  const capture = createVoiceCapture({ transcribe: async () => ({}), onText: text => heard.push(text), onState: s => states.push(s), onError: message => errors.push(message) });
  await capture.start({ cloud: false }); assert.equal(instance.lang, 'en-IN'); assert(instance.continuous && instance.interimResults);
  const result = Object.assign([{ transcript: 'Musify pause' }], { isFinal: true }); instance.onresult({ resultIndex: 0, results: [result] }); instance.onresult({ resultIndex: 0, results: [result] }); assert.equal(heard.length, 1);
  instance.onerror({ error: 'not-allowed' }); assert(!capture.running); assert(errors[0].includes('permission')); assert.equal(instance.onend, null);
});

test('voice routes require verified sessions and existing Musify entitlements', { skip: !process.env.MUSIFY_TEST_MONGODB_URI }, async t => {
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => String(url).startsWith('https://api.groq.com/') ? Response.json({ text: 'Musify pause' }) : originalFetch(url, options));
  const state = await createServer({ MONGODB_URI: process.env.MUSIFY_TEST_MONGODB_URI, MONGODB_DATABASE: `musify_test_${randomBytes(10).toString('hex')}`, JWT_SECRET: randomBytes(48).toString('hex'), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'), GROQ_API_KEY: 'test-only-not-real' });
  t.after(async () => { await state.db.dropDatabase(); await state.close(); });
  const listener = state.app.listen(0, '127.0.0.1'); await new Promise(resolve => listener.once('listening', resolve)); t.after(() => { listener.closeAllConnections(); listener.close(); });
  const call = async (path, body, token) => { const response = await fetch(`http://127.0.0.1:${listener.address().port}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) }); return { status: response.status, data: await response.json() }; };
  const body = { audio: Buffer.from(wav()).toString('base64'), mimeType: 'audio/wav' };
  assert.equal((await call('/api/voice/transcribe', body)).status, 401);
  const session = (await call('/auth/register', { email: 'voice@example.test', name: 'Voice', password: 'strong test password 123' })).data;
  assert.equal((await call('/api/voice/transcribe', body, session.accessToken)).status, 403);
  await state.db.collection('api_users').updateOne({ email: 'voice@example.test' }, { $set: { tier: 'musify' } });
  assert.equal((await call('/api/voice/capabilities', null, session.accessToken)).data.cloud, true);
  const result = await call('/api/voice/transcribe', body, session.accessToken); assert.equal(result.status, 200); assert.equal(result.data.text, 'Musify pause'); assert(!JSON.stringify(result).includes('test-only-not-real'));
});
