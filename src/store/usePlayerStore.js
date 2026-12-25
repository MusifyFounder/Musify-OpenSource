import { accountStorage } from '../utils/accountStorage';
import { create } from 'zustand';

export const usePlayerStore = create((set, get) => ({
  mediaMode: 'song',
  setMediaMode: mediaMode => { if (['song', 'video'].includes(mediaMode)) set({ mediaMode }); },
  currentTrack: null,
  isPlaying: false,
  is8DActive: false,
  activePreset: null,
  activeThemeColor:
    (typeof window !== 'undefined' && accountStorage.getItem('musify_accent_color')) || '#d4d4d8',
  volume: 1.0,
  progressMs: 0,
  durationMs: 0,

  // Task 3: Push received trackData directly into the local store
  // Triggers local native playback in crystal-clear quality
  setTrack: (trackData) => {
    if (!trackData) return;
    const trackTitle = trackData.name || trackData.title || 'Synced Track';
    console.log('[usePlayerStore] Pushing trackData to local player engine:', trackTitle);

    set({
      currentTrack: trackData,
      isPlaying: true,
      progressMs: 0,
      durationMs: trackData.duration_ms || (trackData.seconds ? trackData.seconds * 1000 : 0),
    });

    // Native bridge to SpotifyContext & HTMLAudioElement
    if (typeof window !== 'undefined' && typeof window.__musifyPlayTrack === 'function') {
      window.__musifyPlayTrack(trackData);
    }
  },

  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setVolume: (volume) => set({ volume }),
  setIs8DActive: (is8DActive) => set({ is8DActive }),
  setActivePreset: (activePreset) => set({ activePreset }),
  setActiveThemeColor: (activeThemeColor) => set((state) => state.activeThemeColor === activeThemeColor ? state : { activeThemeColor }),
  setProgressMs: (progressMs) => set((state) => state.progressMs === progressMs ? state : { progressMs }),

  // Playback control methods
  play: () => {
    set({ isPlaying: true });
    if (typeof window !== 'undefined' && typeof window.__musifyResume === 'function') {
      window.__musifyResume();
    }
  },

  pause: () => {
    set({ isPlaying: false });
    if (typeof window !== 'undefined' && typeof window.__musifyPause === 'function') {
      window.__musifyPause();
    }
  },

  togglePlay: () => {
    const next = !get().isPlaying;
    set({ isPlaying: next });
    if (typeof window !== 'undefined' && typeof window.__musifyTogglePlay === 'function') {
      window.__musifyTogglePlay();
    }
  },

  skip: () => {
    if (typeof window !== 'undefined' && typeof window.__musifySkip === 'function') {
      window.__musifySkip();
    }
  },

  toggle8D: () => {
    const next = !get().is8DActive;
    set({ is8DActive: next });
    if (typeof window !== 'undefined' && typeof window.__musifyToggle8D === 'function') {
      window.__musifyToggle8D();
    }
  },

  applyPreset: (presetName) => {
    set({ activePreset: presetName });
    if (typeof window !== 'undefined' && typeof window.__musifyApplyPreset === 'function') {
      window.__musifyApplyPreset(presetName);
    }
  },
}));
