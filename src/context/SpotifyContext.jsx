import { normalizeAndroidPlayback } from '../platform/androidPlaybackSource.mjs';
import { audiusStreamUrl } from '../platform/audiusCatalog.mjs';
import { createPlaybackResolution } from '../services/playbackResolution.mjs';
import { applyAudioState, needsDirectAudio, prepareAudioPlayback } from '../services/applyAudioState.mjs';
import { useDiscordPresence } from '../hooks/useDiscordPresence';
import { App } from '@capacitor/app';
import { loopbackPlayerAPI } from '../services/loopbackPlayer.mjs';
import { createHybridPlayer } from '../services/hybridPlayer.mjs';
import '../services/hybridPlayer.css';
import { useAudioEnhancements } from '../hooks/useAudioEnhancements';
import { EQ_FREQUENCIES, useAudioPreferences } from '../services/audioPreferences';
import { platformBridge, platform } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useRef, useCallback, useEffectEvent } from 'react';
import AddToPlaylistModal from '../components/AddToPlaylistModal';
import { useAuthStore } from '../store/useAuthStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { threeBandLevels } from '../../shared/islandLayout.mjs';

function audioDiagnostic(phase, requestId, source) {
  if (!import.meta.env.DEV && !platform.isAndroid) return;
  const entries = window.__musifyAudioDiagnostics ||= [];
  entries.push({ phase, requestId, source, at: performance.now() });
  if (entries.length > 64) entries.shift();
}

