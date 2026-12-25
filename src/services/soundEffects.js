/**
 * Procedural Sound Effects & Ringtones Service for Musify WebRTC & VC
 *
 * Features:
 * - incomingCallSound.play(), .stop() (Looping melodic ringtone)
 * - outgoingCallSound.play(), .stop() (Looping soft dial-tone)
 * - vcJoinSound.play() (Short, crisp modern "bloop" on VC connection)
 * - Zero external asset dependencies: 100% procedurally synthesized Web Audio buffers
 *   rendered into standard HTMLAudioElement data blobs or Web Audio nodes.
 */

// Helper to generate a PCM WAV Data URI from an audio synthesis callback
function createWavDataUri(durationSec, sampleRate, sampleFn) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  /* RIFF identifier */
  writeString(view, 0, 'RIFF');
  /* file length */
  view.setUint32(4, 36 + numSamples * 2, true);
  /* RIFF type */
  writeString(view, 8, 'WAVE');
  /* format chunk identifier */
  writeString(view, 12, 'fmt ');
  /* format chunk length */
  view.setUint32(16, 16, true);
  /* sample format (raw PCM) */
  view.setUint16(20, 1, true);
  /* channel count (mono) */
  view.setUint16(22, 1, true);
  /* sample rate */
  view.setUint32(24, sampleRate, true);
  /* byte rate (sampleRate * 2) */
  view.setUint32(28, sampleRate * 2, true);
  /* block align */
  view.setUint16(32, 2, true);
  /* bits per sample */
  view.setUint16(34, 16, true);
  /* data chunk identifier */
  writeString(view, 36, 'data');
  /* data chunk length */
  view.setUint32(40, numSamples * 2, true);

  /* Write PCM samples */
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.max(-1, Math.min(1, sampleFn(t, durationSec)));
    const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
    view.setInt16(offset, intSample, true);
    offset += 2;
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

// 1. Incoming Call Ringtone WAV (Pleasant melodic chime loop, 2.4s cycle)
const incomingWavUri = createWavDataUri(2.4, 22050, (t) => {
  let sample = 0;
  // Tone 1: 0.0s - 0.4s (E5 - 659.25 Hz & G#5 - 830.61 Hz)
  if (t < 0.4) {
    const env = Math.sin((t / 0.4) * Math.PI) * Math.exp(-t * 2.5);
    sample += (Math.sin(2 * Math.PI * 659.25 * t) + Math.sin(2 * Math.PI * 830.61 * t) * 0.7) * env;
  }
  // Tone 2: 0.45s - 0.85s (B5 - 987.77 Hz & E6 - 1318.51 Hz)
  else if (t >= 0.45 && t < 0.85) {
    const dt = t - 0.45;
    const env = Math.sin((dt / 0.4) * Math.PI) * Math.exp(-dt * 2.5);
    sample += (Math.sin(2 * Math.PI * 987.77 * dt) + Math.sin(2 * Math.PI * 1318.51 * dt) * 0.7) * env;
  }
  // Tone 3: 0.9s - 1.5s (High resolving chime)
  else if (t >= 0.9 && t < 1.5) {
    const dt = t - 0.9;
    const env = Math.sin((dt / 0.6) * Math.PI) * Math.exp(-dt * 2.0);
    sample += (Math.sin(2 * Math.PI * 1174.66 * dt) + Math.sin(2 * Math.PI * 1479.98 * dt) * 0.5) * env;
  }
  return sample * 0.35;
});

// 2. Outgoing Call Dial-Tone WAV (Rhythmic soft dual-tone, 2.5s cycle)
const outgoingWavUri = createWavDataUri(2.5, 22050, (t) => {
  let sample = 0;
  // Standard soft PBX dial ring: 0.0s - 1.2s active, 1.2s - 2.5s silence
  if (t < 1.2) {
    const env = Math.min(1, t * 15) * Math.min(1, (1.2 - t) * 15);
    sample += (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * 0.5 * env;
  }
  return sample * 0.22;
});

// 3. VC Join Sound WAV (Crisp, modern ascending bloop effect, 0.22s)
const vcJoinWavUri = createWavDataUri(0.22, 44100, (t) => {
  // Pitch rises smoothly from 520Hz to 880Hz
  const freq = 520 + Math.pow(t / 0.22, 1.5) * 360;
  const env = Math.sin((t / 0.22) * Math.PI) * Math.exp(-t * 4);
  return (Math.sin(2 * Math.PI * freq * t) + Math.sin(2 * Math.PI * freq * 2 * t) * 0.25) * env * 0.45;
});

// Create distinct HTMLAudioElement instances
function createAudioController(uri, isLoop = false) {
  const audio = typeof Audio !== 'undefined' ? new Audio(uri) : null;
  if (audio) {
    audio.loop = isLoop;
    audio.volume = 0.5;
  }

  return {
    audio,
    play: () => {
      if (!audio) return;
      try {
        audio.currentTime = 0;
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch((_err) => {
            // Autoplay policy or user hasn't interacted yet
          });
        }
      } catch (_e) {}
    },
    stop: () => {
      if (!audio) return;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (_e) {}
    },
    pause: () => {
      if (!audio) return;
      try {
        audio.pause();
      } catch (_e) {}
    },
  };
}

export const incomingCallSound = createAudioController(incomingWavUri, true);
export const outgoingCallSound = createAudioController(outgoingWavUri, true);
export const vcJoinSound = createAudioController(vcJoinWavUri, false);

export default {
  incomingCallSound,
  outgoingCallSound,
  vcJoinSound,
};
