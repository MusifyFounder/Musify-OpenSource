import React, { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSocialStore } from '../store/useSocialStore';
import { useAuthStore } from '../store/useAuthStore';
import { useSpotify } from './SpotifyContext';
import { accountStorage } from '../utils/accountStorage';
import { createVoiceMesh, voiceRequest } from '../services/voiceMesh.mjs';
import { incomingCallSound, outgoingCallSound, vcJoinSound } from '../services/soundEffects';

const WebRTCContext = createContext(null);
const emptyCall = { targetId: null, targetName: '', targetAvatar: '', roomId: null, isGroup: false, groupName: '', caller: null, participants: [] };
export function WebRTCProvider({ children }) {
  const { socket, isConnected } = useSocialStore(useShallow(state => ({ socket: state.socket, isConnected: state.isConnected })));
  const user = useAuthStore(state => state.user);
  const tier = useAuthStore(state => state.subscriptionTier);
  useEffect(() => { if (user?.email && tier === 'musify') void useSocialStore.getState().initSocket(user); }, [user?.email, tier]);
  const { duckAudio } = useSpotify();
  const [callStatus, setCallStatus] = useState('idle'), [isIncoming, setIsIncoming] = useState(false);
  const [activeCall, setActiveCall] = useState(emptyCall), [localState, setLocalState] = useState({ isMuted: false, isDeafened: false, isSpeaking: false });
  const [connectionStatus, setConnectionStatus] = useState('Connecting…'), [error, setError] = useState(''), [callDuration, setCallDuration] = useState(0);
  const [devices, setDevices] = useState([]);
  const [inputId, setInputId] = useState(() => accountStorage.getItem('voice-input') || '');
  const [outputId, setOutputId] = useState(() => accountStorage.getItem('voice-output') || '');
  const mesh = useRef(), call = useRef(emptyCall), status = useRef('idle'), epoch = useRef(0);
  const volumes = useRef(null);
  if (!volumes.current) { try { volumes.current = JSON.parse(accountStorage.getItem('voice-peer-volumes') || '{}'); } catch { volumes.current = {}; } }
  const changeStatus = value => { status.current = value; setCallStatus(value); };
  const changeCall = value => { call.current = value; setActiveCall(value); };
  const stopRingtone = () => { incomingCallSound.stop(); outgoingCallSound.stop(); };
  const refreshDevices = async () => { try { setDevices(await navigator.mediaDevices.enumerateDevices()); } catch (failure) { setError(failure.message); } };
  const cleanup = (notify = false) => {
    ++epoch.current;
    if (notify && call.current.roomId && socket?.connected) socket.emit('call:end', { roomId: call.current.roomId });
    stopRingtone(); mesh.current?.leave(); changeStatus('idle'); changeCall(emptyCall); setIsIncoming(false); setCallDuration(0);
  };
  const failure = failure => { cleanup(true); if (failure.name !== 'AbortError') setError(`${failure.name === 'NotAllowedError' ? 'Microphone permission denied. ' : ''}${failure.message}`); };
  const beginMedia = async (roomId, request) => {
    await mesh.current.join(roomId);
    if (request !== epoch.current) return;
    stopRingtone(); changeStatus('connected'); setIsIncoming(false); vcJoinSound.play(); void refreshDevices();
  };
  const actions = useEffectEvent(() => ({ cleanup, failure, beginMedia, stopRingtone }));
  useEffect(() => {
    if (!socket) return;
    const service = createVoiceMesh({ socket,
      getVolume: userId => Number.isFinite(volumes.current[userId]) ? Math.max(0, Math.min(2, volumes.current[userId])) : 1,
      saveVolume: (userId, value) => { volumes.current[userId] = value; accountStorage.setItem('voice-peer-volumes', JSON.stringify(volumes.current)); },
      onPeers: participants => { call.current = { ...call.current, participants }; setActiveCall(call.current); },
      onStatus: setConnectionStatus, onError: setError, onLocalState: setLocalState,
    });
    mesh.current = service;
    void service.setInput(inputId).catch(error => setError(error.message)); void service.setOutput(outputId).catch(error => setError(error.message));
    const incoming = value => {
      if (status.current !== 'idle') { socket.emit('call:respond', { roomId: value.roomId, accepted: false }); return; }
      setError(''); setIsIncoming(true); changeStatus('ringing'); incomingCallSound.play();
      changeCall({ ...emptyCall, roomId: value.roomId, targetId: value.caller.userId || value.caller._id, targetName: value.caller.name, targetAvatar: value.caller.avatar || value.caller.picture || '', caller: value.caller });
    };
    const responded = value => {
      if (value.roomId !== call.current.roomId || status.current !== 'calling') return;
      if (!value.accepted) { actions().cleanup(); return; }
      const request = epoch.current;
      void actions().beginMedia(value.roomId, request).catch(error => { if (request === epoch.current) actions().failure(error); });
    };
    const ended = value => { if (value.roomId === call.current.roomId) actions().cleanup(); };
    const unload = () => actions().cleanup(true);
    socket.on('call:incoming', incoming); socket.on('call:response', responded); socket.on('call:ended', ended);
    window.addEventListener('pagehide', unload); window.addEventListener('musify:account-reset', unload);
    return () => {
      ++epoch.current; stopRingtone(); service.destroy(); if (mesh.current === service) mesh.current = null;
      socket.off('call:incoming', incoming); socket.off('call:response', responded); socket.off('call:ended', ended);
      window.removeEventListener('pagehide', unload); window.removeEventListener('musify:account-reset', unload);
    };
  }, [socket, user?._id]);
  useEffect(() => { duckAudio?.(callStatus !== 'idle' && callStatus !== 'error'); return () => duckAudio?.(false); }, [callStatus, duckAudio]);
  useEffect(() => {
    if (callStatus !== 'connected') return;
    const began = Date.now(), timer = setInterval(() => setCallDuration(Math.floor((Date.now() - began) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [callStatus]);
  useEffect(() => {
    if (!isConnected && status.current !== 'idle') setConnectionStatus('Reconnecting');
  }, [isConnected]);
  useEffect(() => { navigator.mediaDevices?.addEventListener('devicechange', refreshDevices); return () => navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices); }, []);
  const startCall = async ({ targetUserId, targetName, targetAvatar, roomId, isGroup = false, groupName = '' }) => {
    if (status.current !== 'idle') { setError('Leave your current call first.'); return; }
    if (!socket?.connected || !mesh.current) { setError('The social service is disconnected.'); return; }
    const request = ++epoch.current;
    setError(''); setIsIncoming(false); changeStatus(isGroup ? 'connecting' : 'calling');
    changeCall({ ...emptyCall, targetId: targetUserId, targetName: targetName || groupName || 'Voice call', targetAvatar: targetAvatar || '', roomId: isGroup ? roomId : null, isGroup, groupName });
    try {
      await mesh.current.prepare(); if (request !== epoch.current) return;
      if (isGroup) await beginMedia(roomId, request);
      else {
        outgoingCallSound.play();
        const response = await voiceRequest(socket, 'call:initiate', { targetUserId });
        if (request !== epoch.current) { socket.emit('call:end', { roomId: response.roomId }); return; }
        changeCall({ ...call.current, roomId: response.roomId });
      }
    } catch (error) { if (request === epoch.current) failure(error); }
  };
  const acceptCall = async () => {
    const request = epoch.current, roomId = call.current.roomId;
    if (!roomId || status.current !== 'ringing') return;
    setError(''); stopRingtone(); changeStatus('connecting');
    try {
      await mesh.current.prepare(); if (request !== epoch.current) return;
      await voiceRequest(socket, 'call:respond', { roomId, accepted: true });
      if (request === epoch.current) await beginMedia(roomId, request);
    } catch (error) { if (request === epoch.current) failure(error); }
  };
  const rejectCall = () => { if (socket?.connected) socket.emit('call:respond', { roomId: call.current.roomId, accepted: false }); cleanup(); };
  const disconnect = () => { cleanup(true); setError(''); };
  const selectInput = async id => { try { await mesh.current?.setInput(id); setInputId(id); accountStorage.setItem('voice-input', id); setError(''); } catch (error) { setError(error.message); } };
  const selectOutput = async id => { try { await mesh.current?.setOutput(id); setOutputId(id); accountStorage.setItem('voice-output', id); setError(''); } catch (error) { setError(error.message); } };
  return <WebRTCContext.Provider value={{ callStatus, isIncoming, activeCall, ...localState, callDuration, connectionStatus, error, devices, inputId, outputId, refreshDevices, selectInput, selectOutput,
    startCall, acceptCall, rejectCall, disconnect, toggleMute: () => mesh.current?.setMuted(!localState.isMuted), toggleDeafen: () => mesh.current?.setDeafened(!localState.isDeafened),
    setPeerVolume: (userId, value) => mesh.current?.setPeerVolume(userId, value), incomingCallSound, outgoingCallSound, vcJoinSound }}>{children}</WebRTCContext.Provider>;
}
export function useWebRTC() { const context = useContext(WebRTCContext); if (!context) throw Error('useWebRTC must be used within a WebRTCProvider'); return context; }
