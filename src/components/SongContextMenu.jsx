import { platformBridge, platform } from '../platform/platformBridge';
import React, { memo, useLayoutEffect, useRef } from 'react';
import { downloadTrack } from './DownloadStatus';
import { TrackArt } from './TrackRow';
import { androidTrackCapabilities } from '../platform/androidTrackCapabilities.mjs';
import { Download, Search, Play, ListPlus, Heart, FolderPlus } from 'lucide-react';

const SongContextMenu = memo(function SongContextMenu({
  song,
  track,
  onClose,
  x, y,
  onPlay,
  onAddToQueue,
  onToggleLike,
  isLiked,
  onAddToPlaylist,
}) {
  const currentSong = song || track;
  const menu = useRef(null);
  const catalogOnly = platform.isAndroid && ['catalog', 'invalid'].includes(androidTrackCapabilities(currentSong).playback);
  useLayoutEffect(() => {
    const node = menu.current;
    if (!node) return;
    const position = () => {
      node.style.left = Math.max(4, Math.min(x, window.innerWidth - node.offsetWidth - 4)) + 'px';
      node.style.top = Math.max(4, Math.min(y, window.innerHeight - node.offsetHeight - 4)) + 'px';
    };
    position();
    node.querySelector('button')?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [x, y, currentSong]);
  if (!currentSong) return null;

  return (
    <div ref={menu} role="menu" aria-label="Track actions"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); onClose?.(); return; }
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
        const index = buttons.indexOf(document.activeElement);
        buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
      }}
      className="song-actions fixed z-[9999] w-56 max-w-[calc(100vw-8px)] max-h-[calc(100vh-8px)] overflow-y-auto rounded-lg border border-neutral-800 bg-[#18181b] shadow-xl py-1 px-1 animate-fade-in select-none"
    >
      {/* Track Preview Header */}
      <div className="flex items-center gap-2.5 px-2.5 py-2 border-b border-neutral-800 mb-1">
        <TrackArt track={currentSong} size={32}/>
        <div className="overflow-hidden flex-1">
          <p className="text-xs font-semibold text-white truncate leading-tight">{currentSong.name || currentSong.title}</p>
          <p className="text-[10px] text-neutral-400 truncate mt-0.5">{currentSong.artist}</p>
        </div>
      </div>

      <div className="space-y-0.5 text-xs">
        {catalogOnly ? <button type="button" className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-neutral-200 hover:bg-neutral-800"
          onClick={() => { onClose?.(); onPlay?.(currentSong); }}>
          <Search size={14} /> Find playable recording</button> : <>
        {/* 1. Play Now */}
        <button
          onClick={() => {
            if (onPlay) onPlay(currentSong);
            if (onClose) onClose();
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-neutral-200 hover:bg-neutral-800 hover:text-white transition-colors group text-left cursor-pointer"
        >
          <Play className="h-3.5 w-3.5 text-theme-accent fill-theme-accent shrink-0" />
          <span className="font-semibold text-white">Play Now</span>
        </button>

        {/* 2. Add to Queue */}
        <button
          onClick={() => {
            if (onAddToQueue) onAddToQueue(currentSong);
            if (onClose) onClose();
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-neutral-300 hover:bg-neutral-800 hover:text-white transition-colors text-left cursor-pointer"
        >
          <ListPlus className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
          <span className="font-medium">Add to Queue</span>
        </button>

        </>}
        {platform.isElectron && <button onClick={() => { onClose?.(); void downloadTrack(currentSong); }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-neutral-200 hover:bg-neutral-800">
          <Download size={14} /> Download to PC
        </button>}
        {platform.isAndroid && !catalogOnly && <button onClick={() => { onClose?.(); void downloadTrack(currentSong); }}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-neutral-200 hover:bg-neutral-800">
          <Download size={14} /> Download to Phone
        </button>}
        {platform.isElectron && <button className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-neutral-200 hover:bg-neutral-800" onClick={async () => {
          onClose?.();
          const status = detail => window.dispatchEvent(new CustomEvent('musify:download-status', { detail }));
          status('Downloading…');
          try { await platformBridge.downloadOffline(currentSong); status('Saved for offline listening.'); window.dispatchEvent(new Event('musify:offline-changed')); }
          catch (error) { status(error.message); }
        }}><Download size={14} />Save offline</button>}
        {/* 3. Add to Playlist */}
        <button
          onClick={() => {
            if (onAddToPlaylist) onAddToPlaylist(currentSong);
            if (onClose) onClose();
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-neutral-300 hover:bg-neutral-800 hover:text-white transition-colors text-left cursor-pointer"
        >
          <FolderPlus className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="font-medium">Add to Playlist...</span>
        </button>

        {/* 4. Save/Remove Liked Songs */}
        {onToggleLike && (
          <button
            onClick={() => {
              onToggleLike(currentSong);
              if (onClose) onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-neutral-300 hover:bg-neutral-800 hover:text-white transition-colors border-t border-neutral-800 mt-1 pt-1.5 text-left cursor-pointer"
          >
            <Heart className={`h-3.5 w-3.5 shrink-0 ${isLiked ? 'fill-rose-500 text-rose-500' : 'text-neutral-400'}`} />
            <span>{isLiked ? 'Remove from Liked' : 'Save to Liked Songs'}</span>
          </button>
        )}
      </div>
    </div>
  );
});

export default SongContextMenu;
