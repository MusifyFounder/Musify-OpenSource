import { platformBridge, platform } from '../platform/platformBridge';
import React, { useState, useEffect, useRef, memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Minus, Square, X, Palette, User, Crown, Settings, ShieldCheck, LogOut, LogIn } from 'lucide-react';
import VerifiedTick, { StandardVerifiedTick } from './VerifiedTick';
import DynamicAvatar from './DynamicAvatar';
import PlanBadge from './PlanBadge';
import appLogo from '../assets/app-logo.png';
import { version } from '../../package.json';
import { useVoice } from '../context/VoiceContext';
import { useTheme } from '../context/ThemeContext';
import { useAuthStore } from '../store/useAuthStore';

const TitleBar = memo(function TitleBar({ onOpenProfile }) {
  const { voiceStatus } = useVoice();
  const { presets, selectPreset, activePresetId } = useTheme();
  const { user, isLoggedIn, logout, canUseCustomColors, canAccessTab } = useAuthStore(useShallow((state) => ({
    user: state.user,
    isLoggedIn: state.isLoggedIn,
    logout: state.logout,
    canUseCustomColors: state.canUseCustomColors,
    canAccessTab: state.canAccessTab,
  })));
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  const profileMenuRef = useRef(null);
  const colorMenuRef = useRef(null);

  const allowsColors = canUseCustomColors();
  const allowsProfile = canAccessTab('profile');

  useEffect(() => {
    if (platformBridge?.isMaximized) {
      platformBridge.isMaximized().then(setIsMaximized).catch(() => {});
    }
  }, []);

  // Close menus on outside click or escape
  useEffect(() => {
    const handleDocumentClick = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setIsProfileMenuOpen(false);
      }
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target)) {
        setShowColorMenu(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsProfileMenuOpen(false);
        setShowColorMenu(false);
      }
    };

    document.addEventListener('mousedown', handleDocumentClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleDocumentClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleProfileClick = () => {
    if (!allowsProfile) {
      window.dispatchEvent(
        new CustomEvent('musify:feature-lock', {
          detail: { feature: 'Profile Dashboard (Requires Pro or Musify Plan)' },
        })
      );
      window.dispatchEvent(
        new CustomEvent('musify:navigate', {
          detail: { tab: 'premium' },
        })
      );
      return;
    }

    if (onOpenProfile) {
      onOpenProfile();
    } else {
      window.dispatchEvent(
        new CustomEvent('musify:navigate', {
          detail: { tab: 'profile' },
        })
      );
    }
  };

  const handleMinimize = () => {
    if (platformBridge?.minimize) platformBridge.minimize();
  };

  const handleMaximize = () => {
    if (platformBridge?.maximize) {
      platformBridge.maximize();
      setIsMaximized(!isMaximized);
    }
  };

  const handleClose = () => {
    if (platformBridge?.close) platformBridge.close();
  };

  return (
    <header className="title-bar drag-region relative z-50 flex h-11 w-full items-center justify-between border-b border-neutral-800 bg-theme-bg px-3">
      {/* Brand & Status */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <img
            src={appLogo}
            alt="Musify Logo"
            className="h-6 w-6 rounded-md object-contain border border-neutral-800"
          />
          <span className="font-semibold text-xs text-white flex items-center gap-1.5">
            Musify <span className="app-version">{version}</span>
          </span>
        </div>

        {/* Wake Word Status Chip */}
        <div className="no-drag hidden sm:flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium bg-neutral-800 border border-neutral-700/60">
          <span
            className={`h-2 w-2 rounded-full ${
              voiceStatus === 'listening'
                ? 'bg-emerald-400'
                : voiceStatus === 'wake_detected' || voiceStatus === 'processing'
                ? 'bg-amber-400'
                : 'bg-neutral-500'
            }`}
          />
          <span className="text-neutral-300">
            {voiceStatus === 'listening' && 'Listening'}
            {voiceStatus === 'wake_detected' && 'Ready for a command'}
            {voiceStatus === 'processing' && 'Processing voice…'}
            {voiceStatus === 'idle' && 'Microphone off'}
            {voiceStatus === 'error' && 'Microphone unavailable'}
          </span>
        </div>
      </div>

      {/* Center Spacer: Open stage for Mac-Style Dynamic Notch */}
      <div className="flex-1" />

      {/* Right Controls: Relocated Profile Button, Quick Accent Selector & Window Buttons */}
      <div className="no-drag flex items-center gap-1.5">
        {/* Task 2: Profile Trigger Button & Animated Pop-Over Dropdown */}
        <div className="relative" ref={profileMenuRef}>
          <button
            onClick={() => {
              setIsProfileMenuOpen((prev) => !prev);
              setShowColorMenu(false);
            }}
            title={
              allowsProfile
                ? `Profile (@${user?.customUsername || 'user'})`
                : 'Profile (Upgrade to Pro/Musify Plan)'
            }
            className={`group relative flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors ${
              isProfileMenuOpen
                ? 'bg-neutral-700/80 border-neutral-600 text-white'
                : 'bg-neutral-800 hover:bg-neutral-750 border-neutral-700 text-neutral-200'
            }`}
          >
            <DynamicAvatar
              src={user?.avatar || user?.picture || ''}
              customUsername={user?.customUsername || ''}
              name={user?.customDisplayName || user?.username || user?.name || ''}
              size="h-5 w-5"
              textSize="text-[9px]"
            />
            <span className="hidden md:inline-block text-[11px] font-medium max-w-[85px] truncate">
              {user?.customDisplayName || user?.customUsername || user?.name || 'Profile'}
            </span>
          </button>

          {/* Smooth Pop-Over Profile Menu Animation */}
          <div
            className={`absolute right-0 top-9 w-60 rounded-xl border border-neutral-800 bg-theme-panel p-2  z-50 transition duration-200 ease-out  ${
              isProfileMenuOpen
                ? 'opacity-100  pointer-events-auto'
                : 'invisible opacity-0 pointer-events-none'
            }`}
          >
            {/* User Identity Header */}
            <div className="flex items-center gap-2.5 p-2 border-b border-neutral-800/80 mb-1">
              <DynamicAvatar
                src={user?.avatar || user?.picture || ''}
                customUsername={user?.customUsername || ''}
                name={user?.customDisplayName || user?.username || user?.name || ''}
                size="h-8 w-8"
                textSize="text-xs"
              />
              <div className="flex-1 overflow-hidden">
                <span className="text-xs font-semibold text-white truncate block">
                  {user?.customDisplayName || user?.customUsername || user?.name || 'Musify Listener'}
                </span>
                <div className="mt-1">
                  <PlanBadge user={user} className="" />
                </div>
              </div>
            </div>

            {/* Menu Navigation Actions */}
            <div className="space-y-0.5 text-xs">
              <button
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  handleProfileClick();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition-colors text-left font-medium"
              >
                <User className="h-3.5 w-3.5 text-theme-accent" />
                <span>View Full Profile</span>
              </button>

              <button
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'premium' } }));
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition-colors text-left font-medium"
              >
                <Crown className="h-3.5 w-3.5 text-amber-400" />
                <span>Plans & Membership</span>
              </button>

              <button
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'settings' } }));
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition-colors text-left font-medium"
              >
                <Settings className="h-3.5 w-3.5 text-neutral-400" />
                <span>Preferences & Settings</span>
              </button>

              {((user?.isSuperAdmin === true)) && (
                <button
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'admin' } }));
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-amber-300 hover:text-amber-200 hover:bg-amber-950/30 border border-amber-500/20 transition-colors text-left font-medium"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                  <span>Super Admin Panel</span>
                </button>
              )}

              <div className="pt-1 mt-1 border-t border-neutral-800/80">
                {isLoggedIn ? (
                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 transition-colors text-left font-medium"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Log Out</span>
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('musify:open-login'));
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/30 transition-colors text-left font-medium"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span>Sign In</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Quick Theme Presets Dropdown (Task 1: Hidden on Budget Plan) */}
        {allowsColors && (
          <div className="relative" ref={colorMenuRef}>
            <button
              onClick={() => {
                setShowColorMenu((prev) => !prev);
                setIsProfileMenuOpen(false);
              }}
              title="Quick Accent Picker"
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-neutral-800/80 transition-colors text-neutral-400 hover:text-white"
            >
              <Palette className="h-3.5 w-3.5" style={{ color: 'var(--theme-accent)' }} />
            </button>

            <div
              className={`absolute right-0 top-9 w-44 rounded-xl border border-neutral-800 bg-theme-panel p-2  z-50 transition duration-200 ease-out  ${
                showColorMenu
                  ? 'opacity-100  pointer-events-auto'
                  : 'invisible opacity-0 pointer-events-none'
              }`}
            >
              <div className="text-[10px] font-medium text-neutral-400 px-2 py-1 mb-1">
                Accent Theme
              </div>
              <div className="grid grid-cols-4 gap-1.5 p-1">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => {
                      selectPreset(preset);
                      setShowColorMenu(false);
                    }}
                    title={preset.name}
                    className={`h-7 w-7 rounded-lg transition hover:ring-2 hover:ring-white/40 hover:brightness-110 flex items-center justify-center ${
                      activePresetId === preset.id ? 'ring-2 ring-white' : ''
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {platform.isElectron && <>
        {/* Window action buttons */}
        <button
          onClick={handleMinimize}
          className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
          title="Minimize"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          onClick={handleMaximize}
          className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
          title="Maximize"
        >
          <Square className="h-3 w-3" />
        </button>

        <button
          onClick={handleClose}
          className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-rose-600 hover:text-white transition-colors"
          title="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </>}
      </div>
    </header>
  );
});

export default TitleBar;
