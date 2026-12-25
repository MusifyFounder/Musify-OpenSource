import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAudioState, prepareAudioPlayback } from '../src/services/applyAudioState.mjs';
import { createRequire } from 'node:module';
const { allowAudioPermission } = createRequire(import.meta.url)('../shared/audioPermissions.cjs');
const parameter = () => ({ value: null, calls: [], cancelScheduledValues(time) { this.calls.push(['cancel', time]); }, setValueAtTime(value, time) { this.value = value; this.calls.push(['set', value, time]); } });
test('playback readiness awaits context resume and reapplies the latest settings before returning', async () => {
  let resume, fx = { isEnabled: true, bass: 4, playbackRate: 1, preservesPitch: true };
  const ctx = { state: 'suspended', currentTime: 0, resume: () => new Promise(resolve => { resume = () => { ctx.state = 'running'; resolve(); }; }) };
  const nodes = { ctx, bass: { gain: parameter() } }, audio = {};
  const ready = prepareAudioPlayback({ audio, nodes, snapshot: () => ({ fx, eq: {eqEnabled:false}, volume:.42 }) });
  assert.equal(audio.volume, undefined);
  fx = { ...fx, bass: 12, playbackRate: .85, preservesPitch: false }; resume(); await ready;
  assert.equal(nodes.bass.gain.value, 12); assert.equal(audio.volume,.42); assert.equal(audio.playbackRate,.85); assert.equal(audio.preservesPitch,false);
});
test('superseded preparation and unavailable processing never authorize audible playback', async () => {
  const snapshot = () => ({fx:{isEnabled:true,bass:8},eq:{eqEnabled:false},volume:.5});
  await assert.rejects(prepareAudioPlayback({audio:{},nodes:null,snapshot}),/unavailable/);
  await assert.rejects(prepareAudioPlayback({audio:{},nodes:null,snapshot,isCurrent:()=>false}), {name:'AbortError'});
});
test('track startup applies EQ/remixer gain synchronously and bypass restores unity dry with zero wet/echo', () => {
  const nodes = { ctx: { currentTime: 17 }, eqBands: Array.from({ length: 10 }, () => ({ gain: parameter() })), specialFilter: { type: 'lowpass', frequency: parameter(), Q: parameter() } };
  for (const name of ['preamp', 'bass', 'mid', 'treble', 'air', 'dryGain', 'wetGain', 'echoGain', 'masterFx', 'inputGain']) nodes[name] = { gain: parameter() };
  applyAudioState(nodes, { isEnabled: true, bass: 6, preamp: 1.2, reverbWet: .4, echoWet: .2 }, { eqEnabled: true, equalizer: Array(10).fill(3) });
  assert.equal(nodes.bass.gain.value, 6); assert.equal(nodes.preamp.gain.value, 1.2); assert.equal(nodes.eqBands[0].gain.value, 3);
  applyAudioState(nodes, { isEnabled: false, preamp: .2, bass: 18, reverbWet: .8, echoWet: 1 }, { eqEnabled: false });
  for (const name of ['preamp', 'masterFx', 'inputGain', 'dryGain']) assert.equal(nodes[name].gain.value, 1);
  for (const name of ['bass', 'mid', 'treble', 'air', 'wetGain', 'echoGain']) assert.equal(nodes[name].gain.value, 0);
  assert.equal(nodes.specialFilter.type, 'allpass'); assert.equal(nodes.eqBands[0].gain.value, 0);
  assert(nodes.dryGain.gain.calls.every(call => call.at(-1) === 17));
});
test('trusted main window can use microphones, speakers and loopback signaling; remote/child frames cannot', () => {
  for (const permission of ['media', 'speaker-selection', 'local-network-access', 'loopback-network', 'local-network']) {
    assert(allowAudioPermission({ permission, mainUrl: 'file:///app/index.html', requestingUrl: 'file://', isMainFrame: true, mediaTypes: ['audio'] }));
    assert(!allowAudioPermission({ permission, mainUrl: 'file:///app/index.html', requestingUrl: 'https://www.youtube.com/', isMainFrame: false }));
  }
  assert(!allowAudioPermission({ permission: 'media', mainUrl: 'file:///app/index.html', requestingUrl: 'file://', isMainFrame: true, mediaTypes: ['video'] }));
});