export const FX_PRESETS = [
  {
    name: 'Flat / Studio',
    category: 'acoustic',
    tag: 'Pure Reference',
    bass: 0,
    mid: 0,
    treble: 0,
    air: 0,
    reverbWet: 0,
    reverbSpace: 'studio',
    preamp: 1.0,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Nightcore',
    category: 'transform',
    tag: '1.25x Speed + Pitch Shift',
    bass: 1,
    mid: 2,
    treble: 3,
    air: 2,
    reverbWet: 0.05,
    reverbSpace: 'studio',
    preamp: 1.0,
    playbackRate: 1.25,
    preservesPitch: false,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Slowed + Reverb',
    category: 'transform',
    tag: '0.85x Chopped + Ambient Reverb',
    bass: 4,
    mid: -1,
    treble: -2,
    air: -2,
    reverbWet: 0.65,
    reverbSpace: 'hall',
    preamp: 1.0,
    playbackRate: 0.85,
    preservesPitch: false,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Underwater',
    category: 'transform',
    tag: '400Hz Submerged Lowpass',
    bass: 6,
    mid: -4,
    treble: -10,
    air: -12,
    reverbWet: 0.35,
    reverbSpace: 'hall',
    preamp: 1.1,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'lowpass',
    filterFreq: 400,
    filterQ: 1.2,
    distortion: 0,
  },
  {
    name: 'Telephone / Lo-Fi',
    category: 'transform',
    tag: '1500Hz Bandpass + Tube Saturation',
    bass: -8,
    mid: 5,
    treble: -6,
    air: -10,
    reverbWet: 0.12,
    reverbSpace: 'studio',
    preamp: 1.0,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'bandpass',
    filterFreq: 1500,
    filterQ: 2.0,
    distortion: 18,
  },
  {
    name: 'Deep Bass Boost',
    category: 'acoustic',
    tag: '+10dB Sub Punch',
    bass: 10,
    mid: -1,
    treble: 1,
    air: 0,
    reverbWet: 0.08,
    reverbSpace: 'hall',
    preamp: 1.0,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Club / Electronic',
    category: 'acoustic',
    tag: 'Dynamic V-Curve',
    bass: 7,
    mid: 2,
    treble: 5,
    air: 3,
    reverbWet: 0.18,
    reverbSpace: 'hall',
    preamp: 1.05,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Vocal Clarity',
    category: 'acoustic',
    tag: '+5dB Mid Warmth',
    bass: -2,
    mid: 5,
    treble: 3,
    air: 2,
    reverbWet: 0.12,
    reverbSpace: 'studio',
    preamp: 1.0,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Arena Reverb',
    category: 'acoustic',
    tag: 'Cathedral Spatialization',
    bass: 2,
    mid: 0,
    treble: 4,
    air: 4,
    reverbWet: 0.65,
    reverbSpace: 'cathedral',
    preamp: 0.9,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
  {
    name: 'Ambient Space',
    category: 'acoustic',
    tag: 'Endless Decay & Shimmer',
    bass: 3,
    mid: -2,
    treble: 2,
    air: 5,
    reverbWet: 0.8,
    reverbSpace: 'ambient',
    preamp: 0.85,
    playbackRate: 1.0,
    preservesPitch: true,
    filterType: 'allpass',
    filterFreq: 1000,
    filterQ: 1.0,
    distortion: 0,
  },
];

function makeDistortionCurve(amount = 20, n_samples = 44100) {
  if (!amount || amount <= 0) return null;
  const curve = new Float32Array(n_samples);
  const k = Math.max(0.1, typeof amount === 'number' ? amount : 20);
  for (let i = 0; i < n_samples; ++i) {
    const x = (i * 2) / n_samples - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function createImpulseResponse(ctx, duration = 1.8, decay = 2.0) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  for (let i = 0; i < length; i++) {
    const envelope = Math.pow(1 - i / length, decay);
    left[i] = (Math.random() * 2 - 1) * envelope;
    right[i] = (Math.random() * 2 - 1) * envelope;
  }
  return impulse;
}

const SpotifyContext = createContext(null);

export function SpotifyProvider({ children }) {
  const activeThemeColor = usePlayerStore((state) => state.activeThemeColor);
  // Credentials & Tokens
  const [clientId, setClientId] = useState(() => accountStorage.getItem('musify_spotify_client_id') || '');
  const [clientSecret, setClientSecret] = useState(() => '');
  const [accessToken, setAccessToken] = useState(() => '');
  const [refreshToken, setRefreshToken] = useState(() => '');

  // YouTube Engine Preferences
  const [youtubeEnabled, setYoutubeEnabled] = useState(() => {
    return accountStorage.getItem('musify_yt_enabled') !== 'false';
  });
  const [preferredEngine, setPreferredEngine] = useState(() => {
    return accountStorage.getItem('musify_preferred_engine') || 'auto'; // 'auto' | 'spotify' | 'youtube'
  });

  // Connection state
  const isAuthenticated = Boolean(accessToken);
  const [userProfile, setUserProfile] = useState(null);
  const [deviceId, setDeviceId] = useState(null);
  const [isSdkReady, setIsSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState(null);

  // Playback state (clean initial state, no dummy songs)
  const [currentTrack, setCurrentTrack] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const setProgressMs = usePlayerStore.getState().setProgressMs;
  const [volume, setVolume] = useState(() => {
    try { const saved = JSON.parse(accountStorage.getItem('musify_app_state') || '{}').lastPlaybackState || JSON.parse(accountStorage.getItem('musify_last_playback') || '{}'); return Number.isFinite(saved.volume) ? Math.max(0, Math.min(1, saved.volume)) : .8; } catch { return .8; }
  });
  const volumeChangedRef = useRef(false), playbackReadyRef = useRef(Promise.resolve());
  const [audioBuffering, setAudioBuffering] = useState(false);
  const sharedStreamRef = useRef(null);
  const [playbackResolution] = useState(() => createPlaybackResolution({
    load: (id, signal) => platformBridge.getYouTubeStream(id, { signal }),
    release: id => platformBridge.releaseAudioSource?.(id), cancel: value => platformBridge.cancelYouTubeStream?.(value),
  }));
  const audioCacheStats = useCallback(() => playbackResolution.stats(), [playbackResolution]);
  const clearAudioCache = useCallback(() => playbackResolution.clearInactive(), [playbackResolution]);
  const selectSharedStream = useCallback((streamId) => {
    const previous = sharedStreamRef.current;
    sharedStreamRef.current = streamId;
    if (previous && previous !== streamId && !playbackResolution.ownsLease(previous)) platformBridge?.releaseAudioSource?.(previous);
  }, [playbackResolution]);
  const [isMuted, setIsMuted] = useState(volume === 0);
  const [isShuffle, setIsShuffle] = useState(false);
  const [isRepeat, setIsRepeat] = useState(false);
  const [playbackMode, setPlaybackMode] = useState('demo');
  const playbackModeRef = useRef(playbackMode);
  useEffect(() => { playbackModeRef.current = playbackMode; }, [playbackMode]);
  const [queue, setQueue] = useState([]);
  const [userQueue, setUserQueue] = useState(() => {
    if (!platform.isAndroid) return [];
    try {
      const saved = JSON.parse(accountStorage.getItem('android-queue') || '[]');
      return Array.isArray(saved) ? saved.slice(0, 100) : [];
    } catch { return []; }
  });
  useEffect(() => {
    if (platform.isAndroid) accountStorage.setItem('android-queue', JSON.stringify(userQueue.slice(0, 100)));
  }, [userQueue]);
  const [infiniteAutoplay, setInfiniteAutoplay] = useState(true);

  // 8D Audio Binaural Spatialization State
  const [is8DActive, setIs8DActive] = useState(false);
  const is8DActiveRef = useRef(false);

  // Visibility & Memory Throttling
  const [isWindowVisible, setIsWindowVisible] = useState(true);

  // Audio elements & node refs
  const audioElementRef = useRef(null);
  const playerRef = useRef(null);
  const [frequencyData] = useState(() => new Uint8Array(32));

  // Web Audio DSP Engine Refs (Stored in useRef strictly, not useState)
  const audioCtxRef = useRef(null);
  const mediaSourceRef = useRef(null);
  const preampGainRef = useRef(null);
  const inputGainRef = useRef(null);
  const bassFilterRef = useRef(null);
  const midFilterRef = useRef(null);
  const trebleFilterRef = useRef(null);
  const airFilterRef = useRef(null);
  const delayNodeRef = useRef(null);
  const feedbackGainRef = useRef(null);
  const echoGainRef = useRef(null);
  const stereoPannerRef = useRef(null);
  const convolverNodeRef = useRef(null);
  const dryGainRef = useRef(null);
  const wetGainRef = useRef(null);
  const masterFxRef = useRef(null);
  const specialFilterRef = useRef(null);
  const analyserRef = useRef(null);
  const waveShaperRef = useRef(null);
  const playbackRateRef = useRef(1.0);
  const preservesPitchRef = useRef(true);
  const fxNodesRef = useRef(null);
  const [fxState, setFxState] = useState(() => {
    const defaults = {
      isEnabled: true,
      preamp: 1.0,
      bass: 0,
      mid: 0,
      treble: 0,
      air: 0,
      reverbWet: 0,
      reverbSpace: 'studio',
      presetName: 'Flat / Studio',
      playbackRate: 1.0,
      preservesPitch: true,
      echoTime: 0.25,
      echoFeedback: 0.35,
      echoWet: 0.0,
      filterType: 'allpass',
      filterFreq: 1000,
      filterQ: 1,
      distortion: 0,
    };
    try {
      const saved = JSON.parse(accountStorage.getItem('remixer-preferences') || '{}');
      return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, typeof saved[key] === typeof value && (typeof value !== 'number' || Number.isFinite(saved[key])) ? saved[key] : value]));
    } catch { return defaults; }
  });

  const requiresDirectRef = useRef(false);
  const preferences = useAudioPreferences();
  const [audioProcessingStatus, setAudioProcessingStatus] = useState('');
  const requiresDirect = needsDirectAudio(fxState, preferences, is8DActive);
  const fxStateRef = useRef(fxState);
  const processingTransitionRef = useRef(null);
  const silenceForProcessing = useCallback(() => {
    const audio = audioElementRef.current;
    if (platform.isAndroid || !audio?.hybrid?.embedded || !needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current)) return;
    if (!processingTransitionRef.current) processingTransitionRef.current = { position: audio.currentTime || 0, playing: !audio.paused && !userPausedRef.current };
    startingPlaybackRef.current = true;
    audio.pause();
    setAudioProcessingStatus('Preparing processed audio…');
    setAudioBuffering(true);
  }, []);
  useLayoutEffect(() => { requiresDirectRef.current = requiresDirect; fxStateRef.current = fxState; }, [requiresDirect, fxState]);
  const commitFx = useCallback(updates => {
    const next = typeof updates === 'function' ? updates(fxStateRef.current) : updates;
    fxStateRef.current = next;
    requiresDirectRef.current = needsDirectAudio(next, useAudioPreferences.getState(), is8DActiveRef.current);
    applyAudioState(fxNodesRef.current, next, useAudioPreferences.getState(), duckedRef.current, true);
    if (audioElementRef.current) {
      audioElementRef.current.playbackRate = next.isEnabled ? next.playbackRate || 1 : 1;
      audioElementRef.current.preservesPitch = !next.isEnabled || next.preservesPitch !== false;
    }
    silenceForProcessing();
    setFxState(next);
  }, [silenceForProcessing]);
  useEffect(() => { accountStorage.setItem('remixer-preferences', JSON.stringify(fxState)); }, [fxState]);
  useEffect(() => useAudioPreferences.subscribe(() => {
    requiresDirectRef.current = needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current);
    silenceForProcessing();
  }), [silenceForProcessing]);

  // Refs for callbacks and mutable state to prevent temporal dead zone and dependency thrashing
  const handleNextRef = useRef(null);
  const handlePreviousRef = useRef(null);
  const playTrackRef = useRef(null);
  const persistPlaybackRef = useRef(null);
  const volumeRef = useRef(volume);
  const volumeSaveTimer = useRef(null);
  const mutedRef = useRef(isMuted);
  const playRequestRef = useRef(0), playAbortRef = useRef(null), androidLookupRef = useRef(null);
  const userPausedRef = useRef(false), startingPlaybackRef = useRef(false), visiblePrefetchRef = useRef(null);
  const activeResolutionRef = useRef(), prefetchChainRef = useRef(Promise.resolve()), matchedTracksRef = useRef(new Map());
  const beginPlayRequest = useCallback(() => {
    androidLookupRef.current?.abort();
    const id = ++playRequestRef.current;
    audioDiagnostic('requested', id);
    processingTransitionRef.current = null; setAudioProcessingStatus('');
    userPausedRef.current = false; startingPlaybackRef.current = true; visiblePrefetchRef.current?.abort();
    playAbortRef.current?.abort();
    const controller = new AbortController(); playAbortRef.current = controller;
    const cancellation = playbackResolution.begin(); prefetchChainRef.current = Promise.resolve();
    const audio = audioElementRef.current;
    const nodes = fxNodesRef.current;
    if (nodes) { nodes.masterFx.gain.cancelScheduledValues(nodes.ctx.currentTime); nodes.masterFx.gain.setValueAtTime(0, nodes.ctx.currentTime); nodes.resetTails?.(); }
    stop8DAudioLoopRef.current?.();
    audio?.hybrid?.interrupt(); audio?.pause();
    if (audio) { audio.removeAttribute('src'); audio.load(); }
    if (playerRef.current) void playerRef.current.pause().catch(() => {});
    setIsPlaying(true); setAudioBuffering(true); window.dispatchEvent(new CustomEvent('musify:playback-reset'));
    return { id, signal: controller.signal, cancellation };
  }, [playbackResolution]);
  const duckedRef = useRef(false);

  const effectiveVolume = useCallback(() => {
    if (mutedRef.current) return 0;
    return volumeRef.current * (duckedRef.current && (!fxNodesRef.current || audioElementRef.current?.hybrid?.embedded) ? 0.1 : 1);
  }, []);

  const panOscillator = useRef(null);
  const start8DAudioLoopRef = useRef(null);
  const stop8DAudioLoopRef = useRef(null);

  const stop8DAudioLoop = useCallback(() => {
    const oscillator = panOscillator.current;
    if (!oscillator) return;
    oscillator.stop();
    oscillator.disconnect();
    panOscillator.current = null;
  }, []);

  const start8DAudioLoop = useCallback(() => {
    const ctx = audioCtxRef.current;
    const panner = stereoPannerRef.current;
    if (panOscillator.current || !panner || !ctx || ctx.state === 'closed' ||
        !audioElementRef.current || audioElementRef.current.paused) return;
    const oscillator = ctx.createOscillator();
    oscillator.frequency.value = 0.15;
    oscillator.connect(panner.pan);
    oscillator.start();
    panOscillator.current = oscillator;
  }, []);

  useEffect(() => {
    start8DAudioLoopRef.current = start8DAudioLoop;
    stop8DAudioLoopRef.current = stop8DAudioLoop;
  }, [start8DAudioLoop, stop8DAudioLoop]);

  const toggle8DAudio = useCallback(() => {
    const next = !is8DActiveRef.current;
    is8DActiveRef.current = next;
    setIs8DActive(next);
    usePlayerStore.getState().setIs8DActive(next);
    if (next) start8DAudioLoop();
    else stop8DAudioLoop();
    if (next) silenceForProcessing();
  }, [start8DAudioLoop, stop8DAudioLoop, silenceForProcessing]);

  // Persistent Application State (The "Save Everything" Engine)
  const [likedSongs, setLikedSongs] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState([]);
  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, song: null });
  const [playlistModalTrack, setPlaylistModalTrack] = useState(null);

  // ==========================================
  // Core Helper Functions (Hoisted & Ordered)
  // ==========================================
  const formatDuration = useCallback((ms) => {
    const totalSecs = Math.floor((ms || 0) / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }, []);

  // Persistent Playback State Saver (Exact currentTime in seconds)
  const persistCurrentPlayback = useCallback((curTime, customTrack) => {
    const trk = customTrack || currentTrack;
    if (!trk) return;
    const position = playbackModeRef.current === 'sdk'
      ? usePlayerStore.getState().progressMs / 1000
      : (audioElementRef.current?.currentTime || 0);
    const timeSec = Number.isFinite(curTime) ? curTime : position;
    const playbackState = {
      currentTrack: trk,
      isPlaying: false,
      currentTime: timeSec,
      volume: volumeRef.current,
    };

    if (platformBridge?.saveAppState) {
      platformBridge.saveAppState({ lastPlaybackState: playbackState }).catch((error) => {
        console.warn('Could not save playback position:', error);
      });
    } else {
      try {
        accountStorage.setItem('musify_last_playback', JSON.stringify(playbackState));
      } catch (_e) {}
    }
  }, [currentTrack]);

  // Recently Played History Tracker (Max 50 deduplicated items)
  const addToRecentlyPlayed = useCallback((track) => {
    if (!track) return;
    const trackId = track.id || track.videoId;
    setRecentlyPlayed((prev) => {
      const filtered = prev.filter((t) => t.id !== trackId && (!track.videoId || t.videoId !== track.videoId));
      const next = [track, ...filtered].slice(0, 50);
      if (platformBridge?.addRecentTrack) {
        platformBridge.addRecentTrack(track).catch((error) => console.warn('Could not save listening history:', error));
      } else {
        try {
          accountStorage.setItem('musify_recent_tracks', JSON.stringify(next));
        } catch (_e) {}
      }
      return next;
    });
  }, []);

  // Liked Songs Management
  const isSongLiked = useCallback((trackId) => {
    if (!trackId) return false;
    const str = String(trackId);
    return likedSongs.some((t) => (t.id && String(t.id) === str) || (t.videoId && String(t.videoId) === str));
  }, [likedSongs]);

  const toggleLike = useCallback((track) => {
    if (!track) return;
    if (!platform.isAndroid && !useAuthStore.getState().isLoggedIn) {
      window.dispatchEvent(new CustomEvent('musify:feature-lock', { detail: { feature: 'Likes' } }));
      return;
    }
    const trackId = track.id || track.videoId;
    setLikedSongs((prev) => {
      const exists = prev.some((t) => t.id === trackId || (track.videoId && t.videoId === track.videoId));
      let next;
      if (exists) {
        next = prev.filter((t) => t.id !== trackId && (!track.videoId || t.videoId !== track.videoId));
      } else {
        next = [track, ...prev];
      }
      if (platformBridge?.saveLikedSongs) {
        platformBridge.saveLikedSongs(next);
      }
      try {
        accountStorage.setItem('musify_liked_songs', JSON.stringify(next));
      } catch (_e) {}
      return next;
    });
  }, []);

  // Playlists Storage and Mutation Engine
  const addTrackToPlaylist = useCallback(async (playlistId, track) => {
    if (!playlistId || !track) return;
    if (platformBridge?.addTrackToPlaylist) {
      try {
        await platformBridge.addTrackToPlaylist(playlistId, track);
      } catch (_e) {}
    }
    setPlaylists((prev) => {
      const updated = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const exists = (pl.tracks || []).some((t) => t.id === track.id || (track.videoId && t.videoId === track.videoId));
        if (exists) return pl;
        return { ...pl, tracks: [...(pl.tracks || []), track] };
      });
      if (platformBridge?.saveAppState) {
        platformBridge.saveAppState({ playlists: updated });
      } else {
        accountStorage.setItem('musify_playlists', JSON.stringify(updated));
      }
      return updated;
    });
  }, []);

  const createPlaylist = useCallback(async (name, initialTrack = null, details = {}) => {
    const cleanName = (name || '').trim() || 'New Playlist';
    const description = String(details.description || '').trim().slice(0, 500);
    const cover = String(details.cover || '').trim();
    if (cover) { const url = new URL(cover); if (url.protocol !== 'https:' || url.username || url.password) throw Error('Use an HTTPS URL for playlist artwork.'); }
    let newPl = null;
    if (platformBridge?.createPlaylist) {
      try {
        const res = await platformBridge.createPlaylist({ name: cleanName, description, cover: cover || initialTrack?.thumbnail || initialTrack?.album_art || '' });
        if (res?.success && res.playlist) {
          newPl = res.playlist;
        }
      } catch (_e) {}
    }
    if (!newPl) {
      newPl = {
        id: `pl-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: cleanName,
        description,
        cover: cover || initialTrack?.thumbnail || initialTrack?.album_art || '',
        createdAt: new Date().toISOString(),
        tracks: initialTrack ? [initialTrack] : [],
      };
    }
    setPlaylists((prev) => {
      const updated = [newPl, ...prev.filter((p) => p.id !== newPl.id)];
      if (platformBridge?.saveAppState) {
        platformBridge.saveAppState({ playlists: updated });
      } else {
        accountStorage.setItem('musify_playlists', JSON.stringify(updated));
      }
      return updated;
    });
    if (initialTrack) {
      addTrackToPlaylist(newPl.id, initialTrack);
    }
    return newPl;
  }, [addTrackToPlaylist]);

  const removeTrackFromPlaylist = useCallback(async (playlistId, trackId) => {
    if (!playlistId || !trackId) return;
    if (platformBridge?.removeTrackFromPlaylist) {
      try {
        await platformBridge.removeTrackFromPlaylist(playlistId, trackId);
      } catch (_e) {}
    }
    setPlaylists((prev) => {
      const updated = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        return { ...pl, tracks: (pl.tracks || []).filter((t) => t.id !== trackId && t.videoId !== trackId) };
      });
      if (platformBridge?.saveAppState) {
        platformBridge.saveAppState({ playlists: updated });
      } else {
        accountStorage.setItem('musify_playlists', JSON.stringify(updated));
      }
      return updated;
    });
  }, []);

  const deletePlaylist = useCallback(async (playlistId) => {
    if (!playlistId) return;
    if (platformBridge?.deletePlaylist) {
      try {
        await platformBridge.deletePlaylist(playlistId);
      } catch (_e) {}
    }
    setPlaylists((prev) => {
      const updated = prev.filter((p) => p.id !== playlistId);
      if (platformBridge?.saveAppState) {
        platformBridge.saveAppState({ playlists: updated });
      } else {
        accountStorage.setItem('musify_playlists', JSON.stringify(updated));
      }
      return updated;
    });
  }, []);

  // Context Menu & Modal Openers
  const openContextMenu = useCallback((e, track) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
      if (typeof e.stopPropagation === 'function') {
        e.stopPropagation();
      }
    }
    const x = e ? (e.clientX ?? e.pageX ?? 0) : 0;
    const y = e ? (e.clientY ?? e.pageY ?? 0) : 0;
    setContextMenu({ visible: true, x, y, song: track || null });
  }, []);

  const closeContextMenu = useCallback(() => {
    setContextMenu({ visible: false, x: 0, y: 0, song: null });
  }, []);

  const openPlaylistModal = useCallback((track) => {
    setPlaylistModalTrack(track);
  }, []);

  const closePlaylistModal = useCallback(() => {
    setPlaylistModalTrack(null);
  }, []);

  // Push-to-Talk & Voice Call Smooth Audio Ducking Engine
  const duckAudio = useCallback((shouldDuck) => {
    if (duckedRef.current === shouldDuck) return;
    duckedRef.current = shouldDuck;
    const gain = masterFxRef.current?.gain;
    const ctx = fxNodesRef.current?.ctx;
    if (audioElementRef.current?.hybrid?.embedded) { audioElementRef.current.volume = effectiveVolume(); }
    if (gain && ctx) {
      gain.cancelScheduledValues(ctx.currentTime);
      gain.setValueAtTime(shouldDuck ? 0.1 : 1, ctx.currentTime);
    } else if (audioElementRef.current) {
      audioElementRef.current.volume = effectiveVolume();
    }
  }, [effectiveVolume]);

  // Subscribe to PTT Audio Ducking
  useEffect(() => {
    let unsubStart = null;
    let unsubStop = null;
    if (platformBridge?.onStartVoiceRecording) {
      unsubStart = platformBridge.onStartVoiceRecording(() => {
        duckAudio(true);
      });
    }
    if (platformBridge?.onStopVoiceRecording) {
      unsubStop = platformBridge.onStopVoiceRecording(() => {
        duckAudio(false);
      });
    }
    return () => {
      if (unsubStart) unsubStart();
      if (unsubStop) unsubStop();
    };
  }, [duckAudio]);

  // Initialize Persistent Application State on App Mount
  useEffect(() => {
    let active = true;

    const loadState = async () => {
      let state = null;
      let likedList = null;

      if (platformBridge?.getLikedSongs) {
        try {
          const res = await platformBridge.getLikedSongs();
          if (Array.isArray(res)) likedList = res;
        } catch (_e) {}
      }

      if (platformBridge?.getAppState) {
        try {
          state = await platformBridge.getAppState();
        } catch (e) {
          console.warn('Could not read app state from IPC:', e);
        }
      }

      if (!state) {
        try {
          const local = accountStorage.getItem('musify_app_state');
          state = local ? JSON.parse(local) : {};
          state.playlists = JSON.parse(accountStorage.getItem('musify_playlists') || 'null') ?? state.playlists;
          state.recentlyPlayed = JSON.parse(accountStorage.getItem('musify_recent_tracks') || 'null') ?? state.recentlyPlayed;
          state.lastPlaybackState = JSON.parse(accountStorage.getItem('musify_last_playback') || 'null') ?? state.lastPlaybackState;
        } catch (_e) {}
      }

      if (!likedList && state && Array.isArray(state.likedSongs)) {
        likedList = state.likedSongs;
      }

      if (!likedList) {
        try {
          const localLiked = accountStorage.getItem('musify_liked_songs');
          if (localLiked) likedList = JSON.parse(localLiked);
        } catch (_e) {}
      }

      if (!active) return;

      if (Array.isArray(likedList)) {
        setLikedSongs(likedList);
      } else if (state && Array.isArray(state.likedSongs)) {
        setLikedSongs(state.likedSongs);
      }

      if (!state) return;
      if (Array.isArray(state.playlists)) {
        setPlaylists(state.playlists);
      }
      if (Array.isArray(state.recentlyPlayed)) {
        setRecentlyPlayed(state.recentlyPlayed);
      }

      // Restore Last Playback State
      if (state.lastPlaybackState?.currentTrack) {
        const last = state.lastPlaybackState;
        const savedTrack = platform.isAndroid ? normalizeAndroidPlayback(last.currentTrack) || last.currentTrack : last.currentTrack;
        setCurrentTrack(savedTrack);
        const savedYouTube = savedTrack.source === 'youtube' || savedTrack.uri?.startsWith('youtube:');
        if (savedYouTube) setPlaybackMode('youtube');
        if (!volumeChangedRef.current && Number.isFinite(last.volume)) {
          volumeRef.current = Math.max(0, Math.min(1, last.volume));
          mutedRef.current = volumeRef.current === 0;
          setVolume(volumeRef.current);
          setIsMuted(mutedRef.current);
          if (audioElementRef.current) audioElementRef.current.volume = effectiveVolume();
        }

        const savedSec = Number.isFinite(last.currentTime) ? Math.max(0, last.currentTime) : 0;
        setProgressMs(Math.floor(savedSec * 1000));

        if (!platform.isAndroid && !savedYouTube && audioElementRef.current && (savedTrack.audio_stream || savedTrack.preview_url)) {
          audioElementRef.current.src = savedTrack.audio_stream || savedTrack.preview_url || '';
          audioElementRef.current.currentTime = savedSec;
        }
      }
    };

    playbackReadyRef.current = loadState().catch((error) => console.warn('Could not restore playback:', error));
    return () => {
      active = false;
    };
  }, [effectiveVolume, setProgressMs]);

  // YouTube Audio Search
  const searchYouTube = useCallback(async (query) => {
    if (!query || !query.trim()) return [];
    if (platformBridge?.searchYouTube) {
      try {
        const results = await platformBridge.searchYouTube(query);
        return results || [];
      } catch (e) {
        console.error('YouTube search error:', e);
      }
    }
    return [];
  }, []);

  // Play YouTube through the shared source, with the existing direct URL as a local fallback.
  const playYouTubeTrack = useCallback(async (trackOrQuery, startTime = 0, attempt = beginPlayRequest()) => {
    const { id: request, signal } = attempt;
    if (!audioElementRef.current) await playbackReadyRef.current;
    const current = () => !signal.aborted && !userPausedRef.current && request === playRequestRef.current;
    let track;
    try { track = typeof trackOrQuery === 'string' ? (await searchYouTube(trackOrQuery))?.[0] : trackOrQuery; }
    catch (error) { if (current()) { startingPlaybackRef.current = false; setIsPlaying(false); setAudioBuffering(false); window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message })); } return null; }
    if (!current()) return null;
    if (!track) { startingPlaybackRef.current = false; setIsPlaying(false); setAudioBuffering(false); return null; }
    const audio = audioElementRef.current;
    if (!audio) return null;
    const videoId = platform.isAndroid ? normalizeAndroidPlayback(track)?.videoId
      : track.videoId || String(track.id).replace(/^youtube:video:/, '');
    const directRequired = needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current);
    if (platform.isAndroid) {
      const updated = normalizeAndroidPlayback(track);
      try {
        if (!videoId || updated?.source !== 'youtube') throw Error('This recording is missing a valid YouTube video ID.');
        await platformBridge.nativeAudio.pause();
        if (!current()) return null;
        document.activeElement?.blur();
        selectSharedStream(null); setCurrentTrack(updated);
        setPlaybackMode('youtube'); setProgressMs(Math.round(startTime * 1000));
        window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'nowPlaying' } }));
        await audio.hybrid.waitForStage(signal);
        if (!current()) return null;
        audio.volume = effectiveVolume();
        await audio.hybrid.useEmbedded(videoId, startTime);
        if (!current()) return null;
        const played = { ...updated, duration_ms: Math.round(audio.duration * 1000) || updated.duration_ms };
        setCurrentTrack(played);
        addToRecentlyPlayed(played); persistCurrentPlayback(startTime, played);
        return played;
      } catch (error) {
        if (!current()) return null;
        startingPlaybackRef.current = false; setAudioBuffering(false); setIsPlaying(false);
        if (error.name !== 'AbortError') {
          audioDiagnostic('embed-error', request, error.code || error.name);
          window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message }));
        }
        return null;
      }
    }
    requiresDirectRef.current = directRequired;
    selectSharedStream(null); setCurrentTrack({ ...track, videoId, source: 'youtube' });
    setPlaybackMode('youtube'); setAudioBuffering(true); setProgressMs(Math.round(startTime * 1000));
    playbackResolution.activate(videoId);
    if (playbackResolution.peek(videoId)?.streamId) await attempt.cancellation;
    if (!current()) return null;
    const cached = playbackResolution.peek(videoId);
    const resolution = activeResolutionRef.current = playbackResolution.resolve(videoId, signal);
    resolution.catch(() => {});
    const commit = updated => {
      if (!current()) return null;
      startingPlaybackRef.current = false; setCurrentTrack(updated); setIsPlaying(true); setAudioBuffering(false);
      setAudioProcessingStatus(''); processingTransitionRef.current = null;
      addToRecentlyPlayed(updated); persistCurrentPlayback(startTime, updated); return updated;
    };
    const startEmbedded = async () => {
      if (!current()) return null;
      if (needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current)) throw Error('Selected effects require processed audio.');
      audio.volume = effectiveVolume();
      // A warm player receives loadVideoById now; resolver work is never on this path.
      await audio.hybrid.useEmbedded(videoId, startTime, true, () => !needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current));
      return commit({ ...track, videoId, duration_ms: track.duration_ms || Math.round((audio.duration || 0) * 1000), source: 'youtube' });
    };
    const startDirect = async stream => {
      if (!current()) return null;
      const handoff = audio.hybrid?.useDirect(); if (handoff) await handoff;
      if (!current()) return null;
      selectSharedStream(stream.streamId || null);
      const url = stream.localStreamUrl || stream.streamUrl;
      if (!url) throw Error('Direct audio is unavailable.');
      audioDiagnostic('source-resolved', request, 'direct');
      audio.preload = 'auto'; audio.src = url; audio.currentTime = startTime;
      audio.volume = effectiveVolume(); audio.playbackRate = playbackRateRef.current; audio.preservesPitch = preservesPitchRef.current;
      applyAudioState(fxNodesRef.current, fxStateRef.current, useAudioPreferences.getState(), duckedRef.current);
      if (audio.hybrid) await audio.hybrid.playDirect(directRequired ? 5000 : 1000); else await audio.play();
      return commit({ ...track, videoId, audio_stream: stream.streamUrl, duration_ms: track.duration_ms || stream.duration_ms || 0, source: 'youtube' });
    };
    try {
      if (directRequired) setAudioProcessingStatus('Preparing processed audio…');
      if (audio.hybrid && !cached && !directRequired) {
        try { return await startEmbedded(); }
        catch (error) { if (!current() || error.name === 'AbortError') return null; return await startDirect(await resolution); }
      }
      try { return await startDirect(cached || await resolution); }
      catch (error) { if (!current() || error.name === 'AbortError') throw error; playbackResolution.invalidate(videoId); if (!audio.hybrid || needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current)) throw error; return await startEmbedded(); }
    } catch (error) {
      if (current() && error.name !== 'AbortError') { userPausedRef.current = true; audio.pause(); startingPlaybackRef.current = false; setAudioBuffering(false); setIsPlaying(false); if (requiresDirectRef.current) setAudioProcessingStatus('Processed playback unavailable. Your effects are saved; retry or bypass processing to use standard playback.'); window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message })); }
      return null;
    }
  }, [beginPlayRequest, playbackResolution, searchYouTube, effectiveVolume, addToRecentlyPlayed, persistCurrentPlayback, setProgressMs, selectSharedStream]);

  // Universal Play track (Spotify, YouTube, or Demo)
  const playTrack = useCallback(async function playResolvedTrack(track, options, attempt) {
    if (!track) return false;
    if (platform.isAndroid && !attempt && !track.isAd && track.id !== 'musify-sponsor-ad') {
      androidLookupRef.current?.abort();
      const pending = new AbortController();
      androidLookupRef.current = pending;
      const original = track;
      const scope = platformBridge.accountSession.scope;
      let playback = normalizeAndroidPlayback(track);
      const needsMatch = !playback && ['apple', 'spotify-import'].includes(track.source);
      try {
        if (track.source === 'offline') playback = await platformBridge.resolveAndroidLocal(track, pending.signal);
        if (needsMatch) playback = await platformBridge.matchTrack(track, { signal: pending.signal });
        pending.signal.throwIfAborted();
        if (scope !== platformBridge.accountSession.scope) return false;
        if (!playback) throw Error('This recording is missing a valid playback identifier.');
        if (needsMatch) {
          // A verified recording ID is durable metadata, even if the player is closed during startup.
          await platformBridge.rememberAndroidMatch(original, playback, scope).catch(error => {
            if (error.name !== 'AbortError') audioDiagnostic('binding-save-error', playRequestRef.current, error.name);
          });
          pending.signal.throwIfAborted();
          if (scope !== platformBridge.accountSession.scope) return false;
        }
      } catch (error) {
        if (!pending.signal.aborted && error.name !== 'AbortError') {
          window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message }));
        }
        return false;
      } finally {
        if (androidLookupRef.current === pending) androidLookupRef.current = null;
      }
      return playResolvedTrack(playback, options, beginPlayRequest());
    }
    attempt ||= beginPlayRequest();
    const request = attempt.id;
    if (!audioElementRef.current) await playbackReadyRef.current;
    if (request !== playRequestRef.current) return false;
    window.dispatchEvent(new CustomEvent('musify:playback-reset'));
    if (track.source === 'spotify-import') {
      try { const matched = matchedTracksRef.current.get(track.id) || await platformBridge.matchTrack(track); matchedTracksRef.current.set(track.id, matched); if (request !== playRequestRef.current) return false; return playResolvedTrack(matched, options, attempt); }
      catch (error) { if (request === playRequestRef.current && !attempt.signal.aborted) { startingPlaybackRef.current = false; setIsPlaying(false); setAudioBuffering(false); window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message })); } return false; }
    }
    if (track.source === 'youtube' || track.uri?.startsWith('youtube:')) return playYouTubeTrack(track, platform.isAndroid ? Number(options?.position) || 0 : 0, attempt);

    try {
      if (platform.isAndroid) await platformBridge.nativeAudio.pause();
      if (request !== playRequestRef.current) return false;
      await audioElementRef.current?.hybrid?.useDirect();
    } catch (error) {
      if (request === playRequestRef.current) {
        startingPlaybackRef.current = false; setAudioBuffering(false); setIsPlaying(false);
        if (error.name !== 'AbortError') window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message }));
      }
      return false;
    }
    if (request !== playRequestRef.current) return false;
    audioElementRef.current?.pause();
    selectSharedStream(null);
    if (stop8DAudioLoopRef.current) {
      stop8DAudioLoopRef.current();
    }

    const startPosition = platform.isAndroid ? Math.max(0, Number(options?.position) || 0) : 0;
    setCurrentTrack(track);
    setProgressMs(Math.round(startPosition * 1000));
    if (!platform.isAndroid) {
      addToRecentlyPlayed(track);
      persistCurrentPlayback(startPosition, track);
    }

    // If Spotify SDK is active and connected
    if (isSdkReady && deviceId && accessToken && track.uri?.startsWith('spotify:')) {
      try {
        const response = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ uris: [track.uri] }), signal: attempt.signal,
        });

        if (request !== playRequestRef.current) return false;
        if (response.ok) {
          setPlaybackMode('sdk');
          setIsPlaying(true);
          return true;
        }
      } catch (e) {
        console.warn('Spotify play failed, falling back:', e);
      }
    }

    if (request !== playRequestRef.current) return false;

    // Direct playback / preview mode
    if (audioElementRef.current) {
      try {
        const streamUrl = track.source === 'audius' ? audiusStreamUrl(track.audiusId) : track.audio_stream || track.preview_url || '';
        if (streamUrl) {
          audioElementRef.current.preload = 'auto';
          audioElementRef.current.crossOrigin = 'anonymous';
          audioElementRef.current.src = streamUrl;
          if (startPosition) audioElementRef.current.currentTime = startPosition;
          if (platform.isAndroid && options?.paused) {
            startingPlaybackRef.current = false;
            userPausedRef.current = true;
            setAudioBuffering(false);
            setIsPlaying(false);
            setPlaybackMode('demo');
            return true;
          }
          audioElementRef.current.volume = effectiveVolume();
          audioElementRef.current.playbackRate = playbackRateRef.current;
          audioElementRef.current.preservesPitch = preservesPitchRef.current;
          if ('mozPreservesPitch' in audioElementRef.current) {
            audioElementRef.current.mozPreservesPitch = preservesPitchRef.current;
          }
          if ('webkitPreservesPitch' in audioElementRef.current) {
            audioElementRef.current.webkitPreservesPitch = preservesPitchRef.current;
          }
          const p = audioElementRef.current.play();
          if (p !== undefined) {
            await p;
          }
          if (request !== playRequestRef.current || attempt.signal.aborted || userPausedRef.current) return false;
          if (platform.isAndroid) {
            addToRecentlyPlayed(track);
            persistCurrentPlayback(startPosition, track);
          }
          setIsPlaying(true);
          setPlaybackMode('demo');
          return true;
        }
        if (platform.isAndroid) throw Error('This recording has no supported audio stream.');
      } catch (error) {
        if (request !== playRequestRef.current || error.name === 'AbortError') return false;
        if (platform.isAndroid) {
          audioDiagnostic('playback-error', request, track.source);
          const detail = error.name === 'NotSupportedError' ? 'This recording could not be decoded or reached.' : error.message;
          window.dispatchEvent(new CustomEvent('musify:sync-error', { detail }));
        } else console.warn('Audio element play failed:', error);
      }
    }

    if (request === playRequestRef.current) {
      startingPlaybackRef.current = false; setAudioBuffering(false);
      audioElementRef.current?.removeAttribute('src');
      setIsPlaying(false);
    }
    return false;
  }, [beginPlayRequest, isSdkReady, deviceId, accessToken, effectiveVolume, playYouTubeTrack, addToRecentlyPlayed, persistCurrentPlayback, setProgressMs, selectSharedStream]);

  useEffect(() => {
    if (!platform.isAndroid) return;
    const background = App.addListener('pause', () => {
      const audio = audioElementRef.current;
      if (audio?.hybrid?.embedded) audio.pause();
    });
    return () => { void background.then(handle => handle.remove()).catch(() => {}); };
  }, []);

  // Queue Operations
  const addToQueue = useCallback((track) => {
    if (!track || platform.isAndroid && track.source === 'apple' && !normalizeAndroidPlayback(track)) return;
    setUserQueue((prev) => [
      ...prev,
      {
        ...track,
        queueId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    ]);
  }, []);

  const removeFromQueue = useCallback((index) => {
    setUserQueue((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearQueue = useCallback(() => {
    setUserQueue([]);
  }, []);

  // Skip -10s / +10s
  const skipSeconds = useCallback(async (deltaSec) => {
    if (playbackMode === 'sdk' && playerRef.current) {
      const newMs = Math.max(0, usePlayerStore.getState().progressMs + deltaSec * 1000);
      try {
        await playerRef.current.seek(newMs);
        setProgressMs(newMs);
      } catch {}
    } else if (audioElementRef.current) {
      try {
        const audio = audioElementRef.current;
        const targetSec = Math.max(0, Math.min(audio.duration || Infinity, audio.currentTime + deltaSec));
        audio.currentTime = targetSec;
        setProgressMs(Math.floor(targetSec * 1000));
      } catch {}
    }
  }, [playbackMode, setProgressMs]);

  // Infinite Autoplay: fetch similar tracks when queue runs out
  const triggerInfiniteAutoplay = useCallback(async (baseTrack) => {
    if (!baseTrack) return;
    const request = playRequestRef.current;
    try {
      const query = `${baseTrack.artist || ''} similar songs`;
      let candidates = [];
      if (platformBridge?.searchYouTube) {
        candidates = await platformBridge.searchYouTube(query);
        if (!candidates || candidates.length === 0) {
          candidates = await platformBridge.searchYouTube(`${baseTrack.name || ''} audio`);
        }
      }
      const nextTrack = candidates?.find(t => t.id !== baseTrack.id && (!baseTrack.videoId || t.videoId !== baseTrack.videoId));
      if (nextTrack && request === playRequestRef.current) {
        await playTrack(nextTrack);
      }
    } catch (err) {
      console.warn('Infinite autoplay trigger failed:', err);
    }
  }, [playTrack]);

  // Next Track (Respects isRepeat, userQueue, queue, and infiniteAutoplay)
  const handleNext = useCallback(() => {
    if (stop8DAudioLoopRef.current) {
      stop8DAudioLoopRef.current();
    }
    if (isRepeat && currentTrack) {
      playTrack(currentTrack);
      return;
    }

    // 1. User queued tracks have top priority
    if (userQueue.length > 0) {
      const nextTrack = userQueue[0];
      setUserQueue((prev) => prev.slice(1));
      playTrack(nextTrack);
      return;
    }

    // 2. Main playlist / queue
    if (queue && queue.length > 0) {
      const currentIndex = queue.findIndex((t) => t.id === currentTrack?.id);
      if (currentIndex !== -1 && currentIndex < queue.length - 1) {
        const nextIndex = isShuffle ? Math.floor(Math.random() * queue.length) : currentIndex + 1;
        playTrack(queue[nextIndex]);
        return;
      }
    }

    // 3. Infinite Autoplay fallback
    if (infiniteAutoplay && currentTrack) {
      triggerInfiniteAutoplay(currentTrack);
    }
  }, [isRepeat, currentTrack, userQueue, queue, isShuffle, infiniteAutoplay, triggerInfiniteAutoplay, playTrack]);

  // Previous Track
  const handlePrevious = useCallback(() => {
    if (stop8DAudioLoopRef.current) {
      stop8DAudioLoopRef.current();
    }
    if (!queue.length) {
      if (platform.isAndroid) {
        const previous = recentlyPlayed.find(track => track.id !== currentTrack?.id &&
          (!currentTrack?.videoId || track.videoId !== currentTrack.videoId) &&
          track.source !== 'apple' && !track.isAd);
        if (previous) void playTrack(previous);
      }
      return;
    }
    const currentIndex = queue.findIndex((t) => t.id === currentTrack?.id);
    let prevIndex = currentIndex - 1;
    if (prevIndex < 0) prevIndex = queue.length - 1;
    playTrack(queue[prevIndex]);
  }, [queue, currentTrack, recentlyPlayed, playTrack]);

  const currentTrackRef = useRef(currentTrack);
  const handleSongFinishedRef = useRef(null);

  const handleSongFinished = useCallback(() => {
    if (handleNextRef.current) {
      handleNextRef.current();
    }
  }, []);

  // Keep callback refs updated on every render
  useEffect(() => {
    currentTrackRef.current = currentTrack;
    handleNextRef.current = handleNext;
    handlePreviousRef.current = handlePrevious;
    handleSongFinishedRef.current = handleSongFinished;
    playTrackRef.current = playTrack;
    persistPlaybackRef.current = persistCurrentPlayback;
  });

  // Toggle play/pause
  const togglePlay = useCallback(async () => {
    if (playbackMode === 'sdk' && playerRef.current) {
      try {
        await playerRef.current.togglePlay();
      } catch (error) {
        console.warn('Spotify playback control failed:', error);
      }
      return;
    }

    const audio = audioElementRef.current;
    if (!audio) return;
    androidLookupRef.current?.abort();
    if (isPlaying || startingPlaybackRef.current) {
      userPausedRef.current = true; startingPlaybackRef.current = false;
      ++playRequestRef.current;
      playAbortRef.current?.abort();
      audio.hybrid?.interrupt(); audio.pause();
      setAudioBuffering(false);
      setIsPlaying(false);
      return;
    }
    if (!currentTrack) return;
    userPausedRef.current = false;

    const request = playRequestRef.current;
    const isYouTube = currentTrack.source === 'youtube' || currentTrack.uri?.startsWith('youtube:');
    const position = usePlayerStore.getState().progressMs / 1000;
    if (platform.isAndroid && !audio.getAttribute('src') && !currentTrack.isAd) {
      await playTrack(currentTrack, { position });
      return;
    }
    if (platform.isAndroid && isYouTube && !audio.hybrid?.stageVisible) {
      await playYouTubeTrack(currentTrack, position); return;
    }
    if (!platform.isAndroid && isYouTube && audio.hybrid?.embedded && needsDirectAudio(fxStateRef.current, useAudioPreferences.getState(), is8DActiveRef.current)) {
      await playYouTubeTrack(currentTrack, position); return;
    }
    if (!audio.getAttribute('src')) {
      if (isYouTube) {
        await playYouTubeTrack(currentTrack, position);
        return;
      }
      const url = currentTrack.audio_stream || currentTrack.preview_url;
      if (!url) return;
      audio.src = url;
    }

    try {
      await audio.play();
    } catch (error) {
      if (request !== playRequestRef.current) return;
      if (isYouTube && error.name !== 'NotAllowedError') {
        await playYouTubeTrack(currentTrack, position);
      } else {
        console.warn('Could not resume audio:', error);
        setIsPlaying(false);
      }
    }
  }, [isPlaying, playbackMode, currentTrack, playYouTubeTrack, playTrack]);

  // Seek
  const seekTo = useCallback(async (ms) => {
    if (!Number.isFinite(ms) || !currentTrack) return;
    ms = Math.max(0, Math.min(ms, currentTrack.duration_ms || Infinity));
    setProgressMs(ms);
    const targetSec = ms / 1000;
    if (playbackMode === 'sdk' && playerRef.current) {
      try {
        await playerRef.current.seek(ms);
      } catch (e) {}
    } else if (audioElementRef.current) {
      try {
        audioElementRef.current.currentTime = targetSec;
      } catch (e) {}
    }

    persistCurrentPlayback(targetSec);
  }, [playbackMode, currentTrack, persistCurrentPlayback, setProgressMs]);

  const applyVolume = useCallback(() => {
    if (audioElementRef.current) audioElementRef.current.volume = effectiveVolume();
    if (playerRef.current) {
      playerRef.current.setVolume(mutedRef.current ? 0 : volumeRef.current).catch((error) => {
        console.warn('Could not update Spotify volume:', error);
      });
    }
  }, [effectiveVolume]);

  const changeVolume = useCallback((newVolume) => {
    if (!Number.isFinite(newVolume)) return;
    const nextVolume = Math.max(0, Math.min(1, newVolume));
    volumeChangedRef.current = true;
    volumeRef.current = nextVolume;
    mutedRef.current = nextVolume === 0;
    setVolume(nextVolume);
    setIsMuted(mutedRef.current);
    applyVolume();
    clearTimeout(volumeSaveTimer.current);
    volumeSaveTimer.current = setTimeout(() => {
      volumeSaveTimer.current = null;
      persistPlaybackRef.current?.();
    }, 250);
  }, [applyVolume]);

  useEffect(() => {
    const flushVolume = () => {
      if (volumeSaveTimer.current === null) return;
      clearTimeout(volumeSaveTimer.current);
      volumeSaveTimer.current = null;
      persistPlaybackRef.current?.();
    };
    window.addEventListener('beforeunload', flushVolume);
    return () => {
      window.removeEventListener('beforeunload', flushVolume);
      flushVolume();
    };
  }, []);

  const toggleMute = useCallback(() => {
    if (volumeRef.current === 0) {
      changeVolume(0.8);
      return;
    }
    mutedRef.current = !mutedRef.current;
    setIsMuted(mutedRef.current);
    applyVolume();
  }, [applyVolume, changeVolume]);

  // Universal Search (Spotify + YouTube)
  const searchTracks = useCallback(async (query, targetEngine = null) => {
    if (!query || !query.trim()) return [];

    const cleanQuery = query.toLowerCase().trim();
    const useEngine = targetEngine || preferredEngine;

    // 1. YouTube Search if requested or preferred
    if ((useEngine === 'youtube' || (!accessToken && youtubeEnabled)) && platformBridge?.searchYouTube) {
      try {
        const ytResults = await platformBridge.searchYouTube(cleanQuery);
        if (ytResults && ytResults.length > 0) {
          return ytResults;
        }
      } catch (err) {
        console.warn('YouTube search fallback error:', err);
      }
    }

    // 2. Spotify Search if authenticated
    if (accessToken) {
      try {
        const response = await fetch(
          `https://api.spotify.com/v1/search?q=${encodeURIComponent(cleanQuery)}&type=track&limit=12`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        );

        if (response.ok) {
          const data = await response.json();
          if (data.tracks?.items?.length > 0) {
            return data.tracks.items.map((item) => ({
              id: item.id,
              name: item.name,
              artist: item.artists.map((a) => a.name).join(', '),
              album: item.album.name,
              album_art: item.album.images[0]?.url || 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?q=80&w=400',
              duration_ms: item.duration_ms,
              duration_str: formatDuration(item.duration_ms),
              preview_url: item.preview_url,
              uri: item.uri,
              popularity: item.popularity,
              source: 'spotify',
            }));
          }
        }
      } catch (err) {
        console.warn('Spotify search API request error:', err);
      }
    }

    // 3. YouTube fallback if Spotify fails or user not logged in
    if (youtubeEnabled && platformBridge?.searchYouTube) {
      try {
        const ytResults = await platformBridge.searchYouTube(cleanQuery);
        if (ytResults && ytResults.length > 0) {
          return ytResults;
        }
      } catch (e) {}
    }

    // 4. Clean empty fallback
    return [];
  }, [accessToken, preferredEngine, youtubeEnabled, formatDuration]);

  const startOAuthFlow = () => platformBridge.startSpotifyAuth();

  const disconnectSpotify = () => {
    setAccessToken('');
    setRefreshToken('');
    setUserProfile(null);
    setDeviceId(null);
    setIsSdkReady(false);
    setPlaybackMode('demo');
    if (playerRef.current) {
      playerRef.current.disconnect();
      playerRef.current = null;
    }
  };

  // ==========================================
  // Lifecycle Effects
  // ==========================================

  // Save settings
  useEffect(() => {
    if (clientId) accountStorage.setItem('musify_spotify_client_id', clientId);
  }, [clientId]);

  useEffect(() => {
    accountStorage.removeItem('musify_spotify_client_secret');
  }, [clientSecret]);

  useEffect(() => {
    accountStorage.setItem('musify_yt_enabled', youtubeEnabled.toString());
  }, [youtubeEnabled]);

  useEffect(() => {
    accountStorage.setItem('musify_preferred_engine', preferredEngine);
  }, [preferredEngine]);

  // Fetch Spotify User Profile
  const fetchUserProfile = useCallback(async (token) => {
    if (!token) return;
    try {
      const res = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUserProfile(data);
      }
    } catch (e) {
      console.warn('Failed to fetch Spotify profile:', e);
    }
  }, []);

  useEffect(() => {
    if (accessToken) {
      accountStorage.removeItem('musify_spotify_access_token');
      fetchUserProfile(accessToken);
    } else {
      accountStorage.removeItem('musify_spotify_access_token');
      setUserProfile(null);
    }
  }, [accessToken, fetchUserProfile]);

  // Spotify grants remain on the server; renderer playback uses matched YouTube tracks.
  useEffect(() => platformBridge.onLibraryUpdated?.(library => {
    setLikedSongs(library.likedSongs || []); setPlaylists(library.playlists || []); setRecentlyPlayed(library.recentlyPlayed || []);
  }), []);
  useEffect(() => {
    if (platform.isAndroid) window.dispatchEvent(new Event('musify:local-ready'));
  }, []);

  // Listen for dynamic external playlist sync events
  useEffect(() => {
    if (platformBridge?.onPlaylistsUpdated) {
      const unsub = platformBridge.onPlaylistsUpdated((updatedPlaylists) => {
        if (Array.isArray(updatedPlaylists)) {
          setPlaylists(updatedPlaylists);
        }
      });
      return unsub;
    }
  }, []);

  useEffect(() => {
    if (platformBridge?.onVisibilityChange) {
      const unsub = platformBridge.onVisibilityChange(({ isMinimized, isFocused }) => {
        setIsWindowVisible(!isMinimized && isFocused);
      });
      return unsub;
    }
  }, []);

  useDiscordPresence({ currentTrack, isPlaying, audioElementRef, activeRemixerPreset: fxState.isEnabled && fxState.presetName !== 'Flat / Studio' ? fxState.presetName : '' });

  // System-Wide Floating Notch 2-Way Synchronization Bridge
  const broadcastNotchState = useCallback((includeQueue = true) => {
    if (platformBridge?.broadcastNotchState) {
      if (analyserRef.current) analyserRef.current.getByteFrequencyData(frequencyData);
      platformBridge.broadcastNotchState({
        levels: threeBandLevels(frequencyData),
        buffering: audioBuffering,
        mediaMode: usePlayerStore.getState().mediaMode,
        currentTrack: currentTrack
          ? {
              id: currentTrack.id,
              videoId: currentTrack.videoId,
              name: currentTrack.name,
              artist: currentTrack.artist,
              album: currentTrack.album,
              album_art: currentTrack.album_art,
              duration_ms: currentTrack.duration_ms,
              duration_str: currentTrack.duration_str,
              source: currentTrack.source,
            }
          : null,
        isPlaying,
        progressMs: usePlayerStore.getState().progressMs,
        playbackRate: playbackMode === 'sdk' ? 1 : (audioElementRef.current?.playbackRate || 1),
        volume,
        isMuted,
        isRepeat,
        is8DActive,
        infiniteAutoplay,
        activeThemeColor,
        queueLength: userQueue.length,
        ...(includeQueue && { userQueue }),
        timestamp: Date.now(),
      });
    }
  }, [currentTrack, isPlaying, playbackMode, volume, isMuted, isRepeat, is8DActive, infiniteAutoplay, activeThemeColor, userQueue, audioBuffering, frequencyData]);

  useEffect(() => {
    broadcastNotchState();
    return usePlayerStore.subscribe((next, previous) => {
      if (next.progressMs !== previous.progressMs) broadcastNotchState(false);
      if (next.mediaMode !== previous.mediaMode) broadcastNotchState(false);
    });
  }, [broadcastNotchState]);

  const respondToNotchSync = useEffectEvent(broadcastNotchState);
  const runPlaybackAction = useEffectEvent(({ action, payload }) => {
    switch (action) {
      case 'togglePlay':
        togglePlay();
        break;
      case 'play':
        if (audioElementRef.current && !isPlaying) togglePlay();
        break;
      case 'pause':
        if (audioElementRef.current && isPlaying) togglePlay();
        break;
      case 'next':
        handleNextRef.current?.();
        break;
      case 'prev':
        handlePreviousRef.current?.();
        break;
      case 'skipBack':
        skipSeconds(-10);
        break;
      case 'skipForward':
        skipSeconds(10);
        break;
      case 'seek':
        seekTo(payload);
        break;
      case 'toggle8D':
        toggle8DAudio();
        break;
      case 'toggleMute':
        toggleMute();
        break;
      case 'toggleRepeat':
        setIsRepeat((previous) => !previous);
        break;
      case 'toggleAutoplay':
        setInfiniteAutoplay((prev) => !prev);
        break;
      case 'playQueued':
      case 'removeQueued': {
        const item = userQueue.find(track => track.queueId === payload);
        if (!item) break;
        setUserQueue(previous => previous.filter(track => track.queueId !== payload));
        if (action === 'playQueued') playTrack(item);
        break;
      }
      case 'playTrack':
        playTrack(payload);
        break;
      case 'addToQueue':
        addToQueue(payload);
        break;
      case 'setMediaMode':
        usePlayerStore.getState().setMediaMode(payload);
        if (payload === 'video') window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'nowPlaying' } }));
        break;
      default:
        break;
    }
  });

  useEffect(() => {
    const api = platformBridge;
    const unsubscribeSync = api?.onNotchGetState?.(() => respondToNotchSync());
    const unsubscribeAction = api?.onNotchExecuteAction?.((request) => runPlaybackAction(request));
    return () => {
      unsubscribeSync?.();
      unsubscribeAction?.();
    };
  }, []);

  const releaseSharedPlayback = useEffectEvent(() => {
    ++playRequestRef.current; userPausedRef.current = true; startingPlaybackRef.current = false; visiblePrefetchRef.current?.abort(); playAbortRef.current?.abort(); androidLookupRef.current?.abort(); playbackResolution.clear(); matchedTracksRef.current.clear();
    const streamId = sharedStreamRef.current;
    sharedStreamRef.current = null;
    if (streamId) platformBridge?.releaseAudioSource?.(streamId);
  });

  // Setup standard HTML5 Audio element for instant, stable playback (Mounted once)
  useEffect(() => {
    const createAudio = () => {
      const element = new Audio();
      element.preload = 'auto';
      element.crossOrigin = 'anonymous';
      element.volume = effectiveVolume();
      const play = element.play.bind(element);
      element.play = async () => {
        const request = playRequestRef.current;
        await prepareAudioPlayback({ audio: element, nodes: fxNodesRef.current,
          snapshot: () => ({ fx: fxStateRef.current, eq: useAudioPreferences.getState(), spatial: is8DActiveRef.current, volume: effectiveVolume(), ducked: duckedRef.current }),
          isCurrent: () => request === playRequestRef.current && !userPausedRef.current && !element.hybrid?.embedded,
        });
        audioDiagnostic('effects-ready', request, 'direct');
        return play();
      };
      return element;
    };
    let audio = createAudio();
    let context;

    // Initialize Web Audio FX Engine ONCE on mount
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        context = ctx;

        const source = ctx.createMediaElementSource(audio);

        const preamp = ctx.createGain();
        preamp.gain.value = 1.0;

        const bass = ctx.createBiquadFilter();
        bass.type = 'lowshelf';
        bass.frequency.value = 120;
        bass.gain.value = 0;

        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1000;
        mid.Q.value = 1.0;
        mid.gain.value = 0;

        const treble = ctx.createBiquadFilter();
        treble.type = 'highshelf';
        treble.frequency.value = 4500;
        treble.gain.value = 0;

        const air = ctx.createBiquadFilter();
        air.type = 'peaking';
        air.frequency.value = 9000;
        air.Q.value = 0.8;
        air.gain.value = 0;

        // Special dynamic filter for custom acoustics (Underwater lowpass, Telephone bandpass, etc.)
        const specialFilter = ctx.createBiquadFilter();
        specialFilter.type = 'allpass';
        specialFilter.frequency.value = 1000;
        specialFilter.Q.value = 1.0;

        // WaveShaper for harmonic warmth and telephone/lo-fi tape saturation
        const waveShaper = ctx.createWaveShaper();
        waveShaper.curve = null;
        waveShaper.oversample = '4x';

        // StereoPannerNode for 8D Audio spatial rotation
        let stereoPanner = null;
        if (typeof ctx.createStereoPanner === 'function') {
          stereoPanner = ctx.createStereoPanner();
          stereoPanner.pan.value = 0;
        }

        const convolver = ctx.createConvolver();
        convolver.buffer = createImpulseResponse(ctx, 1.8, 2.0);

        const dryGain = ctx.createGain();
        dryGain.gain.value = 1.0;

        const wetGain = ctx.createGain();
        wetGain.gain.value = 0.0;

        const masterFx = ctx.createGain();
        masterFx.gain.value = 1.0;

        // Connect chain:
        // source -> preamp -> bass -> mid -> treble -> air -> specialFilter -> waveShaper
        const inputGain = ctx.createGain();
        inputGainRef.current = inputGain;
        source.connect(inputGain); inputGain.connect(preamp);
        const bands = EQ_FREQUENCIES.map(frequency => { const node = ctx.createBiquadFilter(); node.type = 'peaking'; node.frequency.value = frequency; node.Q.value = 1; return node; });
        preamp.connect(bands[0]); bands.forEach((node, i) => node.connect(bands[i + 1] || bass));
        const applyEQ = (smooth = false) => bands.forEach((node, i) => {
          const gain = useAudioPreferences.getState().eqEnabled ? useAudioPreferences.getState().equalizer[i] : 0;
          node.gain.cancelScheduledValues(ctx.currentTime);
          if (smooth) node.gain.setTargetAtTime(gain, ctx.currentTime, .008); else node.gain.setValueAtTime(gain, ctx.currentTime);
        });
        applyEQ();
        audio._unsubscribeEQ = useAudioPreferences.subscribe(() => applyEQ(true));
        bass.connect(mid);
        mid.connect(treble);
        treble.connect(air);
        air.connect(specialFilter);
        specialFilter.connect(waveShaper);

        // Dry route: waveShaper -> dryGain -> masterFx
        waveShaper.connect(dryGain);
        dryGain.connect(masterFx);

        // Wet route: waveShaper -> convolver -> wetGain -> masterFx
        waveShaper.connect(convolver);
        convolver.connect(wetGain);
        wetGain.connect(masterFx);

        // Echo / Delay route: waveShaper -> delayNode (with feedback) -> echoGain -> masterFx
        let delayNode = ctx.createDelay(3.0);
        delayNode.delayTime.value = 0.25;

        let feedbackGain = ctx.createGain();
        feedbackGain.gain.value = 0.35;

        const echoGain = ctx.createGain();
        echoGain.gain.value = 0.0;

        waveShaper.connect(delayNode);
        delayNode.connect(feedbackGain);
        feedbackGain.connect(delayNode);
        delayNode.connect(echoGain);
        echoGain.connect(masterFx);

        // Task 4: Place StereoPanner AFTER masterFx so the entire mixed audio is panned cleanly without diffusion
        let postFxNode = masterFx;
        if (stereoPanner) {
          masterFx.connect(stereoPanner);
          postFxNode = stereoPanner;
        }

        // Task 2: Real-Time Audio Visualizer AnalyserNode (Live Beat Sync)
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64; // 32 frequency bins covering bass, mids, and highs
        analyser.smoothingTimeConstant = 0.8;

        postFxNode.connect(analyser);
        postFxNode.connect(ctx.destination);

        audioCtxRef.current = ctx;
        mediaSourceRef.current = source;
        preampGainRef.current = preamp;
        bassFilterRef.current = bass;
        midFilterRef.current = mid;
        trebleFilterRef.current = treble;
        airFilterRef.current = air;
        specialFilterRef.current = specialFilter;
        waveShaperRef.current = waveShaper;
        stereoPannerRef.current = stereoPanner;
        convolverNodeRef.current = convolver;
        dryGainRef.current = dryGain;
        wetGainRef.current = wetGain;
        masterFxRef.current = masterFx;
        delayNodeRef.current = delayNode;
        feedbackGainRef.current = feedbackGain;
        echoGainRef.current = echoGain;
        analyserRef.current = analyser;
        fxNodesRef.current = {
          ctx,
          inputGain, eqBands: bands, echoGain, delayNode, feedbackGain,
          source,
          preamp,
          bass,
          mid,
          treble,
          air,
          specialFilter,
          waveShaper,
          stereoPanner,
          convolver,
          dryGain,
          wetGain,
          masterFx,
          analyser,
        };
        const impulses = new Map(); let lastSpace, lastDistortion;
        fxNodesRef.current.prepareEffects = state => {
          const space = state.reverbSpace || 'studio';
          if (state.isEnabled && state.reverbWet > 0 && space !== lastSpace) {
            const [seconds, decay] = ({ studio: [.8, 3], hall: [2.2, 2], cathedral: [3.8, 1.5], ambient: [4.8, 1.2] })[space] || [2, 2];
            if (!impulses.has(space)) impulses.set(space, createImpulseResponse(ctx, seconds, decay));
            convolver.buffer = impulses.get(space); lastSpace = space;
          }
          const distortion = state.isEnabled ? state.distortion || 0 : 0;
          if (lastDistortion !== distortion) { waveShaper.curve = distortion > 0 ? makeDistortionCurve(distortion) : null; lastDistortion = distortion; }
        };
        fxNodesRef.current.resetTails = () => {
          const impulse = convolver.buffer; convolver.buffer = null; convolver.buffer = impulse;
          waveShaper.disconnect(delayNode); delayNode.disconnect(); feedbackGain.disconnect();
          delayNode = ctx.createDelay(3); feedbackGain = ctx.createGain();
          feedbackGain.gain.value = 0;
          waveShaper.connect(delayNode); delayNode.connect(feedbackGain); feedbackGain.connect(delayNode); delayNode.connect(echoGain);
          Object.assign(fxNodesRef.current, { delayNode, feedbackGain });
          delayNodeRef.current = delayNode; feedbackGainRef.current = feedbackGain;
        };
        applyAudioState(fxNodesRef.current, fxStateRef.current, useAudioPreferences.getState());
        audioDiagnostic('graph-ready', playRequestRef.current, 'direct');
      }
    } catch (fxErr) {
      console.warn('Could not initialize audio effects:', fxErr);
      context?.close().catch(() => {});
      fxNodesRef.current = null; audioCtxRef.current = null;
      audio = createAudio();
    }
    audioElementRef.current = audio;
    const warmAudio = () => { applyAudioState(fxNodesRef.current, fxStateRef.current, useAudioPreferences.getState(), duckedRef.current); void audioCtxRef.current?.resume().catch(() => {}); };
    document.addEventListener('pointerdown', warmAudio); document.addEventListener('keydown', warmAudio);
    const hybrid = createHybridPlayer(audio, platform.isAndroid ? {
      visibleOnly: true,
      loadAPI: () => loopbackPlayerAPI({ origin: 'https://com.reyansh.musify', url: 'https://com.reyansh.musify/youtube-player/' }),
    } : undefined);
    if (!platform.isAndroid) hybrid.warm().catch(() => {});

    const handlePlay = () => {
      if (userPausedRef.current) { audio.pause(); return; }
      if (audio.paused) return;
      setIsPlaying(true);
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      if (is8DActiveRef.current && start8DAudioLoopRef.current) {
        start8DAudioLoopRef.current();
      }
    };
    let directStarted = false;
    const handleLoadStart = () => { directStarted = false; };
    const handlePlaying = () => { if (userPausedRef.current) { audio.pause(); return; } audioDiagnostic('playing', playRequestRef.current, audio.hybrid?.embedded ? 'iframe' : 'direct'); startingPlaybackRef.current = false; if (!audio.hybrid?.embedded) directStarted = true; setAudioBuffering(false); window.dispatchEvent(new CustomEvent('musify:playback-reset')); };
    const handleWaiting = () => {
      if (!audio.paused && playbackModeRef.current === 'youtube') setAudioBuffering(true);
    };
    const handlePause = () => {
      if (!audio.paused || startingPlaybackRef.current && !userPausedRef.current) return;
      setAudioBuffering(false);
      if (playbackModeRef.current !== 'sdk') setIsPlaying(false);
      if (stop8DAudioLoopRef.current) {
        stop8DAudioLoopRef.current();
      }
      if (persistPlaybackRef.current) {
        persistPlaybackRef.current();
      }
    };
    const handleTimeUpdate = () => {
      if (playbackModeRef.current !== 'sdk') setProgressMs(Math.floor(audio.currentTime * 1000));
    };
    const handleEnded = () => {
      if (useAudioPreferences.getState().sleepEndOfTrack) { useAudioPreferences.getState().setSleep('off'); setIsPlaying(false); return; }
      if (stop8DAudioLoopRef.current) {
        stop8DAudioLoopRef.current();
      }
      if (handleSongFinishedRef.current) {
        handleSongFinishedRef.current();
      } else if (handleNextRef.current) {
        handleNextRef.current();
      }
    };
    const handleError = () => {
      if (audio.hybrid?.embedded) return;
      if (playbackModeRef.current !== 'sdk') setIsPlaying(false);
      const track = currentTrackRef.current;
      if (requiresDirectRef.current) {
        audio.pause(); setAudioBuffering(false); startingPlaybackRef.current = false;
        setAudioProcessingStatus('Processed audio is unavailable. Retry playback or bypass processing.');
      } else if (directStarted && audio.hybrid && !audio.hybrid.embedded && track?.source === 'youtube') {
        audio.hybrid.useEmbedded(track.videoId || track.id, audio.currentTime || 0).catch(error => window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message })));
      }
    };

    const resumeOnGesture = () => { if (audioCtxRef.current?.state === 'suspended') void audioCtxRef.current.resume().catch(() => {}); };
    document.addEventListener('pointerdown', resumeOnGesture);
    document.addEventListener('keydown', resumeOnGesture);
    audio.addEventListener('loadstart', handleLoadStart);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      ++playRequestRef.current;
      audio.hybrid?.destroy();
      audio._unsubscribeEQ?.();
      document.removeEventListener('pointerdown', resumeOnGesture);
      document.removeEventListener('keydown', resumeOnGesture);
      audio.removeEventListener('loadstart', handleLoadStart);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      releaseSharedPlayback();
      stop8DAudioLoopRef.current?.();
      const context = audioCtxRef.current;
      if (context && context.state !== 'closed') context.close().catch(() => {});
      audioCtxRef.current = null;
      analyserRef.current = null;
      delayNodeRef.current = null;
      feedbackGainRef.current = null;
      echoGainRef.current = null;
      mediaSourceRef.current = null;
      preampGainRef.current = null;
      bassFilterRef.current = null;
      midFilterRef.current = null;
      trebleFilterRef.current = null;
      airFilterRef.current = null;
      specialFilterRef.current = null;
      waveShaperRef.current = null;
      stereoPannerRef.current = null;
      convolverNodeRef.current = null;
      dryGainRef.current = null;
      wetGainRef.current = null;
      masterFxRef.current = null;
      document.removeEventListener('pointerdown', warmAudio); document.removeEventListener('keydown', warmAudio);
      audioElementRef.current = null;
      fxNodesRef.current = null;
    };
  }, [effectiveVolume, setProgressMs]);

  useEffect(() => platformBridge?.onUpdatePlayerVolume?.(changeVolume), [changeVolume]);

  // Resume AudioContext if suspended
  const ensureAudioContextRunning = useCallback(() => {
    try {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch (e) {}
  }, []);

  // Update EQ Band in real-time strictly via ref.current.gain.value
  const setFxBand = useCallback((band, value) => {
    try {
      ensureAudioContextRunning();
      const numVal = parseFloat(value);
      if (!Number.isFinite(numVal)) return;
      const clamped = Math.max(-12, Math.min(band === 'bass' ? 18 : 12, numVal));

      commitFx((prev) => ({ ...prev, [band]: clamped, presetName: 'Custom' }));
    } catch (err) {
      console.warn('Error adjusting audio FX band:', err);
    }
  }, [ensureAudioContextRunning, commitFx]);

  const setFxReverbMix = useCallback(value => {
    if (Number.isFinite(Number(value))) commitFx(previous => ({ ...previous, reverbWet: Math.max(0, Math.min(1, Number(value))), presetName: 'Custom' }));
  }, [commitFx]);

  const setFxReverbSpace = useCallback(space => {
    if (['studio', 'hall', 'cathedral', 'ambient'].includes(space)) commitFx(previous => ({ ...previous, reverbSpace: space }));
  }, [commitFx]);
  const setFxPreamp = useCallback(value => {
    if (Number.isFinite(Number(value))) commitFx(previous => ({ ...previous, preamp: Math.max(.2, Math.min(2.5, Number(value))), presetName: 'Custom' }));
  }, [commitFx]);
  const setFxEnabled = useCallback(enabled => commitFx(previous => ({ ...previous, isEnabled: !!enabled })), [commitFx]);
  const applyFxPreset = useCallback(preset => {
    if (!preset) return;
    const next = { ...FX_PRESETS[0], ...preset, isEnabled: true, presetName: preset.name || 'Custom', echoTime: preset.echoTime ?? .25, echoFeedback: preset.echoFeedback ?? .35, echoWet: preset.echoWet ?? 0 };
    playbackRateRef.current = next.playbackRate; preservesPitchRef.current = next.preservesPitch;
    commitFx(next);
  }, [commitFx]);
  const resetFx = useCallback(() => applyFxPreset(FX_PRESETS[0]), [applyFxPreset]);
  const setPlaybackSpeed = useCallback((speed, preservesPitch = true) => {
    if (!Number.isFinite(Number(speed))) return;
    const rate = Math.max(.25, Math.min(3, Number(speed)));
    playbackRateRef.current = rate; preservesPitchRef.current = preservesPitch;
    commitFx(previous => ({ ...previous, playbackRate: rate, preservesPitch, presetName: 'Custom' }));
  }, [commitFx]);
  const setFxEcho = useCallback((time = .25, feedback = .35, wet = 0) => {
    commitFx(previous => ({ ...previous, echoTime: Math.max(.01, Math.min(2, time)), echoFeedback: Math.max(0, Math.min(.85, feedback)), echoWet: Math.max(0, Math.min(1, wet)), presetName: 'Custom' }));
  }, [commitFx]);

  // Task 3: Bridge for usePlayerStore & Local Sync Playback Engine
  useEffect(() => {
    window.__musifyPlayTrack = (track) => {
      return playTrack(track);
    };
    window.__musifyTogglePlay = () => {
      togglePlay();
    };
    window.__musifyResume = () => {
      userPausedRef.current = false;
      return audioElementRef.current?.play().then(() => setIsPlaying(true)).catch(error => { setIsPlaying(false); window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message })); });
    };
    window.__musifyPause = () => {
      userPausedRef.current = true; startingPlaybackRef.current = false; ++playRequestRef.current; audioElementRef.current?.hybrid?.interrupt(); setAudioBuffering(false);
      if (audioElementRef.current) audioElementRef.current.pause();
      setIsPlaying(false);
    };
    window.__musifySkip = () => {
      handleNext();
    };
    window.__musifyToggle8D = () => {
      toggle8DAudio();
    };
    window.__musifyApplyPreset = (presetName) => {
      applyFxPreset(presetName);
    };

    return () => {
      delete window.__musifyPlayTrack;
      delete window.__musifyTogglePlay;
      delete window.__musifyResume;
      delete window.__musifyPause;
      delete window.__musifySkip;
      delete window.__musifyToggle8D;
      delete window.__musifyApplyPreset;
    };
  }, [playTrack, togglePlay, handleNext, toggle8DAudio, applyFxPreset]);

  useEffect(() => {
    if (!isPlaying || playbackMode !== 'sdk') return;
    let active = true;
    let pending = false;
    let finishedTrack = null;
    const timer = setInterval(async () => {
      if (pending) return;
      const player = playerRef.current;
      if (!player) return;
      pending = true;
      try {
        const state = await player.getCurrentState();
        if (!active || player !== playerRef.current || !state) return;
        setProgressMs(state.position);
        const playingTrack = state.track_window?.current_track?.id;
        if (!playingTrack || !state.duration || state.position < state.duration - 500) {
          finishedTrack = null;
        } else if (finishedTrack !== playingTrack && playingTrack === currentTrackRef.current?.id) {
          finishedTrack = playingTrack;
          handleSongFinishedRef.current?.();
        }
      } catch (error) {
        if (active) console.warn('Could not read Spotify playback position:', error);
      } finally {
        pending = false;
      }
    }, 500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isPlaying, playbackMode, setProgressMs]);

  // ========================================================
  // Initialize Spotify Web Playback SDK with Correct Order
  // ========================================================
  useEffect(() => {
    if (!accessToken) return;

    let active = true;
    const initSpotifyPlayer = () => {
      if (!active || !window.Spotify) return;

      try {
        if (playerRef.current) {
          try {
            playerRef.current.disconnect();
          } catch (e) {}
        }

        const player = new window.Spotify.Player({
          name: 'Musify Desktop Player',
          getOAuthToken: (cb) => {
            cb(accessToken);
          },
          volume: volumeRef.current,
        });

        playerRef.current = player;

        player.addListener('ready', ({ device_id }) => {
          setDeviceId(device_id);
          setIsSdkReady(true);
          if (audioElementRef.current?.paused) {
            setPlaybackMode((mode) => mode === 'youtube' ? mode : 'sdk');
          }

          fetch('https://api.spotify.com/v1/me/player', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              device_ids: [device_id],
              play: false,
            }),
          }).catch((err) => console.warn('Could not transfer playback:', err));
        });

        player.addListener('not_ready', () => {
          setIsSdkReady(false);
        });

        player.addListener('player_state_changed', (state) => {
          if (!state) return;
          if (playerRef.current !== player || playbackModeRef.current !== 'sdk') return;
          setIsPlaying(!state.paused);
          setProgressMs(state.position);

          if (state.track_window?.current_track) {
            const track = state.track_window.current_track;
            setCurrentTrack((previous) => previous?.id === track.id && previous?.source === 'spotify' ? previous : ({
              id: track.id,
              name: track.name,
              artist: track.artists?.map((artist) => artist.name).join(', ') || '',
              album: track.album?.name,
              album_art: track.album?.images?.[0]?.url || 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?q=80&w=400',
              duration_ms: track.duration_ms,
              duration_str: formatDuration(track.duration_ms),
              uri: track.uri,
              source: 'spotify',
            }));
          }
        });

        player.addListener('initialization_error', ({ message }) => {
          setSdkError(message);
        });

        player.addListener('authentication_error', () => {
          setSdkError('Authentication token expired or invalid');
          setAccessToken('');
        });

        player.addListener('account_error', () => {
          setSdkError('Spotify Web Playback SDK requires Spotify Premium. Using YouTube & preview engines.');
          setPlaybackMode('demo');
        });

        player.connect().catch((error) => {
          if (playerRef.current === player) setSdkError(error.message);
        });
      } catch (err) {
        console.warn('Spotify SDK instantiation warning:', err);
      }
    };

    // 1. Attach ready callback to window BEFORE injecting script
    window.onSpotifyWebPlaybackSDKReady = initSpotifyPlayer;
    window.__spotifySdkReadyHandler = initSpotifyPlayer;

    // 2. If Spotify SDK script is not yet present, inject it dynamically
    const scriptId = 'spotify-web-playback-sdk';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      document.body.appendChild(script);
    } else if (window.Spotify) {
      // If already loaded in memory, call handler directly
      initSpotifyPlayer();
    }

    return () => {
      active = false;
      if (window.onSpotifyWebPlaybackSDKReady === initSpotifyPlayer) delete window.onSpotifyWebPlaybackSDKReady;
      if (window.__spotifySdkReadyHandler === initSpotifyPlayer) delete window.__spotifySdkReadyHandler;
      const player = playerRef.current;
      playerRef.current = null;
      try {
        player?.disconnect();
      } catch (error) {
        console.warn('Could not disconnect Spotify:', error);
      }
    };
  }, [accessToken, formatDuration, setProgressMs]);

  useEffect(() => {
    const audio = audioElementRef.current;
    if (!requiresDirect) {
      setAudioProcessingStatus('');
      const transition = processingTransitionRef.current; processingTransitionRef.current = null;
      if (transition && audio?.hybrid?.embedded) {
        startingPlaybackRef.current = false; setAudioBuffering(false);
        if (transition.playing && !userPausedRef.current) void audio.play().catch(() => {});
      }
      return;
    }
    if (platform.isAndroid || !audio?.hybrid?.embedded || currentTrack?.source !== 'youtube') return;
    // Initial track startup owns its own preparation; this path handles an
    // intentional effect change while an embedded track is already playing.
    if (startingPlaybackRef.current && !processingTransitionRef.current) return;
    silenceForProcessing();
    let cancelled = false;
    const request = playRequestRef.current, transition = processingTransitionRef.current;
    const valid = () => !cancelled && request === playRequestRef.current;
    setAudioProcessingStatus('Preparing processed audio…');
    (activeResolutionRef.current = playbackResolution.resolve(currentTrack.videoId || currentTrack.id, playAbortRef.current?.signal)).then(async stream => {
      if (!valid()) return;
      await audio.hybrid.useDirect();
      if (!valid()) return;
      selectSharedStream(stream.streamId || null);
      audio.src = stream.localStreamUrl || stream.streamUrl;
      audio.currentTime = transition?.position || 0;
      if (transition?.playing && !userPausedRef.current) await audio.hybrid.playDirect(5000);
      if (!valid()) return;
      processingTransitionRef.current = null; startingPlaybackRef.current = false;
      setAudioBuffering(false); setAudioProcessingStatus('');
      setCurrentTrack(track => ({ ...track, audio_stream: stream.streamUrl }));
    }).catch(error => {
      if (!valid() || error.name === 'AbortError') return;
      userPausedRef.current = true; audio.pause(); startingPlaybackRef.current = false; setIsPlaying(false); setAudioBuffering(false);
      setAudioProcessingStatus('Processed playback unavailable. Your effects are saved; retry or bypass processing.');
    });
    return () => { cancelled = true; };
  }, [requiresDirect, currentTrack?.id, silenceForProcessing, selectSharedStream, playbackResolution]);
  const prefetchTrack = useCallback((track, intentSignal) => {
    const request = playRequestRef.current;
    const signals = [playAbortRef.current?.signal, intentSignal].filter(Boolean);
    const signal = signals.length ? AbortSignal.any(signals) : undefined;
    prefetchChainRef.current = prefetchChainRef.current.catch(() => {}).then(async () => {
      await activeResolutionRef.current?.catch(() => {});
      if (request !== playRequestRef.current || signal?.aborted) return;
      const matched = track.source === 'spotify-import' ? matchedTracksRef.current.get(track.id) || await platformBridge.matchTrack(track) : track;
      if (request !== playRequestRef.current || signal?.aborted) return;
      if (track.source === 'spotify-import') matchedTracksRef.current.set(track.id, matched);
      const id = matched.videoId || String(matched.id || '').replace(/^youtube:video:/, '');
      if (/^[\w-]{11}$/.test(id)) await playbackResolution.resolve(id, signal);
    }).catch(() => {});
  }, [playbackResolution]);
  const prefetchVisibleTracks = useCallback(tracks => {
    visiblePrefetchRef.current?.abort();
    const controller = new AbortController(); visiblePrefetchRef.current = controller;
    const timer = setTimeout(() => { if (controller.signal.aborted) return; tracks.filter(track => (track.videoId || track.id) !== currentTrackRef.current?.id).filter(track => !playbackResolution.peek(track.videoId || track.id)).slice(0, 3).forEach(track => prefetchTrack(track, controller.signal)); }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [playbackResolution, prefetchTrack]);
  useEffect(() => {
    if (!currentTrack?.id || !isPlaying || platform.isAndroid) return;
    const index = queue.findIndex(track => track.id === currentTrack.id);
    const next = [...userQueue, ...queue.slice(index + 1)].filter((track, i, tracks) => track.id !== currentTrack.id && tracks.findIndex(item => item.id === track.id) === i).slice(0, 2);
    const timer = setTimeout(() => next.forEach(prefetchTrack), 100);
    return () => clearTimeout(timer);
  }, [currentTrack?.id, isPlaying, userQueue, queue, prefetchTrack]);
  useEffect(() => {
    let timer;
    const hover = event => {
      clearTimeout(timer);
      const card = event.target.closest?.('[data-track-id],[data-video-id],button,[role="button"],article') || event.target.closest?.('div');
      if (!card) return;
      timer = setTimeout(() => {
        const image = card.querySelector('img')?.src || (event.target.tagName === 'IMG' ? event.target.src : '');
        const videoId = card.dataset.videoId || image.match(/\/(?:vi|vi_webp)\/([\w-]{11})\//)?.[1];
        if (videoId) { prefetchTrack({ id: videoId, videoId, source: 'youtube' }); return; }
        const tracks = [...queue, ...userQueue, ...likedSongs, ...recentlyPlayed, ...playlists.flatMap(p => p.tracks || [])];
        const track = tracks.find(track => track.id === card.dataset.trackId || track.name && card.textContent.trim() === track.name);
        if (track) prefetchTrack(track);
      }, 150);
    };
    const leave = () => clearTimeout(timer);
    document.addEventListener('pointerover', hover); document.addEventListener('pointerout', leave); document.addEventListener('focusin', hover); document.addEventListener('focusout', leave);
    return () => { leave(); document.removeEventListener('pointerover', hover); document.removeEventListener('pointerout', leave); document.removeEventListener('focusin', hover); document.removeEventListener('focusout', leave); };
  }, [queue, userQueue, likedSongs, recentlyPlayed, playlists, prefetchTrack]);

  useAudioEnhancements({ audioElementRef, audioCtxRef, preampGainRef, inputGainRef, currentTrack, isPlaying, togglePlay, handleNext, handlePrevious, seekTo, userQueue, queue, isRepeat, playTrack, setUserQueue, fxState, is8DActive, persistCurrentPlayback });
  return (
    <SpotifyContext.Provider
      value={{
        clientId,
        setClientId,
        clientSecret,
        setClientSecret,
        accessToken,
        setAccessToken,
        isAuthenticated,
        userProfile,
        deviceId,
        isSdkReady,
        sdkError,
        currentTrack,
        isPlaying,
        volume,
        audioBuffering,
        isMuted,
        isShuffle,
        setIsShuffle,
        isRepeat,
        setIsRepeat,
        playbackMode,
        setPlaybackMode,
        youtubeEnabled,
        setYoutubeEnabled,
        preferredEngine,
        setPreferredEngine,
        playTrack,
        playYouTubeTrack,
        prefetchVisibleTracks,
        audioCacheStats,
        clearAudioCache,
        searchYouTube,
        togglePlay,
        handleNext,
        handlePrevious,
        seekTo,
        changeVolume,
        toggleMute,
        duckAudio,
        searchTracks,
        startOAuthFlow,
        disconnectSpotify,
        formatDuration,
        frequencyData,
        queue,
        userQueue,
        setUserQueue,
        addToQueue,
        removeFromQueue,
        clearQueue,
        infiniteAutoplay,
        setInfiniteAutoplay,
        is8DActive,
        toggle8DAudio,
        skipSeconds,
        isWindowVisible,
        audioElementRef,
        audioProcessingStatus,
        getAudioDiagnostics: () => {
          const audio = audioElementRef.current, nodes = fxNodesRef.current;
          const entry = window.__musifyAudioDiagnostics?.filter(item => item.requestId === playRequestRef.current) || [];
          const prepared = entry.some(item => item.phase === 'effects-ready');
          const playing = entry.some(item => item.phase === 'playing');
          const analysis = nodes?.analyser;
          let level = 'No active direct audio';
          if (analysis && audio && !audio.paused) {
            const data = new Float32Array(analysis.fftSize);
            analysis.getFloatTimeDomainData(data);
            const rms = Math.sqrt(data.reduce((sum, sample) => sum + sample ** 2, 0) / data.length);
            level = rms > .00001 ? (20 * Math.log10(rms)).toFixed(1) + ' dBFS' : 'Silent sample';
          }
          return {
            'Audio engine': nodes?.ctx.state || 'Unavailable',
            'Playback source': currentTrack?.source || 'None',
            'Playback': audio && !audio.paused ? 'Playing' : 'Paused',
            'Playback position': audio && !audio.paused ? audio.currentTime.toFixed(2) + ' s' : '—',
            'DSP': prepared && playing ? 'Prepared before playback' : nodes ? 'Graph initialized' : 'Unavailable',
            'Remixer preset': fxStateRef.current.presetName,
            'Output signal': level,
          };
        },
        resumeAudioProcessing: () => audioCtxRef.current?.resume().catch(() => {}),
        fxState,
        fxNodesRef,
        bassFilterRef,
        midFilterRef,
        trebleFilterRef,
        airFilterRef,
        specialFilterRef,
        waveShaperRef,
        preampGainRef,
        wetGainRef,
        dryGainRef,
        convolverNodeRef,
        audioCtxRef,
        analyserRef,
        setFxBand,
        setFxReverbMix,
        setFxReverbSpace,
        setFxPreamp,
        setFxEnabled,
        applyFxPreset,
        resetFx,
        setPlaybackSpeed,
        setFxEcho,
        delayNodeRef,
        echoGainRef,
        feedbackGainRef,
        fxPresets: FX_PRESETS,
        likedSongs,
        isSongLiked,
        toggleLike,
        recentlyPlayed,
        playlists,
        createPlaylist,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        deletePlaylist,
        openContextMenu,
        closeContextMenu,
        setContextMenu,
        openPlaylistModal,
        closePlaylistModal,
        contextMenu,
        playlistModalTrack,
      }}
    >
      {children}
      {playlistModalTrack && (
        <AddToPlaylistModal
          track={playlistModalTrack}
          playlists={playlists}
          onClose={closePlaylistModal}
          onAddToPlaylist={addTrackToPlaylist}
          onCreatePlaylistAndAdd={createPlaylist}
        />
      )}
    </SpotifyContext.Provider>
  );
}

export function useSpotify() {
  const context = useContext(SpotifyContext);
  if (!context) {
    throw new Error('useSpotify must be used within a SpotifyProvider');
  }
  return context;
}
