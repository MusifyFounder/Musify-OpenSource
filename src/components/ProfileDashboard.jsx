import { platformBridge } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import React, { useState, useEffect, useRef, memo } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { User, Music2, CheckCircle2, AlertCircle, LogOut, FolderHeart, Clock, Sliders, Phone, Mail, Camera, Upload, Check, X } from 'lucide-react';
import VerifiedTick from './VerifiedTick';
import PlanBadge from './PlanBadge';
import AdminDevTools from './AdminDevTools';
import SurfaceCard from './SurfaceCard';
import { useSpotify } from '../context/SpotifyContext';
import { api } from '../platform/platformBridge';
import { useAuthStore } from '../store/useAuthStore';
import { maskEmail } from '../utils/formatters';

export const ProfileDashboard = memo(function ProfileDashboard({ onOpenLoginModal }) {
  const { likedSongs, playlists, recentlyPlayed, playTrack } = useSpotify();
  const { isLoggedIn, user, login, logout, setCustomUsername, setUser, updateCustomDisplayName } = useAuthStore(useShallow((state) => ({
    isLoggedIn: state.isLoggedIn,
    user: state.user,
    login: state.login,
    logout: state.logout,
    setCustomUsername: state.setCustomUsername,
    setUser: state.setUser,
    updateCustomDisplayName: state.updateCustomDisplayName,
  })));
  const fileInputRef = useRef(null);

  // Edit Profile / Unique Username Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editUsername, setEditUsername] = useState(user?.customUsername || '');
  const [usernameError, setUsernameError] = useState('');
  const [usernameSuccess, setUsernameSuccess] = useState('');
  const [isSavingUsername, setIsSavingUsername] = useState(false);

  // Profile State with Display Name, Phone Number, Email, and Avatar
  const [userProfile, setUserProfile] = useState(() => {
    try {
      const saved = accountStorage.getItem('musify_user_profile');
      if (saved && !platformBridge) return JSON.parse(saved);
    } catch (_e) {}
    return {
      name: user?.name || 'Musify User',
      customDisplayName: user?.customDisplayName || user?.username || user?.name || '',
      phoneNumber: '',
      email: user?.email || '',
      avatar: user?.picture || '',
      provider: 'Local',
      plan: user?.currentPlan || 'Free',
      joinedDate: user?.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '',
      customUsername: user?.customUsername || '',
    };
  });

  // Connected Accounts State
  const [linkedAccounts, setLinkedAccounts] = useState(() => {
    try {
      const saved = accountStorage.getItem('musify_linked_accounts');
      if (saved) return { ...JSON.parse(saved), google: { connected: user?.provider === 'google', email: user?.provider === 'google' ? user.email : '', name: user?.provider === 'google' ? user.name : '', syncedPlaylists: 0 }, spotify: { connected: false, syncedPlaylists: 0, email: '', name: '' } };
    } catch (_e) {}
    return {
      google: { connected: user?.provider === 'google', email: user?.provider === 'google' ? user.email : '', name: user?.provider === 'google' ? user.name : '', syncedPlaylists: 0 },
      spotify: { connected: false, email: '', name: '', syncedPlaylists: 0 },
      apple: { connected: false, email: '', name: '', syncedPlaylists: 0 },
      youtube: { connected: false, email: '', name: '', syncedPlaylists: 0 },
    };
  });

  // Form Editing State
  const [isEditing, setIsEditing] = useState(false);
  const initialDisplayName = user?.customDisplayName || user?.username || user?.name || userProfile.customDisplayName || userProfile.name || 'Musify User';
  const [editDisplayName, setEditDisplayName] = useState(initialDisplayName);
  const [editName, setEditName] = useState(initialDisplayName);
  const [editPhone, setEditPhone] = useState(userProfile.phoneNumber || '');
  const [editEmail, setEditEmail] = useState(user?.email || userProfile.email || '');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [connectingProvider, setConnectingProvider] = useState(null);

  // Keep form inputs updated when user store changes (and user is not actively editing)
  useEffect(() => {
    if (!isEditing) {
      if (user?.email) setEditEmail(user.email);
      const activeName = user?.customDisplayName || user?.username || user?.name;
      if (activeName) {
        setEditDisplayName(activeName);
        setEditName(activeName);
      }
    }
  }, [user?.email, user?.customDisplayName, user?.username, user?.name, isEditing]);

  // Sync profile & linked accounts from persistent storage on mount
  useEffect(() => {
    let active = true;
    const applySpotify = status => {
      if (active && typeof status?.connected === 'boolean') setLinkedAccounts(prev => ({ ...prev, spotify: { connected: status.connected, email: status.profile?.email || '', name: status.profile?.name || '', syncedPlaylists: status.syncedPlaylists || 0 } }));
    };

    async function loadPersistentProfile() {
      if (platformBridge?.getAppState) {
        try {
          const state = await platformBridge.getAppState();
          if (active && state) {
            if (state.userProfile) {
              setUserProfile((prev) => ({
                ...prev,
                ...state.userProfile,
              }));
              setEditName(state.userProfile.name || useAuthStore.getState().user?.name || 'Musify User');
              setEditPhone(state.userProfile.phoneNumber || '');
              setEditEmail(state.userProfile.email || useAuthStore.getState().user?.email || '');
            }
            if (state.linkedAccounts) {
              setLinkedAccounts(prev => ({ ...state.linkedAccounts, spotify: prev.spotify }));
            }
          }
        } catch (e) {
          console.warn('Failed to load persistent profile:', e);
        }
      }
      try { applySpotify(await platformBridge.getSpotifyStatus()); } catch (error) { if (active) setFeedbackError(error.message); }
    }

    loadPersistentProfile();

    let unsubProfile = null;
    let unsubGoogle = null;
    const unsubSpotify = platformBridge.onSpotifyStatus?.(applySpotify);

    // Listen for live updates from Electron
    if (platformBridge?.onProfileUpdated) {
      unsubProfile = platformBridge.onProfileUpdated((newProfile) => {
        if (active && newProfile) {
          setUserProfile((prev) => ({ ...prev, ...newProfile }));
          setUser(newProfile);
        }
      });
    }

    // Listen for Google loopback auth success (http://localhost:3456/callback)
    if (platformBridge?.onGoogleAuthSuccess) {
      unsubGoogle = platformBridge.onGoogleAuthSuccess((payload) => {
        if (active && payload?.success) {
          setLinkedAccounts((prev) => ({
            ...prev,
            google: {
              connected: true,
              email: payload.profile?.email || 'user@example.test',
              name: payload.profile?.name || 'Google User',
              syncedPlaylists: 0,
            },
          }));
          if (payload.profile) {
            setUserProfile((prev) => ({ ...prev, ...payload.profile }));
            login(payload.profile);
          }
          setFeedbackMsg('Google account successfully connected!');
          setTimeout(() => setFeedbackMsg(''), 3500);
        }
      });
    }

    return () => {
      active = false;
      if (unsubProfile) unsubProfile();
      if (unsubGoogle) unsubGoogle();
      unsubSpotify?.();
    };
  }, [login, setUser]);

  // Save Profile Details (Display Name & Phone Number)
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const cleanDisplayName = (editDisplayName || editName || '').trim();
    const cleanPhone = editPhone.trim() || userProfile.phoneNumber;
    const cleanEmail = user?.email || userProfile.email;

    const updated = {
      ...userProfile,
      customDisplayName: cleanDisplayName,
      name: cleanDisplayName || userProfile.name,
      phoneNumber: cleanPhone,
      email: cleanEmail,
    };

    try {
      if (platformBridge?.updateProfile) {
        await platformBridge.updateProfile({
          email: cleanEmail,
          customDisplayName: cleanDisplayName,
          name: cleanDisplayName || userProfile.name,
          phoneNumber: cleanPhone,
        });
      } else if (platformBridge?.updateProfileDetails) {
        await platformBridge.updateProfileDetails({
          email: cleanEmail,
          customDisplayName: cleanDisplayName,
          name: cleanDisplayName || userProfile.name,
          phoneNumber: cleanPhone,
        });
      }
      if (updateCustomDisplayName) {
        await updateCustomDisplayName(cleanDisplayName);
      }
    } catch (err) {
      setFeedbackError(err.message || 'Profile could not be synced. Try again.');
      return;
    }

    setUserProfile(updated);
    setUser({
      customDisplayName: cleanDisplayName,
      name: cleanDisplayName || userProfile.name,
      phoneNumber: cleanPhone,
      email: cleanEmail,
    });
    accountStorage.setItem('musify_user_profile', JSON.stringify(updated));


    setIsEditing(false);
    setFeedbackMsg('Profile and display name saved successfully!');
    setTimeout(() => setFeedbackMsg(''), 3500);
  };

  // Avatar Upload via input[type="file"] - NO ephemeral blob: URLs
  const handleAvatarFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAvatar(true);
    setFeedbackMsg('Importing image/GIF into persistent storage...');

    // Convert file to Base64 data URI and pass to IPC
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = reader.result;

        if (platformBridge?.uploadAvatar) {
          const res = await platformBridge.uploadAvatar({
            filePath: file.path || '',
            dataUrl: dataUrl,
            name: file.name,
            type: file.type,
          });

          if (res.success) {
            const finalAvatar = res.dataUrl || res.filePath;
            setUserProfile((prev) => ({
              ...prev,
              avatar: finalAvatar,
              avatarPath: res.filePath,
            }));
            setUser({
              avatar: finalAvatar,
              picture: finalAvatar,
              dataUrl: res.dataUrl,
              avatarPath: res.filePath,
            });
            accountStorage.setItem(
              'musify_user_profile',
              JSON.stringify({ ...userProfile, avatar: finalAvatar, picture: finalAvatar, avatarPath: res.filePath })
            );
            setFeedbackMsg('Avatar saved permanently to local userData!');
          } else {
            setFeedbackError(res.error || 'Failed to copy avatar into userData');
          }
        } else {
          // Browser test mode
          setUserProfile((prev) => ({ ...prev, avatar: dataUrl }));
          setUser({ avatar: dataUrl, picture: dataUrl, dataUrl: dataUrl });
          accountStorage.setItem('musify_user_profile', JSON.stringify({ ...userProfile, avatar: dataUrl }));
          setFeedbackMsg('Avatar updated successfully!');
        }
      } catch (err) {
        setFeedbackError(err.message || 'Avatar upload error');
      } finally {
        setIsUploadingAvatar(false);
        setTimeout(() => setFeedbackMsg(''), 3500);
        setTimeout(() => setFeedbackError(''), 4000);
      }
    };

    reader.onerror = () => {
      setIsUploadingAvatar(false);
      setFeedbackError('Failed to read file from disk');
      setTimeout(() => setFeedbackError(''), 4000);
    };

    reader.readAsDataURL(file);
  };

  // Avatar Upload via Native OS File Picker Dialog (IPC: profile:pick-and-upload-avatar)
  const handlePickAvatarNative = async () => {
    if (!platformBridge?.pickAndUploadAvatar) {
      if (fileInputRef.current) {
        fileInputRef.current.click();
      }
      return;
    }

    setIsUploadingAvatar(true);
    setFeedbackMsg('Opening file picker...');
    try {
      const res = await platformBridge.pickAndUploadAvatar();
      if (res && res.success) {
        const finalAvatar = res.dataUrl || (res.filePath ? `file://${res.filePath}` : '');
        setUserProfile((prev) => ({
          ...prev,
          avatar: finalAvatar,
          avatarPath: res.filePath,
        }));
        // Task 2: Immediately update the Zustand store with this new dataUrl
        setUser({
          avatar: finalAvatar,
          picture: finalAvatar,
          dataUrl: res.dataUrl,
          avatarPath: res.filePath,
        });
        accountStorage.setItem(
          'musify_user_profile',
          JSON.stringify({ ...userProfile, avatar: finalAvatar, picture: finalAvatar, avatarPath: res.filePath })
        );
        setFeedbackMsg('Avatar permanently stored in application folder!');
        setTimeout(() => setFeedbackMsg(''), 3500);
      } else if (res && !res.canceled) {
        setFeedbackError(res.error || 'Could not copy avatar file');
        setTimeout(() => setFeedbackError(''), 4000);
      }
    } catch (err) {
      setFeedbackError(err.message || 'Failed to select avatar');
      setTimeout(() => setFeedbackError(''), 4000);
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const disconnectLegacySpotify = async () => {
    setConnectingProvider('Spotify');
    try {
      await platformBridge.disconnectProvider('Spotify');
      setLinkedAccounts(previous => ({ ...previous, spotify: { connected: false } }));
      setFeedbackMsg('Legacy Spotify connection removed');
    } catch (error) { setFeedbackError(error.message); }
    finally { setConnectingProvider(null); }
  };

  const openEditModal = () => {
    setEditUsername(user?.customUsername || '');
    const currentDisplay = user?.customDisplayName || user?.username || user?.name || userProfile.customDisplayName || userProfile.name || '';
    setEditDisplayName(currentDisplay);
    setEditName(currentDisplay);
    setUsernameError('');
    setUsernameSuccess('');
    setIsEditModalOpen(true);
  };

  const handleSaveUsernameAndProfile = async (e) => {
    if (e) e.preventDefault();
    setUsernameError('');
    setUsernameSuccess('');

    const clean = editUsername.trim().toLowerCase();
    const cleanDisplayName = (editDisplayName || editName || '').trim();
    if (!clean) {
      setUsernameError('Please enter a username');
      return;
    }

    setIsSavingUsername(true);
    try {
      if (platformBridge?.checkUsername) {
        const checkRes = await platformBridge.checkUsername(clean, user?.email);
        if (!checkRes.available && !checkRes.isCurrent) {
          setUsernameError(checkRes.error || 'Username already taken');
          setIsSavingUsername(false);
          return;
        }
      }

      // If available, update in MongoDB & local DB
      if (platformBridge?.updateUsername) {
        const updateRes = await platformBridge.updateUsername({
          email: user?.email || userProfile.email,
          username: clean,
          name: cleanDisplayName || user?.name || userProfile.name,
          picture: user?.picture || userProfile.avatar,
        });

        if (!updateRes.success) {
          setUsernameError(updateRes.error || 'Username already taken');
          setIsSavingUsername(false);
          return;
        }
      }

      // Update customDisplayName via backend route
      if (cleanDisplayName) {
        try {
          if (platformBridge?.updateProfile) {
            await platformBridge.updateProfile({
              email: user?.email || userProfile.email,
              customDisplayName: cleanDisplayName,
              name: cleanDisplayName,
            });
          } else if (platformBridge?.updateProfileDetails) {
            await platformBridge.updateProfileDetails({
              email: user?.email || userProfile.email,
              customDisplayName: cleanDisplayName,
              name: cleanDisplayName,
            });
          }
          if (updateCustomDisplayName) {
            await updateCustomDisplayName(cleanDisplayName);
          }
        } catch (_err) {}
      }

      // Update Zustand store
      setCustomUsername(clean);
      if (cleanDisplayName) {
        setUser({ customDisplayName: cleanDisplayName, name: cleanDisplayName });
        setUserProfile((prev) => ({
          ...prev,
          customDisplayName: cleanDisplayName,
          name: cleanDisplayName,
          customUsername: clean,
        }));
      } else {
        setUserProfile((prev) => ({ ...prev, customUsername: clean }));
      }

      setUsernameSuccess(`Username (@${clean}) and Display Name saved successfully!`);
      setTimeout(() => {
        setIsEditModalOpen(false);
        setUsernameSuccess('');
      }, 900);
    } catch (err) {
      setUsernameError(err.message || 'Failed to update username');
    } finally {
      setIsSavingUsername(false);
    }
  };

  const handleLogout = () => {
    logout();
    if (onOpenLoginModal) {
      onOpenLoginModal();
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#0e0e10] p-4 sm:p-8 space-y-8 scrollbar-thin">
      {/* Hidden File Input for Avatar Image/GIF Upload */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*, image/gif"
        onChange={handleAvatarFileChange}
        className="hidden"
      />

      {/* Top Banner / Hero Profile Card */}
      <div
      >
        <SurfaceCard className="p-6 sm:p-8 relative overflow-hidden bg-[#141417] border border-white/[0.08]">
          {/* Dynamic Hero: Guest vs Pro User */}
          {!isLoggedIn ? (
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
              <div className="flex items-center gap-5">
                <div className="relative">
                  <div className="profile-avatar-fallback" aria-label="Guest avatar"><User size={32}/></div>
                  <div className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full bg-neutral-800 border border-neutral-700 text-neutral-400">
                    <User className="h-4 w-4" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <h1 className="text-2xl sm:text-3xl font-semibold text-white">
                      {user?.customDisplayName || user?.username || user?.name || 'Guest Listener'}
                    </h1>
                    <PlanBadge plan="Free" user={user} />
                  </div>

                  <p className="text-xs text-neutral-400 tabular-nums">
                    {maskEmail(user?.email || '')} · Not signed in
                  </p>

                  <p className="text-[11px] text-neutral-400 font-normal">
                    Sign in to claim a unique custom username, enjoy ad-free playback, and unlock Voice Agent & Library.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenLoginModal}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-theme-accent text-neutral-950 hover:brightness-110 active:brightness-95 transition-colors"
                >
                  <User className="h-4 w-4" />
                  Login with Google
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
              {/* Avatar Section: circular avatar with border-radius: 50% and object-fit: cover */}
              <div className="flex items-center gap-5">
                <div className="relative group">
                  {(user?.avatar || user?.picture || userProfile.avatar) ? <img
                    src={user?.avatar || user?.picture || userProfile.avatar}
                    alt={user?.customDisplayName || user?.username || user?.name || userProfile.name}
                    className="h-24 w-24 rounded-full border border-white/10 object-cover sm:h-28 sm:w-28"
                  /> : <div aria-label="Profile initials" className="flex h-24 w-24 items-center justify-center rounded-full border border-white/10 bg-[#1c1c21] text-2xl font-medium text-white sm:h-28 sm:w-28">{(user?.name || user?.email || 'M').trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('')}</div>}

                  {/* Verified Tick Badge - Founder / Super Admin Exclusive */}
                  {((user?.isSuperAdmin === true)) && (
                    <div className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full bg-theme-panel border border-neutral-700">
                      <VerifiedTick className="h-4 w-4" />
                    </div>
                  )}

                  {/* Hover Camera Overlay to Trigger File Picker */}
                  <button
                    type="button"
                    onClick={handlePickAvatarNative}
                    disabled={isUploadingAvatar}
                    title="Upload Image or Animated GIF"
                    className="absolute inset-0 flex flex-col items-center justify-center rounded-full bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity text-white"
                  >
                    <Camera className="h-5 w-5 mb-0.5" />
                    <span className="text-[9px] font-medium">Change</span>
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-2xl sm:text-3xl font-semibold text-white flex items-center gap-2">
                      {user?.customDisplayName || user?.username || user?.name || userProfile.customDisplayName || userProfile.name}
                    </h1>

                    {/* Dynamic Subscription Plan Badge (Founder for Developer Email, Plan Badge for others) */}
                    <PlanBadge user={user} plan={user?.currentPlan || user?.subscriptionTier} />
                  </div>

                  {/* Custom Unique Username */}
                  <p className="text-xs sm:text-sm tabular-nums font-medium text-sky-400 flex items-center gap-1.5">
                    <span>@{user?.customUsername || userProfile.customUsername || user?.username || 'listener'}</span>
                    {!user?.customUsername && (
                      <span className="text-[10px] text-neutral-400 font-normal">(Click Edit Profile to claim)</span>
                    )}
                  </p>

                  {/* Email Address Display with Screen-Share Privacy Masking */}
                  <p className="text-xs text-neutral-400 tabular-nums flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-neutral-500" />
                    {maskEmail(user?.email || userProfile.email) || 'No email provided'}
                  </p>

                  <p className="text-[11px] text-neutral-400 font-medium pt-0.5">
                    {user?.provider === 'google' ? 'Google' : user?.provider === 'email' ? 'Email' : 'Musify'} account · {(user?.isSuperAdmin === true) ? 'Founder' : `${user?.currentPlan || 'Free'} plan`}{user?.createdAt ? ` · Member since ${new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : ''}
                  </p>
                </div>
              </div>

              {/* Quick Actions (Edit Profile Modal, Upload GIF, Log Out) */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={openEditModal}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-white transition-colors"
                >
                  <User className="h-3.5 w-3.5" />
                  Edit Profile
                </button>

                <button
                  type="button"
                  onClick={handlePickAvatarNative}
                  disabled={isUploadingAvatar}
                  title="Upload Profile Picture or GIF"
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition-colors"
                >
                  <Upload className="h-3.5 w-3.5 text-theme-accent" />
                  Upload Image/GIF
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-rose-900/60 bg-rose-950/40 hover:bg-rose-900/40 text-rose-400 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Log Out
                </button>
              </div>
            </div>
          )}

          {/* Task 2: Inline Editable Form (Display Name & Phone Number) */}
            {isEditing && (
              <form
                onSubmit={handleSaveProfile}
                className="mt-6 pt-6 border-t border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-4"
              >
                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1 flex items-center gap-1.5">
                    <User className="h-3 w-3 text-theme-accent" />
                    Custom Display Name
                  </label>
                  <input
                    type="text"
                    value={editDisplayName}
                    onChange={(e) => {
                      setEditDisplayName(e.target.value);
                      setEditName(e.target.value);
                    }}
                    required
                    placeholder="Enter custom display name"
                    className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-neutral-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1 flex items-center gap-1.5">
                    <Phone className="h-3 w-3 text-theme-accent" />
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="+1 (555) 000-0000"
                    className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-neutral-500 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1 flex items-center gap-1.5">
                    <Mail className="h-3 w-3 text-theme-accent" />
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={editEmail} readOnly
                    required
                    placeholder="name@domain.com"
                    className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-neutral-500 tabular-nums"
                  />
                </div>

                <div className="sm:col-span-3 flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold text-neutral-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold text-neutral-950 transition-colors hover:brightness-110 active:brightness-95"
                    style={{ backgroundColor: 'var(--theme-accent, #38bdf8)' }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Save Changes
                  </button>
                </div>
              </form>
            )}

          {/* Feedback & Error Notifications */}
          {feedbackMsg && (
            <div
              className="mt-4 p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-emerald-300 text-xs font-medium flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{feedbackMsg}</span>
            </div>
          )}

          {feedbackError && (
            <div
              className="mt-4 p-3 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-300 text-xs font-medium flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{feedbackError}</span>
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Administrator plan controls */}
      <AdminDevTools className="my-2" />

      {isLoggedIn && user?.provider === 'email' && <form className="border-t border-white/[0.08] pt-6 space-y-3" onSubmit={async event => { event.preventDefault(); try { await api('/me/password', { currentPassword, newPassword }); setCurrentPassword(''); setNewPassword(''); setFeedbackError(''); setFeedbackMsg('Password updated.'); } catch (error) { setFeedbackError(error.message); } }}>
        <h2 className="text-sm font-medium text-white">Change password</h2>
        <div className="flex flex-wrap gap-3"><input aria-label="Current password" type="password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} placeholder="Current password" className="min-h-11 rounded-lg border border-white/10 bg-[#1c1c21] px-3 text-white" /><input aria-label="New password" type="password" autoComplete="new-password" required minLength={12} value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="New password (12+ characters)" className="min-h-11 rounded-lg border border-white/10 bg-[#1c1c21] px-3 text-white" /><button type="submit" className="min-h-11 rounded-lg border border-white/10 px-4 text-white">Update password</button></div>
      </form>}

      {/* Audio Activity & Library Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <SurfaceCard className="p-4 space-y-1 text-left">
          <span className="text-[11px] tabular-nums text-neutral-400 flex items-center gap-1.5">
            <FolderHeart className="h-3.5 w-3.5 text-rose-400" />
            Liked Tracks
          </span>
          <div className="text-2xl font-semibold text-white">{likedSongs?.length || 0}</div>
          <p className="text-[10px] text-neutral-500 font-normal">Your saved library</p>
        </SurfaceCard>

        <SurfaceCard className="p-4 space-y-1 text-left">
          <span className="text-[11px] tabular-nums text-neutral-400 flex items-center gap-1.5">
            <Music2 className="h-3.5 w-3.5 text-theme-accent" />
            Playlists
          </span>
          <div className="text-2xl font-semibold text-white">{playlists?.length || 0}</div>
          <p className="text-[10px] text-neutral-500 font-normal">Cross-platform collections</p>
        </SurfaceCard>

        <SurfaceCard className="p-4 space-y-1 text-left">
          <span className="text-[11px] tabular-nums text-neutral-400 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            Recent Songs
          </span>
          <div className="text-2xl font-semibold text-white">{recentlyPlayed?.length || 0}</div>
          <p className="text-[10px] text-neutral-500 font-normal">Playback history</p>
        </SurfaceCard>

        <SurfaceCard className="p-4 space-y-1 text-left">
          <span className="text-[11px] tabular-nums text-neutral-400 flex items-center gap-1.5">
            <Sliders className="h-3.5 w-3.5 text-emerald-400" />
            Saved Tracks
          </span>
          <div className="text-2xl font-semibold text-white">{new Set([...(likedSongs || []).map(track => track.id), ...(playlists || []).flatMap(playlist => (playlist.tracks || []).map(track => track.id))]).size}</div>
          <p className="text-[10px] text-neutral-500 font-normal">Total tracks saved</p>
        </SurfaceCard>
      </div>

      {isLoggedIn && <section className="space-y-5 border-t border-white/[0.08] pt-6" aria-label="Your music">
        <div className="flex items-center justify-between"><h2 className="text-lg font-medium text-white">Your music</h2><span className="text-xs text-zinc-500">Saved to your account</span></div>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3"><h3 className="text-sm text-zinc-400">Recent playlists</h3>{(playlists || []).slice(0, 3).map(playlist => <button key={playlist.id} type="button" onClick={() => playlist.tracks?.[0] && playTrack(playlist.tracks[0])} disabled={!playlist.tracks?.length} className="flex w-full min-h-14 items-center gap-3 rounded-lg border border-white/[0.08] bg-[#141417] p-2 text-left text-white disabled:opacity-50"><span className="h-10 w-10 shrink-0 overflow-hidden rounded bg-[#1c1c21]">{playlist.cover && <img src={playlist.cover} alt="" className="h-full w-full object-cover" />}</span><span className="min-w-0 truncate text-sm">{playlist.name}</span></button>)}{!playlists?.length && <p className="text-sm text-zinc-500">No playlists yet.</p>}</div>
          <div className="space-y-3"><h3 className="text-sm text-zinc-400">Recently liked</h3>{(likedSongs || []).slice(-3).reverse().map(track => <button key={track.id} type="button" onClick={() => playTrack(track)} className="flex w-full min-h-14 items-center gap-3 rounded-lg border border-white/[0.08] bg-[#141417] p-2 text-left text-white"><span className="h-10 w-10 shrink-0 overflow-hidden rounded bg-[#1c1c21]">{(track.thumbnail || track.album_art) && <img src={track.thumbnail || track.album_art} alt="" className="h-full w-full object-cover" />}</span><span className="min-w-0 truncate text-sm">{track.name}</span></button>)}{!likedSongs?.length && <p className="text-sm text-zinc-500">No liked tracks yet.</p>}</div>
        </div>
      </section>}

      <section className="account-connections" aria-label="Account connections">
        <div className="section-heading"><h2>Account & imports</h2><button className="text-action" onClick={onOpenLoginModal}>Switch account</button></div>
        <div className="home-columns">
          <div className="audio-module"><h3 className="text-sm text-white">{user?.provider === 'google' ? 'Google account' : 'Email account'}</h3><p className="muted-note">{isLoggedIn ? 'Your library and profile are saved to this account.' : 'Sign in to save your library across devices.'}</p><button className="quiet-button mt-4" onClick={onOpenLoginModal}>{isLoggedIn ? 'Manage sign-in' : 'Sign in'}</button></div>
          <div className="audio-module"><h3 className="text-sm text-white">Spotify imports</h3><p className="muted-note">Import a public playlist, album, or track. Spotify sign-in is not required.</p><button className="quiet-button mt-4" onClick={() => window.dispatchEvent(new CustomEvent('musify:navigate', { detail: { tab: 'library', importSpotify: true } }))}>Import Spotify Playlist</button>{linkedAccounts.spotify?.connected && <button disabled={connectingProvider === 'Spotify'} className="text-action mt-4" onClick={disconnectLegacySpotify}>Disconnect legacy Spotify link</button>}</div>
        </div>
      </section>

      {/* Task 2 & Task 3: Edit Profile & Unique Username Modal */}
        {isEditModalOpen && createPortal(
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/75 animate-fade-in">
            <div
              className="w-full max-w-md rounded-xl border border-neutral-800 bg-theme-panel p-6"
            >
              <div className="flex items-center justify-between pb-4 border-b border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-800 border border-neutral-700 text-theme-accent">
                    <User className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white">Edit Profile</h3>
                    <p className="text-xs text-neutral-400">Set your unique Musify username</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsEditModalOpen(false)}
                  className="rounded-lg p-1.5 text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveUsernameAndProfile} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    Custom Username <span className="text-rose-400">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-sm tabular-nums text-neutral-400 select-none">
                      @
                    </span>
                    <input
                      type="text"
                      value={editUsername}
                      onChange={(e) => {
                        setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                        setUsernameError('');
                        setUsernameSuccess('');
                      }}
                      required
                      maxLength={24}
                      placeholder="custom_handle"
                      className={`w-full rounded-lg bg-neutral-900 border pl-8 pr-3.5 py-2.5 text-sm text-white tabular-nums placeholder:text-neutral-500 focus:outline-none transition-colors ${
                        usernameError
                          ? 'border-rose-500 focus:border-rose-400'
                          : 'border-neutral-700 focus:border-neutral-500'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-neutral-400 mt-1">
                    3-24 characters (letters, numbers, underscores). Verified against MongoDB Atlas.
                  </p>

                  {/* Red Error Message if Username is Taken */}
                  {usernameError && (
                    <div
                      className="mt-2.5 flex items-center gap-1.5 text-xs text-rose-400 bg-rose-950/40 border border-rose-800/60 px-3 py-2 rounded-lg font-medium"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{usernameError}</span>
                    </div>
                  )}

                  {/* Success Message when Unique */}
                  {usernameSuccess && (
                    <div
                      className="mt-2.5 flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 px-3 py-2 rounded-lg font-medium"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{usernameSuccess}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    Custom Display Name
                  </label>
                  <input
                    type="text"
                    value={editDisplayName}
                    onChange={(e) => {
                      setEditDisplayName(e.target.value);
                      setEditName(e.target.value);
                    }}
                    placeholder="Your custom display name"
                    className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-neutral-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingUsername}
                    className="flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold bg-theme-accent text-neutral-950 hover:brightness-110 active:brightness-95 disabled:opacity-50 transition-colors"
                  >
                    {isSavingUsername ? 'Saving to Database...' : 'Save Profile'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});

export default ProfileDashboard;
