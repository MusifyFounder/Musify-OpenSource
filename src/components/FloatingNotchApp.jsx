import { useCallback, useEffect, useRef, useState } from 'react';
import { platformBridge } from '../platform/platformBridge';
import IslandPlayer from './IslandPlayer';
import DownloadStatus from './DownloadStatus';

const empty = { currentTrack: null, isPlaying: false, volume: .8, isMuted: false, userQueue: [], infiniteAutoplay: true };
export default function FloatingNotchApp() {
  const [player, setPlayer] = useState(empty), [listening, setListening] = useState(false);
  const latest = useRef(empty), clock = useRef({ seconds: 0, started: 0, rate: 0 });
  useEffect(() => {
    const unstate = platformBridge.onNotchStateUpdate(state => {
      latest.current = { ...latest.current, ...state };
      clock.current = { seconds: (state.progressMs || 0) / 1000, started: performance.now() - Math.max(0, Date.now() - (state.timestamp || Date.now())), rate: state.isPlaying && !state.buffering ? state.playbackRate || 1 : 0 };
      const { progressMs: _progressMs, timestamp: _timestamp, levels: _levels, ...rest } = state;
      setPlayer(previous => {
        if (JSON.stringify(previous.currentTrack) === JSON.stringify(rest.currentTrack)) rest.currentTrack = previous.currentTrack;
        return Object.keys(rest).every(key => Object.is(previous[key], rest[key])) ? previous : { ...previous, ...rest };
      });
    });
    const unstart = platformBridge.onStartVoiceRecording?.(() => setListening(true));
    const unstop = platformBridge.onStopVoiceRecording?.(() => setListening(false));
    platformBridge.requestNotchSync?.();
    return () => { unstate?.(); unstart?.(); unstop?.(); };
  }, []);
  const readPosition = useCallback(() => clock.current.seconds + (performance.now() - clock.current.started) * clock.current.rate / 1000, []);
  const readLevels = useCallback(() => latest.current.levels, []);
  return <><IslandPlayer desktop player={player} listening={listening} readPosition={readPosition} readLevels={readLevels} onAction={(action, payload) => action === 'volume' ? platformBridge.sendNotchVolumeChange(payload) : platformBridge.sendNotchAction({ action, payload })}/><DownloadStatus/></>;
}
