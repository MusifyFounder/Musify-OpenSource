import { App } from '@capacitor/app';
import { platform, platformBridge } from '../platform/platformBridge';
import { useEffect, useState } from 'react';

export async function downloadTrack(track) {
  let message;
  try {
    if (platform.isAndroid) {
      await platformBridge.downloadOffline(track);
      window.dispatchEvent(new CustomEvent('musify:download-status', { detail: 'Download queued. See Library → Downloads.' }));
      return;
    }
    const result = await platformBridge?.downloadSong?.({
      title: track.name || track.title,
      artist: track.artist || track.artists?.map(artist => artist.name).join(', '),
      videoId: track.videoId || (track.uri?.startsWith('youtube:video:') ? track.uri.slice(14) : undefined) ||
        (track.source === 'youtube' ? track.id : undefined),
      url: track.url,
      audioUrl: track.audio_stream || track.audioUrl,
    });
    if (result?.canceled) return;
    message = result?.folder ? 'Saved to ' + result.folder : result?.error || 'Downloads require the desktop app.';
  } catch (error) {
    message = platform.isAndroid ? error.message : 'Download failed.';
  }
  window.dispatchEvent(new CustomEvent('musify:download-status', { detail: message }));
}

export default function DownloadStatus() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    let timer;
    const show = text => {
      clearTimeout(timer);
      setMessage(text);
      if (!text.startsWith('Downloading…')) timer = setTimeout(() => setMessage(''), 5000);
    };
    const done = event => show(event.detail);
    window.addEventListener('musify:download-status', done);
    const unsubscribe = platformBridge?.onDownloadStatus?.(show);
    return () => {
      clearTimeout(timer);
      unsubscribe?.();
      window.removeEventListener('musify:download-status', done);
    };
  }, []);
  useEffect(() => {
    if (!platform.isAndroid) return;
    let timer, busy = false, active = true;
    async function refresh() {
      if (busy || !active) return;
      clearTimeout(timer);
      busy = true;
      try {
        const items = await platformBridge.phoneDownloads();
        if (!active) return;
        window.dispatchEvent(new CustomEvent('musify:phone-download-list', { detail: items }));
        if (items.some(item => ['queued', 'downloading', 'waiting'].includes(item.state))) timer = setTimeout(refresh, 1200);
      } catch { /* The Library section reports download storage errors on demand. */ }
      finally { busy = false; }
    }
    void refresh();
    window.addEventListener('musify:phone-download-changed', refresh);
    const listener = App.addListener('resume', refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('musify:phone-download-changed', refresh);
      void listener.then(handle => handle.remove());
    };
  }, []);
  return message && <div role="status" className="download-status">{message}</div>;
}
