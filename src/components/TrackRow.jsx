import { memo, useState } from 'react';
import { ExternalLink, Check, Heart, ListPlus, MoreHorizontal, Music2, Pause, Play } from 'lucide-react';
import { platform } from '../platform/platformBridge';
import { androidTrackCapabilities } from '../platform/androidTrackCapabilities.mjs';
import { useSpotify } from '../context/SpotifyContext';
import { useTrackLongPress } from '../hooks/useTrackLongPress';
import { useQueuedFeedback } from '../hooks/useQueuedFeedback';

export function TrackArt({ track, className = '', size }) {
  const url = track?.thumbnail || track?.album_art || track?.coverUrl;
  const [failedURL, setFailedURL] = useState(null);
  return <span className={`track-art ${className}`} style={size ? { width: size, height: size } : undefined}>
    {url && url !== failedURL ? <img src={url} alt="" loading="lazy" onError={() => setFailedURL(url)} /> : <Music2 size={20} aria-hidden="true" />}
  </span>;
}
const trackTime = track => {
  const seconds = Math.floor((track?.duration_ms || (track?.duration || 0) * 1000) / 1000);
  return seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '—';
};

export default memo(function TrackRow({ track, index, prefetch }) {
  const { currentTrack, isPlaying, playTrack, togglePlay, addToQueue, isSongLiked, toggleLike, openContextMenu } = useSpotify();
  const [queued, markQueued] = useQueuedFeedback();
  const id = track.id || track.videoId, active = currentTrack && (currentTrack.id === id || track.videoId && currentTrack.videoId === track.videoId);
  const capabilities = platform.isAndroid ? androidTrackCapabilities(track) : null;
  const catalogOnly = capabilities?.playback === 'catalog' || capabilities?.playback === 'invalid';
  const liked = isSongLiked(id);
  const press = useTrackLongPress(event => openContextMenu(event, track));
  return <div className="track-row" data-active={active || undefined} {...press} onMouseEnter={prefetch}>
    {catalogOnly ? <button type="button" className="track-row-play" aria-label={`Track options for ${track.name}`} onClick={event => openContextMenu(event, track)}><ExternalLink size={15} /></button> :
    <button type="button" className="track-row-play" aria-label={`${active && isPlaying ? 'Pause' : 'Play'} ${track.name || track.title}`} onClick={() => active ? togglePlay() : playTrack(track)}>
      <span className="track-number">{String(index + 1).padStart(2, '0')}</span><span className="track-play-icon">{active && isPlaying ? <Pause size={15} /> : <Play size={15} />}</span>
    </button>}
    <TrackArt track={track} />
    <button type="button" className="track-row-title" onClick={event => catalogOnly ? openContextMenu(event, track) : playTrack(track)}><strong>{track.name || track.title}</strong><span>{track.artist || 'Unknown artist'}{track.source === 'audius' ? ' · Audius' : catalogOnly ? ' · Source needed' : capabilities?.playback === 'embed' && track.artist !== 'YouTube' ? ' · YouTube' : capabilities?.playback === 'local' ? ' · On this phone' : ''}</span></button>
    <span className="track-row-duration">{trackTime(track)}</span>
    <button type="button" className="icon-button track-secondary" aria-label={`${liked ? 'Unlike' : 'Like'} ${track.name || track.title}`} aria-pressed={liked} onClick={() => toggleLike(track)}><Heart size={16} fill={liked ? 'currentColor' : 'none'} /></button>
    <button type="button" className="icon-button track-secondary" disabled={queued[id] || catalogOnly} aria-label={`Queue ${track.name || track.title}`} onClick={() => { addToQueue(track); markQueued(id); }}>{queued[id] ? <Check size={16} /> : <ListPlus size={16} />}</button>
    <button type="button" className="icon-button" aria-label={`More options for ${track.name || track.title}`} onClick={event => openContextMenu(event, track)}><MoreHorizontal size={18} /></button>
  </div>;
});
