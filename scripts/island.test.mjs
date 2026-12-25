import test from 'node:test';
import assert from 'node:assert/strict';
import { threeBandLevels } from '../shared/islandLayout.mjs';
test('three-bar meter uses normalized bass/mid/high samples and has a quiet resting baseline', () => {
  assert.deepEqual(threeBandLevels(new Uint8Array(32)), [.12, .12, .12]);
  assert.deepEqual(threeBandLevels(new Uint8Array(32).fill(255)), [1, 1, 1]);
  const samples = new Uint8Array(32); samples.fill(255, 5, 13);
  assert.deepEqual(threeBandLevels(samples), [.12, 1, .12]);
  assert.deepEqual(threeBandLevels([]), [.12, .12, .12]);
});
