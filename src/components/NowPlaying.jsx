import { accountStorage } from '../utils/accountStorage';
import React, { useState, useEffect, useCallback, memo } from 'react';
import { MoreHorizontal, Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Volume2, VolumeX, Heart, FolderPlus, AlignLeft, Languages } from 'lucide-react';
import YoutubeIcon from './YoutubeIcon';
import SurfaceCard from './SurfaceCard';
import Visualizer from './Visualizer';
import LiveLyrics from './LiveLyrics';
import { fetchLyricsFromLRCLIB } from '../utils/lyricsService';
import { translateLyrics } from '../utils/AILyricsService';
import { useSpotify } from '../context/SpotifyContext';
import { usePlayerStore } from '../store/usePlayerStore';
import NowPlayingMedia from './NowPlayingMedia';
import { TrackArt } from './TrackRow';

const NowPlaying = memo(function NowPlaying() {
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    handleNext,
    handlePrevious,
    seekTo,
    volume,
    changeVolume,
    isMuted,
    toggleMute,
    isShuffle,
    setIsShuffle,
    isRepeat,
    setIsRepeat,
    formatDuration,
    playbackMode,
    isSongLiked,
    toggleLike,
    openPlaylistModal,
    openContextMenu,
    audioElementRef,
  } = useSpotify();
  const progressMs = usePlayerStore((state) => state.progressMs);

  const [showLyrics, setShowLyrics] = useState(false);
  const [syncedLyrics, setSyncedLyrics] = useState(null);
  const [lyricsInfo, setLyricsInfo] = useState({});
  const [manualLyrics, setManualLyrics] = useState(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [showTranslation, setShowTranslation] = useState(() => {
    return accountStorage.getItem('musify_show_lyrics_translation') !== 'false';
  });

  const toggleTranslation = useCallback(() => {
    setShowTranslation((prev) => {
      const next = !prev;
      accountStorage.setItem('musify_show_lyrics_translation', next.toString());
      return next;
    });
  }, []);

  const trackName = currentTrack?.name || currentTrack?.title;
  const trackArtist = currentTrack?.artist || currentTrack?.artists?.map?.(artist => artist.name).join(', ') || '';
  const trackDuration = currentTrack?.duration_ms;
  const trackId = currentTrack?.id || currentTrack?.videoId;

  useEffect(() => { setManualLyrics(null); }, [trackId]);

  // Original lyrics load independently of optional account-scoped translations.
  useEffect(() => {
    if (!showLyrics || !trackName) return;

    let isMounted = true; const controller = new AbortController();
    setLyricsInfo({}); setIsLoadingLyrics(true);
    setSyncedLyrics(null);
    setIsTranslating(false);

    fetchLyricsFromLRCLIB(
      manualLyrics || trackName,
      manualLyrics ? '' : trackArtist,
      trackDuration,
      { signal: controller.signal, videoId: currentTrack?.videoId }
    )
      .then((data) => {
        if (!isMounted) return;
        setLyricsInfo(data || {});
        if (data && Array.isArray(data.lyrics)) {
          // 1. Instantly display the synced original lyrics
          setSyncedLyrics(data.lyrics);

          // 2. Silently trigger contextual AI Hindi translation in the background
          if (!showTranslation || !data.lyrics.length) return;
          setIsTranslating(true);
          translateLyrics(data.lyrics, { id: trackId, name: manualLyrics || trackName, artist: manualLyrics ? '' : trackArtist })
            .then((dualLyrics) => {
              if (!isMounted) return;
              if (dualLyrics && Array.isArray(dualLyrics)) {
                setSyncedLyrics(dualLyrics);
              }
            })
            .catch((transErr) => {
              console.warn('Background lyrics translation notice:', transErr.message);
            })
            .finally(() => {
              if (isMounted) setIsTranslating(false);
            });
        } else {
          setSyncedLyrics(null);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.name === 'AbortError') return;
        setLyricsInfo({ unavailable: true });
        setSyncedLyrics(null);
      })
      .finally(() => {
        if (isMounted) setIsLoadingLyrics(false);
      });

    return () => {
      isMounted = false; controller.abort();
    };
  }, [showLyrics, trackId, trackName, trackArtist, trackDuration, manualLyrics, showTranslation]);

  const isLiked = isSongLiked(currentTrack?.id || currentTrack?.videoId);

  const durationMs = currentTrack?.duration_ms || 0;
  const progressRatio = Math.min(1, Math.max(0, progressMs / (durationMs || 1)));

  const handleSeekChange = (e) => {
    const nextPercent = parseFloat(e.target.value);
    seekTo(nextPercent * durationMs);
  };

  const isYt = currentTrack?.source === 'youtube' || playbackMode === 'youtube';

  return (
    <div className="flex h-full w-full flex-col justify-between overflow-y-auto p-8 space-y-6">
      {/* Top Banner: Ambient Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {currentTrack?.isAd ? (
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
              <Volume2 className="h-3.5 w-3.5 text-amber-300" />
              Musify Free Tier Sponsor Break · Upgrade to Pro for Ad-Free Music
            </span>
          ) : isYt ? (
            <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-semibold">
              <YoutubeIcon className="h-3 w-3" />
              YouTube
            </span>
          ) : (
            <>
              <span className="flex h-2 w-2 rounded-full bg-theme-accent" />
              <span className="text-xs font-medium text-neutral-400">
                {playbackMode === 'sdk' ? 'Spotify Web SDK Direct Stream' : 'Musify In-App High Fidelity'}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {showLyrics && (
            <button
              onClick={toggleTranslation}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors border ${
                showTranslation
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
              }`}
              title={showTranslation ? 'Hide Hindi Lyrics' : 'Show Dual-Language Hindi Lyrics (AI Translated)'}
            >
              <Languages className="h-3.5 w-3.5" />
              <span className="font-medium text-[11px]">A/à¤†</span>
              <span className="text-[10px] hidden sm:inline opacity-80">
                {isTranslating ? 'Translating...' : showTranslation ? 'Hindi ON' : 'Translate'}
              </span>
            </button>
          )}
          <button
            onClick={() => setShowLyrics(!showLyrics)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors border ${
              showLyrics
                ? 'bg-neutral-700 border-neutral-600 text-white'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
            }`}
          >
            <AlignLeft className="h-3.5 w-3.5" />
            {showLyrics ? 'Hide Lyrics' : 'Show Lyrics'}
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center flex-1 my-auto">
        {/* Left Column: 3D Magnetic Album Card */}
        <div className="lg:col-span-5 flex justify-center">
          <NowPlayingMedia track={currentTrack} audioElementRef={audioElementRef} togglePlay={togglePlay} seekTo={seekTo}>
          <SurfaceCard
            onLongPress={currentTrack ? event => openContextMenu(event, currentTrack) : undefined}
            className="now-playing-cover"
          >
            <TrackArt track={currentTrack} className="now-playing-art" />
          </SurfaceCard>
          <button className="quiet-button" aria-label="Now Playing track options" disabled={!currentTrack}
            onClick={event => openContextMenu(event, currentTrack)}><MoreHorizontal size={18}/> Track options</button>
          </NowPlayingMedia>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
          {showLyrics ? (
            <SurfaceCard className="p-5 h-[340px] flex flex-col justify-between overflow-hidden border border-neutral-800 bg-theme-panel">
              <div className="flex h-full min-h-0 flex-col">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-800 mb-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-theme-accent">
                  <AlignLeft className="h-4 w-4" />
                  {lyricsInfo.type === 'plain' ? 'Lyrics' : 'Synchronized Lyrics'}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTranslation();
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      showTranslation
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white hover:bg-neutral-700'
                    }`}
                    title={showTranslation ? 'Hide Hindi Translation' : 'Show Dual-Language Hindi Lyrics (AI Translated)'}
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span className="font-medium text-[11px]">A/à¤†</span>
                    <span className="text-[10px] hidden sm:inline opacity-85">
                      {isTranslating ? 'Translating...' : showTranslation ? 'Hindi ON' : 'Translate'}
                    </span>
                  </button>
                  <span className="text-[11px] tabular-nums text-neutral-400 truncate max-w-[160px]">
                    {currentTrack?.name ? `${currentTrack.name} · ${currentTrack.artist || 'Unknown'}` : ''}
                  </span>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <LiveLyrics
                  audioElementRef={audioElementRef}
                  lyrics={syncedLyrics || (Array.isArray(currentTrack?.lyrics) ? currentTrack.lyrics : [])}
                  currentTime={(progressMs || 0) / 1000}
                  instrumental={lyricsInfo.instrumental}
                  error={lyricsInfo.unavailable ? 'Lyrics are temporarily unavailable.' : ''}
                  onManualSearch={setManualLyrics}
                  isLoading={isLoadingLyrics}
                  isTranslating={isTranslating}
                  showTranslation={showTranslation}
                  onSeek={(sec) => seekTo(sec * 1000)}
                  songTitle={currentTrack?.name}
                  artistName={currentTrack?.artist}
                />
              </div>
              </div>
            </SurfaceCard>
          ) : (
            <SurfaceCard className="p-6 space-y-4 border border-neutral-800 bg-theme-panel">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-semibold text-white line-clamp-1">
                    {currentTrack?.name || 'No Track Selected'}
                  </h2>
                  <p className="text-base text-neutral-400 font-normal line-clamp-1 mt-0.5">
                    {currentTrack?.artist || 'Unknown Artist'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (currentTrack) openPlaylistModal(currentTrack);
                    }}
                    className="p-2.5 rounded-full transition-colors border bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-amber-300 hover:bg-neutral-700"
                    title="Add to Playlist"
                  >
                    <FolderPlus className="h-5 w-5" />
                  </button>

                  <button
                    onClick={() => toggleLike(currentTrack)}
                    className={`p-2.5 rounded-full transition-colors border ${
                      isLiked
                        ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                    }`}
                    title={isLiked ? 'Unlike Track' : 'Save to Liked Songs'}
                  >
                    <Heart className={`h-5 w-5 ${isLiked ? 'fill-rose-400' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Dynamic Theme-Responsive Frequency Visualizer */}
              <div className="pt-2">
                <Visualizer bars={36} height={64} className="w-full" />
              </div>
            </SurfaceCard>
          )}

          {/* Player Progress Bar */}
          <div className="space-y-1.5 px-1">
            <div className="relative flex items-center">
              <input
                type="range"
                min="0"
                max="1"
                step="0.001"
                value={progressRatio || 0}
                onChange={handleSeekChange}
                className="w-full h-1.5 bg-neutral-700 rounded-lg appearance-none cursor-pointer"
                style={{
                  accentColor: 'var(--theme-accent)',
                }}
              />
            </div>
            <div className="flex justify-between text-xs tabular-nums text-neutral-400">
              <span>{formatDuration(progressMs)}</span>
              <span>{formatDuration(durationMs)}</span>
            </div>
          </div>

          {/* Playback Controls Toolbar */}
          <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsShuffle(!isShuffle)}
                className={`p-2 rounded-lg transition-colors ${
                  isShuffle ? 'text-theme-accent bg-neutral-800' : 'text-neutral-400 hover:text-white'
                }`}
                title="Shuffle"
              >
                <Shuffle className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <button
                onClick={handlePrevious}
                className="p-2.5 rounded-full text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors"
                title="Previous Track"
              >
                <SkipBack className="h-5 w-5" />
              </button>

              <button
                onClick={togglePlay}
                className="flex h-14 w-14 items-center justify-center rounded-full text-[var(--theme-accent-text)] transition hover:brightness-110 active:brightness-95"
                style={{
                  backgroundColor: 'var(--theme-accent)',
                }}
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="h-6 w-6 text-neutral-950 fill-neutral-950" />
                ) : (
                  <Play className="h-6 w-6 text-neutral-950 fill-neutral-950 ml-0.5" />
                )}
              </button>

              <button
                onClick={handleNext}
                className="p-2.5 rounded-full text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors"
                title="Next Track"
              >
                <SkipForward className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setIsRepeat(!isRepeat)}
                className={`p-2 rounded-lg transition-colors ${
                  isRepeat ? 'text-theme-accent bg-neutral-800' : 'text-neutral-400 hover:text-white'
                }`}
                title="Repeat"
              >
                <Repeat className="h-4.5 w-4.5" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={toggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="p-1.5 text-neutral-400 hover:text-white transition-colors"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  aria-label="Volume"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => changeVolume(parseFloat(e.target.value))}
                  className="w-20 h-1 bg-neutral-700 rounded-lg appearance-none cursor-pointer"
                  style={{ accentColor: 'var(--theme-accent)' }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default NowPlaying;
