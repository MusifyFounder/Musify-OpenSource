import { useEffect, useState } from 'react';
import { platform, platformBridge } from '../platform/platformBridge';

export default function DiscordPresenceSettings() {
  const [status, setStatus] = useState({ enabled: true, connected: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!platform.isElectron) return;
    let live = true;
    const apply = value => { if (live && typeof value?.enabled === 'boolean') setStatus(value); };
    const off = platformBridge.onDiscordRpcStatus?.(apply);
    void platformBridge.getDiscordRpcStatus?.().then(apply).catch(() => {});
    return () => { live = false; off?.(); };
  }, []);
  if (!platform.isElectron || !platformBridge.setDiscordRpcEnabled) return null;
  const toggle = async () => {
    setSaving(true); setError('');
    try { const next = await platformBridge.setDiscordRpcEnabled(!status.enabled); if (next?.error) throw Error(next.error); if (next) setStatus(next); }
    catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  };
  return <section className="rounded-xl border border-white/[0.08] bg-[#141417] p-5">
    <div className="flex items-center justify-between gap-5">
      <div><h3 className="text-sm font-medium text-white">Discord Rich Presence</h3>
        <p className="mt-1 text-xs text-zinc-400">Show your song, artwork, and playback progress on your Discord profile.</p>
        <p className="mt-2 text-xs text-zinc-500" role="status">{!status.enabled ? 'Off' : status.connected ? 'Connected to Discord' : 'Waiting for Discord'}</p>
      </div>
      <button type="button" role="switch" aria-label="Discord Rich Presence" aria-checked={status.enabled} disabled={saving} onClick={toggle}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50">
        <span className={`flex h-6 w-11 items-center rounded-full border border-white/10 p-0.5 ${status.enabled ? 'justify-end bg-zinc-200' : 'justify-start bg-zinc-800'}`}>
          <span className={`h-[18px] w-[18px] rounded-full ${status.enabled ? 'bg-zinc-900' : 'bg-zinc-400'}`} />
        </span>
      </button>
    </div>
    {error && <p className="mt-2 text-xs text-zinc-300" role="alert">{error}</p>}
  </section>;
}
