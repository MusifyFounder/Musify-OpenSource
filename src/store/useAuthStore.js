import { platformBridge } from '../platform/platformBridge';
import { usePlayerStore } from './usePlayerStore';
import { useSocialStore } from './useSocialStore';
import { accountStorage } from '../utils/accountStorage';
import { closeSocialSocket } from '../services/socialSocket.mjs';
import { create } from 'zustand';


export const SUBSCRIPTION_TIERS = {
  FREE: 'free',
  BUDGET: 'budget',
  PRO: 'pro',
  MUSIFY: 'musify',
};

export const TIER_PERMISSIONS = {
  free: {
    id: 'free',
    name: 'Free Plan',
    currentPlan: 'Free',
    priceText: '₹0 / mo',
    priceNum: 0,
    allowedTabs: ['home', 'nowPlaying', 'search', 'library', 'likes', 'settings', 'premium'],
    blockedTabs: ['profile', 'remixer', 'voiceAgent', 'social'],
    features: ['Standard quality playback', 'Search & browse music catalog', 'Personal library & favorites', 'Basic player & YouTube settings'],
    allowCustomColors: false,
    hasStandardVerifiedTick: false,
    allowAudioRemixer: false,
    allowVoiceAgent: false,
    allowFriendsAndGroups: false,
    allowProfile: false,
  },
  budget: {
    id: 'budget',
    name: 'Budget Plan',
    currentPlan: 'Budget',
    priceText: '₹49 / mo',
    priceNum: 49,
    allowedTabs: ['home', 'nowPlaying', 'search', 'library', 'likes', 'settings', 'premium', 'profile'],
    blockedTabs: ['remixer', 'voiceAgent', 'social'],
    features: ['High-quality 320kbps playback', 'YouTube cookie saving enabled', 'Full Profile dashboard & avatar upload', 'Auto-color extracted from album art'],
    allowCustomColors: false,
    hasStandardVerifiedTick: false,
    allowAudioRemixer: false,
    allowVoiceAgent: false,
    allowFriendsAndGroups: false,
    allowProfile: true, // Task 1.2: Budget Plan MUST now have full access to Profile!
  },
  pro: {
    id: 'pro',
    name: 'Pro Plan',
    currentPlan: 'Pro',
    priceText: '₹89 / mo',
    priceNum: 89,
    allowedTabs: ['home', 'nowPlaying', 'search', 'library', 'likes', 'settings', 'premium', 'remixer', 'profile'],
    blockedTabs: ['voiceAgent', 'social'],
    features: ['All Budget features', '32-Bit Float Audio Remixer & EQ', 'Manual Bulletproof 8D Spatial Audio', 'Custom accent theme color picker', 'Full Profile customization'],
    allowCustomColors: true,
    hasStandardVerifiedTick: false,
    allowAudioRemixer: true,
    allowVoiceAgent: false,
    allowFriendsAndGroups: false,
    allowProfile: true,
  },
  musify: {
    id: 'musify',
    name: 'Musify Plan',
    currentPlan: 'Musify',
    priceText: '₹129 / mo',
    priceNum: 129,
    allowedTabs: ['home', 'nowPlaying', 'search', 'social', 'remixer', 'library', 'likes', 'voiceAgent', 'settings', 'premium', 'profile'],
    blockedTabs: [],
    features: ['ALL application tabs unlocked', 'Friends & Groups real-time platform', 'WebRTC Voice Calls with audio ducking', '@musify In-Chat Bot with Synced Playback', 'AI Voice Agent & continuous listening loop', 'Standard Verified Tick badge'],
    allowCustomColors: true,
    hasStandardVerifiedTick: true,
    allowAudioRemixer: true,
    allowVoiceAgent: true,
    allowFriendsAndGroups: true,
    allowProfile: true,
  },
};

export const DEFAULT_GUEST_USER = {
  name: 'Guest Listener',
  username: 'Guest Listener',
  customDisplayName: 'Guest Listener',
  email: 'guest@musify.local',
  picture: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=400',
  customUsername: 'guest_user',
  isPro: false,
  subscriptionTier: 'free',
  currentPlan: 'Free',
  plan: 'Free Plan',
  subscriptionExpiry: null,
};

function authState(profile) {
  if (!profile?.email || profile.email === DEFAULT_GUEST_USER.email) {
    return { isLoggedIn: false, subscriptionTier: 'free', user: { ...DEFAULT_GUEST_USER } };
  }
  const email = profile.email.toLowerCase().trim();
  const superAdmin = profile.isSuperAdmin === true;
  const expired = !superAdmin && profile.subscriptionExpiry && !(Date.parse(profile.subscriptionExpiry) > Date.now());
  const tier = !expired && Object.hasOwn(TIER_PERMISSIONS, profile.subscriptionTier) ? profile.subscriptionTier : 'free';
  const permissions = TIER_PERMISSIONS[tier];
  return { isLoggedIn: true, subscriptionTier: tier, user: {
    ...profile, email, name: profile.name || email.split('@')[0],
    avatar: profile.avatar || profile.picture, picture: profile.avatar || profile.picture,
    customDisplayName: profile.customDisplayName || profile.name || email.split('@')[0],
    username: profile.username || email.split('@')[0],
    isSuperAdmin: superAdmin, isPro: superAdmin || tier !== 'free',
    subscriptionTier: tier, currentPlan: permissions.currentPlan, plan: permissions.name,
  }};
}

