export const VOICE_ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
export function voiceRequest(socket, event, payload, timeout = 8000) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(Error('The social service is disconnected. Reconnect before joining voice.'));
    const timer = setTimeout(() => reject(Error(`Voice request timed out (${event}).`)), timeout);
    socket.emit(event, payload, result => { clearTimeout(timer); if (result?.success) resolve(result); else reject(Error(result?.error || `Voice request failed (${event}).`)); });
  });
}
export function createVoiceMesh({ socket, getVolume = () => 1, saveVolume = () => {}, onPeers = () => {}, onStatus = () => {}, onError = () => {}, onLocalState = () => {} }) {
  let roomId = null, stream = null, context = null, localMeter, meterTimer, generation = 0, destroyed = false, preparing, muted = false, deafened = false, speaking = false, inputId = '', outputId = '', iceServers = VOICE_ICE_SERVERS;
  let roster = [], lastStateSent = 0, joining = false, queuedSignals = [];
  const peers = new Map(), handlers = [];
  const listen = (event, handler) => { socket.on(event, handler); handlers.push([event, handler]); };
  const fail = error => { if (!destroyed) onError(error?.message || String(error)); };
  const report = () => onPeers(roster.map(profile => ({ ...profile, isLocal: profile.socketId === socket.id, connectionState: profile.socketId === socket.id ? 'connected' : peers.get(profile.socketId)?.pc.connectionState || 'connecting', isSpeaking: profile.socketId === socket.id ? speaking : peers.get(profile.socketId)?.speaking || profile.isSpeaking, volume: getVolume(profile.userId) })));
  const emit = (event, payload) => { if (roomId && socket.connected) socket.emit(event, { roomId, ...payload }); };
  const sendState = () => { emit('vc:state-update', { isMuted: muted || deafened, isDeafened: deafened, isSpeaking: speaking && !muted && !deafened }); onLocalState({ isMuted: muted, isDeafened: deafened, isSpeaking: speaking }); };
  function meter(media) {
    const source = context.createMediaStreamSource(media), analyser = context.createAnalyser(); analyser.fftSize = 512; source.connect(analyser);
    return { source, analyser, samples: new Float32Array(512), until: 0 };
  }
  const level = value => {
    value.analyser.getFloatTimeDomainData(value.samples);
    const rms = Math.sqrt(value.samples.reduce((sum, sample) => sum + sample * sample, 0) / value.samples.length);
    if (rms > .015) value.until = performance.now() + 250;
    return performance.now() < value.until;
  };
  function startMeter() {
    clearInterval(meterTimer);
    meterTimer = setInterval(() => {
      let changed = false;
      const next = !!localMeter && !muted && !deafened && level(localMeter);
      if (next !== speaking && performance.now() - lastStateSent >= 500) { speaking = next; lastStateSent = performance.now(); sendState(); changed = true; }
      for (const peer of peers.values()) if (peer.meter) { const next = level(peer.meter); if (next !== peer.speaking) { peer.speaking = next; changed = true; } }
      if (changed) report();
    }, 100);
  }
  async function capture(deviceId) {
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(deviceId && { deviceId: { exact: deviceId } }) }, video: false });
  }
  async function prepare() {
    if (destroyed) throw Error('Voice session closed.');
    if (stream) { await context.resume(); return stream; }
    if (preparing) return preparing;
    const epoch = generation;
    const pending = (async () => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      context ||= new AudioCtx({ latencyHint: 'interactive' }); await context.resume();
      const media = await capture(inputId);
      if (destroyed || generation !== epoch) { media.getTracks().forEach(track => track.stop()); throw new DOMException('Voice join cancelled', 'AbortError'); }
      stream = media; stream.getAudioTracks().forEach(track => { track.enabled = !muted && !deafened; });
      localMeter = meter(stream); startMeter();
      if (outputId) await setOutput(outputId);
      return stream;
    })().finally(() => { if (preparing === pending) preparing = null; });
    preparing = pending; return pending;
  }
  function closePeer(id) {
    const peer = peers.get(id); if (!peer) return;
    peers.delete(id); clearTimeout(peer.restart);
    peer.pc.ontrack = null; peer.pc.onicecandidate = null; peer.pc.onnegotiationneeded = null; peer.pc.onconnectionstatechange = null; peer.pc.close();
    peer.meter?.source.disconnect(); peer.gain?.disconnect();
    if (peer.anchor) { peer.anchor.pause(); peer.anchor.srcObject = null; peer.anchor.remove(); }
  }
  function createPeer(id) {
    if (id === socket.id || peers.has(id)) return peers.get(id);
    const pc = new RTCPeerConnection({ iceServers });
    const peer = { pc, polite: socket.id.localeCompare(id) > 0, makingOffer: false, ignoreOffer: false, settingAnswer: false, candidates: [], chain: Promise.resolve(), speaking: false, restarts: 0 };
    peers.set(id, peer);
    for (const track of stream?.getAudioTracks() || []) pc.addTrack(track, stream);
    pc.onnegotiationneeded = async () => {
      try { peer.makingOffer = true; await pc.setLocalDescription(); if (roomId && pc.signalingState !== 'closed') emit(pc.localDescription.type === 'offer' ? 'vc:offer' : 'vc:answer', { targetSocketId: id, description: pc.localDescription.toJSON() }); }
      catch (error) { if (pc.signalingState !== 'closed') fail(error); }
      finally { peer.makingOffer = false; }
    };
    pc.onicecandidate = ({ candidate }) => { if (candidate) emit('vc:ice-candidate', { targetSocketId: id, candidate: candidate.toJSON() }); };
    pc.ontrack = ({ streams, track }) => {
      if (peer.anchor || !context) return;
      const remote = streams[0] || new MediaStream([track]);
      const anchor = peer.anchor = document.createElement('audio'); anchor.autoplay = true; anchor.muted = true; anchor.style.display = 'none'; anchor.srcObject = remote; document.body.append(anchor);
      void anchor.play().catch(fail);
      peer.meter = meter(remote); peer.gain = context.createGain();
      const profile = roster.find(value => value.socketId === id);
      peer.gain.gain.setValueAtTime(deafened ? 0 : getVolume(profile?.userId), context.currentTime);
      peer.meter.source.connect(peer.gain); peer.gain.connect(context.destination);
      void context.resume().catch(fail); report();
    };
    pc.onconnectionstatechange = () => {
      report();
      const states = [...peers.values()].map(value => value.pc.connectionState);
      onStatus(states.some(state => state === 'disconnected' || state === 'failed') ? 'Reconnecting' : states.some(state => state === 'connected') ? 'Connected' : 'Connecting…');
      if (['disconnected', 'failed'].includes(pc.connectionState) && !peer.restart) peer.restart = setTimeout(() => {
        peer.restart = null;
        if (!roomId || pc.connectionState === 'closed' || pc.connectionState === 'connected') return;
        if (++peer.restarts <= 3) pc.restartIce(); else fail(Error('A peer could not reconnect. A TURN relay may be needed on this network.'));
      }, 2000);
    };
    return peer;
  }
  function handleSignal({ roomId: incomingRoom, fromSocketId, description, candidate }) {
    if (joining && incomingRoom === roomId) { if (queuedSignals.length < 256) queuedSignals.push({ roomId: incomingRoom, fromSocketId, description, candidate }); return; }
    if (!roomId || incomingRoom !== roomId || !roster.some(profile => profile.socketId === fromSocketId)) return;
    const peer = createPeer(fromSocketId), pc = peer.pc;
    peer.chain = peer.chain.then(async () => {
      if (pc.signalingState === 'closed') return;
      if (description) {
        const readyForOffer = !peer.makingOffer && (pc.signalingState === 'stable' || peer.settingAnswer);
        const collision = description.type === 'offer' && !readyForOffer;
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) { peer.candidates = []; return; }
        peer.settingAnswer = description.type === 'answer';
        try { await pc.setRemoteDescription(description); } finally { peer.settingAnswer = false; }
        for (const queued of peer.candidates.splice(0)) await pc.addIceCandidate(queued);
        if (description.type === 'offer') { await pc.setLocalDescription(); emit('vc:answer', { targetSocketId: fromSocketId, description: pc.localDescription.toJSON() }); }
      } else if (candidate && !peer.ignoreOffer) {
        if (pc.remoteDescription) await pc.addIceCandidate(candidate);
        else if (peer.candidates.length < 128) peer.candidates.push(candidate);
      }
    }).catch(error => { if (pc.signalingState !== 'closed' && !peer.ignoreOffer) fail(error); });
  }
  function receivePeers({ roomId: incomingRoom, peers: profiles }) {
    if (incomingRoom !== roomId || !stream) return;
    roster = profiles;
    if (joining) return;
    for (const id of peers.keys()) if (!roster.some(profile => profile.socketId === id)) closePeer(id);
    for (const profile of roster) if (profile.socketId !== socket.id) createPeer(profile.socketId);
    report(); if (roster.length === 1) onStatus('Connected');
  }
  for (const event of ['vc:offer', 'vc:answer', 'vc:ice-candidate']) listen(event, handleSignal);
  listen('vc:peers', receivePeers);
  listen('vc:error', value => fail(Error(value.error)));
  listen('disconnect', reason => {
    if (reason === 'io server disconnect' && roomId) { leave(); onStatus('Disconnected'); fail(Error('Your voice session ended. Sign in again.')); return; }
    for (const id of peers.keys()) closePeer(id); if (roomId) onStatus('Reconnecting');
  });
  listen('connect', () => { if (roomId) void join(roomId).catch(error => { leave(); onStatus('Disconnected'); fail(error); }); });
  async function join(id) {
    const epoch = generation;
    await prepare(); if (epoch !== generation) throw new DOMException('Voice join cancelled', 'AbortError');
    roomId = id; joining = true; onStatus('Connecting…');
    const response = await voiceRequest(socket, 'vc:join', { roomId });
    if (epoch !== generation) throw new DOMException('Voice join cancelled', 'AbortError');
    iceServers = response.iceServers || VOICE_ICE_SERVERS; joining = false;
    receivePeers({ roomId, peers: response.peers });
    for (const signal of queuedSignals.splice(0)) handleSignal(signal);
    sendState();
  }
  async function setInput(id) {
    inputId = id;
    if (!stream) return;
    const epoch = generation, media = await capture(id);
    if (epoch !== generation || destroyed) { media.getTracks().forEach(track => track.stop()); return; }
    const track = media.getAudioTracks()[0]; track.enabled = !muted && !deafened;
    try { await Promise.all([...peers.values()].map(peer => peer.pc.getSenders().find(sender => sender.track?.kind === 'audio')?.replaceTrack(track))); }
    catch (error) { media.getTracks().forEach(track => track.stop()); throw error; }
    stream.getTracks().forEach(track => track.stop()); localMeter?.source.disconnect(); stream = media; localMeter = meter(media);
  }
  async function setOutput(id) {
    if (context && id !== (context.sinkId || '')) {
      if (!context.setSinkId) throw Error('Speaker selection is unavailable in this browser. Use the system default output.');
      await context.setSinkId(id);
    }
    outputId = id;
  }
  function leave() {
    ++generation;
    if (roomId && socket.connected) emit('vc:leave', {});
    roomId = null; roster = []; joining = false; queuedSignals = []; preparing = null; clearInterval(meterTimer);
    for (const id of peers.keys()) closePeer(id);
    stream?.getTracks().forEach(track => track.stop()); stream = null; localMeter?.source.disconnect(); localMeter = null;
    const old = context; context = null; void old?.close().catch(() => {});
    muted = false; deafened = false; speaking = false; report(); onLocalState({ isMuted: false, isDeafened: false, isSpeaking: false });
  }
  return {
    prepare, join, leave, setInput, setOutput,
    setMuted(value) { muted = value; if (value) speaking = false; stream?.getAudioTracks().forEach(track => { track.enabled = !muted && !deafened; }); sendState(); report(); },
    setDeafened(value) { deafened = value; if (value) speaking = false; stream?.getAudioTracks().forEach(track => { track.enabled = !muted && !deafened; }); for (const [id, peer] of peers) peer.gain?.gain.setValueAtTime(value ? 0 : getVolume(roster.find(profile => profile.socketId === id)?.userId), context.currentTime); sendState(); report(); },
    setPeerVolume(userId, volume) { if (!Number.isFinite(volume)) return; const value = Math.max(0, Math.min(2, volume)); saveVolume(userId, value); for (const profile of roster) if (profile.userId === userId) peers.get(profile.socketId)?.gain?.gain.setValueAtTime(deafened ? 0 : value, context.currentTime); report(); },
    destroy() { destroyed = true; leave(); for (const [event, handler] of handlers) socket.off(event, handler); },
  };
}
