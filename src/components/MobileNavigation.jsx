import { Home, Search, Library, Settings, Play, Pause, MoreHorizontal, Music2 } from 'lucide-react';
import { useSpotify } from '../context/SpotifyContext';
export default function MobileNavigation({ activeTab, navigate, expand }) {
  const { currentTrack, isPlaying, togglePlay, openContextMenu } = useSpotify();
  return <div className="mobile-dock">
    {currentTrack && <div className="mini-player"><button className="mini-track" onClick={expand} aria-label="Open Now Playing">{currentTrack.album_art ? <img src={currentTrack.album_art} alt="" /> : <Music2 />}<span><strong>{currentTrack.name}</strong><small>{currentTrack.artist}</small></span></button><button aria-label={isPlaying ? 'Pause' : 'Play'} onClick={togglePlay}>{isPlaying ? <Pause /> : <Play />}</button><button aria-label="Track actions" onClick={e => openContextMenu(e, currentTrack)}><MoreHorizontal /></button></div>}
    <nav aria-label="Main navigation">{[['home', 'Home', Home], ['search', 'Search', Search], ['library', 'Library', Library], ['settings', 'Settings', Settings]].map(([id, label, Icon]) => <button key={id} aria-current={activeTab === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={21} /><span>{label}</span></button>)}</nav>
  </div>;
}
