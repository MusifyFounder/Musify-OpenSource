import { test, expect } from '@playwright/test';
import { mockAPI } from './support/youtubeFixture.mjs';

// Locally generated PCM: this suite does not depend on provider access or music.
const rate = 44100, seconds = 4, wav = Buffer.alloc(44 + rate * seconds * 2);
wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
for (let i = 0; i < rate * seconds; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 80 / rate) * 2500), 44 + i * 2);
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
async function mount(page, resolve = () => ({ success: true, streamUrl: '/media/test-tone', duration_ms: 4000 })) {
  await page.addInitScript(mockAPI);
  await page.route('**/processing-fixture.html', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  await page.route('http://127.0.0.1:8787/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/media/test-tone') return route.fulfill({ contentType: 'audio/wav', headers, body: wav });
    if (path.startsWith('/music/resolve/')) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(await resolve(path.split('/').at(-1))) });
    return route.fulfill({ headers, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/processing-fixture.html');
  await page.evaluate(async () => {
    const runtime = (await import('/@react-refresh')).default;
    runtime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => type => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    const React = (await import('/node_modules/.vite/deps/react.js')).default;
    const main = await (await fetch('/src/main.jsx')).text();
    const renderer = main.match(/from "([^"]*react-dom_client[^"]*)"/)[1];
    const { createRoot } = (await import(renderer)).default;
    const { SpotifyProvider, useSpotify, FX_PRESETS } = await import('/src/context/SpotifyContext.jsx');
    const providerSource = await (await fetch('/src/context/SpotifyContext.jsx')).text();
    const preferencesURL = providerSource.match(/from "([^"]*services\/audioPreferences[^\"]*)"/)[1];
    window.testEQ = (await import(preferencesURL)).useAudioPreferences;
    function Probe() { window.testPlayer = useSpotify(); window.testPresets = FX_PRESETS; return React.createElement('button', { onClick: () => window.testPlayer.resumeAudioProcessing() }, 'Wake audio'); }
    createRoot(document.body.appendChild(document.createElement('div'))).render(React.createElement(SpotifyProvider, null, React.createElement(Probe)));
  });
  await expect.poll(() => page.evaluate(() => !!window.testPlayer?.audioElementRef.current)).toBe(true);
  await page.getByRole('button', { name: 'Wake audio' }).click();
}
for (const preset of ['Deep Bass Boost', 'Slowed + Reverb', 'Arena Reverb', 'Nightcore', 'Telephone / Lo-Fi']) {
  test(`${preset} is prepared before the first audible direct sample`, async ({ page }) => {
    await mount(page);
    await page.evaluate(name => window.testPlayer.applyFxPreset(window.testPresets.find(p => p.name === name)), preset);
    const result = await page.evaluate(async () => {
      const p = window.testPlayer, audio = p.audioElementRef.current, nodes = p.fxNodesRef.current;
      const output = [];
      audio.addEventListener('playing', () => output.push({ embedded: audio.hybrid.embedded, rate: audio.playbackRate, bass: nodes.bass.gain.value, wet: nodes.wetGain.gain.value, impulse: !!nodes.convolver.buffer, context: nodes.ctx.state }), { once: true });
      await p.playTrack({ id: 'aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', name: 'Local test tone', source: 'youtube' });
      const result = { output, preset: window.testPlayer.fxState, iframeLoads: window.ytInstances.reduce((sum,p) => sum+(p.loads||0),0) };
      audio.pause(); return result;
    });
    expect(result.output).toHaveLength(1);
    expect(result.output[0]).toMatchObject({ embedded: false, context: 'running' });
    expect(result.output[0].rate).toBeCloseTo(result.preset.playbackRate,5);
    expect(result.output[0].bass).toBeCloseTo(result.preset.bass,5);
    expect(result.output[0].wet).toBeCloseTo(result.preset.reverbWet,5);
    expect(result.output[0].impulse).toBe(true);
    expect(result.iframeLoads).toBe(0);
  });
}
test('custom EQ and latest preset win while resolution is pending; pause prevents late autoplay', async ({ page }) => {
  let release;
  await mount(page, () => new Promise(resolve => { release = resolve; }));
  await page.evaluate(async () => {
    window.testEQ.getState().setEqualizer([6,4,2,0,0,0,0,0,0,0]);
    window.pendingTrack = window.testPlayer.playTrack({id:'aaaaaaaaaaa',videoId:'aaaaaaaaaaa',name:'Pending tone',source:'youtube'});
  });
  await expect.poll(() => typeof release).toBe('function');
  await page.evaluate(() => { window.testPlayer.applyFxPreset(window.testPresets.find(p => p.name==='Nightcore')); window.testPlayer.togglePlay(); });
  release({success:true,streamUrl:'/media/test-tone',duration_ms:4000});
  await page.evaluate(() => window.pendingTrack);
  expect(await page.evaluate(() => ({paused:window.testPlayer.audioElementRef.current.paused,loads:window.ytInstances.reduce((n,p)=>n+(p.loads||0),0)}))).toEqual({paused:true,loads:0});
});
test('restricted processing stays silent and preserves the selected preset', async ({ page }) => {
  await mount(page, () => ({success:false,fallbackToIframe:true,error:'Direct playback restricted'}));
  const result = await page.evaluate(async () => {
    const p=window.testPlayer; p.applyFxPreset(window.testPresets.find(p=>p.name==='Nightcore'));
    await p.playTrack({id:'aaaaaaaaaaa',videoId:'aaaaaaaaaaa',name:'Restricted',source:'youtube'});
    return {paused:p.audioElementRef.current.paused,loads:window.ytInstances.reduce((n,p)=>n+(p.loads||0),0)};
  });
  expect(result).toEqual({paused:true,loads:0});
  await expect.poll(() => page.evaluate(() => window.testPlayer.audioProcessingStatus)).toContain('unavailable');
  expect(await page.evaluate(() => window.testPlayer.fxState.presetName)).toBe('Nightcore');
});
test('offline rendering proves selected bass gain changes the signal from its first processing block', async ({ page }) => {
  await mount(page);
  const result = await page.evaluate(async () => {
    const { applyAudioState } = await import('/src/services/applyAudioState.mjs');
    async function render(bass) {
      const ctx = new OfflineAudioContext(1,4410,44100), source=ctx.createOscillator(), filter=ctx.createBiquadFilter();
      source.frequency.value=60; filter.type='lowshelf'; filter.frequency.value=120; source.connect(filter);filter.connect(ctx.destination);
      applyAudioState({ctx,bass:filter},{isEnabled:true,bass},{eqEnabled:false});source.start();
      const data=(await ctx.startRendering()).getChannelData(0);
      return Math.sqrt(data.slice(128,512).reduce((sum,value)=>sum+value*value,0)/384);
    }
    return {flat:await render(0),boosted:await render(12)};
  });
  expect(result.boosted/result.flat).toBeGreaterThan(2);
});
test('custom EQ, cached replays, live controls, seeks and queued transitions keep one prepared graph', async ({ page }) => {
  let resolutions=0;
  await mount(page,()=>{resolutions++;return{success:true,streamUrl:'/media/test-tone',duration_ms:4000};});
  await page.evaluate(async()=>{
    window.testEQ.getState().setEqualizer([6,4,2,0,0,0,0,0,0,0]);
    const p=window.testPlayer; window.originalGraph=p.fxNodesRef.current;
    await p.playTrack({id:'aaaaaaaaaaa',videoId:'aaaaaaaaaaa',name:'Tone A',source:'youtube'});
  });
  expect(await page.evaluate(()=>window.testPlayer.fxNodesRef.current.eqBands[0].gain.value)).toBeCloseTo(6,5);
  await page.evaluate(()=>window.testPlayer.setFxBand('bass',8));
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.fxNodesRef.current.bass.gain.value)).toBeGreaterThan(7.9);
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.currentTrack?.id)).toBe('aaaaaaaaaaa');
  await page.evaluate(()=>window.testPlayer.seekTo(1500));
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.audioElementRef.current.currentTime)).toBeGreaterThanOrEqual(1.5);
  await page.evaluate(async()=>{window.testPlayer.changeVolume(.37);await window.testPlayer.togglePlay();});
  expect(await page.evaluate(()=>window.testPlayer.audioElementRef.current.paused)).toBe(true);
  await page.evaluate(()=>window.testPlayer.togglePlay());
  expect(await page.evaluate(()=>window.testPlayer.audioElementRef.current.currentTime)).toBeGreaterThanOrEqual(1.5);
  expect(await page.evaluate(()=>window.testPlayer.audioElementRef.current.volume)).toBeCloseTo(.37,5);
  await page.evaluate(()=>window.testPlayer.playTrack({id:'aaaaaaaaaaa',videoId:'aaaaaaaaaaa',name:'Tone A',source:'youtube'}));
  expect(resolutions).toBe(1);
  expect(await page.evaluate(()=>window.testPlayer.fxNodesRef.current===window.originalGraph)).toBe(true);
  await page.evaluate(()=>window.testPlayer.addToQueue({id:'bbbbbbbbbbb',videoId:'bbbbbbbbbbb',name:'Tone B',source:'youtube'}));
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.userQueue.length)).toBe(1);
  await page.evaluate(()=>window.testPlayer.audioElementRef.current.dispatchEvent(new Event('ended')));
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.currentTrack?.name)).toBe('Tone B');
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.audioElementRef.current.paused)).toBe(false);
  expect(await page.evaluate(()=>window.testPlayer.fxNodesRef.current===window.originalGraph)).toBe(true);
  await page.evaluate(()=>window.testPlayer.audioElementRef.current.pause());
});
test('an intentional live effect change pauses the dry iframe before direct processing takes ownership', async ({ page }) => {
  await mount(page);
  await page.evaluate(()=>window.testPlayer.playTrack({id:'aaaaaaaaaaa',videoId:'aaaaaaaaaaa',name:'Live change',source:'youtube'}));
  expect(await page.evaluate(()=>window.testPlayer.audioElementRef.current.hybrid.embedded)).toBe(true);
  const pausedImmediately=await page.evaluate(()=>{
    window.testPlayer.applyFxPreset(window.testPresets.find(p=>p.name==='Nightcore'));
    return window.ytInstances.at(-1).state===2;
  });
  expect(pausedImmediately).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.audioElementRef.current.hybrid.embedded)).toBe(false);
  await expect.poll(()=>page.evaluate(()=>window.testPlayer.audioProcessingStatus)).toBe('');
  expect(await page.evaluate(()=>window.ytInstances.at(-1).muted)).toBe(true);
  expect(await page.evaluate(()=>window.testPlayer.audioElementRef.current.playbackRate)).toBeCloseTo(1.25,5);
  await page.evaluate(()=>window.testPlayer.audioElementRef.current.pause());
});

test('Remixer and custom EQ settings survive a reload in their existing account namespace', async ({ page }) => {
  await mount(page);
  await page.evaluate(() => {
    window.testPlayer.applyFxPreset(window.testPresets.find(p => p.name === 'Nightcore'));
    window.testEQ.getState().setEqualizer([6,4,2,0,-1,-2,0,1,2,3]);
  });
  await expect.poll(() => page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.endsWith(':remixer-preferences'));
    return JSON.parse(localStorage.getItem(key) || '{}').presetName;
  })).toBe('Nightcore');
  await mount(page);
  expect(await page.evaluate(() => window.testPlayer.fxState.presetName)).toBe('Nightcore');
  expect(await page.evaluate(() => window.testEQ.getState().equalizer)).toEqual([6,4,2,0,-1,-2,0,1,2,3]);
  expect(await page.evaluate(() => window.testEQ.getState().eqEnabled)).toBe(true);
});
