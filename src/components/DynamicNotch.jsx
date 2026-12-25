import { useSpotify } from '../context/SpotifyContext';
import { useVoice } from '../context/VoiceContext';
import { usePlayerStore } from '../store/usePlayerStore';
import IslandPlayer from './IslandPlayer';

export default function DynamicNotch() {
  const player = useSpotify();
  const { isVoiceRecording, voiceStatus } = useVoice();
  const mediaMode = usePlayerStore(state => state.mediaMode);
  const onAction = (action, payload) => {
    switch (action) {
      case 'togglePlay': return player.togglePlay();
      case 'next': return player.handleNext();
      case 'prev': return player.handlePrevious();
      case 'seek': return player.seekTo(payload);
      case 'volume': return player.changeVolume(payload);
      case 'toggleMute': return player.toggleMute();
      case 'toggle8D': return player.toggle8DAudio();
      case 'toggleRepeat': return player.setIsRepeat(value => !value);
      case 'toggleAutoplay': return player.setInfiniteAutoplay(value => !value);
      case 'playTrack': return player.playTrack(payload);
      case 'addToQueue': return player.addToQueue(payload);
      case 'playQueued':
      case 'removeQueued': {
        const index = player.userQueue.findIndex(track => track.queueId === payload);
        if (index < 0) return;
        const track = player.userQueue[index]; player.removeFromQueue(index);
        if (action === 'playQueued') return player.playTrack(track);
        return;
      }
      case 'setMediaMode':
        usePlayerStore.getState().setMediaMode(payload);
        if (payload !== 'video') return;
        break;
      case 'focusMain': break;
      default: return;
    }
    window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'nowPlaying' } }));
  };
  return <IslandPlayer player={{ ...player, mediaMode }} listening={isVoiceRecording || voiceStatus === 'listening'} analyserRef={player.analyserRef} readPosition={() => player.audioElementRef.current?.currentTime || usePlayerStore.getState().progressMs / 1000} onAction={onAction}/>;
}
