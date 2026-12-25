import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send } from 'lucide-react';
import { platformBridge } from '../platform/platformBridge';
import { useVoice } from '../context/VoiceContext';
import SurfaceCard from './SurfaceCard';

const groups = [
  { title: 'Music & library', items: [['Play [song name]', 'Musify play ', true], ['Queue [song name]', 'Musify queue ', true], ['Playlist [playlist name]', 'Musify playlist ', true], ['Like song', 'Musify like song'], ['Unlike', 'Musify unlike']] },
  { title: 'Playback', items: [['Pause', 'Musify pause'], ['Resume', 'Musify resume'], ['Stop', 'Musify stop'], ['Next', 'Musify next'], ['Previous', 'Musify previous'], ['Restart', 'Musify restart'], ['Shuffle', 'Musify shuffle'], ['Repeat', 'Musify repeat']] },
  { title: 'Filters & modes', items: [['Bass Boost', 'Musify filter bass boost'], ['Lo-Fi', 'Musify filter lo-fi'], ['Slowed', 'Musify filter slowed'], ['Reverb', 'Musify filter reverb'], ['Nightcore', 'Musify filter nightcore'], ['Vocal', 'Musify equalizer vocal'], ['Electronic', 'Musify filter electronic'], ['8D', 'Musify filter 8d'], ['Reset', 'Musify filter reset'], ['Video Mode', 'Musify video mode'], ['Song Mode', 'Musify song mode'], ['Fullscreen', 'Musify fullscreen'], ['Exit fullscreen', 'Musify exit fullscreen']] },
  { title: 'Volume', items: [['Volume [0–100]', 'Musify volume ', true], ['Volume up', 'Musify volume up'], ['Volume down', 'Musify volume down'], ['Mute', 'Musify mute'], ['Unmute', 'Musify unmute']] },
];
export default function VoiceAgent() {
  const voice = useVoice();
  const { refreshCapabilities, refreshMicrophones } = voice;
  const [input, setInput] = useState(''), [shortcut, setShortcut] = useState('Alt+Space');
  const inputRef = useRef();
  useEffect(() => {
    void refreshCapabilities(); void refreshMicrophones();
    platformBridge.getVoiceShortcut?.().then(value => { if (value) setShortcut(value); }).catch(() => {});
  }, [refreshCapabilities, refreshMicrophones]);
  const run = (command, template) => { if (template) { setInput(command); inputRef.current?.focus(); } else void voice.executeVoiceCommand(command); };
  const armed = voice.voiceStatus === 'listening';
  return <div className="flex h-full w-full flex-col overflow-y-auto space-y-6 p-4 sm:p-8">
    <header><h2 className="text-2xl font-semibold text-neutral-100">Voice Assistant</h2><p className="mt-1 text-sm text-neutral-400">Say “Musify” then a command, or say the complete command in one sentence.</p></header>
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
      <SurfaceCard className="p-5"><div className="space-y-5">
        <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-neutral-100">Microphone</h3><span role="status" className="flex items-center gap-2 text-xs font-medium tabular-nums text-neutral-300"><span className={`size-1.5 rounded-full ${armed ? 'bg-neutral-100 motion-safe:animate-pulse' : 'bg-neutral-600'}`} />{({idle:'Idle',standby:'Standby',listening:'Listening',processing:'Processing',wake_detected:'Ready',error:'Unavailable'})[voice.voiceStatus] || voice.voiceStatus}</span></div>
        <button type="button" onClick={voice.toggleListening} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-neutral-700 bg-neutral-100 px-4 text-sm font-medium text-neutral-950 hover:bg-neutral-300">{voice.isListening ? <MicOff size={16} /> : <Mic size={16} />}{voice.isListening ? 'Stop listening' : 'Listen for a command'}</button>
        <p className="text-xs text-neutral-400">Shortcut: <span className="tabular-nums text-neutral-200">{shortcut}</span>. A wake chime opens an eight-second command window.</p>
        <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-300"><input type="checkbox" checked={voice.isAlwaysListening} onChange={voice.toggleAlwaysListening} />Keep listening for “Musify”</label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-300"><input type="checkbox" checked={voice.isTtsEnabled} onChange={voice.toggleTts} />Speak action confirmations</label>
        <label className="grid min-w-0 gap-2 text-xs font-medium text-neutral-300">Listening microphone
          <select aria-label="Listening microphone" disabled={voice.isListening} value={voice.microphoneId} onChange={event => voice.selectMicrophone(event.target.value)} className="min-h-11 min-w-0 rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-200 disabled:opacity-60"><option value="">System default microphone</option>{voice.microphones.map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${i + 1}`}</option>)}</select>
        </label>
        <button type="button" disabled={voice.isListening} onClick={() => voice.refreshMicrophones(true)} className="min-h-11 rounded-md border border-neutral-700 px-3 text-xs text-neutral-300 disabled:opacity-50">Allow / refresh microphones</button>
        <p className="text-xs text-neutral-400">{voice.speechEngine === 'cloud' ? 'Cloud Whisper · automatic Hindi / English detection. While enabled, spoken segments go to the configured transcription service, including wake-word detection.' : 'Browser speech · en-IN. Availability varies in Electron; cloud transcription is recommended. Some browsers use the system microphone even when a device is selected.'}</p>
        <div role="meter" aria-label="Voice microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(voice.micLevel * 100)} className="h-1.5 overflow-hidden rounded-sm bg-neutral-800"><div className="h-full bg-neutral-300" style={{ width: `${Math.round(voice.micLevel * 100)}%` }} /></div>
        <div className="border-t border-neutral-800 pt-4"><p className="mb-2 text-xs font-medium text-neutral-400">Live transcript</p><p aria-live="polite" className="min-h-12 break-words text-sm text-neutral-200">{voice.currentTranscript || 'Your recognized speech appears here.'}</p></div>
        {voice.voiceError && <p role="alert" className="break-words text-sm text-rose-300">{voice.voiceError}</p>}
      </div></SurfaceCard>
      <SurfaceCard className="p-5"><div className="flex flex-col gap-5">
        <div><h3 className="text-sm font-semibold text-neutral-100">Voice Command Hub</h3><p className="mt-1 text-xs text-neutral-400">Begin spoken commands with “Musify”. Actions run immediately; templates fill the command box.</p></div>
        <div className="space-y-4">{groups.map(group => <div key={group.title}><h4 className="mb-2 text-xs font-medium text-neutral-400">{group.title}</h4><div className="flex flex-wrap gap-2">{group.items.map(([label, command, template]) => <button key={label} type="button" onClick={() => run(command, template)} className="min-h-11 rounded-md border border-neutral-800 bg-neutral-900 px-3 text-xs text-neutral-300 hover:border-neutral-600 hover:text-white">{label}</button>)}</div></div>)}</div>
        <div className="border-t border-neutral-800 pt-4"><h4 className="mb-3 text-xs font-medium text-neutral-400">Live activity</h4><ol aria-live="polite" className="max-h-56 space-y-3 overflow-y-auto">{voice.voiceLogs.length ? voice.voiceLogs.map(entry => <li key={entry.id} className="flex gap-3 text-xs"><span className="shrink-0 text-neutral-500 tabular-nums">{entry.time}</span><p className="min-w-0 break-words text-neutral-300"><span className="mr-2 text-neutral-400">{entry.sender === 'user' ? 'Heard' : 'Action'}</span>{entry.message}</p></li>) : <li className="text-sm text-neutral-400">Commands and results appear here.</li>}</ol></div>
        <form onSubmit={event => { event.preventDefault(); if (input.trim()) { void voice.executeVoiceCommand(input); setInput(''); } }} className="flex gap-2 border-t border-neutral-800 pt-4"><input ref={inputRef} aria-label="Voice command" value={input} onChange={event => setInput(event.target.value)} placeholder='Type a command, e.g. “Musify play…”' className="min-h-11 min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-200 placeholder-neutral-500" /><button type="submit" aria-label="Run voice command" disabled={!input.trim()} className="min-h-11 min-w-11 rounded-md border border-neutral-700 text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"><Send className="mx-auto size-4" /></button></form>
      </div></SurfaceCard>
    </div>
  </div>;
}
