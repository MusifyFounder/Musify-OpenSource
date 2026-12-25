import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { api, platformBridge } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import { useSpotify } from './SpotifyContext';
import { usePlayerStore } from '../store/usePlayerStore';
import { useAuthStore } from '../store/useAuthStore';
import { useAudioPreferences } from '../services/audioPreferences';
import { createVoiceCapture } from '../services/voiceCapture.mjs';
import { createWakeGate, parseVoiceCommand, runVoiceCommand, stripWake } from '../services/voiceCommands.mjs';

export const extractSongQuery = raw => stripWake(raw).replace(/^(?:play|stream|listen to)\s+/i, '').replace(/\s+(?:on youtube|on musify|please)$/i, '').trim();
const VoiceContext = createContext(null);
export function VoiceProvider({ children }) {
  const player = useSpotify(), playerRef = useRef(player);
  useEffect(() => { playerRef.current = player; }, [player]);
  const [isListening, setListening] = useState(false), [isAlwaysListening, setAlways] = useState(false), [voiceStatus, setStatus] = useState('idle');
  const [isVoiceRecording, setRecording] = useState(false), [currentTranscript, setTranscript] = useState(''), [lastDetectedPhrase, setLastPhrase] = useState('');
  const [latestAgentResponse, setResponse] = useState('Ready. Enable the microphone or type a command.'), [voiceLogs, setLogs] = useState([]);
  const [isTtsEnabled, setTts] = useState(() => accountStorage.getItem('musify_tts_enabled') === 'true');
  const [microphoneId, setMic] = useState(() => accountStorage.getItem('voice-microphone') || ''), [microphones, setMicrophones] = useState([]);
  const [speechEngine, setEngine] = useState('browser'), [voiceError, setError] = useState(''), [micLevel, setLevel] = useState(0);
  const active = useRef(false), always = useRef(false), capture = useRef(null), gate = useRef(null), wakeTimer = useRef(), sessionEpoch = useRef(0), commandEpoch = useRef(0), tts = useRef(isTtsEnabled), executeRef = useRef();
  const playEpoch = useRef(0), playbackIntent = useRef('play');
  useEffect(() => { tts.current = isTtsEnabled; accountStorage.setItem('musify_tts_enabled', String(isTtsEnabled)); }, [isTtsEnabled]);
  const log = useCallback((sender, message) => setLogs(old => [{ id: crypto.randomUUID(), sender, message, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }, ...old].slice(0, 80)), []);
  const speakTTS = useCallback(text => {
    if (!tts.current || !window.speechSynthesis) return;
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(text); utterance.lang = 'en-IN'; utterance.rate = 1.05; window.speechSynthesis.speak(utterance);
  }, []);
  const stopListening = useCallback(() => {
    sessionEpoch.current++; active.current = false; always.current = false; clearTimeout(wakeTimer.current); gate.current?.reset(); capture.current?.stop();
    setListening(false); setAlways(false); setRecording(false); setStatus('idle'); setLevel(0); window.speechSynthesis?.cancel();
  }, []);
  const executeVoiceCommand = useCallback(async phrase => {
    const text = String(phrase || '').trim(); if (!text) return;
    const command = parseVoiceCommand(text), token = commandEpoch.current, scope = platformBridge.accountSession.scope;
    if (['play', 'playlist', 'pause', 'stop', 'next', 'previous'].includes(command.type)) playEpoch.current++;
    if (['pause', 'stop'].includes(command.type)) playbackIntent.current = command.type;
    if (['play', 'playlist', 'resume', 'next', 'previous'].includes(command.type)) playbackIntent.current = 'play';
    const request = playEpoch.current, playing = ['play', 'playlist'].includes(command.type);
    const sameAccount = () => token === commandEpoch.current && scope === platformBridge.accountSession.scope;
    const current = () => sameAccount() && (!playing || request === playEpoch.current);
    log('user', text); setLastPhrase(text); setError('');
    try {
      if (command.type === 'filter' && !/^(flat|reset|off)$/i.test(command.name) && !useAuthStore.getState().canAccessTab('remixer')) throw Error('Audio Remixer and EQ filters require Pro or Musify. Basic voice playback controls remain available.');
      let response;
      if (command.type === 'unknown' && /^(?:what|why|how|who)\b|\?$/i.test(stripWake(text))) {
        const result = await api('/ai/voice', { query: text }); response = result.text || 'No answer was returned.';
      } else response = await runVoiceCommand(command, {
        player: playerRef.current, preferences: useAudioPreferences.getState(), bridge: platformBridge, current,
        setMode: mode => { usePlayerStore.getState().setMediaMode(mode); window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'nowPlaying' } })); },
        fullscreen: async enabled => {
          if (platformBridge.setVoiceFullscreen) return platformBridge.setVoiceFullscreen(enabled);
          if (enabled) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen();
        },
      });
      if (current()) { setResponse(response); log('agent', response); speakTTS(response); }
    } catch (error) {
      if (current() && error.name !== 'AbortError') { const message = error.name === 'NotAllowedError' ? 'Fullscreen needs a click in this browser. Use the player Fullscreen button.' : error.message; setResponse(message); setError(message); log('agent', message); }
    } finally {
      if (playing && sameAccount() && request !== playEpoch.current && ['pause', 'stop'].includes(playbackIntent.current)) {
        playerRef.current.audioElementRef.current?.pause();
        if (playbackIntent.current === 'stop') { try { await playerRef.current.seekTo(0); } catch {} }
      }
    }
  }, [log, speakTTS]);
  useEffect(() => { executeRef.current = executeVoiceCommand; }, [executeVoiceCommand]);
  const refreshCapabilities = useCallback(async () => {
    try { const value = await api('/voice/capabilities'); setEngine(value.cloud ? 'cloud' : 'browser'); return value.cloud === true; }
    catch { setEngine('browser'); return false; }
  }, []);
  const refreshMicrophones = useCallback(async (unlock = false) => {
    try {
      if (unlock) { const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); stream.getTracks().forEach(track => track.stop()); }
      const list = await navigator.mediaDevices.enumerateDevices(); setMicrophones(list.filter(d => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId)));
    } catch (error) { setError(error.message); }
  }, []);
  const startListening = useCallback(async (wakeMode = false) => {
    stopListening(); const token = ++sessionEpoch.current; active.current = true; always.current = wakeMode;
    setListening(true); setAlways(wakeMode); setStatus('starting'); setError(''); setTranscript('');
    const cloud = await refreshCapabilities(); if (!active.current || token !== sessionEpoch.current) return;
    const expire = () => {
      if (!active.current) return;
      if (!always.current && capture.current?.busy) { wakeTimer.current = setTimeout(expire, 200); return; }
      if (always.current) setStatus('standby'); else stopListening();
    };
    const chime = () => {
      try { const context = new AudioContext({ latencyHint: 'interactive' }), tone = context.createOscillator(), gain = context.createGain(); tone.frequency.value = 1046; gain.gain.setValueAtTime(0, context.currentTime); gain.gain.linearRampToValueAtTime(.035, context.currentTime + .006); gain.gain.exponentialRampToValueAtTime(.0001, context.currentTime + .08); tone.connect(gain); gain.connect(context.destination); tone.start(); tone.stop(context.currentTime + .09); tone.onended = () => { void context.close().catch(() => {}); }; void context.resume().catch(() => {}); } catch {}
    };
    gate.current = createWakeGate({
      onWake: until => { clearTimeout(wakeTimer.current); setStatus('listening'); chime(); wakeTimer.current = setTimeout(expire, Math.max(0, until - Date.now())); },
      onCommand: text => { void executeRef.current?.(text); },
    });
    capture.current = createVoiceCapture({
      transcribe: (audio, signal) => api('/voice/transcribe', { audio, mimeType: 'audio/wav' }, 'POST', { signal }),
      onText: (text, options) => { if (active.current && token === sessionEpoch.current) { setTranscript(text); gate.current?.accept(text, { ...options, manual: !always.current }); } },
      onState: state => {
        if (!active.current || token !== sessionEpoch.current) return;
        setRecording(state === 'hearing');
        if (state === 'ready' && !always.current && !gate.current?.until) gate.current?.arm();
        setStatus(state === 'ready' ? (gate.current?.until > Date.now() || !always.current ? 'listening' : 'standby') : state);
      },
      onError: message => { if (token === sessionEpoch.current) { setError(message); if (!capture.current?.running) { active.current = false; always.current = false; setListening(false); setAlways(false); setStatus('error'); } } },
      onLevel: setLevel, paused: () => window.speechSynthesis?.speaking === true,
    });
    await capture.current.start({ cloud, micId: microphoneId });
  }, [microphoneId, refreshCapabilities, stopListening]);
  const toggleListening = useCallback(() => { if (active.current) stopListening(); else void startListening(false); }, [startListening, stopListening]);
  const toggleAlwaysListening = useCallback(() => { if (always.current) stopListening(); else void startListening(true); }, [startListening, stopListening]);
  useEffect(() => {
    const reset = () => { commandEpoch.current++; stopListening(); setLogs([]); setTranscript(''); setLastPhrase(''); setResponse('Ready.'); setError(''); };
    const unsubscribe = platformBridge.onToggleListening?.(toggleListening);
    window.addEventListener('musify:account-reset', reset); window.addEventListener('pagehide', reset);
    return () => { unsubscribe?.(); window.removeEventListener('musify:account-reset', reset); window.removeEventListener('pagehide', reset); commandEpoch.current++; stopListening(); };
  }, [stopListening, toggleListening]);
  const selectMicrophone = value => { if (active.current) stopListening(); setMic(value); accountStorage.setItem('voice-microphone', value); };
  return <VoiceContext.Provider value={{ isVoiceSupported: true, isListening, isVoiceRecording, isAlwaysListening, setIsAlwaysListening: enabled => { if (!!enabled !== always.current) toggleAlwaysListening(); }, toggleAlwaysListening, isTtsEnabled, setIsTtsEnabled: setTts, toggleTts: () => setTts(v => !v), speakTTS, voiceStatus, currentTranscript, lastDetectedPhrase, latestAgentResponse, voiceLogs, voiceError, micLevel, microphoneId, microphones, selectMicrophone, refreshMicrophones, refreshCapabilities, speechEngine, startRecording: startListening, stopRecording: stopListening, startVoiceEngine: startListening, stopVoiceEngineAndPlay: stopListening, startListening, stopListening, toggleListening, executeVoiceCommand }}>{children}</VoiceContext.Provider>;
}
export function useVoice() { const context = useContext(VoiceContext); if (!context) throw Error('useVoice must be used within a VoiceProvider'); return context; }