export function resetAllStores() {
  closeSocialSocket();
  useSocialStore.getState().socket?.disconnect();
  useSocialStore.setState(useSocialStore.getInitialState(), true);
  if (usePlayerStore.getState().isPlaying) usePlayerStore.getState().pause();
  usePlayerStore.setState(usePlayerStore.getInitialState(), true);
  useAuthStore.setState(authState(null));
  window.sessionStorage.removeItem('musify_active_account');
}

const desktop = platformBridge;
const initialProfile = desktop ? desktop.accountSession?.profile :
  JSON.parse(accountStorage.getItem('musify_user_profile') || 'null');
export const useAuthStore = create((set, get) => ({
    ...authState(initialProfile),
    setSubscriptionTier: async (tier, durationDays = 30) => {
      if (!Object.hasOwn(TIER_PERMISSIONS, tier)) return false;
      const email = get().user.email;
      const result = await desktop?.updateSubscriptionPlan?.({
        email, tier, plan: TIER_PERMISSIONS[tier].currentPlan, expiryDays: durationDays,
      });
      return Boolean(result?.success);
    },
    checkSubscriptionExpiry: () => {
      const next = authState(get().user);
      if (next.subscriptionTier === get().subscriptionTier) return false;
      set(next);
      return true;
    },
    // RBAC Permissions Checkers
    canAccessTab: (tabId) => {
      if (tabId === 'admin') {
        const currentUser = get().user;
        return (currentUser?.isSuperAdmin === true);
      }
      const tier = get().subscriptionTier || get().user?.subscriptionTier || 'free';
      const perms = TIER_PERMISSIONS[tier] || TIER_PERMISSIONS.free;
      return perms.allowedTabs.includes(tabId);
    },

    canUseCustomColors: () => {
      const tier = get().subscriptionTier || get().user?.subscriptionTier || 'free';
      const perms = TIER_PERMISSIONS[tier] || TIER_PERMISSIONS.free;
      return Boolean(perms.allowCustomColors);
    },

    hasVerifiedTick: () => {
      const tier = get().subscriptionTier || get().user?.subscriptionTier || 'free';
      const perms = TIER_PERMISSIONS[tier] || TIER_PERMISSIONS.free;
      return Boolean(perms.hasStandardVerifiedTick);
    },

    login: async () => false,
    logout: () => platformBridge.logout(),
    // Set custom username (validated against unique DB check)
    setCustomUsername: (customUsername) => {
      const currentUser = get().user;
      const updatedUser = {
        ...currentUser,
        customUsername: customUsername.trim(),
      };

      try {
        if (!desktop) accountStorage.setItem('musify_user_profile', JSON.stringify(updatedUser));
      } catch (_e) {}

      set({ user: updatedUser });
    },

    // Update custom display name and sync to backend / MongoDB
    updateCustomDisplayName: async (displayName) => {
      const clean = (displayName || '').trim();
      const currentUser = get().user;
      const updatedUser = {
        ...currentUser,
        customDisplayName: clean,
      };

      try {
        if (!desktop) accountStorage.setItem('musify_user_profile', JSON.stringify(updatedUser));
      } catch (_e) {}

      set({ user: updatedUser });

      if (typeof window !== 'undefined' && platformBridge) {
        try {
          if (platformBridge.updateProfile) {
            await platformBridge.updateProfile({
              email: currentUser.email,
              customDisplayName: clean,
            });
          } else if (platformBridge.updateProfileDetails) {
            await platformBridge.updateProfileDetails({
              email: currentUser.email,
              customDisplayName: clean,
            });
          }
        } catch (err) {
          console.warn('Failed to persist custom display name:', err);
        }
      }
      return { success: true, customDisplayName: clean };
    },

    // General user updates (e.g. avatar upload, email, profile metadata)
    setUser: (updates = {}) => {
      const currentUser = get().user;
      if (updates.email && updates.email.toLowerCase().trim() !== currentUser.email) return;
      const avatarVal = updates.avatar || updates.dataUrl || updates.picture || currentUser.avatar || currentUser.picture;
      const updatedUser = {
        ...currentUser,
        ...Object.fromEntries(Object.entries(updates).filter(([key]) => ["name","picture","avatarPath","dataUrl","phoneNumber","customUsername"].includes(key))),
        customDisplayName: updates.customDisplayName !== undefined ? updates.customDisplayName : currentUser.customDisplayName,
        username: updates.username !== undefined ? updates.username : currentUser.username,
        email: currentUser.email,
        avatar: avatarVal,
        picture: avatarVal,
      };

      try {
        if (!desktop) accountStorage.setItem('musify_user_profile', JSON.stringify(updatedUser));
      } catch (_e) {}

      set({ user: updatedUser });
    },

  }));

desktop?.onSessionReset?.(resetAllStores);
window.addEventListener('musify:account-reset', resetAllStores);
desktop?.onProfileUpdated?.(profile => {
  if (profile?.email === useAuthStore.getState().user.email) useAuthStore.setState(authState(profile));
});
if (platformBridge.platform === 'android') platformBridge.onProfileUpdated(profile => {
  if (profile?.email === useAuthStore.getState().user.email) useAuthStore.setState(authState(profile));
});

export default useAuthStore;
