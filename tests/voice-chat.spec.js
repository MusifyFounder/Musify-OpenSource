import { test, expect } from '@playwright/test';
import { fork } from 'node:child_process';
import { once } from 'node:events';
let server, url;
test.beforeAll(async () => {
  server = fork(new URL('./support/voiceServerFixture.cjs', import.meta.url), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  server.stderr.on('data', data => console.log('Voice fixture server:', data.toString()));
  const [ready] = await once(server, 'message'); url = ready.url;
  const probe = await fetch(url + '/socket.io/?EIO=4&transport=polling'); if (!probe.ok) throw Error('Voice fixture HTTP connection failed');
});
test.afterAll(async () => { if (server?.connected) { server.send('close'); await once(server, 'exit'); } });
async function participant(browser, name) {
  const context = await browser.newContext({ permissions: ['local-network-access'] });
  const page = await context.newPage();
  page.on('pageerror', error => console.log('Voice fixture runtime:', error.message));
  page.on('console', message => { if (message.type() === 'error') console.log('Voice fixture browser:', message.text()); });
  await page.route('**/__voice_fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><button id="join">Join</button>' }));
  await page.goto('/__voice_fixture');
  await page.evaluate(async ({ url, name }) => {
    window.voiceErrors = []; window.voicePeers = []; window.voiceVolumes = {}; window.voiceCaptures = []; window.voiceGains = []; window.voiceProbes = []; window.voicePCs = []; window.voiceTrace=[];
    const RealPC = RTCPeerConnection;
    window.RTCPeerConnection = class extends RealPC { constructor(...args) { super(...args); window.voicePCs.push(this); } };
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function() { const gain = createGain.call(this); window.voiceGains.push(gain); const probe = this.createAnalyser(); probe.fftSize = 512; gain.connect(probe); window.voiceProbes.push(probe); return gain; };
    navigator.mediaDevices.getUserMedia = async constraints => {
      const ctx = new AudioContext(), osc = ctx.createOscillator(), destination = ctx.createMediaStreamDestination();
      osc.frequency.value = name === 'alice' ? 440 : name === 'bob' ? 660 : 880;
      osc.connect(destination); osc.start(); await ctx.resume();
      const stream = destination.stream, track = stream.getAudioTracks()[0], stop = track.stop.bind(track);
      track.stop = () => { stop(); osc.stop(); void ctx.close(); };
      window.voiceCaptures.push({ constraints, track }); return stream;
    };
    const source = await (await fetch('/src/services/socialSocket.mjs')).text();
    const moduleURL = source.match(/from "([^"]*socket__io-client[^\"]*|[^\"]*socket_io-client[^\"]*)"/)[1];
    const { io } = await import(moduleURL);
    const { createVoiceMesh, voiceRequest } = await import('/src/services/voiceMesh.mjs');
    const socket = window.voiceSocket = io(url, { transports: ['websocket'], auth: { fixtureToken: name } });
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    // Deliberately deliver ICE before offers and generate simultaneous offers.
    const emit = socket.emit.bind(socket);
    const trace = (direction,event,payload) => { if(['vc:offer','vc:answer','vc:ice-candidate'].includes(event)) window.voiceTrace.push({direction,event,from:payload.fromSocketId,to:payload.targetSocketId,ufrag:payload.candidate?.usernameFragment || payload.description?.sdp?.match(/a=ice-ufrag:(.*)/)?.[1]?.trim()}); };
    socket.onAny((event,payload)=>trace('in',event,payload));
    socket.emit = (event, ...args) => { trace('out',event,args[0]); if (event === 'vc:offer') { setTimeout(() => emit(event, ...args), 100); return socket; } return emit(event, ...args); };
    window.voiceRequest = (event, payload) => voiceRequest(socket, event, payload);
    window.voiceMesh = createVoiceMesh({ socket,
      getVolume: id => window.voiceVolumes[id] ?? 1,
      saveVolume: (id, value) => { window.voiceVolumes[id] = value; },
      onPeers: value => { window.voicePeers = value; }, onStatus: value => { window.voiceStatus = value; },
      onError: value => window.voiceErrors.push(value), onLocalState: value => { window.voiceLocalState = value; },
    });
    socket.on('call:incoming', value => { window.voiceInvitation = value; });
    socket.on('call:ended', () => window.voiceMesh.leave());
    document.getElementById('join').onclick = () => { window.voiceJoined = window.voiceMesh.join(window.voiceRoom); };
  }, { url, name });
  return { page, context };
}
async function join(page, room) {
  await page.evaluate(room => { window.voiceRoom = room; }, room);
  await page.click('#join'); await page.evaluate(() => window.voiceJoined);
}
async function mountCallUI(page, name) {
  await page.evaluate(async ({ url, name }) => {
    window.voiceMesh.destroy();
    const Refresh = (await import('/@react-refresh')).default; Refresh.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;
    const source = await (await fetch('/src/main.jsx')).text(), reactURL = source.match(/from "([^"]*react\.js[^"]*)"/)[1];
    const { default: React } = await import(reactURL);
    const { default: ReactDOM } = await import(source.match(/from "([^"]*react-dom_client[^"]*)"/)[1]);
    const { platformBridge } = await import('/src/platform/platformBridge.js'); platformBridge.socialUrl = url; platformBridge.getSessionToken = async () => name;
    const { useSocialStore } = await import('/src/store/useSocialStore.js');
    const { useAuthStore } = await import('/src/store/useAuthStore.js');
    useAuthStore.setState({ user: { _id: name, email: `${name}@example.test`, name, accessToken: name }, isLoggedIn: true, subscriptionTier: 'musify' });
    useSocialStore.setState({ socket: window.voiceSocket, socketIdentity: `${name}@example.test`, isConnected: true });
    // Follow the panel's current dependency URLs after HMR to share both contexts.
    const panelSource = await (await fetch('/src/components/ActiveCallPanel.jsx')).text();
    const hookURL = panelSource.match(/from "([^"]*hooks\/useWebRTC[^\"]*)"/)[1];
    const hookSource = await (await fetch(hookURL)).text();
    const contextURL = hookSource.match(/from "([^"]*WebRTCContext[^\"]*)"/)[1];
    const contextSource = await (await fetch(contextURL)).text();
    const providerURL = contextSource.match(/from "([^"]*SpotifyContext[^\"]*)"/)[1];
    const { SpotifyProvider } = await import(providerURL);
    const { WebRTCProvider, useWebRTC } = await import(contextURL);
    const { default: Panel } = await import('/src/components/ActiveCallPanel.jsx');
    function Probe() { const voice = useWebRTC(); window.voiceUI = voice; return React.createElement(React.Fragment, null, React.createElement('button', { onClick: () => voice.startCall({ targetUserId: 'bob', targetName: 'Bob' }) }, 'Call Bob'), React.createElement(Panel)); }
    const host = document.createElement('div'); document.body.append(host); window.voiceUIRoot = ReactDOM.createRoot(host);
    window.voiceUIRoot.render(React.createElement(SpotifyProvider, null, React.createElement(WebRTCProvider, null, React.createElement(Probe))));
  }, { url, name });
  await expect(page.getByRole('button', { name: 'Call Bob', exact: true })).toBeVisible();
}
test('real two-way friend audio, glare/early ICE, mute/deafen/volume, then three-person group mesh', async ({ browser }) => {
  test.setTimeout(60000);
  const a = await participant(browser, 'alice'), b = await participant(browser, 'bob'), c = await participant(browser, 'cara'), d = await participant(browser, 'outsider');
  try {
    const denied = await d.page.evaluate(async () => { try { await window.voiceRequest('vc:join', { roomId: 'a'.repeat(24) }); return false; } catch (error) { return error.message; } });
    expect(denied).toMatch(/access denied/);
    const call = await a.page.evaluate(() => window.voiceRequest('call:initiate', { targetUserId: 'bob' }));
    await expect.poll(() => b.page.evaluate(() => window.voiceInvitation?.roomId)).toBe(call.roomId);
    await b.page.evaluate(roomId => window.voiceRequest('call:respond', { roomId, accepted: true }), call.roomId);
    await Promise.all([join(a.page, call.roomId), join(b.page, call.roomId)]);
    for (const { page } of [a, b]) {
      await expect.poll(() => page.evaluate(() => window.voicePCs.filter(pc => pc.connectionState === 'connected').length), { timeout: 15000 }).toBe(1);
      try {
      await expect.poll(() => page.evaluate(async () => { const pc = window.voicePCs.find(pc => pc.connectionState === 'connected'); const stats = pc ? [...(await pc.getStats()).values()] : []; const bytes = stats.filter(value => value.type === 'inbound-rtp' && value.kind === 'audio').reduce((sum, value) => sum + (value.bytesReceived || 0), 0); const samples = new Float32Array(512); window.voiceProbes.at(-1)?.getFloatTimeDomainData(samples); const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length); return bytes > 0 ? rms : 0; })).toBeGreaterThan(0);
      } catch (error) { console.log('Voice PCM diagnostics', await page.evaluate(async () => ({ tracks: window.voiceCaptures.map(c => ({ enabled: c.track.enabled, state: c.track.readyState })), peers: window.voicePeers, gains: window.voiceGains.map(g => ({ value: g.gain.value, state: g.context.state })), stats: [...(await window.voicePCs.find(pc => pc.connectionState === 'connected').getStats()).values()].filter(v => /rtp|media-source/.test(v.type)).map(v => ({ type: v.type, kind: v.kind, bytesReceived: v.bytesReceived, bytesSent: v.bytesSent, audioLevel: v.audioLevel, totalAudioEnergy: v.totalAudioEnergy })) }))); throw error; }

      expect(await page.evaluate(() => [...document.querySelectorAll('audio')].every(audio => audio.muted))).toBe(true);
    }
    await a.page.evaluate(() => { window.voiceMesh.setPeerVolume('bob', 1.75); window.voiceMesh.setDeafened(true); });
    await expect.poll(() => a.page.evaluate(() => window.voiceGains.at(-1).gain.value)).toBe(0);
    expect(await a.page.evaluate(() => window.voiceCaptures.at(-1).track.enabled)).toBe(false);
    await a.page.evaluate(() => { window.voiceMesh.setMuted(true); window.voiceMesh.setDeafened(false); });
    await expect.poll(() => a.page.evaluate(() => window.voiceGains.at(-1).gain.value)).toBe(1.75);
    expect(await a.page.evaluate(() => window.voiceCaptures.at(-1).track.enabled)).toBe(false);
    await a.page.evaluate(() => window.voiceMesh.setMuted(false));
    await expect.poll(() => b.page.evaluate(() => window.voicePeers.find(peer => peer.userId === 'alice')?.isMuted)).toBe(false);
    await a.page.evaluate(() => window.voiceMesh.setInput('second-microphone'));
    expect(await a.page.evaluate(() => window.voiceCaptures[0].track.readyState)).toBe('ended');
    expect(await a.page.evaluate(() => window.voiceCaptures.at(-1).constraints.audio.channelCount)).toBe(1);
    await a.page.evaluate(() => window.voiceMesh.leave());
    for (const { page } of [a, b]) await expect.poll(() => page.evaluate(() => window.voiceCaptures.every(value => value.track.readyState === 'ended'))).toBe(true);
    await Promise.all([join(a.page, 'a'.repeat(24)), join(b.page, 'a'.repeat(24)), join(c.page, 'a'.repeat(24))]);
    for (const { page } of [a, b, c]) {
      await expect.poll(() => page.evaluate(() => window.voicePCs.filter(pc => pc.connectionState === 'connected').length), { timeout: 15000 }).toBe(2);
      expect(await page.evaluate(() => window.voicePeers.length)).toBe(3);
      expect(await page.evaluate(() => window.voiceErrors)).toEqual([]);
    }
    const outsider = await d.page.evaluate(async ({ roomId, targetSocketId }) => { try { await window.voiceRequest('vc:offer', { roomId, targetSocketId, description: { type: 'offer', sdp: 'forged' } }); return false; } catch (error) { return error.message; } }, { roomId: 'a'.repeat(24), targetSocketId: await a.page.evaluate(() => window.voiceSocket.id) });
    expect(outsider).toMatch(/access denied/);
  } finally {
    for (const { page, context } of [a, b, c, d]) { await page.evaluate(() => { window.voiceMesh.destroy(); window.voiceSocket.disconnect(); }).catch(() => {}); await context.close(); }
  }
});

