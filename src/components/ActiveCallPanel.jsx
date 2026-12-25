import { memo, useState } from 'react';
import { Phone, PhoneOff, Mic, MicOff, Volume2, VolumeX, Settings2, X } from 'lucide-react';
import { useWebRTC } from '../hooks/useWebRTC';
import appLogo from '../assets/app-logo.png';
const ActiveCallPanel = memo(function ActiveCallPanel() {
  const { callStatus, isIncoming, activeCall, isMuted, isDeafened, callDuration, acceptCall, rejectCall, disconnect, toggleMute, toggleDeafen,
    connectionStatus, error, devices, inputId, outputId, refreshDevices, selectInput, selectOutput, setPeerVolume } = useWebRTC();
  const [showDevices, setShowDevices] = useState(false);
  if (callStatus === 'idle') return error ? <div role="alert" className="fixed bottom-28 left-1/2 z-[210] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border border-neutral-700 bg-[#141417] p-4 text-sm text-neutral-200"><span className="flex-1">{error}</span><button aria-label="Dismiss voice error" onClick={disconnect} className="min-h-11 min-w-11"><X size={18} /></button></div> : null;
  if (callStatus === 'ringing' && isIncoming) return <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/70 p-4">
    <section aria-label="Incoming voice call" className="w-full max-w-sm space-y-5 rounded-xl border border-white/10 bg-[#141417] p-6 text-center">
      <img src={activeCall.targetAvatar || appLogo} alt="" className="mx-auto size-16 rounded-full object-cover" />
      <div><p className="text-xs text-neutral-400">Incoming voice call</p><h3 className="mt-1 text-lg font-semibold text-white">{activeCall.targetName}</h3></div>
      <div className="flex justify-center gap-4"><button onClick={rejectCall} aria-label="Decline call" className="flex min-h-11 items-center gap-2 rounded-lg border border-neutral-700 px-4 text-sm text-neutral-200"><PhoneOff size={18} />Decline</button><button onClick={acceptCall} aria-label="Accept call" className="flex min-h-11 items-center gap-2 rounded-lg bg-neutral-100 px-4 text-sm font-medium text-black"><Phone size={18} />Accept</button></div>
    </section></div>;
  const time = `${String(Math.floor(callDuration / 60)).padStart(2, '0')}:${String(callDuration % 60).padStart(2, '0')}`;
  return <aside aria-label="Voice channel controls" className="fixed left-1/2 top-[calc(env(safe-area-inset-top)+3.5rem)] z-[210] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border border-white/10 bg-[#141417] p-3 shadow-lg">
    <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-white">{activeCall.targetName || activeCall.groupName || 'Voice channel'}</p><p className="text-xs tabular-nums text-neutral-400" role="status">{callStatus === 'calling' ? 'Calling…' : connectionStatus}{callStatus === 'connected' && ` · ${time}`}</p></div>
      <button onClick={toggleMute} aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={isMuted} className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-neutral-700 text-neutral-100">{isMuted || isDeafened ? <MicOff size={18} /> : <Mic size={18} />}</button>
      <button onClick={toggleDeafen} aria-label={isDeafened ? 'Undeafen audio' : 'Deafen audio'} aria-pressed={isDeafened} className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-neutral-700 text-neutral-100">{isDeafened ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
      <button onClick={() => { setShowDevices(!showDevices); void refreshDevices(); }} aria-label="Voice audio devices" aria-expanded={showDevices} className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-neutral-700 text-neutral-100"><Settings2 size={18} /></button>
      <button onClick={disconnect} aria-label="Disconnect call" className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-red-900 text-red-300"><PhoneOff size={18} /></button>
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-neutral-300">{error}</p>}
    {!!activeCall.participants.length && <div className="mt-3 max-h-48 space-y-2 overflow-y-auto border-t border-white/10 pt-3" aria-label="Voice participants">{activeCall.participants.map(peer => <div key={peer.socketId} className="flex items-center gap-3">
      <img src={peer.avatar || appLogo} alt="" className={`size-8 rounded-full object-cover ${peer.isSpeaking ? 'ring-2 ring-white' : 'ring-1 ring-neutral-700'}`} />
      <div className="min-w-0 flex-1"><p className="truncate text-xs text-white">{peer.name}{peer.isLocal && ' (you)'}</p><p className="text-[11px] text-neutral-500">{peer.isDeafened ? 'Deafened' : peer.isMuted ? 'Muted' : peer.isSpeaking ? 'Speaking' : peer.connectionState === 'connected' ? 'Connected' : 'Connecting…'}</p></div>
      {!peer.isLocal && <label className="flex w-36 items-center gap-2"><span className="sr-only">{peer.name} volume</span><input aria-label={`${peer.name} volume`} type="range" min="0" max="2" step="0.05" value={peer.volume ?? 1} onChange={event => setPeerVolume(peer.userId, Number(event.target.value))} className="h-11 min-w-0 flex-1 accent-neutral-200" /><span className="w-9 text-right text-xs tabular-nums text-neutral-400">{Math.round((peer.volume ?? 1) * 100)}%</span></label>}
    </div>)}</div>}
    {showDevices && <div className="mt-3 grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">{[['Microphone', 'audioinput', inputId, selectInput], ['Speaker', 'audiooutput', outputId, selectOutput]].map(([label, kind, value, select]) => <label key={kind} className="grid min-w-0 gap-1 text-xs text-neutral-400">{label}<select aria-label={`Voice ${label.toLowerCase()}`} value={value} onChange={event => select(event.target.value)} className="h-11 min-w-0 rounded-lg border border-neutral-700 bg-neutral-950 px-2 text-neutral-200"><option value="">System default</option>{devices.filter(device => device.kind === kind && device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${label} ${index + 1}`}</option>)}</select></label>)}</div>}
  </aside>;
});
export default ActiveCallPanel;
