import { memo } from 'react';
import { Home, Music2, Mic, Search, Library, Settings, Sliders, Heart, Lock, Users, Crown, ShieldAlert, ListMusic } from 'lucide-react';
import { useSpotify } from '../context/SpotifyContext';
import { useVoice } from '../context/VoiceContext';
import { useAuthStore } from '../store/useAuthStore';
const destinations = [
  ['home','Home',Home,'Listen'], ['search','Search & Browse',Search], ['nowPlaying','Now Playing',Music2],
  ['library','Library',Library,'Your collection'], ['likes','Likes',Heart], ['social','Friends & Groups',Users],
  ['remixer','Audio Remixer',Sliders,'Tools'], ['voiceAgent','Voice Agent',Mic],
  ['settings','Settings',Settings,'Account'], ['premium','Premium',Crown], ['admin','Admin Panel',ShieldAlert],
];
export default memo(function Sidebar({ activeTab, setActiveTab, onFeatureLock }) {
  const { playlists } = useSpotify();
  const { isListening, toggleListening } = useVoice();
  const user = useAuthStore(state => state.user), loggedIn = useAuthStore(state => state.isLoggedIn), canAccess = useAuthStore(state => state.canAccessTab);
  const navigate = id => {
    if (!loggedIn && ['library','likes','voiceAgent'].includes(id)) { onFeatureLock?.(id === 'voiceAgent' ? 'Voice Agent' : 'Library'); return; }
    if (id === 'likes') window.dispatchEvent(new CustomEvent('musify:navigate', {detail:{tab:'library',playlistId:'liked-songs'}}));
    else setActiveTab(id);
  };
  return <aside className="app-sidebar">
    <nav aria-label="Main navigation">{destinations.filter(([id]) => canAccess(id) && (id !== 'admin' || (user?.isSuperAdmin === true))).map(([id,label,Icon,group]) => <div key={id}>
      {group && <p className="nav-section-label">{group}</p>}
      <button type="button" title={label} aria-current={activeTab === id ? 'page' : undefined} className="nav-item" onClick={() => navigate(id)}><Icon size={18} strokeWidth={1.6} /><span>{label}</span>{!loggedIn && ['library','likes','voiceAgent'].includes(id) && <Lock className="nav-lock" size={12}/>}</button>
    </div>)}</nav>
    {!!playlists.length && <section className="sidebar-playlists"><p className="nav-section-label">Playlists <span>{playlists.length}</span></p>{playlists.map(playlist => <button type="button" key={playlist.id} title={playlist.name || playlist.title} onClick={() => window.dispatchEvent(new CustomEvent('musify:navigate', {detail:{tab:'library',playlistId:playlist.id}}))}><ListMusic size={15}/><span>{playlist.name || playlist.title}</span></button>)}</section>}
    <div className="sidebar-footer"><button className="voice-shortcut" type="button" role="switch" aria-label="Voice listener" aria-checked={isListening} onClick={() => loggedIn ? toggleListening() : onFeatureLock?.('Voice Agent')}><Mic size={16}/><span>{isListening ? 'Listening for Musify' : 'Voice assistant'}</span><span className={`status-dot ${isListening ? 'status-on' : ''}`}/></button></div>
  </aside>;
});