test('actual call UI rings, accepts, shows participants, changes controls and releases microphones', async ({ browser }) => {
  test.setTimeout(60000);
  const a = await participant(browser, 'alice'), b = await participant(browser, 'bob');
  try {
    await mountCallUI(a.page, 'alice'); await mountCallUI(b.page, 'bob');
    await a.page.getByRole('button', { name: 'Call Bob', exact: true }).click();
    await expect(b.page.getByRole('region', { name: 'Incoming voice call' })).toBeVisible();
    await b.page.getByRole('button', { name: 'Accept call', exact: true }).click();
    for (const { page } of [a, b]) {
      await expect.poll(() => page.evaluate(() => window.voiceUI?.callStatus), { timeout: 10000 }).toBe('connected');
      await expect(page.getByRole('complementary', { name: 'Voice channel controls' })).toBeVisible();
      try {
        await expect.poll(() => page.evaluate(() => window.voiceUI?.connectionStatus), { timeout:15000 }).toBe('Connected');
      } catch (error) {
        for(const peer of [a,b]) console.log('Call UI diagnostics',await peer.page.evaluate(() => ({id:window.voiceSocket.id,error:window.voiceUI?.error,trace:window.voiceTrace,pcs:window.voicePCs.map(pc=>({state:pc.connectionState,ice:pc.iceConnectionState,signaling:pc.signalingState,local:pc.localDescription?.type,remote:pc.remoteDescription?.type,localCandidates:pc.localDescription?.sdp?.match(/a=candidate:.*/g),remoteCandidates:pc.remoteDescription?.sdp?.match(/a=candidate:.*/g)}))})));
        throw error;
      }
      await expect(page.getByLabel('Voice participants')).toContainText('Speaking');
    }
    await a.page.getByRole('button', { name: 'Deafen audio', exact: true }).click();
    await expect(a.page.getByRole('button', { name: 'Undeafen audio', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await a.page.evaluate(() => window.voiceCaptures.at(-1).track.enabled)).toBe(false);
    await a.page.getByRole('button', { name: 'Undeafen audio', exact: true }).click();
    await a.page.getByRole('button', { name: 'Disconnect call', exact: true }).click();
    for (const { page } of [a, b]) await expect.poll(() => page.evaluate(() => window.voiceCaptures.every(value => value.track.readyState === 'ended'))).toBe(true);
    await expect(b.page.getByLabel('Voice channel controls')).toHaveCount(0);
    await a.page.getByRole('button', { name: 'Call Bob', exact: true }).click();
    await expect(b.page.getByRole('button', { name: 'Decline call', exact: true })).toBeVisible();
    await b.page.getByRole('button', { name: 'Decline call', exact: true }).click();
    await expect.poll(() => a.page.evaluate(() => window.voiceUI?.callStatus)).toBe('idle');
    await a.page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied fixture', 'NotAllowedError'); }; });
    await a.page.getByRole('button', { name: 'Call Bob', exact: true }).click();
    await expect(a.page.getByRole('alert')).toContainText('Microphone permission denied');
    expect(await a.page.evaluate(() => window.voiceCaptures.every(value => value.track.readyState === 'ended'))).toBe(true);
  } finally { for (const { page, context } of [a, b]) { await page.evaluate(() => { window.voiceUIRoot?.unmount(); window.voiceSocket.disconnect(); }).catch(() => {}); await context.close(); } }
});
