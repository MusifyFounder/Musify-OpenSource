import { App } from '@capacitor/app';
import MobileNavigation from './components/MobileNavigation';
import { usePhone, useIslandViewport } from './hooks/useViewport';
import { ChevronDown } from 'lucide-react';
import { platformBridge, platform } from './platform/platformBridge';
import DownloadStatus from './components/DownloadStatus';
import { accountStorage } from './utils/accountStorage';
import React, { lazy, Suspense, useState, useEffect } from 'react';
import { Bot, X } from 'lucide-react';
import { ThemeProvider } from './context/ThemeContext';
import { extractDominantColor } from './utils/colorExtractor';
import { SpotifyProvider, useSpotify } from './context/SpotifyContext';
import { VoiceProvider, useVoice } from './context/VoiceContext';
import { SocialProvider } from './context/SocialContext';
import { WebRTCProvider } from './context/WebRTCContext';

import TitleBar from './components/TitleBar';
import Sidebar from './components/Sidebar';
import HomeTab from './components/HomeTab';
import BottomPlayer from './components/BottomPlayer';
import ActiveCallPanel from './components/ActiveCallPanel';
import ErrorBoundary from './components/ErrorBoundary';
import DynamicNotch from './components/DynamicNotch';
import SongContextMenu from './components/SongContextMenu';
import LoginModal from './components/LoginModal';
import FeatureLockModal from './components/FeatureLockModal';
import { useAuthStore } from './store/useAuthStore';

const NowPlaying = lazy(() => import('./components/NowPlaying'));
const VoiceAgent = lazy(() => import('./components/VoiceAgent'));
const SearchTab = lazy(() => import('./components/SearchTab'));
const SocialView = lazy(() => import('./components/SocialView'));
const RemixerTab = lazy(() => import('./components/RemixerTab'));
const LibraryTab = lazy(() => import('./components/LibraryTab'));
const ProfileTab = lazy(() => import('./components/ProfileTab'));
const SettingsTab = lazy(() => import('./components/SettingsTab'));
const PremiumTab = lazy(() => import('./components/PremiumTab'));
const AdminPanelTab = lazy(() => import('./components/AdminPanelTab'));

