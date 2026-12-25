import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Heart, Library, MoreHorizontal, Play, RefreshCw, Search } from 'lucide-react';
import { useSpotify } from '../context/SpotifyContext';
import { platformBridge } from '../platform/platformBridge';
import TrackRow, { TrackArt } from './TrackRow';

export default memo(function HomeTab({ onNavigateToTab }) {
  const { recentlyPlayed, playlists, likedSongs, currentTrack, playTrack, openContextMenu } = useSpotify();
  const [recommendations, setRecommendations] = useState([]), [loading, setLoading] = useState(false);
  const generation = useRef(0), anchor = currentTrack || recentlyPlayed[0];
  const load = useCallback(async () => {
    const request = ++generation.current;
    if (!anchor) { setRecommendations([]); return; }
    setLoading(true);
    try { const result = await platformBridge.getYouTubeRecommendations?.(anchor); if (request === generation.current) setRecommendations(Array.isArray(result) ? result.slice(0, 8) : []); }
    catch { if (request === generation.current) setRecommendations([]); }
    finally { if (request === generation.current) setLoading(false); }
  }, [anchor]);
  useEffect(() => { const activeGeneration = generation; void load(); return () => { activeGeneration.current++; }; }, [load]);
  const recent = recentlyPlayed.slice(0, 8);
  return <div className="workspace-page home-page">
    <header className="page-heading"><div><p className="section-kicker">Library & discovery</p><h1>Home</h1></div><button type="button" className="quiet-button" onClick={() => onNavigateToTab('search')}>Find music<ArrowUpRight size={15} /></button></header>
    {recent.length ? <section><div className="section-heading"><h2>Back in rotation</h2><span>Recently played</span></div><div className="sleeve-grid">
      {recent.map(track => <article key={track.id || track.videoId} className="record-sleeve" onContextMenu={event => openContextMenu(event, track)}>
        <button type="button" className="record-art-button" aria-label={`Play ${track.name}`} onClick={() => playTrack(track)}><TrackArt track={track} /><span className="record-play"><Play size={20} fill="currentColor" /></span></button>
        <div className="record-caption"><button type="button" onClick={() => playTrack(track)}><strong>{track.name || track.title}</strong><span>{track.artist}</span></button><button type="button" className="icon-button" aria-label={`More options for ${track.name}`} onClick={event => openContextMenu(event, track)}><MoreHorizontal size={17} /></button></div>
      </article>)}
    </div></section> : <section className="empty-state home-empty"><Search size={28} /><h2>Your music starts here</h2><p>Search for a recording or bring a public Spotify playlist into your library.</p><div className="button-row"><button className="primary-button" onClick={() => onNavigateToTab('search')}>Search music</button><button className="quiet-button" onClick={() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'library', importSpotify: true } }))}>Import a playlist</button></div></section>}
    <div className="home-columns"><section><div className="section-heading"><h2>From your library</h2><button className="text-action" onClick={() => onNavigateToTab('library')}>View library<ArrowUpRight size={14} /></button></div>
      <div className="library-shortcuts"><button className="library-shortcut" onClick={() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'library', likes: true } }))}><span className="shortcut-icon"><Heart size={20} /></span><span><strong>Liked songs</strong><small>{likedSongs.length} saved tracks</small></span><ArrowUpRight size={16} /></button>
      {playlists.slice(0, 3).map(playlist => <button className="library-shortcut" key={playlist.id} onClick={() => { if (playlist.tracks?.length) playTrack(playlist.tracks[0]); else onNavigateToTab('library'); }}><TrackArt track={{ thumbnail: playlist.coverUrl || playlist.cover || playlist.album_art || playlist.tracks?.[0]?.thumbnail || playlist.tracks?.[0]?.album_art }} /><span><strong>{playlist.name || playlist.title || 'Playlist'}</strong><small>{playlist.tracks?.length || 0} tracks</small></span><Play size={15} /></button>)}</div>
      {!playlists.length && <p className="muted-note">Created and imported playlists will appear here.</p>}
    </section><section><div className="section-heading"><h2>Keep listening</h2>{anchor && <button className="icon-button" aria-label="Refresh recommendations" disabled={loading} onClick={load}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /></button>}</div>
      {recommendations.length ? <div className="compact-tracks">{recommendations.slice(0, 4).map((track, index) => <TrackRow key={track.id || track.videoId} track={track} index={index} />)}</div> : <div className="empty-inline"><Library size={20} /><p>{loading ? 'Finding related recordings…' : anchor ? 'No related recordings are available right now.' : 'Play a track to find related recordings.'}</p></div>}
    </section></div>
  </div>;
});
