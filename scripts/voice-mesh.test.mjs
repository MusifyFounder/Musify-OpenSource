import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import { createVoiceMesh } from '../src/services/voiceMesh.mjs';
const { voiceIceServers } = createRequire(import.meta.url)('../electron/voiceSignaling.cjs');
test('voice ICE includes independent STUN servers and optional server-generated TURN credentials', () => {
  assert.equal(voiceIceServers({})[0].urls.length, 3);
  const relay = voiceIceServers({ TURN_URLS: 'turn:relay.example.test:3478,https://not-a-turn-server', TURN_SECRET: 'test-only-secret' })[1];
  assert.deepEqual(relay.urls, ['turn:relay.example.test:3478']);
  assert.equal(relay.credential, createHmac('sha1', 'test-only-secret').update(relay.username).digest('base64'));
  assert(!JSON.stringify(relay).includes('test-only-secret'));
});
test('cancelling voice while microphone permission is pending stops the eventual track', async t => {
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window'), priorNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let release, started, stopped = 0, closed = 0;
  const capturing = new Promise(resolve => { started = resolve; });
  class AudioContext { resume() { return Promise.resolve(); } close() { closed++; return Promise.resolve(); } }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: () => { started(); return new Promise(resolve => { release = resolve; }); } } } });
  t.after(() => { if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow); else delete globalThis.window; if (priorNavigator) Object.defineProperty(globalThis, 'navigator', priorNavigator); else delete globalThis.navigator; });
  const socket = new EventEmitter(); socket.connected = true; socket.id = 'self';
  const voice = createVoiceMesh({ socket });
  const pending = voice.prepare(); await capturing; voice.leave();
  release({ getTracks: () => [{ stop() { stopped++; } }] });
  await assert.rejects(pending, { name: 'AbortError' }); voice.destroy();
  assert.equal(stopped, 1); assert.equal(closed, 1); assert.equal(socket.eventNames().length, 0);
});
