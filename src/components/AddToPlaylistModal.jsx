import React, { useState, useEffect, memo } from 'react';
import {
  X,
  Plus,
  FolderPlus,
  Check,
  Music2,
  Download,
} from 'lucide-react';
import YoutubeIcon from './YoutubeIcon';

const AddToPlaylistModal = memo(function AddToPlaylistModal({
  track,
  playlists = [],
  onClose,
  onAddToPlaylist,
  onCreatePlaylistAndAdd,
}) {
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [addedPlaylists, setAddedPlaylists] = useState({});
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!track) return null;

  const handleSelectPlaylist = async (playlistId) => {
    if (onAddToPlaylist && track) {
      await onAddToPlaylist(playlistId, track);
      setAddedPlaylists((prev) => ({ ...prev, [playlistId]: true }));
      setTimeout(() => {
        setAddedPlaylists((prev) => ({ ...prev, [playlistId]: false }));
      }, 2000);
    }
  };

  const handleCreateNew = async (e) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    setIsCreating(true);
    try {
      if (onCreatePlaylistAndAdd) {
        await onCreatePlaylistAndAdd(newPlaylistName.trim(), track);
        setNewPlaylistName('');
      }
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/75 animate-fade-in select-none">
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md rounded-xl border border-neutral-800 bg-theme-panel p-6"
      >
        <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold"><FolderPlus size={16} /> Add to Playlist</h2>
            <button type="button" className="quiet-button" onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'library', importSpotify: true } }));
            }}><Download size={14} /> Import Spotify playlist</button>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 pt-2">
          {/* Selected Track Card */}
          {track && (
            <div className="flex items-center gap-3.5 rounded-lg border border-neutral-800 bg-neutral-900 p-3">
              <img
                src={track.album_art || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=300'}
                alt={track.name}
                className="h-12 w-12 rounded-lg object-cover border border-neutral-800"
              />
              <div className="overflow-hidden flex-1">
                <h4 className="text-xs font-semibold text-white truncate">{track.name}</h4>
                <p className="text-[11px] text-neutral-400 truncate mt-0.5">{track.artist}</p>
                <div className="flex items-center gap-2 mt-1">
                  {track.source === 'youtube' ? (
                    <span className="flex items-center gap-1 text-[10px] tabular-nums text-red-400">
                      <YoutubeIcon className="h-3 w-3" /> YouTube
                    </span>
                  ) : track.source === 'audius' || track.source === 'offline' ? (
                    <span className="flex items-center gap-1 text-[10px] tabular-nums text-neutral-400">
                      <Music2 className="h-3 w-3" /> {track.source === 'audius' ? 'Audius' : 'Offline'}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {/* Existing Playlists List */}
          <div>
            <span className="text-[11px] font-medium text-neutral-400 block mb-2">
              Choose Destination Playlist
            </span>

            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
              {playlists && playlists.length > 0 ? (
                playlists.map((pl) => {
                  const isAdded = addedPlaylists[pl.id];
                  const trackCount = Array.isArray(pl.tracks) ? pl.tracks.length : 0;
                  return (
                    <button
                      key={pl.id}
                      onClick={() => handleSelectPlaylist(pl.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-900/60 hover:bg-neutral-800 hover:border-neutral-700 p-2.5 transition text-left group"
                    >
                      <div className="flex items-center gap-2.5 overflow-hidden">
                        <img
                          src={pl.cover || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=300'}
                          alt={pl.name}
                          className="h-8 w-8 rounded-md object-cover border border-neutral-800 shrink-0"
                        />
                        <div className="overflow-hidden">
                          <p className="text-xs font-semibold text-white truncate group-hover:text-theme-accent transition-colors">
                            {pl.name}
                          </p>
                          <p className="text-[10px] text-neutral-400 tabular-nums">
                            {trackCount} {trackCount === 1 ? 'song' : 'songs'}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {isAdded ? (
                          <span className="flex items-center gap-1 rounded-md bg-emerald-950/60 px-2 py-1 text-[10px] font-semibold text-emerald-400 border border-emerald-800/60">
                            <Check className="h-3 w-3" /> Added
                          </span>
                        ) : (
                          <span className="rounded-md bg-neutral-800 group-hover:bg-theme-accent group-hover:text-neutral-950 px-2 py-1 text-[10px] font-semibold text-neutral-300 border border-neutral-700 transition-colors">
                            + Add
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="p-4 rounded-lg border border-neutral-800 bg-neutral-900 text-center text-xs text-neutral-400">
                  No playlists found. Create your first playlist below!
                </div>
              )}
            </div>
          </div>

          {/* Inline Create New Playlist Field */}
          <form onSubmit={handleCreateNew} className="pt-3 border-t border-neutral-800">
            <label className="text-[11px] font-medium text-neutral-400 block mb-1.5">
              Or Create New Playlist
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="New playlist title..."
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                className="flex-1 rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-xs text-white placeholder-neutral-500 focus:border-neutral-500 focus:outline-none font-medium"
              />
              <button
                type="submit"
                disabled={isCreating || !newPlaylistName.trim()}
                className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-neutral-950 transition-colors hover:brightness-110 active:brightness-95 disabled:opacity-50"
                style={{ backgroundColor: 'var(--theme-accent)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
});

export default AddToPlaylistModal;
