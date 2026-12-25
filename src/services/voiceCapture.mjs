export function encodeVoiceWav(chunks, sampleRate) {
  const length = chunks.reduce((n, chunk) => n + chunk.length, 0), samples = new Float32Array(length);
  let offset = 0; for (const chunk of chunks) { samples.set(chunk, offset); offset += chunk.length; }
  const count = Math.floor(length * 16000 / sampleRate), buffer = new ArrayBuffer(44 + count * 2), view = new DataView(buffer);
  const ascii = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); ascii(8, 'WAVE'); ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); ascii(36, 'data'); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) { const start = Math.floor(i * sampleRate / 16000), end = Math.max(start + 1, Math.floor((i + 1) * sampleRate / 16000)); let sum = 0; for (let j = start; j < end; j++) sum += samples[j] || 0; const value = Math.max(-1, Math.min(1, sum / (end - start))); view.setInt16(44 + i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true); }
  return new Uint8Array(buffer);
}
export function base64Audio(bytes) { let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text); }
export function createVoiceCapture({ transcribe, onText, onState, onError, onLevel = () => {}, paused = () => false }) {
  let generation = 0, running = false, recognition, timer, stream, context, source, analyser, processor, silent, speaking = false, jobs = 0, abort;
  let queued = Promise.resolve();
  function stop() {
    generation++; running = false; speaking = false; jobs = 0; clearTimeout(timer); abort?.abort(); queued = Promise.resolve();
    if (recognition) { recognition.onend = null; recognition.onerror = null; recognition.onresult = null; try { recognition.abort(); } catch {} recognition = null; }
    stream?.getTracks().forEach(track => track.stop()); stream = null;
    for (const node of [source, analyser, processor, silent]) { try { node?.disconnect(); } catch {} }
    if (processor) { processor.port.onmessage = null; processor.port.close(); }
    if (context && context.state !== 'closed') void context.close().catch(() => {});
    context = source = analyser = processor = silent = null; onLevel(0); onState('idle');
  }
  async function start({ cloud, micId = '' }) {
    stop(); const token = ++generation; running = true; abort = new AbortController();
    const valid = () => running && generation === token;
    const fail = error => { if (valid()) { stop(); onError(error.message || String(error)); } };
    try {
      if (!cloud) {
        const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
        if (!Recognition) throw Error('Browser speech is unavailable in this app. Configure GROQ_API_KEY or OPENAI_API_KEY on the server for reliable transcription.');
        if (micId) {
          const captured = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: micId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
          if (!valid()) { captured.getTracks().forEach(track => track.stop()); return; } stream = captured;
        }
        recognition = new Recognition(); recognition.lang = 'en-IN'; recognition.continuous = true; recognition.interimResults = true;
        let finals = new Set(), retries = 0, networkErrors = 0, speechAt = 0;
        const begin = () => { if (!valid()) return; try { finals = new Set(); const track = stream?.getAudioTracks()[0]; if (track) recognition.start(track); else recognition.start(); } catch { if (++retries > 5) fail(Error('Browser speech could not restart. Try cloud transcription for Electron.')); else timer = setTimeout(begin, Math.min(3000, 300 * retries)); } };
        recognition.onspeechstart = () => { speechAt = Date.now(); onState('hearing'); };
        recognition.onstart = () => { if (valid()) { retries = 0; onState('ready'); } };
        recognition.onresult = event => {
          if (!valid() || paused()) return;
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i], text = result[0]?.transcript?.trim(); if (!text || (result.isFinal && finals.has(i))) continue;
            if (result.isFinal) finals.add(i); networkErrors = 0; onText(text, { final: result.isFinal, at: speechAt || Date.now() }); if (result.isFinal) onState('ready');
          }
        };
        recognition.onerror = event => { if (!valid()) return; if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(event.error)) fail(Error(`Microphone/speech permission failed (${event.error}). Check the selected recording device and permissions.`)); else if (event.error === 'network') { networkErrors++; onError('Browser speech network unavailable. Retrying; cloud transcription is recommended in Electron.'); if (networkErrors > 5) fail(Error('Browser speech service is unavailable. Configure a cloud transcription key on the server.')); } };
        recognition.onend = () => { if (valid()) { clearTimeout(timer); timer = setTimeout(begin, Math.min(3000, 250 * 2 ** Math.max(retries, networkErrors))); } };
        begin(); return;
      }
      onState('starting');
      const captured = await navigator.mediaDevices.getUserMedia({ audio: { ...(micId && { deviceId: { exact: micId } }), echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (!valid()) { captured.getTracks().forEach(track => track.stop()); return; }
      stream = captured; stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => fail(Error('Microphone disconnected.'))));
      context = new AudioContext({ latencyHint: 'interactive' }); await context.resume(); if (!valid()) return;
      // Keep the worklet as a same-origin file; data: scripts are blocked by our CSP.
      await context.audioWorklet.addModule(new URL('./voiceRecorder.worklet.js?no-inline', import.meta.url)); if (!valid()) return;
      source = context.createMediaStreamSource(stream); analyser = context.createAnalyser(); analyser.fftSize = 1024;
      processor = new AudioWorkletNode(context, 'musify-voice-pcm'); silent = context.createGain(); silent.gain.value = 0;
      source.connect(analyser); analyser.connect(processor); processor.connect(silent); silent.connect(context.destination);
      let ring = [], utterance = [], voiced = 0, quiet = 0, duration = 0, capturedAt = 0, floor = .004, calibrated = 0, calibrationSum = 0;
      const rate = context.sampleRate, waveform = new Float32Array(analyser.fftSize);
      const submit = () => {
        if (voiced < .12 || !utterance.length || jobs >= 2) return;
        const audio = base64Audio(encodeVoiceWav(utterance, rate)), at = capturedAt; jobs++;
        queued = queued.then(async () => {
          if (!valid()) return;
          onState('processing');
          try { const result = await transcribe(audio, abort.signal); if (valid() && result.text) onText(result.text, { final: true, at }); }
          catch (error) { if (valid() && error.name !== 'AbortError') onError(error.message); }
          finally { if (valid()) { jobs--; onState('ready'); } }
        });
      };
      processor.port.onmessage = event => {
        if (!valid()) return;
        const chunk = event.data, seconds = chunk.length / rate;
        analyser.getFloatTimeDomainData(waveform); const level = Math.sqrt(waveform.reduce((sum, v) => sum + v * v, 0) / waveform.length); onLevel(Math.min(1, level * 5));
        if (calibrated < 3) { calibrationSum += level; calibrated++; floor = Math.max(.002, Math.min(.03, calibrationSum / calibrated)); if (calibrated === 3) onState('ready'); return; }
        if (paused()) { speaking = false; utterance = []; ring = []; voiced = quiet = duration = 0; return; }
        const loud = level > Math.max(.012, floor * 2.8);
        if (!speaking) {
          ring.push(chunk); while (ring.length * chunk.length / rate > .35) ring.shift();
          if (loud) voiced += seconds; else { voiced = 0; floor = floor * .97 + level * .03; }
          if (voiced < .12) return;
          speaking = true; capturedAt = Date.now() - voiced * 1000; utterance = [...ring]; ring = []; duration = voiced; onState('hearing');
        } else { utterance.push(chunk); duration += seconds; if (loud) voiced += seconds; }
        quiet = loud ? 0 : quiet + seconds;
        if (quiet >= .65 || duration >= 15) { submit(); speaking = false; utterance = []; voiced = quiet = duration = 0; onState(jobs ? 'processing' : 'ready'); }
      };
      onState('calibrating');
    } catch (error) { fail(error); }
  }
  return { start, stop, get busy() { return speaking || jobs > 0; }, get running() { return running; } };
}
