import { EQ_FREQUENCIES, EQ_PRESETS, useAudioPreferences } from '../services/audioPreferences';
import { useSpotify } from '../context/SpotifyContext';

export default function EqualizerPanel() {
  const eq = useAudioPreferences();
  const { audioProcessingStatus, resumeAudioProcessing } = useSpotify();
  const activate = action => { resumeAudioProcessing?.(); action(); };
  return <section aria-label="Equalizer" className="equalizer-module rounded-lg border border-neutral-800 bg-[#141417] p-5 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold text-neutral-100">Equalizer</h3><p className="text-xs text-neutral-400 mt-1">Ten bands · ±12 dB</p></div>
      <div className="flex flex-wrap gap-2 items-center">
        <button type="button" role="switch" aria-checked={eq.eqEnabled} aria-label="Enable equalizer" onClick={() => activate(() => eq.setEQEnabled(!eq.eqEnabled))} className="min-h-11 rounded-md border border-neutral-700 px-3 text-sm text-neutral-100">{eq.eqEnabled ? 'Enabled' : 'Bypassed'}</button>
        <select aria-label="Equalizer preset" value={eq.eqPreset} onChange={e => activate(() => eq.selectEQPreset(e.target.value))} className="min-h-11 rounded-md border border-neutral-700 bg-[#1c1c21] px-3 text-sm text-neutral-100">
          {Object.keys(EQ_PRESETS).map(name => <option key={name}>{name}</option>)}<option>Custom</option>
        </select>
        <button type="button" onClick={() => activate(eq.resetEQ)} className="min-h-11 rounded-md border border-neutral-700 px-3 text-sm text-neutral-200">Reset</button>
      </div>
    </div>
    <div className="eq-grid">
      {EQ_FREQUENCIES.map((frequency, i) => {
        const label = frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
        return <label key={frequency} className="grid gap-1 text-xs text-neutral-300"><span className="flex justify-between gap-2">{label}<output className="tabular-nums text-neutral-400">{eq.equalizer[i] > 0 ? '+' : ''}{eq.equalizer[i]} dB</output></span>
          <input aria-label={`${label} gain`} type="range" min="-12" max="12" step="0.5" value={eq.equalizer[i]} onChange={e => activate(() => eq.setEQBand(i, +e.target.value))} className="w-full min-h-11 accent-neutral-200" />
        </label>;
      })}
    </div>
    {audioProcessingStatus && <p role="status" className="text-xs text-neutral-400">{audioProcessingStatus}</p>}
  </section>;
}
