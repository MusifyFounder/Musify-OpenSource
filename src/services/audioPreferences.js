import { create } from 'zustand';
import { accountStorage } from '../utils/accountStorage';
export const EQ_FREQUENCIES = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
export const EQ_PRESETS = { Flat: Array(10).fill(0), 'Bass Boost': [6,5,3,1,0,0,-1,-1,0,0], Vocal: [-3,-2,-1,1,3,4,2,0,-1,-2], Electronic: [4,3,1,-2,-2,2,4,5,4,3], 'Lo-Fi': [2,1,0,0,-1,-2,-4,-7,-9,-12], 'Late Night': [-4,-3,-2,0,2,0,-2,-3,-3,-4] };
export function normalizeEqualizer(values) {
  const clamp = value => Math.max(-12, Math.min(12, Number(value) || 0));
  if (!Array.isArray(values)) return [...EQ_PRESETS.Flat];
  if (values.length === 10) return values.map(clamp);
  if (values.length !== 5) return [...EQ_PRESETS.Flat];
  const old = [60,230,910,3600,14000];
  return EQ_FREQUENCIES.map(f => {
    if (f >= old[4]) return clamp(values[4]);
    const i = old.findIndex((v,j) => j < 4 && f >= v && f <= old[j+1]);
    const t = Math.log(f/old[i]) / Math.log(old[i+1]/old[i]);
    return Math.round((clamp(values[i]) * (1-t) + clamp(values[i+1]) * t) * 10) / 10;
  });
}
let saved = {};
try { saved = JSON.parse(accountStorage.getItem('audio-preferences') || '{}'); } catch {}
export const useAudioPreferences = create(set => ({
  crossfade: Math.min(8, Math.max(0, Number(saved.crossfade) || 0)),
  equalizer: normalizeEqualizer(saved.equalizer),
  eqEnabled: typeof saved.eqEnabled === 'boolean' ? saved.eqEnabled : Array.isArray(saved.equalizer) && saved.equalizer.some(v => v !== 0),
  eqPreset: Object.hasOwn(EQ_PRESETS, saved.eqPreset) || saved.eqPreset === 'Custom' ? saved.eqPreset : (Array.isArray(saved.equalizer) && saved.equalizer.some(v => v !== 0) ? 'Custom' : 'Flat'),
  sleepUntil: null, sleepEndOfTrack: false,
  setSleep: value => set({ sleepUntil: Number(value) > 0 ? Date.now() + Number(value) * 60000 : null, sleepEndOfTrack: value === 'end' }),
  setCrossfade: value => set({ crossfade: Math.min(8, Math.max(0, value)) }),
  setEqualizer: value => set({ equalizer: normalizeEqualizer(value), eqPreset: 'Custom', eqEnabled: true }),
  setEQBand: (index, value) => set(state => ({ equalizer: state.equalizer.map((v,i) => i === index ? Math.max(-12, Math.min(12, Number(value) || 0)) : v), eqPreset: 'Custom' })),
  setEQEnabled: eqEnabled => set({ eqEnabled }),
  selectEQPreset: eqPreset => set(eqPreset === 'Custom' ? { eqPreset } : { eqPreset, equalizer: [...EQ_PRESETS[eqPreset]] }),
  resetEQ: () => set({ equalizer: [...EQ_PRESETS.Flat], eqPreset: 'Flat' }),
}));
useAudioPreferences.subscribe(({ crossfade, equalizer, eqEnabled, eqPreset }) => accountStorage.setItem('audio-preferences', JSON.stringify({ crossfade, equalizer, eqEnabled, eqPreset })));
