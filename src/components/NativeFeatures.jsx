import { useEffect, useState } from 'react';
import { Download, Play, Trash2, Timer, SlidersHorizontal } from 'lucide-react';
import { platformBridge, platform } from '../platform/platformBridge';
import { useSpotify } from '../context/SpotifyContext';
import { useAuthStore } from '../store/useAuthStore';
import { useAudioPreferences } from '../services/audioPreferences';

export function AudioControls() {
  const { sleepUntil, sleepEndOfTrack, setSleep, crossfade, setCrossfade } = useAudioPreferences();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return <section className="native-settings" aria-label="Listening controls">
    <h3><SlidersHorizontal size={18} /> Listening</h3>
    <label className="settings-row"><span><Timer size={16} /> Sleep timer <small>{sleepUntil ? `${Math.max(0, Math.ceil((sleepUntil - now) / 60000))} min remaining` : sleepEndOfTrack ? 'Stops after this track' : 'Keep playing'}</small></span>
      <select aria-label="Sleep timer" value={sleepEndOfTrack ? 'end' : sleepUntil ? 'active' : 'off'} onChange={e => setSleep(e.target.value)}>
        <option value="off">Off</option>{sleepUntil && <option value="active">Timer running</option>}
        {[15, 30, 45, 60].map(n => <option key={n} value={n}>{n === 60 ? '1 hour' : `${n} minutes`}</option>)}<option value="end">End of track</option>
      </select>
    </label>
    <label className="settings-row"><span>Crossfade <small>Overlap queued tracks</small></span><span><output>{crossfade ? `${crossfade}s` : 'Off'}</output><input aria-label="Crossfade seconds" type="range" min="0" max="8" step="1" value={crossfade} onChange={e => setCrossfade(+e.target.value)} /></span></label>
  </section>;
}
export function ConnectedAccounts() {
  const user = useAuthStore(s => s.user);
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [startup, setStartup] = useState(false);
  useEffect(() => { if (platform.isElectron) platformBridge.getStartup().then(setStartup).catch(() => {}); }, []);
  const run = async fn => { setBusy(true); setMessage(''); try { await fn(); setMessage('Done.'); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  return <section className="native-settings"><h3>Accounts & sync</h3><p className="text-sm text-neutral-400">{user.email === 'guest@musify.local' ? 'Sign in to sync your library across devices.' : user.email}</p>
    <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => run(() => platformBridge.openProviderAuth('Google'))}>Connect Google account</button><button onClick={() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'library', importSpotify: true } }))}>Import Spotify Playlist</button></div>
    <p className="text-sm text-neutral-400">Available recordings use embedded or direct playback. Processing requires a permitted direct audio stream.</p>
    {platform.isElectron && <label className="settings-row"><span>Launch Musify on Windows startup</span><input type="checkbox" checked={startup} onChange={e => run(async () => setStartup(await platformBridge.setStartup(e.target.checked)))} /></label>}
    {message && <p role="status">{message}</p>}
  </section>;
}
export function OfflineLibrary() {
  const { playTrack } = useSpotify();
  const [tracks, setTracks] = useState([]), [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const load = () => platformBridge.listOffline().then(setTracks).catch(e => setError(e.message));
  useEffect(() => { load(); window.addEventListener('musify:offline-changed', load); return () => window.removeEventListener('musify:offline-changed', load); }, []);
  return <section className="native-settings"><h3><Download size={18} /> Offline</h3><p className="text-sm text-neutral-400">Saved on this device for this account.</p>{error && <p role="alert">{error}</p>}
    {platform.isAndroid && <button className="quiet-button self-start" disabled={importing} onClick={async () => {
      setImporting(true);
      setError('');
      try { await platformBridge.importOffline(); await load(); }
      catch (failure) { setError(failure.message); }
      finally { setImporting(false); }
    }}>{importing ? 'Adding audio…' : 'Add audio file'}</button>}
    {!tracks.length && <p className="py-8 text-neutral-400">{platform.isAndroid ? 'Add an audio file you have permission to use.' : 'Use a song’s menu to save it for offline listening.'}</p>}
    {tracks.map(track => <div key={track.id} className="settings-row"><button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => playTrack(track)}><Play size={18} /><span className="truncate">{track.name}<small>{track.artist}</small></span></button><button aria-label={`Remove ${track.name} download`} onClick={async () => { try { await platformBridge.removeOffline(track); await load(); } catch (e) { setError(e.message); } }}><Trash2 size={18} /></button></div>)}
  </section>;
}
