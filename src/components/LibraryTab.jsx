import { MoreHorizontal } from 'lucide-react';
import { platformBridge, platform } from '../platform/platformBridge';
import PhoneDownloadList from './PhoneDownloadList';
import { OfflineLibrary } from './NativeFeatures';
import React, { useState, useEffect, memo, useRef } from 'react';
import {
  Library,
  FolderHeart,
  Play,
  Disc3,
  Clock,
  Trash2,
  Plus,
  Sliders,
  Radio,
  Volume2,
  Check,
  X,
  Search,
  RotateCcw,
  Activity,
  Waves,
  Zap,
  Power,
  Music2,
  ListPlus,
  Heart,
  FolderPlus,
  Download,
  Link,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import YoutubeIcon from './YoutubeIcon';
import appLogo from '../assets/app-logo.png';
import SurfaceCard from './SurfaceCard';
import ErrorBoundary from './ErrorBoundary';
import { useSpotify } from '../context/SpotifyContext';
import { useAuthStore } from '../store/useAuthStore';

const LibraryTab = memo(function LibraryTab({ initialImport = false, onImportConsumed, initialPlaylistId = 'liked-songs' }) {
  const {
    playTrack,
    prefetchVisibleTracks,
    addToQueue,
    currentTrack,
    isPlaying,
    formatDuration,
    fxState,
    bassFilterRef,
    midFilterRef,
    trebleFilterRef,
    airFilterRef,
    wetGainRef,
    dryGainRef,
    preampGainRef,
    setFxReverbSpace,
    setFxEnabled,
    applyFxPreset,
    resetFx,
    fxPresets,
    likedSongs = [],
    isSongLiked,
    toggleLike,
    playlists = [],
    createPlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    deletePlaylist,
    openPlaylistModal,
    openContextMenu,
  } = useSpotify();

  // Active sub-section: 'playlists'
  const [section, setSection] = useState('online');
  const [activePlaylistId, setActivePlaylistId] = useState('liked-songs');
  useEffect(() => { setActivePlaylistId(initialPlaylistId); }, [initialPlaylistId]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [newPlaylistCover, setNewPlaylistCover] = useState('');
  const [statusFeedback, setStatusFeedback] = useState(null);
  const feedbackTimer = useRef();
  useEffect(() => () => clearTimeout(feedbackTimer.current), []);

  // Playlist Import States
  const [showImportModal, setShowImportModal] = useState(initialImport);
  const [importUrl, setImportUrl] = useState('');
  const [importError, setImportError] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  useEffect(() => { if (initialImport) onImportConsumed?.(false); }, [initialImport, onImportConsumed]);

  // Show transient user feedback
  const notify = (msg) => {
    clearTimeout(feedbackTimer.current);
    setStatusFeedback(msg);
    feedbackTimer.current = setTimeout(() => setStatusFeedback(null), 3000);
  };

  const handleImportPlaylist = async (e) => {
    e.preventDefault();
    if (!importUrl.trim()) return;

    setIsImporting(true);
    setImportError(''); setImportNotice('');
    try {
      const result = await platformBridge.syncExternalPlaylists('spotify', importUrl.trim());
      const imported = result.playlist;
      if (imported) setActivePlaylistId(imported.id);
      setImportNotice(result.warning || `${imported?.tracks?.length || 0} tracks imported${imported?.name ? ` from ${imported.name}` : ''}.`);
      setImportUrl(''); setShowImportModal(false);
    }
    catch (error) { if (error.name !== 'AbortError') setImportError(error.message); }
    finally { setIsImporting(false); }
  };

  const likedSongsPlaylist = {
    id: 'liked-songs',
    name: 'Liked Songs',
    description: 'Tracks saved to this account',
    cover: likedSongs[0]?.thumbnail || likedSongs[0]?.album_art || appLogo,
    tracks: likedSongs,
  };

  const activePlaylist = activePlaylistId === 'liked-songs'
    ? likedSongsPlaylist
    : (playlists.find((p) => p.id === activePlaylistId) || likedSongsPlaylist);
  useEffect(() => { if (section === 'online') return prefetchVisibleTracks(activePlaylist?.tracks || []); }, [section, activePlaylistId, playlists, likedSongs, prefetchVisibleTracks]);


  // Create New Playlist
  const handleCreatePlaylist = async (e) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;

    try {
      const res = await createPlaylist(newPlaylistName.trim(), null, { description: newPlaylistDesc, cover: newPlaylistCover });
      if (res) {
        setActivePlaylistId(res.id);
        notify(`Created playlist "${res.name}"`);
      }
    } catch (error) {
      notify(error.message || 'Failed to create playlist'); return;
    }

    setNewPlaylistName('');
    setNewPlaylistDesc('');
    setNewPlaylistCover('');
    setShowCreateModal(false);
  };

  // Delete Playlist
  const handleDeletePlaylist = async (playlistId, e) => {
    if (e) e.stopPropagation();
    if (playlistId === 'liked-songs') return;
    if (!confirm('Are you sure you want to delete this playlist?')) return;

    try {
      await deletePlaylist(playlistId);
      if (activePlaylistId === playlistId) {
        setActivePlaylistId('liked-songs');
      }
      notify('Playlist deleted');
    } catch (_err) {
      notify('Error deleting playlist');
    }
  };

  // Add currently playing track to active playlist
  const handleAddCurrentTrack = async () => {
    if (!currentTrack) return;
    if (activePlaylistId === 'liked-songs') {
      toggleLike(currentTrack);
      notify(`Added "${currentTrack.name}" to Liked Songs`);
      return;
    }
    await addTrackToPlaylist(activePlaylist.id, currentTrack);
    notify(`Added "${currentTrack.name}" to ${activePlaylist.name}`);
  };

  // Remove track from playlist
  const handleRemoveTrack = async (track, e) => {
    if (e) e.stopPropagation();
    if (!activePlaylist) return;

    if (activePlaylistId === 'liked-songs') {
      toggleLike(track);
      notify('Removed from Liked Songs');
      return;
    }

    const trackId = track.id || track.videoId;
    await removeTrackFromPlaylist(activePlaylist.id, trackId);
    notify('Track removed from playlist');
  };

  const handlePlayAll = () => {
    const tracks = (activePlaylist.tracks || []).filter(track => !platform.isAndroid || track.source !== 'apple');
    if (!tracks.length) return;
    playTrack(tracks[0]);
    for (const track of tracks.slice(1)) addToQueue(track);
    notify(`Playing ${tracks.length} tracks from ${activePlaylist.name}`);
  };

  // Filter tracks by search query
  const filteredTracks = (activePlaylist?.tracks || []).filter((t) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (t.name || '').toLowerCase().includes(q) ||
      (t.artist || '').toLowerCase().includes(q) ||
      (t.album && t.album.toLowerCase().includes(q))
    );
  });

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto p-8 space-y-6">
      <div className="library-tabs" role="tablist" aria-label="Library location"><button role="tab" aria-selected={section === 'online'} onClick={() => setSection('online')}>Library</button><button role="tab" aria-selected={section === 'offline'} onClick={() => setSection('offline')}>{platform.isAndroid ? 'Downloads' : 'Offline'}</button></div>
      {section === 'offline' ? <>{platform.isAndroid && <PhoneDownloadList />}<OfflineLibrary /></> : <>
      {/* Top Banner Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-4">
        <div>
          <h2 className="text-2xl font-semibold text-white flex items-center gap-2">
            Library & Playlists
            <FolderHeart className="h-5 w-5 text-theme-accent" />
          </h2>
          <p className="text-xs sm:text-sm text-neutral-400 mt-0.5 font-normal">
            Playlists, saved tracks, and public Spotify imports
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => { setImportError(''); setShowImportModal(!showImportModal); }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-200 hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Import Spotify Playlist
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-neutral-950 transition hover:brightness-110 active:brightness-95"
            style={{ backgroundColor: 'var(--theme-accent)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            New Playlist
          </button>
        </div>
      </div>

      {/* Transient Notification Feedback Banner */}
      {statusFeedback && (
        <div className="rounded-lg bg-neutral-800 border border-emerald-500/40 px-4 py-2.5 text-xs text-emerald-300 flex items-center justify-between animate-fade-in">
          <span className="flex items-center gap-2">
            <Check className="h-4 w-4 text-emerald-400" />
            {statusFeedback}
          </span>
          <button onClick={() => setStatusFeedback(null)} className="text-neutral-400 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* PLAYLISTS / LIKED SONGS */}
      <div className="space-y-6">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowCreateModal(true)}
                className="flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-neutral-950 transition hover:brightness-110 active:brightness-95"
                style={{
                  backgroundColor: 'var(--theme-accent)',
                }}
              >
                <Plus className="h-4 w-4" />
                Create Playlist
              </button>

              {currentTrack && (
                <button
                  onClick={handleAddCurrentTrack}
                  className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 hover:text-white transition-colors"
                >
                  <Plus className="h-3.5 w-3.5 text-theme-accent" />
                  Add Now Playing to Active
                </button>
              )}
            </div>

            {/* Quick Track Filter */}
            <div className="relative w-64">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
              <input
                type="text"
                placeholder="Search tracks in playlist..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-9 pr-3 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
              />
            </div>
          </div>

          {/* Create Playlist Modal / Form Overlay */}
          {showCreateModal && (
            <div className="rounded-xl p-5 bg-theme-panel border border-neutral-800 space-y-4 animate-fade-in">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Plus className="h-4 w-4 text-theme-accent" />
                  Create playlist
                </h3>
                <button onClick={() => setShowCreateModal(false)} className="text-neutral-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreatePlaylist} className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Playlist name"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  className="rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-neutral-500"
                  required
                />
                <input
                  type="text"
                  placeholder="Description (optional)"
                  value={newPlaylistDesc}
                  onChange={(e) => setNewPlaylistDesc(e.target.value)}
                  className="rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-neutral-500"
                />
                <input
                  type="url"
                  placeholder="Cover Image URL (optional)"
                  value={newPlaylistCover}
                  onChange={(e) => setNewPlaylistCover(e.target.value)}
                  className="rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-neutral-500"
                />
                <div className="md:col-span-3 flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-1.5 rounded-lg text-xs text-neutral-400 hover:text-white hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-1.5 rounded-lg text-xs font-semibold text-neutral-950 transition hover:brightness-110 active:brightness-95"
                    style={{ backgroundColor: 'var(--theme-accent)' }}
                  >
                    Save Playlist
                  </button>
                </div>
              </form>
            </div>
          )}

          {importNotice && <p role="status" className="rounded-lg border border-neutral-800 bg-theme-panel p-3 text-sm text-neutral-300">{importNotice}</p>}
          {/* Public Spotify URL import */}
          {showImportModal && (
            <div className="rounded-xl p-5 bg-theme-panel border border-neutral-800 space-y-4 animate-fade-in">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Download className="h-4 w-4 text-theme-accent" />
                  Import Spotify Playlist
                </h3>
                <button aria-label="Close Spotify import" disabled={isImporting} onClick={() => setShowImportModal(false)} className="min-h-11 min-w-11 text-neutral-400 hover:text-white disabled:opacity-50">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleImportPlaylist} aria-busy={isImporting} className="space-y-3">
                <label htmlFor="spotify-import-url" className="block text-xs font-medium text-neutral-300">Public Spotify URL</label>
                <div className="relative flex items-center">
                  <Link className="absolute left-3.5 h-3.5 w-3.5 text-neutral-400" />
                  <input
                    type="url"
                    id="spotify-import-url"
                    required
                    disabled={isImporting}
                    aria-invalid={!!importError}
                    aria-describedby={importError ? 'spotify-import-hint spotify-import-error' : 'spotify-import-hint'}
                    placeholder="Paste a Spotify playlist, album or track link..."
                    value={importUrl}
                    onChange={(e) => { setImportUrl(e.target.value); setImportError(''); }}
                    className="min-h-11 w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-9 pr-3.5 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500 tabular-nums"
                  />
                </div>
                <p id="spotify-import-hint" className="text-xs text-neutral-400">Public playlists, albums and tracks. No Spotify login or Premium required. Spotify may limit large public track lists.</p>
                {importError && <p id="spotify-import-error" role="alert" className="text-sm text-rose-300">{importError}</p>}
                <div className="flex flex-wrap justify-end gap-3 pt-1">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => setShowImportModal(false)}
                      className="min-h-11 px-4 py-1.5 rounded-lg text-xs text-neutral-400 hover:text-white hover:bg-neutral-800 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isImporting || !importUrl.trim()}
                      className="min-h-11 flex items-center gap-1.5 px-5 py-1.5 rounded-lg text-xs font-semibold text-neutral-950 transition hover:brightness-110 active:brightness-95 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--theme-accent)' }}
                    >
                      {isImporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      <span>{isImporting ? 'Importing...' : 'Start Import'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* Playlists Grid (3D Magnetic Glare Cards) */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-neutral-200 flex items-center gap-2">
              <FolderHeart className="h-4 w-4 text-theme-accent" />
              Your Playlists
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Special Pinned Liked Songs Card */}
              <SurfaceCard
                key="pl-liked-songs"
                onClick={() => {
                  if (!platform.isAndroid && !useAuthStore.getState().isLoggedIn) {
                    window.dispatchEvent(new CustomEvent('musify:feature-lock', { detail: { feature: 'Liked Songs' } }));
                    return;
                  }
                  setActivePlaylistId('liked-songs');
                }}
                className={`p-4 cursor-pointer group transition border ${
                  activePlaylistId === 'liked-songs'
                    ? 'border-neutral-700 bg-neutral-800'
                    : 'border-neutral-800 hover:border-neutral-700 bg-theme-panel'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="relative h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-neutral-800 flex items-center justify-center">
                    <Heart className="h-7 w-7 text-white fill-white" />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-5 w-5 text-white fill-white" />
                    </div>
                  </div>

                  <div className="flex-1 overflow-hidden">
                    <h4
                      className={`text-sm font-semibold truncate transition-colors ${
                        activePlaylistId === 'liked-songs' ? 'text-white' : 'text-neutral-200'
                      }`}
                    >
                      Liked Songs
                    </h4>
                    <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                      Your favorited soundscapes & tracks
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[10px] tabular-nums text-rose-300 bg-rose-500/20 px-2 py-0.5 rounded font-semibold">
                        {likedSongs.length} tracks
                      </span>
                    </div>
                  </div>
                </div>
              </SurfaceCard>

              {playlists.map((playlist) => {
                const isActive = playlist.id === activePlaylistId;
                return (
                  <SurfaceCard
                    key={playlist.id}
                    onClick={() => setActivePlaylistId(playlist.id)}
                    className={`p-4 cursor-pointer group transition border ${
                      isActive
                        ? 'border-neutral-700 bg-neutral-800'
                        : 'border-neutral-800 hover:border-neutral-700 bg-theme-panel'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative h-14 w-14 shrink-0 rounded-lg overflow-hidden">
                        <img
                          src={playlist.cover || appLogo}
                          alt={playlist.name}
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="h-5 w-5 text-white fill-white" />
                        </div>
                      </div>

                      <div className="flex-1 overflow-hidden">
                        <h4
                          className={`text-sm font-semibold truncate transition-colors ${
                            isActive ? 'text-theme-accent' : 'text-white'
                          }`}
                        >
                          {playlist.name}
                        </h4>
                        <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                          {playlist.description}
                        </p>
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-[10px] tabular-nums text-neutral-400 bg-neutral-800 px-2 py-0.5 rounded border border-neutral-700/60">
                            {playlist.tracks?.length || 0} tracks
                          </span>
                          {playlists.length > 1 && (
                            <button
                              onClick={(e) => handleDeletePlaylist(playlist.id, e)}
                              className="text-neutral-500 hover:text-rose-400 p-1 rounded transition-colors"
                              title="Delete Playlist"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </SurfaceCard>
                );
              })}
            </div>
          </div>

          {/* Active Playlist Tracks Section */}
          {activePlaylist && (
            <div className="space-y-4 pt-2">
              {/* Active Playlist Banner Card */}
              <SurfaceCard className="p-6 border border-neutral-800 bg-theme-panel">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <img
                      src={activePlaylist.cover || appLogo}
                      alt={activePlaylist.name}
                      className="h-16 w-16 rounded-xl object-cover border border-neutral-700"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-medium text-theme-accent">
                          Active Playlist
                        </span>
                        <span className="text-[10px] tabular-nums text-neutral-500">•</span>
                        <span className="text-[10px] tabular-nums text-neutral-400">
                          {activePlaylist.tracks?.length || 0} Songs
                        </span>
                      </div>
                      <h3 className="text-xl font-semibold text-white mt-0.5">
                        {activePlaylist.name}
                      </h3>
                      <p className="text-xs text-neutral-400 mt-1 max-w-lg font-normal">
                        {activePlaylist.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {activePlaylist.tracks?.length > 0 && (
                      <button
                        onClick={handlePlayAll}
                        className="flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold text-neutral-950 transition hover:brightness-110 active:brightness-95"
                        style={{
                          backgroundColor: 'var(--theme-accent)',
                        }}
                      >
                        <Play className="h-4 w-4 fill-neutral-950" />
                        Play All
                      </button>
                    )}
                    {activePlaylistId !== 'liked-songs' && playlists.length > 1 && (
                      <button
                        onClick={(e) => handleDeletePlaylist(activePlaylist.id, e)}
                        className="p-2 rounded-lg bg-neutral-800 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-300 border border-neutral-700 hover:border-rose-500/30 transition-colors"
                        title="Delete this playlist"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </SurfaceCard>

              {/* Tracks List */}
              <div className="song-list">
                {filteredTracks.length === 0 ? (
                  <div className="rounded-xl p-8 text-center bg-theme-panel border border-neutral-800 space-y-2">
                    <Music2 className="h-8 w-8 text-neutral-600 mx-auto" />
                    <p className="text-sm font-semibold text-neutral-300">
                      {activePlaylistId === 'liked-songs'
                        ? 'No liked songs yet'
                        : 'No tracks in this playlist yet'}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {activePlaylistId === 'liked-songs'
                        ? 'Click the heart icon on any track or right-click to save songs to your library.'
                        : 'Play any song from Search or YouTube and click "Add Now Playing" above to store it here.'}
                    </p>
                  </div>
                ) : (
                  filteredTracks.map((track, idx) => {
                    const trackKey = track.id || track.videoId || idx;
                    const isCurrentPlaying = (currentTrack?.id === track.id || currentTrack?.videoId === track.videoId) && isPlaying;
                    const isYt = track.source === 'youtube';
                    const isSpot = track.source === 'spotify';
                    const isLiked = isSongLiked(track.id || track.videoId);

                    return (
                      <SurfaceCard
                        key={`${trackKey}-${idx}`}
                        onClick={() => playTrack(track)}
                        onLongPress={event => openContextMenu(event, track)}
                        className={`p-3.5 cursor-pointer transition-colors border ${
                          isCurrentPlaying
                            ? 'border-neutral-700 bg-neutral-800'
                            : 'border-neutral-800 hover:border-neutral-700 hover:bg-neutral-800/60 bg-theme-panel'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3.5 flex-1 overflow-hidden pr-4">
                            <span className="w-5 text-center text-xs tabular-nums text-neutral-500 shrink-0">
                              {idx + 1}
                            </span>
                            <img
                              src={track.thumbnail || track.album_art || appLogo}
                              alt={track.name || track.title}
                              className="h-11 w-11 rounded-lg object-cover shrink-0"
                            />
                            <div className="overflow-hidden">
                              <h4
                                className={`text-sm font-semibold truncate ${
                                  isCurrentPlaying ? 'text-theme-accent font-semibold' : 'text-white'
                                }`}
                              >
                                {track.name || track.title}
                              </h4>
                              <p className="text-xs text-neutral-400 truncate mt-0.5">{track.artist}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 text-xs text-neutral-400 tabular-nums shrink-0">
                            <button className="lg:hidden p-2 shrink-0" aria-label={`Actions for ${track.name}`} onClick={e => { e.stopPropagation(); openContextMenu(e, track); }}><MoreHorizontal size={18}/></button>
                            {/* Platform Tag */}
                            {isYt ? (
                              <span className="flex items-center gap-1 rounded bg-red-500/10 px-2 py-0.5 text-[9px] font-semibold text-red-400 border border-red-500/20">
                                <YoutubeIcon className="h-2.5 w-2.5" />
                                YouTube
                              </span>
                            ) : isSpot ? (
                              <span className="flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold text-emerald-400 border border-emerald-500/20">
                                <Radio className="h-2.5 w-2.5" />
                                Spotify
                              </span>
                            ) : (
                              <span className="rounded bg-neutral-800 px-2 py-0.5 text-[9px] font-semibold text-neutral-300 border border-neutral-700">
                                Local Hi-Fi
                              </span>
                            )}

                            <span className="hidden sm:flex items-center gap-1 text-[11px]">
                              <Clock className="h-3 w-3" />
                              {track.duration_str}
                            </span>

                            {/* Add to Playlist */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openPlaylistModal(track);
                              }}
                              className="p-1.5 rounded transition-colors text-neutral-400 hover:text-amber-300 hover:bg-neutral-800"
                              title="Add to Playlist"
                            >
                              <FolderPlus className="h-4 w-4" />
                            </button>

                            {/* Like Toggle */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLike(track);
                                notify(isLiked ? 'Removed from Liked Songs' : 'Saved to Liked Songs');
                              }}
                              className={`p-1.5 rounded transition-colors ${
                                isLiked
                                  ? 'text-rose-500 bg-rose-500/10'
                                  : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
                              }`}
                              title={isLiked ? 'Unlike Track' : 'Save to Liked Songs'}
                            >
                              <Heart className={`h-4 w-4 ${isLiked ? 'fill-rose-500' : ''}`} />
                            </button>

                            {/* Add to Queue */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                addToQueue(track);
                                notify(`Added "${track.name}" to queue`);
                              }}
                              className="text-neutral-400 hover:text-white p-1.5 rounded hover:bg-neutral-800 transition-colors"
                              title="Add to queue"
                            >
                              <ListPlus className="h-4 w-4" />
                            </button>

                            {/* Remove from active playlist */}
                            <button
                              onClick={(e) => handleRemoveTrack(track, e)}
                              className="text-neutral-500 hover:text-rose-400 p-1.5 rounded transition-colors"
                              title={activePlaylistId === 'liked-songs' ? 'Remove from Liked' : 'Remove from playlist'}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>

                            <div
                              className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors ${
                                isCurrentPlaying
                                  ? 'bg-theme-accent text-neutral-950'
                                  : 'bg-neutral-800 text-neutral-300'
                              }`}
                            >
                              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                            </div>
                          </div>
                        </div>
                      </SurfaceCard>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </>}
    </div>
  );
});

export default LibraryTab;
