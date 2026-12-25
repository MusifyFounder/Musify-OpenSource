import React, { memo } from 'react';
import {
  Phone,
  PhoneCall,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Radio,
  Users,
  Music,
} from 'lucide-react';
import { useSocial } from '../context/SocialContext';

const VoiceCallOverlay = memo(function VoiceCallOverlay() {
  const {
    activeCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleDeafen,
    syncedVcTrack,
    currentDisplayName,
  } = useSocial();

  const { status, remoteUser, isGroup, participants, isMuted, isDeafened, isSpeaking } = activeCall;

  // If idle, don't render anything
  if (status === 'idle') return null;

  // ==========================================
  // INCOMING CALL MODAL / BANNER
  // ==========================================
  if (status === 'ringing') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-fade-in pointer-events-auto select-none">
        <div className="relative w-full max-w-sm rounded-xl bg-theme-panel border border-neutral-800 p-6 text-center space-y-6">
          {/* Caller Avatar */}
          <div className="relative mx-auto h-20 w-20 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-2 border-emerald-500/30" />
            {remoteUser?.avatar ? (
              <img
                src={remoteUser.avatar}
                alt={remoteUser?.customDisplayName || remoteUser?.name || 'Musify User'}
                className="relative h-16 w-16 rounded-full object-cover border-2 border-emerald-500"
              />
            ) : (
              <div className="relative h-16 w-16 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center text-white text-2xl font-semibold">
                {(remoteUser?.customDisplayName || remoteUser?.name || remoteUser?.username || 'U').charAt(0).toUpperCase()}
              </div>
            )}
          </div>

          <div>
            <span className="text-[11px] tabular-nums text-emerald-400 font-medium block mb-1">
              Incoming Musify Voice Call
            </span>
            <h3 className="text-lg font-semibold text-white">
              {remoteUser?.customDisplayName || remoteUser?.username || remoteUser?.name || 'Musify User'}
            </h3>
            <p className="text-xs text-neutral-400 tabular-nums mt-0.5">
              @{remoteUser?.username || 'user'}
            </p>
          </div>

          {/* Accept / Decline Action Buttons */}
          <div className="flex items-center justify-center gap-6 pt-2">
            <div className="flex flex-col items-center gap-1.5">
              <button
                onClick={declineCall}
                className="h-11 w-11 rounded-lg bg-red-600 hover:bg-red-500 flex items-center justify-center text-white transition-colors"
                title="Decline Call"
              >
                <PhoneOff className="h-5 w-5" />
              </button>
              <span className="text-[10px] text-neutral-400 font-medium">Decline</span>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <button
                onClick={acceptCall}
                className="h-11 w-11 rounded-lg bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center text-white transition-colors"
                title="Accept Call"
              >
                <Phone className="h-5 w-5" />
              </button>
              <span className="text-[10px] text-emerald-400 font-semibold">Accept</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // ACTIVE CALL / OUTGOING CALL DOCK BAR
  // Visible persistently across all views/tabs
  // ==========================================
  return (
    <div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 animate-fade-in pointer-events-auto select-none">
      <div className="flex items-center gap-4 rounded-xl bg-theme-panel border border-neutral-800 px-5 py-2.5">
        {/* Left: Call Status & Channel Title */}
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-lg ${
              status === 'calling'
                ? 'bg-amber-950/60 text-amber-400 border border-amber-800/60'
                : 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/60'
            }`}
          >
            {status === 'calling' ? (
              <PhoneCall className="h-4 w-4 animate-spin" style={{ animationDuration: '3s' }} />
            ) : (
              <Radio className="h-4 w-4" />
            )}
          </div>

          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-white max-w-[140px] truncate">
                {remoteUser?.name || (isGroup ? 'Group Voice Call' : 'Voice Call')}
              </span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  status === 'calling' ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
              />
            </div>
            <div className="flex items-center gap-1 text-[10px] text-neutral-400 tabular-nums">
              <span>{status === 'calling' ? 'Calling...' : 'Voice Connected'}</span>
              {syncedVcTrack && (
                <span className="text-[var(--theme-accent,#38bdf8)] flex items-center gap-0.5 ml-1">
                  &bull; <Music className="h-2.5 w-2.5" /> Synced
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center: Participants with Speaking Indicator Ring */}
        {participants && participants.length > 0 && (
          <div className="flex items-center -space-x-2 px-2 border-l border-r border-neutral-800">
            {participants.slice(0, 4).map((p) => {
              const speaking = p.isSpeaking || (p.username === remoteUser?.username && isSpeaking);
              return (
                <div
                  key={p.socketId || p.username}
                  className={`relative rounded-full transition-transform ${speaking ? ' z-10' : ''}`}
                  title={`${p.name || p.username} ${speaking ? '(Speaking)' : ''}`}
                >
                  {p.avatar ? (
                    <img
                      src={p.avatar}
                      alt={p.name}
                      className={`h-7 w-7 rounded-full object-cover border-2 ${
                        speaking ? 'border-emerald-500' : 'border-neutral-800'
                      }`}
                    />
                  ) : (
                    <div
                      className={`h-7 w-7 rounded-full bg-neutral-800 flex items-center justify-center text-[10px] font-semibold text-white border-2 ${
                        speaking ? 'border-emerald-500' : 'border-neutral-800'
                      }`}
                    >
                      {(p.name || p.username || 'P').charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>
              );
            })}
            {participants.length > 4 && (
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-800 text-[10px] font-semibold text-neutral-300 border-2 border-neutral-700">
                +{participants.length - 4}
              </div>
            )}
          </div>
        )}

        {/* Right: 3 Primary VC Action Buttons */}
        <div className="flex items-center gap-2">
          {/* Button 1: Mute / Unmute (Mic) */}
          <button
            onClick={toggleMute}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
              isMuted
                ? 'bg-red-950/60 text-red-400 border border-red-800/60 hover:bg-red-900/60'
                : 'bg-neutral-800 text-neutral-200 border border-neutral-700 hover:bg-neutral-700'
            }`}
            title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
          >
            {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          {/* Button 2: Deafen / Undeafen (Speaker) */}
          <button
            onClick={toggleDeafen}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
              isDeafened
                ? 'bg-red-950/60 text-red-400 border border-red-800/60 hover:bg-red-900/60'
                : 'bg-neutral-800 text-neutral-200 border border-neutral-700 hover:bg-neutral-700'
            }`}
            title={isDeafened ? 'Undeafen Voice' : 'Deafen Voice'}
          >
            {isDeafened ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {/* Button 3: Disconnect */}
          <button
            onClick={endCall}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-500 transition-colors"
            title="Disconnect Voice Call"
          >
            <PhoneOff className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
});

export default VoiceCallOverlay;
