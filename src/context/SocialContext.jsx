import { platformBridge } from '../platform/platformBridge';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useEffectEvent } from 'react';
import { acquireSocialSocket } from '../services/socialSocket.mjs';
import { useAuthStore } from '../store/useAuthStore';
import { useSpotify } from './SpotifyContext';

const SocialContext = createContext(null);

const DEFAULT_PORT = 3457;

// STUN configuration for WebRTC
const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function SocialProvider({ children }) {
  const user = useAuthStore((state) => state.user);
  const token = user?.idToken || user?.accessToken || user?.token;
  const accessToken = user?.accessToken;
  const {
    currentTrack,
    isPlaying,
    duckAudio,
    playTrack,
    searchYouTube,
    searchTracks,
    togglePlay,
    handleNext,
    toggle8DAudio,
    applyFxPreset,
    is8DActive,
  } = useSpotify();

  // Socket & Connection state
  const socketRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);
  const [serverPort, setServerPort] = useState(DEFAULT_PORT);

  // Social Data State
  const [friends, setFriends] = useState([]);
  const [incomingRequests, setIncomingRequests] = useState([]);
  const [outgoingRequests, setOutgoingRequests] = useState([]);
  const [groups, setGroups] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [activeChat, setActiveChat] = useState(null);
  const [messagesByRoom, setMessagesByRoom] = useState({});

  // Voice Call (VC) State
  const [activeCall, setActiveCall] = useState({
    status: 'idle', // 'idle' | 'calling' | 'ringing' | 'connected'
    roomId: null,
    chatId: null,
    isGroup: false,
    remoteUser: null,
    participants: [],
    isMuted: false,
    isDeafened: false,
    isSpeaking: false,
  });

  // Synced VC Track State (Current song playing via @musify in VC)
  const [syncedVcTrack, setSyncedVcTrack] = useState(null);

  // WebRTC refs
  const localStreamRef = useRef(null);
  const peerConnectionsRef = useRef(new Map()); // socketId -> RTCPeerConnection
  const remoteAudiosRef = useRef(new Map()); // socketId -> HTMLAudioElement
  const ringtoneIntervalRef = useRef(null);
  const ringtoneAudioCtxRef = useRef(null);
  const speakingDetectionIntervalRef = useRef(null);

  // Derive current user identity
  const currentUsername = (user?.customUsername || user?.email?.split('@')[0] || user?.name?.toLowerCase().replace(/\s+/g, '_') || 'listener').toLowerCase();
  const currentDisplayName = user?.name || user?.customUsername || 'Listener';
  const currentUserAvatar = user?.avatar || user?.picture || user?.dataUrl || '';

  // ----------------------------------------------------
  // 1. Procedural Ringtone Synthesizer (Web Audio API)
  // ----------------------------------------------------
  const playRingtone = useCallback((type = 'outgoing') => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ringtoneAudioCtxRef.current) {
        ringtoneAudioCtxRef.current = new AudioCtx();
      }
      const ctx = ringtoneAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      // Stop any existing ring
      if (ringtoneIntervalRef.current) {
        clearInterval(ringtoneIntervalRef.current);
      }

      const ringCycle = () => {
        try {
          const now = ctx.currentTime;
          if (type === 'incoming') {
            // Modern upbeat dual-tone chime (F#5 & A5 -> D6)
            const osc1 = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const gain = ctx.createGain();

            osc1.type = 'sine';
            osc2.type = 'triangle';
            osc1.frequency.setValueAtTime(740, now);
            osc2.frequency.setValueAtTime(880, now);
            osc1.frequency.exponentialRampToValueAtTime(1174, now + 0.35);

            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.25, now + 0.05);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

            osc1.connect(gain);
            osc2.connect(gain);
            gain.connect(ctx.destination);

            osc1.start(now);
            osc2.start(now);
            osc1.stop(now + 0.8);
            osc2.stop(now + 0.8);
          } else {
            // Outgoing dial ring tone (440Hz + 480Hz smooth pulse)
            const osc1 = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const gain = ctx.createGain();

            osc1.type = 'sine';
            osc2.type = 'sine';
            osc1.frequency.setValueAtTime(440, now);
            osc2.frequency.setValueAtTime(480, now);

            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.15, now + 0.08);
            gain.gain.setValueAtTime(0.15, now + 1.2);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);

            osc1.connect(gain);
            osc2.connect(gain);
            gain.connect(ctx.destination);

            osc1.start(now);
            osc2.start(now);
            osc1.stop(now + 1.5);
            osc2.stop(now + 1.5);
          }
        } catch (_e) {}
      };

      ringCycle();
      ringtoneIntervalRef.current = setInterval(ringCycle, type === 'incoming' ? 2400 : 3200);
    } catch (e) {
      console.warn('Ringtone init error:', e);
    }
  }, []);

  const stopRingtone = useCallback(() => {
    if (ringtoneIntervalRef.current) {
      clearInterval(ringtoneIntervalRef.current);
      ringtoneIntervalRef.current = null;
    }
    if (ringtoneAudioCtxRef.current && ringtoneAudioCtxRef.current.state !== 'closed') {
      try {
        ringtoneAudioCtxRef.current.suspend().catch(() => {});
      } catch (_e) {}
    }
  }, []);

  // ----------------------------------------------------
  // 2. Audio Ducking Integration (Strict Requirement)
  // Drops music to 10% during Ringing/Call, Auto-Restores on End
  // ----------------------------------------------------

  // Keep track of presence status updates when currentTrack changes
  useEffect(() => {
    if (socketRef.current && isConnected) {
      socketRef.current.emit('user:update-status', {
        currentTrack: currentTrack
          ? { title: currentTrack.title || currentTrack.name, artist: currentTrack.artist || currentTrack.artists }
          : null,
      });
    }
  }, [currentTrack, isConnected]);

  // ----------------------------------------------------
  // Join Room when activeChat changes
  // ----------------------------------------------------
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !isConnected || !activeChat?.id) return;

    const roomId = activeChat.type === 'group'
      ? activeChat.id
      : `dm_${[currentUsername, activeChat.id].sort().join('_')}`;

    socket.emit('room:join', { roomId });

    return () => {
      socket.emit('room:leave', { roomId });
    };
  }, [activeChat, isConnected, currentUsername]);

  // ----------------------------------------------------
  // WebRTC Peer Connection Factory
  // ----------------------------------------------------
  const createPeerConnection = (targetSocketId, isInitiator) => {
    if (peerConnectionsRef.current.has(targetSocketId)) {
      return peerConnectionsRef.current.get(targetSocketId);
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionsRef.current.set(targetSocketId, pc);

    // Add local mic tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current);
      });
    }

    // ICE Candidates
    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        socketRef.current.emit('webrtc:signal', {
          targetSocketId,
          signal: { candidate: event.candidate },
        });
      }
    };

    // Remote Audio Stream
    pc.ontrack = (event) => {
      let audio = remoteAudiosRef.current.get(targetSocketId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        remoteAudiosRef.current.set(targetSocketId, audio);
      }
      audio.srcObject = event.streams[0];
      audio.muted = activeCall.isDeafened;
    };

    // If initiator, create offer
    if (isInitiator) {
      pc.createOffer({ offerToReceiveAudio: true })
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          socketRef.current?.emit('webrtc:signal', {
            targetSocketId,
            signal: pc.localDescription,
          });
        })
        .catch((e) => console.warn('Offer creation failed:', e));
    }

    return pc;
  };

  const closePeer = (targetSocketId) => {
    const pc = peerConnectionsRef.current.get(targetSocketId);
    if (pc) {
      pc.close();
      peerConnectionsRef.current.delete(targetSocketId);
    }
    const audio = remoteAudiosRef.current.get(targetSocketId);
    if (audio) {
      audio.srcObject = null;
      remoteAudiosRef.current.delete(targetSocketId);
    }
  };

  // ----------------------------------------------------
  // Voice Activity / Speaking Detection
  // ----------------------------------------------------
  const startSpeakingDetection = (stream) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const audioCtx = new AudioCtx();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      const source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      let wasSpeaking = false;

      speakingDetectionIntervalRef.current = setInterval(() => {
        if (!activeCall.isMuted) {
          analyser.getByteFrequencyData(buffer);
          let sum = 0;
          for (let i = 0; i < buffer.length; i++) sum += buffer[i];
          const average = sum / buffer.length;
          const isSpeakingNow = average > 22;

          if (isSpeakingNow !== wasSpeaking) {
            wasSpeaking = isSpeakingNow;
            setActiveCall((prev) => ({ ...prev, isSpeaking: isSpeakingNow }));
            if (socketRef.current && activeCall.roomId) {
              socketRef.current.emit('vc:state-update', {
                roomId: activeCall.roomId,
                isSpeaking: isSpeakingNow,
              });
            }
          }
        }
      }, 150);
    } catch (_e) {}
  };

  // ----------------------------------------------------
  // Call Actions
  // ----------------------------------------------------
  const startCall = async (targetUsername, isGroup = false, groupOrRoomId = null) => {
    const roomId = isGroup
      ? (groupOrRoomId || activeChat.id)
      : `dm_${[currentUsername, targetUsername].sort().join('_')}`;

    if (isGroup) {
      // Direct join for group VC
      await joinVoiceChannel(roomId, true, { name: groupOrRoomId || 'Group VC' });
    } else {
      // 1-on-1 ringing
      playRingtone('outgoing');
      setActiveCall({
        status: 'calling',
        roomId,
        chatId: targetUsername,
        isGroup: false,
        remoteUser: { username: targetUsername, name: targetUsername },
        participants: [],
        isMuted: false,
        isDeafened: false,
        isSpeaking: false,
      });

      socketRef.current?.emit('call:initiate', {
        targetUsername,
        roomId,
        caller: {
          username: currentUsername,
          name: currentDisplayName,
          avatar: currentUserAvatar,
        },
      });
    }
  };

  const acceptCall = async () => {
    stopRingtone();
    if (!activeCall.roomId) return;

    socketRef.current?.emit('call:respond', {
      callerSocketId: activeCall.remoteUser?.socketId,
      roomId: activeCall.roomId,
      accepted: true,
    });

    await joinVoiceChannel(activeCall.roomId, false, activeCall.remoteUser);
  };

  const declineCall = () => {
    stopRingtone();
    socketRef.current?.emit('call:respond', {
      callerSocketId: activeCall.remoteUser?.socketId,
      roomId: activeCall.roomId,
      accepted: false,
    });
    cleanupVoiceCall();
  };

  const joinVoiceChannel = async (roomId, isGroup = false, targetInfo = null) => {
    try {
      // Obtain mic
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
        localStreamRef.current = stream;
        startSpeakingDetection(stream);
      } catch (err) {
        console.warn('Microphone permission not granted or unavailable:', err);
      }

      setActiveCall((prev) => ({
        ...prev,
        status: 'connected',
        roomId,
        isGroup,
        remoteUser: targetInfo || prev.remoteUser,
      }));

      // Join room in socket
      socketRef.current?.emit('vc:join', {
        roomId,
        user: {
          username: currentUsername,
          name: currentDisplayName,
          avatar: currentUserAvatar,
        },
      });
    } catch (e) {
      console.error('Error joining VC:', e);
      cleanupVoiceCall();
    }
  };

  const cleanupVoiceCall = useCallback(() => {
    stopRingtone();

    if (speakingDetectionIntervalRef.current) {
      clearInterval(speakingDetectionIntervalRef.current);
      speakingDetectionIntervalRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    peerConnectionsRef.current.forEach((pc) => pc.close());
    peerConnectionsRef.current.clear();

    remoteAudiosRef.current.forEach((audio) => {
      audio.srcObject = null;
    });
    remoteAudiosRef.current.clear();

    if (socketRef.current && activeCall.roomId) {
      socketRef.current.emit('vc:leave', { roomId: activeCall.roomId });
    }

    setActiveCall({
      status: 'idle',
      roomId: null,
      chatId: null,
      isGroup: false,
      remoteUser: null,
      participants: [],
      isMuted: false,
      isDeafened: false,
      isSpeaking: false,
    });
  }, [activeCall.roomId, stopRingtone]);

  const endCall = () => {
    if (socketRef.current && activeCall.roomId) {
      socketRef.current.emit('call:end', { roomId: activeCall.roomId });
    }
    cleanupVoiceCall();
  };

  // Toggle Mute (Mic)
  const toggleMute = () => {
    const nextMuted = !activeCall.isMuted;
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    setActiveCall((prev) => ({ ...prev, isMuted: nextMuted }));
    if (socketRef.current && activeCall.roomId) {
      socketRef.current.emit('vc:state-update', {
        roomId: activeCall.roomId,
        isMuted: nextMuted,
      });
    }
  };

  // Toggle Deafen (Speaker)
  const toggleDeafen = () => {
    const nextDeafened = !activeCall.isDeafened;
    remoteAudiosRef.current.forEach((audio) => {
      audio.muted = nextDeafened;
    });
    setActiveCall((prev) => ({ ...prev, isDeafened: nextDeafened }));
    if (socketRef.current && activeCall.roomId) {
      socketRef.current.emit('vc:state-update', {
        roomId: activeCall.roomId,
        isDeafened: nextDeafened,
      });
    }
  };

  // ----------------------------------------------------
  // Send Chat Message
  // ----------------------------------------------------
  const sendMessage = (roomId, text) => {
    if (!socketRef.current || !roomId || !text.trim()) return;

    socketRef.current.emit('chat:message', {
      roomId,
      text: text.trim(),
      sender: {
        id: currentUsername,
        username: currentUsername,
        name: currentDisplayName,
        avatar: currentUserAvatar,
      },
    });
  };

  // Synchronized VC Bot Control Trigger (From inline buttons)
  const sendVcControl = (action, payload = null) => {
    const currentRoomId = activeChat.type === 'group'
      ? activeChat.id
      : `dm_${[currentUsername, activeChat.id].sort().join('_')}`;

    if (socketRef.current) {
      socketRef.current.emit('vc:control', {
        roomId: activeCall.roomId || currentRoomId,
        action,
        payload,
      });
    }
  };

  // Friend / Group Actions
  const sendFriendRequest = (toUsername) => {
    socketRef.current?.emit('friend:send-request', { toUsername });
  };

  const respondFriendRequest = (requestId, action) => {
    socketRef.current?.emit('friend:respond-request', { requestId, action });
  };

  const createGroup = (name, avatar, members = []) => {
    socketRef.current?.emit('group:create', { name, avatar, members });
  };

  const updateGroup = (groupId, name, avatar) => {
    socketRef.current?.emit('group:update', { groupId, name, avatar });
  };

  const addMemberToGroup = (groupId, username) => {
    socketRef.current?.emit('group:add-member', { groupId, username });
  };

  const presenceIdentity = useEffectEvent(() => ({ id: currentUsername, username: currentUsername, name: currentDisplayName, avatar: currentUserAvatar }));
  const currentPresenceTrack = useEffectEvent(() => currentTrack
    ? { title: currentTrack.title || currentTrack.name, artist: currentTrack.artist || currentTrack.artists }
    : null);
  const liveSocketActions = useEffectEvent(() => ({
    searchYouTube, searchTracks, playTrack, togglePlay, isPlaying, handleNext, toggle8DAudio, applyFxPreset,
    createPeerConnection, closePeer, joinVoiceChannel, cleanupVoiceCall,
  }));

  // ----------------------------------------------------
  // 3. Socket.io Client Connection & Setup
  // ----------------------------------------------------
  useEffect(() => {
    let socket = null;
    let active = true;

    const connectSocket = async () => {
      let targetPort = DEFAULT_PORT;
      if (platformBridge?.getSocialPort) {
        try {
          const port = await platformBridge.getSocialPort();
          if (port) targetPort = port;
        } catch (_e) {}
      }
      if (!active) return;
      setServerPort(targetPort);

      const url = platformBridge.socialUrl;
      if (!url) return;
      socket = acquireSocialSocket({ key: user?.email || platformBridge.accountSession.scope, url,
      auth: async callback => { callback({ sessionToken: await platformBridge.getSessionToken() }); },
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
        timeout: 15000,
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        setIsConnected(true);
        // Register current user
        socket.emit('user:register', {
          ...presenceIdentity(),
          currentTrack: currentPresenceTrack(),
        });
      });

      socket.on('disconnect', () => {
        setIsConnected(false);
      });

      // Data snapshot
      socket.on('social:snapshot', (data) => {
        if (data.friends) setFriends(data.friends);
        if (data.incomingRequests) setIncomingRequests(data.incomingRequests);
        if (data.outgoingRequests) setOutgoingRequests(data.outgoingRequests);
        if (data.groups) setGroups(data.groups);
        if (data.allUsers) setAllUsers(data.allUsers);
      });

      // Real-time friend events
      socket.on('friend:request-received', ({ request }) => {
        setIncomingRequests((prev) => [request, ...prev.filter((r) => r.id !== request.id)]);
      });

      socket.on('friend:request-sent', ({ request }) => {
        setOutgoingRequests((prev) => [request, ...prev.filter((r) => r.id !== request.id)]);
      });

      socket.on('user:presence', ({ username, online, status, currentTrack: track }) => {
        setFriends((prev) =>
          prev.map((f) => (f.username === username ? { ...f, online, status: status || f.status, currentTrack: track !== undefined ? track : f.currentTrack } : f))
        );
      });

      // Group events
      socket.on('group:created', ({ group }) => {
        setGroups((prev) => [group, ...prev.filter((g) => g.id !== group.id)]);
      });
      socket.on('group:updated', ({ group }) => {
        setGroups((prev) => prev.map((g) => (g.id === group.id ? group : g)));
      });

      // Chat messages
      socket.on('room:history', ({ roomId, messages }) => {
        setMessagesByRoom((prev) => ({ ...prev, [roomId]: messages }));
      });

      socket.on('chat:message', (message) => {
        setMessagesByRoom((prev) => {
          const roomMsgs = prev[message.roomId] || [];
          if (roomMsgs.some((m) => m.id === message.id)) return prev;
          return { ...prev, [message.roomId]: [...roomMsgs, message] };
        });
      });

      // ----------------------------------------------------
      // Phase 3: Synchronized VC Playback Handler
      // Peer-to-Peer local playback: NO WebRTC audio streaming!
      // Native 32-bit Hi-Fi audio fetched locally on each client
      // ----------------------------------------------------
      socket.on('vc:play-song', async ({ songQuery, trackData, requestedBy, roomId }) => {
        console.log(`[VC Sync] Received sync command for "${songQuery}" from ${requestedBy}`);
        setSyncedVcTrack({ query: songQuery, requestedBy, roomId, timestamp: Date.now() });

        try {
          if (trackData) { await liveSocketActions().playTrack(trackData); return; }
          const { searchYouTube, searchTracks } = liveSocketActions();
          let foundTrack = null;
          // 1. Search YouTube or Universal track
          if (searchYouTube) {
            const results = await searchYouTube(songQuery);
            if (results && results.length > 0) {
              foundTrack = results[0];
            }
          }
          if (!foundTrack && searchTracks) {
            const trackResults = await searchTracks(songQuery);
            if (trackResults && trackResults.length > 0) {
              foundTrack = trackResults[0];
            }
          }

          if (active && foundTrack) {
            // Play locally at full native uncompressed fidelity!
            await liveSocketActions().playTrack(foundTrack);
          }
        } catch (err) {
          console.warn('[VC Sync] Error resolving synced track locally:', err);
        }
      });

      // Synced VC Control Action (Pause/Resume/Skip/FX)
      socket.on('vc:control-action', ({ action, payload }) => {
        const { togglePlay, isPlaying, handleNext, toggle8DAudio, applyFxPreset } = liveSocketActions();
        if (action === 'toggle-play' || (action === 'play' && !isPlaying) || (action === 'pause' && isPlaying)) {
          togglePlay();
        } else if (action === 'skip') {
          handleNext();
        } else if (action === 'toggle-8d') {
          toggle8DAudio();
        } else if (action === 'preset' && payload?.presetName) {
          applyFxPreset(payload.presetName);
        }
      });

      // ----------------------------------------------------
      // Phase 2: WebRTC Voice Calls & Signaling Listeners
      // ----------------------------------------------------
      // WebRTCProvider is the sole owner of incoming calls and microphone state.

    };

    if (platformBridge?.accountSession?.socialToken || token || accessToken) connectSocket();

    return () => {
      active = false;
      stopRingtone();
      if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
        if (socketRef.current === socket) socketRef.current = null;
      }
      setIsConnected(false);
    };
  }, [user?.email, Boolean(token || accessToken || platformBridge.accountSession?.socialToken), playRingtone, stopRingtone]);


  return (
    <SocialContext.Provider
      value={{
        isConnected,
        serverPort,
        friends,
        incomingRequests,
        outgoingRequests,
        groups,
        allUsers,
        activeChat,
        setActiveChat,
        messagesByRoom,
        activeCall,
        syncedVcTrack,
        is8DActive,
        startCall,
        acceptCall,
        declineCall,
        endCall,
        toggleMute,
        toggleDeafen,
        sendMessage,
        sendVcControl,
        sendFriendRequest,
        respondFriendRequest,
        createGroup,
        updateGroup,
        addMemberToGroup,
        currentUsername,
        currentDisplayName,
        currentUserAvatar,
      }}
    >
      {children}
    </SocialContext.Provider>
  );
}

export function useSocial() {
  const context = useContext(SocialContext);
  if (!context) {
    throw new Error('useSocial must be used within a SocialProvider');
  }
  return context;
}