function MusifyContent() {
  const phone = usePhone();
  const islandViewport = useIslandViewport();
  const showIsland = platform.isAndroid || islandViewport;
  useEffect(() => { if (platform.isElectron) platformBridge.setDesktopNotchVisible?.(!showIsland); }, [showIsland]);
  const [showPlayer, setShowPlayer] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  useEffect(() => {
    let timer;
    const clear = () => { clearTimeout(timer); setSyncMessage(''); };
    const listener = e => { clearTimeout(timer); setSyncMessage(String(e.detail || 'Playback unavailable.')); timer = setTimeout(clear, 7000); };
    window.addEventListener('musify:sync-error', listener); window.addEventListener('musify:playback-reset', clear);
    return () => { clearTimeout(timer); window.removeEventListener('musify:sync-error', listener); window.removeEventListener('musify:playback-reset', clear); };
  }, []);
  useEffect(() => { const back = () => { setShowPlayer(false); setActiveTab('home'); }; window.addEventListener('musify:back', back); return () => window.removeEventListener('musify:back', back); }, []);
  const [activeTab, setActiveTab] = useState('home');
  const [searchRequest, setSearchRequest] = useState(null);
  useEffect(() => {
    if (!platform.isAndroid) return;
    let mounted = true;
    const openSearch = value => {
      if (!mounted || !value) return;
      let url;
      try { url = new URL(value); } catch { return; }
      if (url.protocol !== 'musify:' || url.hostname !== 'search' || url.pathname !== '') return;
      const term = url.searchParams.get('q')?.trim();
      if (!term || term.length > 200) return;
      setSearchRequest({ term });
      setShowPlayer(false);
      setActiveTab('search');
    };
    const handle = App.addListener('appUrlOpen', ({ url }) => openSearch(url));
    void App.getLaunchUrl().then(result => openSearch(result?.url)).catch(() => {});
    return () => { mounted = false; void handle.then(subscription => subscription.remove()).catch(() => {}); };
  }, []);
  const [openSpotifyImport, setOpenSpotifyImport] = useState(false);
  const [librarySelection, setLibrarySelection] = useState('liked-songs');
  const [libraryNavigation, setLibraryNavigation] = useState(0);
  const {
    currentTrack,
    contextMenu,
    setContextMenu,
    playTrack,
    addToQueue,
    toggleLike,
    isSongLiked,
    openPlaylistModal,
  } = useSpotify();
  const visibleYouTube = platform.isAndroid && currentTrack?.source === 'youtube' &&
    (phone ? showPlayer : activeTab === 'nowPlaying');
  const art = currentTrack?.album_art || currentTrack?.thumbnail || currentTrack?.cover;
  const { toggleListening, latestAgentResponse } = useVoice();
  const [showToast, setShowToast] = useState(false);
  const [lockedFeature, setLockedFeature] = useState(null);
  const subscriptionTier = useAuthStore((state) => state.subscriptionTier);
  const canAccessTab = useAuthStore((state) => state.canAccessTab);
  const user = useAuthStore((state) => state.user);
  const [showLoginModal, setShowLoginModal] = useState(() => {
    return !useAuthStore.getState().isLoggedIn && !accountStorage.getItem('musify_guest_mode');
  });

  // Task 1 & Task 2: Navigation Dispatch & Tier RBAC Tab Protection (with Admin Panel Route Guard)
  useEffect(() => {
    const handleNavigate = (e) => {
      const target = e.detail?.tab;
      if (target) {
        if (target === 'admin') {
          if ((user?.isSuperAdmin === true)) {
            setActiveTab('admin');
          } else {
            setActiveTab('home');
          }
          return;
        }
        if (!canAccessTab(target)) {
          setActiveTab('premium');
        } else {
          setOpenSpotifyImport(target === 'library' && e.detail?.importSpotify === true);
          if (target === 'library') { setLibrarySelection(e.detail?.playlistId || 'liked-songs'); setLibraryNavigation(value => value + 1); }
          if (phone && target === 'nowPlaying') setShowPlayer(true);
          else setActiveTab(target);
        }
      }
    };
    window.addEventListener('musify:navigate', handleNavigate);
    return () => window.removeEventListener('musify:navigate', handleNavigate);
  }, [canAccessTab, user, phone]);

  useEffect(() => {
    if (activeTab === 'admin') {
      if (!((user?.isSuperAdmin === true))) {
        // Task 2: Redirect any unauthorized user attempting to access Admin Panel to Home
        setActiveTab('home');
      }
      return;
    }
    if (!canAccessTab(activeTab)) {
      setActiveTab('premium');
    }
  }, [activeTab, canAccessTab, subscriptionTier, user]);

  useEffect(() => {
    if (!user?.subscriptionExpiry || user.isSuperAdmin || subscriptionTier === 'free') return;
    const expiry = new Date(user.subscriptionExpiry).getTime();
    if (!Number.isFinite(expiry)) return;
    let timer;
    const checkExpiry = () => {
      const remaining = expiry - Date.now();
      if (remaining <= 0) {
        useAuthStore.getState().checkSubscriptionExpiry();
      } else {
        timer = setTimeout(checkExpiry, Math.min(remaining + 10, 2_147_483_647));
      }
    };
    checkExpiry();
    return () => clearTimeout(timer);
  }, [user?.subscriptionExpiry, user?.isSuperAdmin, subscriptionTier]);

  // Task 4: Global Feature Lock Listener (Likes, Library, Voice Agent)
  useEffect(() => {
    const handleLockEvent = (e) => {
      setLockedFeature(e.detail?.feature || 'This feature');
    };
    const openLogin = () => setShowLoginModal(true);
    window.addEventListener('musify:feature-lock', handleLockEvent);
    window.addEventListener('musify:open-login', openLogin);
    return () => {
      window.removeEventListener('musify:feature-lock', handleLockEvent);
      window.removeEventListener('musify:open-login', openLogin);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const root = document.documentElement;
    root.style.removeProperty('--album-accent');
    if (art) {
      extractDominantColor(art).then((color) => {
        if (active && color) root.style.setProperty('--album-accent', color);
      }).catch(() => {});
    }
    return () => {
      active = false;
      root.style.removeProperty('--album-accent');
    };
  }, [art]);

  // In-Browser fallback voice shortcut (Electron natively handles via globalShortcut & agent:toggle-listening)
  useEffect(() => {
    if (platformBridge?.onToggleListening) return;

    const handleKeyDown = (e) => {
      if (e.altKey && e.code === 'Space') {
        if (!useAuthStore.getState().isLoggedIn) {
          setLockedFeature('Voice Agent');
          return;
        }
        if (e.repeat) return;
        e.preventDefault();
        toggleListening();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleListening]);

  // Task 2: Global Dismiss for Right-Click Context Menu
  useEffect(() => {
    const handleWindowClick = () => {
      setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setContextMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
    };

    window.addEventListener('click', handleWindowClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleWindowClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [setContextMenu]);

  useEffect(() => {
    if (!latestAgentResponse || latestAgentResponse.includes('initialized')) {
      return;
    }
    const showTimer = setTimeout(() => setShowToast(true), 0);
    const hideTimer = setTimeout(() => setShowToast(false), 5000);
    return () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
    };
  }, [latestAgentResponse]);

  return (
    <div className="musify-shell relative flex h-screen w-screen flex-col overflow-hidden font-sans text-neutral-100 select-none bg-theme-bg">
      {/* Titlebar (Custom Frameless Header) */}
      <TitleBar onOpenProfile={() => setActiveTab('profile')} />

      {/* Mac-Style Dynamic Notch positioned top center */}
      {showIsland && !visibleYouTube && !showLoginModal && !lockedFeature && <DynamicNotch />}

      {syncMessage && <div role="status" className="sync-message">{syncMessage}<button aria-label="Dismiss message" onClick={() => setSyncMessage('')}><X size={16}/></button></div>}
      {/* Main App Workspace */}
      <div className="relative z-10 flex flex-1 overflow-hidden">
        {/* Navigation Sidebar */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          onFeatureLock={(feat) => setLockedFeature(feat)}
        />

        {/* Dynamic Tab Panes */}
        <main className="relative flex-1 overflow-hidden bg-theme-bg">
          {/* Flat Agent Text Reply Toast */}
          {showToast && activeTab !== 'voiceAgent' && (
            <div className="absolute top-4 right-6 z-50 max-w-sm animate-fade-in pointer-events-auto">
              <div className="p-3 flex items-center gap-3 bg-theme-panel border border-neutral-800 rounded-lg">
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-lg shrink-0"
                  style={{
                    backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.15)',
                    color: 'var(--theme-accent)',
                    border: '1px solid rgb(var(--theme-accent-rgb) / 0.3)',
                  }}
                >
                  <Bot className="h-4 w-4" />
                </div>
                <div className="flex-1 overflow-hidden pr-2">
                  <span className="block text-[10px] font-medium text-neutral-400">
                    Agent Reply
                  </span>
                  <p className="text-xs text-white font-medium truncate">{latestAgentResponse}</p>
                </div>
                <button
                  onClick={() => setShowToast(false)}
                  className="text-neutral-400 hover:text-white p-1 rounded-lg hover:bg-neutral-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <Suspense fallback={<p className="px-6 py-4 text-sm text-neutral-400" role="status">Loading…</p>}>
            <ErrorBoundary key={activeTab} title="This view could not open"><div data-view={activeTab} className="app-view h-full w-full overflow-hidden animate-fade-in">
              {activeTab === 'home' && <HomeTab onNavigateToTab={setActiveTab} />}
              {activeTab === 'nowPlaying' && <NowPlaying />}
              {activeTab === 'voiceAgent' && canAccessTab('voiceAgent') && <VoiceAgent />}
              {activeTab === 'search' && <SearchTab searchRequest={searchRequest} />}
              {activeTab === 'social' && canAccessTab('social') && <SocialView />}
              {activeTab === 'remixer' && canAccessTab('remixer') && <RemixerTab />}
              {activeTab === 'library' && <LibraryTab key={libraryNavigation} initialImport={openSpotifyImport} onImportConsumed={setOpenSpotifyImport} initialPlaylistId={librarySelection} />}
              {activeTab === 'profile' && canAccessTab('profile') && (
                <ProfileTab onOpenLoginModal={() => setShowLoginModal(true)} />
              )}
              {activeTab === 'settings' && <SettingsTab />}
              {activeTab === 'premium' && <PremiumTab />}
              {activeTab === 'admin' && ((user?.isSuperAdmin === true)) && (
                <AdminPanelTab onNavigateToTab={setActiveTab} />
              )}
            </div></ErrorBoundary>
          </Suspense>
        </main>
      </div>

      {/* Task 2: Real-Time WebRTC Voice Call Active Panel & Controls */}
      <ActiveCallPanel />
      <DownloadStatus />

      {/* Persistent Bottom Audio Player */}
      {!phone && activeTab !== 'nowPlaying' && (
        <BottomPlayer onExpandNowPlaying={() => setActiveTab('nowPlaying')} />
      )}

      {phone && <MobileNavigation activeTab={activeTab} navigate={setActiveTab} expand={() => setShowPlayer(true)} />}
      {phone && showPlayer && <div className="now-playing-sheet" data-embedded-provider={visibleYouTube || undefined} role="dialog" aria-modal="true" aria-label="Now Playing"><button className="sheet-close" autoFocus onClick={() => setShowPlayer(false)} aria-label="Close Now Playing"><ChevronDown />Now Playing</button><Suspense fallback={<p>Loading player…</p>}><NowPlaying /></Suspense></div>}
      {/* Task 2: Authentication & Profile First-Boot Screen */}
      <LoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        onLoginSuccess={() => setShowLoginModal(false)}
      />

      {/* Task 4: Feature Locking Modal for Guests */}
      <FeatureLockModal
        isOpen={!!lockedFeature}
        featureName={lockedFeature || 'Feature'}
        onClose={() => setLockedFeature(null)}
        onOpenLogin={() => setShowLoginModal(true)}
      />

      {/* Task 2: Absolute Root Rendering: Custom Context Menu Div outside any scrollable containers */}
      {contextMenu.visible && (contextMenu.song || contextMenu.track) && (
          <SongContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            song={contextMenu.song || contextMenu.track}
            track={contextMenu.song || contextMenu.track}
            onClose={() => setContextMenu({ visible: false, x: 0, y: 0, song: null })}
            onPlay={playTrack}
            onAddToQueue={addToQueue}
            onToggleLike={toggleLike}
            isLiked={isSongLiked((contextMenu.song || contextMenu.track)?.id || (contextMenu.song || contextMenu.track)?.videoId)}
            onAddToPlaylist={openPlaylistModal}
          />
      )}
    </div>
  );
}

export default function MusifyApp() {
  return (
    <ThemeProvider>
      <SpotifyProvider>
        <SocialProvider>
          <WebRTCProvider>
            <VoiceProvider>
              <ErrorBoundary title="Musify Desktop Application">
                <MusifyContent />
              </ErrorBoundary>
            </VoiceProvider>
          </WebRTCProvider>
        </SocialProvider>
      </SpotifyProvider>
    </ThemeProvider>
  );
}
