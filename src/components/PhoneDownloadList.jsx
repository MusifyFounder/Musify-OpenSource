import { useEffect, useState } from 'react';
import { platformBridge } from '../platform/platformBridge';
import { useSpotify } from '../context/SpotifyContext';
import { downloadTrack } from './DownloadStatus';

const labels = {
  queued: 'Queued', downloading: 'Downloading', waiting: 'Waiting for Android to resume',
  complete: 'Saved to Download/Musify', failed: 'Failed', cancelled: 'Cancelled',
};
export default function PhoneDownloadList() {
  const { playTrack } = useSpotify();
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const changed = event => setItems(event.detail);
    window.addEventListener('musify:phone-download-list', changed);
    platformBridge.phoneDownloads().then(result => { if (active) setItems(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; window.removeEventListener('musify:phone-download-list', changed); };
  }, []);
  async function update(action, record) {
    setError('');
    try {
      await platformBridge.nativeAudio.phoneDownload({ action, audiusId: record.audiusId });
      window.dispatchEvent(new Event('musify:phone-download-changed'));
    } catch (error) { setError(error.message); }
  }
  return <section className="native-settings" aria-label="Phone downloads">
    <h3>Downloads</h3>
    <p className="text-sm text-neutral-400">Completed files are available in Download/Musify and can play offline.</p>
    {error && <p role="alert">{error}</p>}
    {!items.length && <p className="text-sm text-neutral-400">Choose Download to Phone on an Audius track.</p>}
    {items.map(item => {
      const pending = ['queued', 'downloading', 'waiting'].includes(item.state);
      return <div key={item.audiusId} className="space-y-2 rounded-lg border border-white/10 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{item.name}</p>
            <p className="text-sm text-neutral-400">{item.artist} · {labels[item.state]}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pending && <button className="quiet-button" onClick={() => update('cancel', item)}>Cancel</button>}
            {item.state === 'complete' && <button className="quiet-button" onClick={() => playTrack(platformBridge.phoneDownloadTrack(item))}>Play offline</button>}
            {['failed', 'cancelled'].includes(item.state) && <button className="quiet-button" onClick={() => downloadTrack({ ...item, source: 'audius' })}>Retry</button>}
            {!pending && <button className="quiet-button" onClick={() => update('remove', item)}>Remove</button>}
          </div>
        </div>
        {pending && <div className="flex items-center gap-2 text-xs text-neutral-400">
          <progress className="max-w-full" aria-label={item.name + ' download progress'} max={item.total > 0 ? item.total : undefined} value={item.total > 0 ? item.bytes : undefined}/>
          {((item.bytes || 0) / 1048576).toFixed(1)} MB{item.total > 0 ? ' / ' + (item.total / 1048576).toFixed(1) + ' MB' : ''}
        </div>}
        {item.error && <p className="text-sm text-neutral-300">{item.error}</p>}
      </div>;
    })}
  </section>;
}
