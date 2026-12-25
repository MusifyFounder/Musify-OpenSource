import test from 'node:test';
import assert from 'node:assert/strict';
import { createAndroidCloudReadiness } from '../src/platform/androidCloud.mjs';

test('Android waits through a cold edge response and shares the readiness probe', async () => {
  let calls = 0;
  const wait = createAndroidCloudReadiness('https://service.example', {
    retryMs: 0,
    async fetcher(url, options) {
      assert.equal(url, 'https://service.example/health');
      assert.equal(options.cache, 'no-store');
      calls++;
      if (calls === 1) throw new DOMException('Timed out', 'TimeoutError');
      if (calls === 2) return new Response('<html>Starting</html>');
      return Response.json({ status: 'ok', database: 'ready' });
    },
  });
  const first = wait();
  assert.equal(first, wait());
  await first;
  assert.equal(calls, 3);
});

test('Android reports a bounded failure and allows a fresh readiness check', async () => {
  let ready = false;
  const wait = createAndroidCloudReadiness('https://service.example', {
    budgetMs: 30,
    retryMs: 1,
    fetcher: async () => ready
      ? Response.json({ status: 'ok', database: 'ready' })
      : Response.json({ status: 'unavailable' }, { status: 503 }),
  });
  await assert.rejects(wait(), { code: 'CLOUD_STARTUP_TIMEOUT' });
  ready = true;
  await wait();
});
