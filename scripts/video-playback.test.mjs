import test from 'node:test';
import assert from 'node:assert/strict';
import { attachVideoSync, chooseVideoStream } from '../src/services/videoPlayback.mjs';
import { boundedMediaRange } from '../shared/mediaRange.mjs';

test('adaptive video ranges are bounded, seekable and clipped to the file length', () => {
  assert.equal(boundedMediaRange('bytes=0-', 9000000), 'bytes=0-1048575');
  assert.equal(boundedMediaRange('bytes=8000000-', 9000000), 'bytes=8000000-8999999');
  assert.equal(boundedMediaRange('bytes=0-31', 9000000), 'bytes=0-31');
  assert.equal(boundedMediaRange('bytes=-100', 9000000), 'bytes=8999900-8999999');
  assert.equal(boundedMediaRange(undefined, 1000), 'bytes=0-999');
});

test('quality selection honors device codecs, viewport, manual choice and data-saving', () => {
  const qualities = Object.fromEntries([480, 720, 1080, 1440].map(height => [`${height}p`, [{ height, mimeType: height === 1440 ? 'vp9' : 'h264' }]]));
  const supported = { canPlayType: () => 'probably', height: 900 };
  assert.equal(chooseVideoStream(qualities, 'auto', supported).height, 1080);
  assert.equal(chooseVideoStream(qualities, '1440p', supported).height, 1440);
  assert.equal(chooseVideoStream(qualities, 'auto', { ...supported, saveData: true }).height, 480);
  assert.equal(chooseVideoStream(qualities, 'auto', { ...supported, downlink: 2 }).height, 720);
  assert.equal(chooseVideoStream(qualities, '1440p', { ...supported, canPlayType: mime => mime === 'h264' ? 'probably' : '' }).height, 1080);
});

test('video follows the master audio without writing to its time, source or playback state', async t => {
  const audio = Object.assign(new EventTarget(), { currentTime: 12, duration: 100, paused: false, ended: false, seeking: false, playbackRate: 1.25 });
  const video = Object.assign(new EventTarget(), { currentTime: 2, duration: 100, paused: true, readyState: 4,
    play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } });
  const detach = attachVideoSync(audio, video);
  t.after(detach);
  assert.equal(video.currentTime, 12); assert.equal(video.muted, true); assert.equal(video.playbackRate, 1.25);
  video.currentTime = 11.9; audio.dispatchEvent(new Event('timeupdate')); assert.equal(video.currentTime, 11.9);
  video.currentTime = 11.6; audio.dispatchEvent(new Event('timeupdate')); assert.equal(video.currentTime, 12);
  audio.currentTime = 55; audio.dispatchEvent(new Event('seeking')); assert.equal(video.currentTime, 55);
  audio.paused = true; audio.dispatchEvent(new Event('pause')); assert.equal(video.paused, true);
  await new Promise(resolve => setImmediate(resolve));
  audio.paused = false; audio.dispatchEvent(new Event('play')); assert.equal(video.paused, false);
  audio.dispatchEvent(new Event('waiting')); assert.equal(video.paused, true);
  assert.equal(audio.currentTime, 55); assert.equal(audio.playbackRate, 1.25); assert.equal(audio.paused, false);
  detach(); audio.currentTime = 70; audio.dispatchEvent(new Event('timeupdate')); assert.equal(video.currentTime, 55);
});
