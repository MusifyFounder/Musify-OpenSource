import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackResolution } from '../src/services/playbackResolution.mjs';
import { createResolver } from '../server/resolver.mjs';
test('aborting a playback request rejects immediately, discards late leases and caches the next track', async () => {
  const pending = new Map(), released = [];
  const cache = createPlaybackResolution({ load: (id, signal) => new Promise(resolve => pending.set(id, { resolve, signal })), release: id => released.push(id) });
  const old = new AbortController(); cache.begin('first'); const first = cache.resolve('first', old.signal); const rejected = assert.rejects(first, { name: 'AbortError' });
  await Promise.resolve(); old.abort(); cache.begin('second'); await rejected;
  const second = cache.resolve('second'); await Promise.resolve();
  pending.get('first').resolve({ success: true, streamId: 'old-lease', streamUrl: 'https://example.test/old' });
  pending.get('second').resolve({ success: true, streamId: 'new-lease', streamUrl: 'https://example.test/new' });
  const value = await second; await new Promise(resolve => setImmediate(resolve));
  assert.equal(cache.peek('first'), undefined); assert.equal(cache.peek('second'), value); assert.deepEqual(released, ['old-lease']);
  assert.equal(await cache.resolve('second'), value); cache.clear(); assert(released.includes('new-lease'));
});
test('resolver cancels superseded extraction instead of entering client fallbacks; repeat hits stay cached', async () => {
  let oldSignal, calls = 0, clients = 0;
  const resolver = createResolver({ createClient: async () => { clients++; throw Error('Unexpected fallback'); }, logger: { warn() {} },
    runYtDlp: async (_path, args, { signal }) => {
      calls++; const id = new URL(args.at(-1)).searchParams.get('v');
      if (id === 'aaaaaaaaaaa') return new Promise((_resolve, reject) => { oldSignal = signal; signal.addEventListener('abort', () => reject(signal.reason), { once: true }); });
      return { stdout: JSON.stringify({ id, url: 'https://media.googlevideo.com/audio', vcodec: 'none', acodec: 'aac', ext: 'm4a', duration: 180 }) };
    } });
  const first = resolver.resolveTrack('aaaaaaaaaaa', { scope: 'listener-a' }); const rejected = assert.rejects(first, { name: 'AbortError' });
  while (!oldSignal) await new Promise(resolve => setImmediate(resolve));
  const next = await resolver.resolveTrack('bbbbbbbbbbb', { scope: 'listener-a' }); await rejected;
  assert(oldSignal.aborted); assert.equal(next.videoId, 'bbbbbbbbbbb'); assert.equal(clients, 0);
  const began = performance.now(); for (let i = 0; i < 100; i++) await resolver.resolveTrack('bbbbbbbbbbb', { scope: 'listener-a' });
  assert.equal(calls, 2); assert((performance.now() - began) / 100 < 5);
});
test('one listener switching tracks does not cancel another listener sharing the same extraction', async () => {
  let finish, sharedSignal;
  const resolver = createResolver({ logger: { warn() {} }, runYtDlp: async (_path, args, { signal }) => {
    const id = new URL(args.at(-1)).searchParams.get('v');
    const result = { stdout: JSON.stringify({ id, url: 'https://media.googlevideo.com/audio', vcodec: 'none', acodec: 'aac', ext: 'm4a' }) };
    if (id === 'aaaaaaaaaaa') return new Promise(resolve => { sharedSignal = signal; finish = () => resolve(result); });
    return result;
  } });
  const old = resolver.resolveTrack('aaaaaaaaaaa', { scope: 'account-a' }); const rejected = assert.rejects(old, { name: 'AbortError' });
  const shared = resolver.resolveTrack('aaaaaaaaaaa', { scope: 'account-b' });
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  await resolver.resolveTrack('bbbbbbbbbbb', { scope: 'account-a' }); await rejected;
  assert.equal(sharedSignal.aborted, false); finish(); assert.equal((await shared).videoId, 'aaaaaaaaaaa');
});
test('switching cancels an unfinished native transfer but preserves finished cached audio', async () => {
  const released = [];
  const cache = createPlaybackResolution({ load: async id => ({ success: true, streamId: id, streamUrl: 'https://example.test/audio' }), release: id => released.push(id), cancel: async value => value.streamId === 'partial' ? { releasedStreamId: 'partial' } : { success: true } });
  await cache.resolve('finished'); await cache.resolve('partial'); await cache.begin('next');
  assert(cache.peek('finished')); assert.equal(cache.peek('partial'), undefined); assert.deepEqual(released, ['partial']); cache.clear();
});

test('switching retains browser cache entries and expires them after thirty minutes', async () => {
  let clock = 0, calls = 0;
  const cache = createPlaybackResolution({ now: () => clock, load: async () => { calls++; return { success: true, streamUrl: 'https://example.test/audio' }; } });
  const first = await cache.resolve('first'); await cache.begin('second');
  assert.equal(await cache.resolve('first'), first); assert.equal(calls, 1);
  clock = 1800000; assert.equal(cache.peek('first'), undefined);
  await cache.resolve('first'); assert.equal(calls, 2); cache.clear();
});
