import React, { useState, useEffect, useMemo, memo } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import {
  Users,
  UserPlus,
  Plus,
  Check,
  X,
  Radio,
  Music,
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  Search,
  MessageSquare,
  Phone,
  VolumeX,
  Volume2,
  EyeOff,
  Eye,
  Trash2,
  Mic,
  MicOff,
  Headphones,
  Settings,
  Crown,
} from 'lucide-react';
import { useSocialStore } from '../store/useSocialStore';
import { useAuthStore } from '../store/useAuthStore';
import { useWebRTC } from '../hooks/useWebRTC';
import ChatWindow from './ChatWindow';
import VerifiedTick, { StandardVerifiedTick } from './VerifiedTick';
import DynamicAvatar from './DynamicAvatar';
import appLogo from '../assets/app-logo.png';
import { maskEmail } from '../utils/formatters';

const SocialView = memo(function SocialView() {
  const {
    friends,
    groups,
    friendRequests,
    activeChat,
    setActiveChat,
    isConnected,
    initSocket,
    sendFriendRequest,
    respondFriendRequest,
    createGroup,
    mutedFriends = [],
    ignoredFriends = [],
    blockedFriends = [],
    muteFriend,
    unmuteFriend,
    ignoreFriend,
    unignoreFriend,
    blockFriend,
    unblockFriend,
    deleteFriend,
  } = useSocialStore();

  const { user, isLoggedIn, hasVerifiedTick, subscriptionTier } = useAuthStore(useShallow((state) => ({
    user: state.user,
    isLoggedIn: state.isLoggedIn,
    hasVerifiedTick: state.hasVerifiedTick,
    subscriptionTier: state.subscriptionTier,
  })));
  const {
    startCall,
    isMuted,
    isDeafened,
    toggleMute,
    toggleDeafen,
    callStatus,
  } = useWebRTC();

  const [isMemberListOpen, setIsMemberListOpen] = useState(true);

  // Group Members Resolution for Right Sidebar
  const groupMembers = useMemo(() => {
    if (!activeChat || (!activeChat.isGroup && activeChat.type !== 'group')) return [];
    const rawMembers = activeChat.members || [];
    return rawMembers.map((m, idx) => {
      if (typeof m === 'object' && m !== null) {
        return m;
      }
      const foundFriend = friends.find((f) => (f._id || f.id) === m);
      if (foundFriend) return foundFriend;
      if (user && (user._id === m || user.id === m)) {
        return {
          _id: user._id || user.id,
          name: user.customDisplayName || user.name || 'You',
          customUsername: user.customUsername,
          picture: user.picture || user.avatar,
          online: true,
          subscriptionTier: user.subscriptionTier,
          isAdmin: activeChat.admins?.includes(m),
        };
      }
      return {
        _id: m,
        name: `Member ${idx + 1}`,
        customUsername: `user_${String(m).slice(-4)}`,
        online: false,
      };
    });
  }, [activeChat, friends, user]);

  // Task 2: Right-Click Context Menu State
  const [contextMenu, setContextMenu] = useState(null);

  // Left sidebar tab: 'friends' or 'groups'
  const [tabMode, setTabMode] = useState('friends');

  // Search filter
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [friendInput, setFriendInput] = useState('');
  const [friendFeedback, setFriendFeedback] = useState({ type: '', text: '' });

  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [selectedFriendsForGroup, setSelectedFriendsForGroup] = useState([]);

  // Close context menu on outside click or scroll or escape key
  useEffect(() => {
    if (!contextMenu) return;
    const handleClose = () => setContextMenu(null);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setContextMenu(null);
    };

    window.addEventListener('click', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  // Task 1.3: Initialize Socket connection when user logs in or mounts
  useEffect(() => {
    if (user) {
      initSocket(user);
    } else useSocialStore.getState().disconnectSocket();
  }, [user?.email, initSocket]);

  // Handle Add Friend Request Submit
  const handleAddFriendSubmit = async (e) => {
    e.preventDefault();
    const clean = friendInput.trim().replace(/^@/, '');
    if (!clean) return;

    const res = await sendFriendRequest(clean);
    if (res?.success) {
      setFriendFeedback({ type: 'success', text: res.message || `Friend request sent to @${clean}` });
      setFriendInput('');
      setTimeout(() => {
        setShowAddFriendModal(false);
        setFriendFeedback({ type: '', text: '' });
      }, 1400);
    } else {
      setFriendFeedback({ type: 'error', text: res?.error || 'Could not send friend request' });
    }
  };

  // Handle Create Group Submit
  const handleCreateGroupSubmit = async (e) => {
    e.preventDefault();
    const cleanName = groupNameInput.trim();
    if (!cleanName) return;

    // Use app-logo.png as placeholder avatar if none provided (Task 4)
    await createGroup(cleanName, appLogo, selectedFriendsForGroup);
    setGroupNameInput('');
    setSelectedFriendsForGroup([]);
    setShowCreateGroupModal(false);
  };

  const toggleSelectFriend = (friendId) => {
    setSelectedFriendsForGroup((prev) =>
      prev.includes(friendId) ? prev.filter((id) => id !== friendId) : [...prev, friendId]
    );
  };

  // Filtered lists
  const filteredFriends = friends.filter((f) => {
    const q = searchQuery.toLowerCase();
    return (
      (f.name || '').toLowerCase().includes(q) ||
      (f.customUsername || '').toLowerCase().includes(q) ||
      (f.email || '').toLowerCase().includes(q)
    );
  });

  const filteredGroups = groups.filter((g) => {
    const q = searchQuery.toLowerCase();
    return (g.name || '').toLowerCase().includes(q);
  });

  return (
    <div className="social-workspace relative flex h-full w-full overflow-hidden bg-theme-bg select-none" data-has-chat={Boolean(activeChat)}>
      {activeChat && <button className="social-back" onClick={() => setActiveChat(null)}>Back to friends & groups</button>}
      {/* ==========================================
          TASK 2: LEFT SIDEBAR (FRIENDS & GROUPS HUB)
          ========================================== */}
      <div className="social-directory flex w-72 flex-col border-r border-neutral-800 bg-theme-panel shrink-0">
        {/* Header with Title & Socket Status */}
        <div className="p-3.5 border-b border-neutral-800">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-[var(--theme-accent,#38bdf8)]" />
              Friends & Groups
            </h2>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 text-[10px] tabular-nums">
              <div
                className={`h-2 w-2 rounded-full ${
                  isConnected
                    ? 'bg-emerald-500'
                    : 'bg-amber-400'
                }`}
              />
              <span className="text-neutral-400">{isConnected ? 'Connected' : 'Connecting'}</span>
            </div>
          </div>

          {/* Tab Switcher: Friends vs Groups */}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-neutral-900 p-1 border border-neutral-800">
            <button
              onClick={() => setTabMode('friends')}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                tabMode === 'friends'
                  ? 'bg-neutral-800 text-white '
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Direct Messages ({friends.length})
            </button>
            <button
              onClick={() => setTabMode('groups')}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                tabMode === 'groups'
                  ? 'bg-neutral-800 text-white '
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Groups ({groups.length})
            </button>
          </div>

          {/* Search Bar */}
          <div className="relative mt-2.5">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${tabMode === 'friends' ? 'friends' : 'groups'}...`}
              className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-8 pr-3 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500 transition-colors"
            />
          </div>
        </div>

        {/* Pending Friend Requests Banner */}
        {friendRequests.length > 0 && (
          <div className="p-3 bg-neutral-800/80 border-b border-neutral-700">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-300 mb-2">
              <span className="flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5" />
                Friend Requests ({friendRequests.length})
              </span>
            </div>
            <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
              {friendRequests.map((req) => (
                <div
                  key={req._id || req.fromUser?._id}
                  className="flex items-center justify-between p-2 rounded-lg bg-neutral-900 border border-neutral-800 text-xs"
                >
                  <span className="font-semibold text-white truncate pr-2">
                    @{req.customUsername || req.fromUser?.customUsername || 'user'}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => respondFriendRequest(req._id || req.fromUser?._id, 'accept')}
                      className="p-1 rounded-md bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 transition-colors"
                      title="Accept"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => respondFriendRequest(req._id || req.fromUser?._id, 'decline')}
                      className="p-1 rounded-md bg-red-500/20 text-red-300 hover:bg-red-500/30 transition-colors"
                      title="Decline"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* List Content */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {tabMode === 'friends' ? (
            <>
              {/* Add Friend Header Button */}
              <div className="flex items-center justify-between px-2 py-1.5 text-[11px] font-semibold text-neutral-400">
                <span>Direct Messages</span>
                <button
                  onClick={() => setShowAddFriendModal(true)}
                  className="flex items-center gap-1 text-[var(--theme-accent,#38bdf8)] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add Friend
                </button>
              </div>

              {filteredFriends.length === 0 ? (
                <div className="p-4 text-center text-xs text-neutral-500">
                  No friends found. Click &quot;Add Friend&quot; to connect by username!
                </div>
              ) : (
                filteredFriends.map((friend) => {
                  const friendId = friend._id || friend.id || friend.customUsername;
                  const isSelected = activeChat?.type === 'friend' && String(activeChat?.id) === String(friendId);

                  return (
                    <div
                      key={friendId}
                      onClick={() =>
                        setActiveChat({
                          type: 'friend',
                          id: friendId,
                          name: friend.name || friend.customUsername,
                          avatar: friend.picture || friend.avatar,
                          customUsername: friend.customUsername,
                          online: friend.online,
                          isBot: friend.isBot,
                          currentUserId: user?._id || user?.id,
                          raw: friend,
                        })
                      }
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const menuWidth = 180;
                        const menuHeight = 310;
                        const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
                        const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
                        setContextMenu({ x, y, friend });
                      }}
                      className={`group relative flex items-center justify-between p-2.5 rounded-lg cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-neutral-800 text-white border border-neutral-700'
                          : 'hover:bg-neutral-800/60 text-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="relative shrink-0">
                          {friend.picture || friend.avatar ? (
                            <img
                              src={friend.picture || friend.avatar}
                              alt={friend.name}
                              className="h-9 w-9 rounded-lg object-cover border border-neutral-700"
                              onError={(e) => {
                                e.currentTarget.src = appLogo;
                              }}
                            />
                          ) : (
                            <DynamicAvatar
                              username={friend.name || friend.customUsername}
                              size="h-9 w-9"
                              className="rounded-lg text-xs font-semibold"
                            />
                          )}
                          <div
                            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-theme-panel ${
                              friend.online
                                ? 'bg-emerald-500'
                                : 'bg-neutral-600'
                            }`}
                          />
                        </div>

                        <div className="overflow-hidden">
                          <div className="text-xs font-semibold truncate flex items-center gap-1">
                            {friend.name || friend.customUsername}
                            {friend.isBot ? (
                              <VerifiedTick className="h-3 w-3" />
                            ) : (
                              (friend.subscriptionTier === 'musify' || friend.isVerified) && (
                                <StandardVerifiedTick className="h-3 w-3" />
                              )
                            )}
                          </div>
                          <div className="text-[10px] text-neutral-400 truncate tabular-nums">
                            {friend.online ? 'Active now' : `@${friend.customUsername || 'friend'}`}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          ) : (
            <>
              {/* Create Group Header Button */}
              <div className="flex items-center justify-between px-2 py-1.5 text-[11px] font-semibold text-neutral-400">
                <span>Groups & Channels</span>
                <button
                  onClick={() => setShowCreateGroupModal(true)}
                  className="flex items-center gap-1 text-[var(--theme-accent,#38bdf8)] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Create Group
                </button>
              </div>

              {filteredGroups.length === 0 ? (
                <div className="p-4 text-center text-xs text-neutral-500">
                  No groups yet. Click &quot;Create Group&quot; to start one!
                </div>
              ) : (
                filteredGroups.map((group) => {
                  const groupId = group._id || group.id;
                  const isSelected = activeChat?.type === 'group' && String(activeChat?.id) === String(groupId);
                  const groupAvatar = group.avatar || appLogo;

                  return (
                    <div
                      key={groupId}
                      onClick={() =>
                        setActiveChat({
                          type: 'group',
                          id: groupId,
                          name: group.name,
                          avatar: groupAvatar,
                          members: group.members,
                          admins: group.admins,
                          isGroup: true,
                          raw: group,
                        })
                      }
                      className={`group relative flex items-center justify-between p-2.5 rounded-lg cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-neutral-800 text-white border border-neutral-700'
                          : 'hover:bg-neutral-800/60 text-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <img
                          src={groupAvatar}
                          alt={group.name}
                          className="h-9 w-9 rounded-lg object-cover border border-neutral-700 shrink-0"
                          onError={(e) => {
                            e.currentTarget.src = appLogo;
                          }}
                        />
                        <div className="overflow-hidden">
                          <div className="text-xs font-semibold text-white truncate">{group.name}</div>
                          <div className="text-[10px] text-neutral-400 tabular-nums truncate">
                            {group.members?.length || 1} members
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Pinned Bottom User Bar */}
        <div className="flex items-center justify-between p-2.5 bg-theme-panel border-t border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5 overflow-hidden flex-1 min-w-0 pr-1">
            <div className="relative shrink-0">
              {user?.picture || user?.avatar ? (
                <img
                  src={user.picture || user.avatar}
                  alt={user.name || 'User'}
                  className="h-8 w-8 rounded-full object-cover border border-neutral-700"
                  onError={(e) => {
                    e.currentTarget.src = appLogo;
                  }}
                />
              ) : (
                <DynamicAvatar
                  username={user?.customDisplayName || user?.username || user?.name || 'Musify'}
                  size="h-8 w-8"
                  className="rounded-full text-xs font-semibold"
                />
              )}
              <div className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-theme-panel bg-emerald-500" />
            </div>

            <div className="overflow-hidden flex-1 min-w-0">
              <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                <span>{user?.customDisplayName || user?.username || user?.name || 'Musify User'}</span>
                {hasVerifiedTick() && <StandardVerifiedTick className="h-3 w-3 shrink-0" />}
              </div>
              <div className="text-[10px] text-neutral-400 tabular-nums truncate">
                @{user?.customUsername || user?.username || (user?.email ? maskEmail(user.email) : 'musify_user')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {/* Mic Toggle */}
            <button
              onClick={toggleMute}
              className={`p-1.5 rounded-lg transition-colors ${
                isMuted
                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
              }`}
              title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            >
              {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>

            {/* Deafen Toggle */}
            <button
              onClick={toggleDeafen}
              className={`p-1.5 rounded-lg transition-colors ${
                isDeafened
                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
              }`}
              title={isDeafened ? 'Undeafen Audio' : 'Deafen Audio'}
            >
              {isDeafened ? <VolumeX className="h-3.5 w-3.5" /> : <Headphones className="h-3.5 w-3.5" />}
            </button>

            {/* Settings Link */}
            <button
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('musify:navigate', {
                    detail: { tab: 'settings' },
                  })
                );
              }}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
              title="Musify Settings"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ==========================================
          TASK 3: CHAT AREA UI (CENTER)
          ========================================== */}
      <ChatWindow
        onToggleMemberList={() => setIsMemberListOpen(!isMemberListOpen)}
        isMemberListOpen={isMemberListOpen}
      />

      {/* ==========================================
          TASK 3: TOGGLEABLE RIGHT SIDEBAR (MEMBERS & USER PROFILE)
          ========================================== */}
      {isMemberListOpen && activeChat && (
        <div className="social-members flex w-64 flex-col border-l border-neutral-800 bg-theme-panel shrink-0 overflow-hidden select-none animate-fade-in">
          {activeChat.isGroup || activeChat.type === 'group' ? (
            // Group Member List (Member List)
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              <div className="text-[11px] font-semibold text-neutral-400 px-1 pt-1">
                Members &mdash; {groupMembers.length || activeChat.members?.length || 1}
              </div>

              {/* Online Section */}
              <div className="space-y-1">
                <div className="text-[10px] font-semibold text-emerald-400 px-1 flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Online &mdash;{' '}
                  {groupMembers.filter((m) => m.online !== false).length || 1}
                </div>

                {groupMembers
                  .filter((m) => m.online !== false)
                  .map((member, idx) => {
                    const mId = member._id || member.id || `online-${idx}`;
                    const isGroupAdmin =
                      member.isAdmin ||
                      (activeChat.admins && activeChat.admins.includes(mId)) ||
                      idx === 0;
                    const hasMemberVerified =
                      member.subscriptionTier === 'musify' ||
                      member.isVerified ||
                      member.plan === 'Musify Plan' ||
                      (member._id === user?._id && hasVerifiedTick());

                    return (
                      <div
                        key={mId}
                        className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-neutral-800/60 transition-colors cursor-pointer group"
                      >
                        <div className="relative shrink-0">
                          {member.picture || member.avatar ? (
                            <img
                              src={member.picture || member.avatar}
                              alt={member.name}
                              className="h-8 w-8 rounded-full object-cover border border-neutral-700"
                              onError={(e) => {
                                e.currentTarget.src = appLogo;
                              }}
                            />
                          ) : (
                            <DynamicAvatar
                              username={member.name || member.customUsername || 'Member'}
                              size="h-8 w-8"
                              className="rounded-full text-xs font-semibold"
                            />
                          )}
                          <div className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-theme-panel bg-emerald-500" />
                        </div>

                        <div className="overflow-hidden flex-1 min-w-0">
                          <div className="text-xs font-semibold text-neutral-200 group-hover:text-white truncate flex items-center gap-1">
                            <span>{member.name || member.customUsername || 'Member'}</span>
                            {hasMemberVerified && <StandardVerifiedTick className="h-3 w-3 shrink-0" />}
                          </div>
                          <div className="flex items-center gap-1 mt-0.5">
                            {isGroupAdmin ? (
                              <span className="flex items-center gap-0.5 px-1.5 py-0.2 rounded-md bg-amber-500/15 border border-amber-500/30 text-[9px] font-semibold text-amber-300">
                                <Crown className="h-2.5 w-2.5" /> Admin
                              </span>
                            ) : hasMemberVerified ? (
                              <span className="px-1.5 py-0.2 rounded-md bg-neutral-800 border border-neutral-700 text-[9px] font-semibold text-theme-accent">
                                Musify VIP
                              </span>
                            ) : (
                              <span className="text-[10px] text-neutral-500 tabular-nums truncate">
                                @{member.customUsername || 'member'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>

              {/* Offline Section */}
              {groupMembers.some((m) => m.online === false) && (
                <div className="space-y-1 pt-2 border-t border-neutral-800">
                  <div className="text-[10px] font-semibold text-neutral-500 px-1 flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-neutral-600" />
                    Offline &mdash; {groupMembers.filter((m) => m.online === false).length}
                  </div>

                  {groupMembers
                    .filter((m) => m.online === false)
                    .map((member, idx) => {
                      const mId = member._id || member.id || `offline-${idx}`;
                      return (
                        <div
                          key={mId}
                          className="flex items-center gap-2.5 p-2 rounded-lg opacity-60 hover:opacity-100 hover:bg-neutral-800/40 transition-colors cursor-pointer"
                        >
                          <div className="relative shrink-0">
                            {member.picture || member.avatar ? (
                              <img
                                src={member.picture || member.avatar}
                                alt={member.name}
                                className="h-8 w-8 rounded-full object-cover border border-neutral-700 grayscale"
                                onError={(e) => {
                                 e.currentTarget.src = appLogo;
                                }}
                              />
                            ) : (
                              <DynamicAvatar
                                username={member.name || member.customUsername || 'Member'}
                                size="h-8 w-8"
                                className="rounded-full text-xs font-semibold grayscale"
                              />
                            )}
                            <div className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-theme-panel bg-neutral-600" />
                          </div>

                          <div className="overflow-hidden flex-1 min-w-0">
                            <div className="text-xs font-medium text-neutral-300 truncate">
                              {member.name || member.customUsername || 'Member'}
                            </div>
                            <div className="text-[10px] text-neutral-500 tabular-nums truncate">
                              Offline
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          ) : (
            // Direct Message User Profile Overview (User Profile Card)
            <div className="flex-1 overflow-y-auto">
              {/* Profile Header Banner */}
              <div className="h-20 w-full bg-neutral-800 relative shrink-0 border-b border-neutral-700">
                <div className="absolute -bottom-7 left-4">
                  <div className="relative">
                    {activeChat.avatar ? (
                      <img
                        src={activeChat.avatar}
                        alt={activeChat.name}
                        className="h-16 w-16 rounded-full object-cover border-4 border-theme-panel"
                        onError={(e) => {
                          e.currentTarget.src = appLogo;
                        }}
                      />
                    ) : (
                      <DynamicAvatar
                        username={activeChat.name}
                        size="h-16 w-16"
                        className="rounded-full border-4 border-theme-panel text-lg font-semibold"
                      />
                    )}
                    <div
                      className={`absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-theme-panel ${
                        activeChat.online
                          ? 'bg-emerald-500'
                          : 'bg-neutral-600'
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* User Bio & Details */}
              <div className="pt-10 p-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 truncate">
                    <span>{activeChat.name}</span>
                    {activeChat.isBot ? (
                      <VerifiedTick className="h-3.5 w-3.5 text-theme-accent" />
                    ) : (
                      <StandardVerifiedTick className="h-3.5 w-3.5 text-theme-accent" />
                    )}
                  </h3>
                  <p className="text-xs text-neutral-400 tabular-nums mt-0.5">
                    @{activeChat.customUsername || activeChat.raw?.customUsername || 'friend'}
                  </p>
                </div>

                {/* Status Card */}
                <div className="p-3 rounded-lg bg-neutral-900 border border-neutral-800 space-y-2">
                  <div className="text-[10px] font-semibold text-neutral-400">
                    Musify Activity
                  </div>
                  <div className="flex items-center gap-2 text-xs text-emerald-400 font-medium">
                    <Music className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">
                      {activeChat.online ? 'Listening to Musify Hi-Fi' : 'Offline'}
                    </span>
                  </div>
                </div>

                {/* Badges */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-neutral-400">
                    Roles & Badges
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 text-[10px] font-semibold text-neutral-200 flex items-center gap-1">
                      <Crown className="h-3 w-3 text-amber-400" /> Musify VIP
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 text-[10px] font-semibold text-neutral-300">
                      Direct Friend
                    </span>
                  </div>
                </div>

                {/* Quick Action Button */}
                <button
                  onClick={() => {
                    startCall({
                      targetUserId: activeChat.id,
                      targetName: activeChat.name,
                      targetAvatar: activeChat.avatar,
                      roomId: `call_${[user?._id || user?.id || 'me', activeChat.id].sort().join('_')}`,
                      isGroup: false,
                    });
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-xs font-semibold transition-colors"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Start Voice Call</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==========================================
          MODAL: ADD FRIEND BY USERNAME
          ========================================== */}
      {showAddFriendModal && createPortal(
        <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/75 p-4 animate-fade-in select-none">
          <div role="dialog" aria-modal="true" aria-label="Add friend" className="w-full max-w-sm rounded-xl bg-theme-panel border border-neutral-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[var(--theme-accent,#38bdf8)]" />
                Add Friend
              </h3>
              <button
                onClick={() => {
                  setShowAddFriendModal(false);
                  setFriendFeedback({ type: '', text: '' });
                }}
                className="text-neutral-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-neutral-400">
              Enter their unique Musify username to send an instant friend request:
            </p>

            <form onSubmit={handleAddFriendSubmit} className="space-y-3">
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-neutral-500 text-xs tabular-nums">@</span>
                <input
                  type="text"
                  value={friendInput}
                  onChange={(e) => setFriendInput(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-7 pr-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                  autoFocus
                />
              </div>

              {friendFeedback.text && (
                <div
                  className={`text-xs p-2 rounded-lg font-medium ${
                    friendFeedback.type === 'error'
                      ? 'bg-red-500/10 border border-red-500/20 text-red-400'
                      : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                  }`}
                >
                  {friendFeedback.text}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddFriendModal(false)}
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!friendInput.trim()}
                  className="px-4 py-1.5 rounded-lg bg-theme-accent text-xs font-semibold text-neutral-950 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--theme-accent)' }}
                >
                  Send Request
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ==========================================
          MODAL: CREATE GROUP
          ========================================== */}
      {showCreateGroupModal && createPortal(
        <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/75 p-4 animate-fade-in select-none">
          <div role="dialog" aria-modal="true" aria-label="Create group" className="w-full max-w-md rounded-xl bg-theme-panel border border-neutral-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--theme-accent,#38bdf8)]" />
                Create New Group
              </h3>
              <button
                onClick={() => setShowCreateGroupModal(false)}
                className="text-neutral-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateGroupSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-neutral-300 block mb-1">Group Name</label>
                <input
                  type="text"
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  placeholder="e.g. Synthwave Audio Room"
                  className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-xs font-medium text-neutral-300 block mb-1">
                  Add Friends ({selectedFriendsForGroup.length} selected)
                </label>
                <div className="max-h-40 overflow-y-auto space-y-1.5 rounded-lg bg-neutral-900 p-2 border border-neutral-800">
                  {friends.length === 0 ? (
                    <div className="p-2 text-center text-xs text-neutral-500">No friends available to add.</div>
                  ) : (
                    friends.map((f) => {
                      const fId = f._id || f.id || f.customUsername;
                      const isSelected = selectedFriendsForGroup.includes(fId);

                      return (
                        <div
                          key={fId}
                          onClick={() => toggleSelectFriend(fId)}
                          className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs transition-colors ${
                            isSelected ? 'bg-neutral-800 border border-neutral-700' : 'hover:bg-neutral-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white">{f.name || f.customUsername}</span>
                            <span className="text-[10px] text-neutral-400 tabular-nums">@{f.customUsername}</span>
                          </div>
                          <div
                            className={`h-4 w-4 rounded border flex items-center justify-center ${
                              isSelected
                                ? 'bg-theme-accent border-theme-accent text-neutral-950 font-semibold'
                                : 'border-neutral-700'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateGroupModal(false)}
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!groupNameInput.trim()}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold text-neutral-950 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--theme-accent)' }}
                >
                  Create Group
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
      {/* ==========================================
          TASK 2: RIGHT-CLICK CONTEXT MENU FOR FRIENDS
          ========================================== */}
      {contextMenu && (
        <div
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          className="fixed z-50 w-44 rounded-lg border border-neutral-800 bg-theme-panel p-1.5 animate-in fade-in duration-100 select-none"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header with Friend Username */}
          <div className="px-2.5 py-1.5 border-b border-neutral-800 mb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white truncate max-w-[120px]">
              @{contextMenu.friend?.customUsername || contextMenu.friend?.name || 'friend'}
            </span>
            <span className="text-[9px] tabular-nums text-neutral-500">ACTIONS</span>
          </div>

          <div className="space-y-0.5">
            {/* 1. Message */}
            <button
              onClick={() => {
                const f = contextMenu.friend;
                const fId = f._id || f.id || f.customUsername;
                setActiveChat({
                  type: 'friend',
                  id: fId,
                  name: f.name || f.customUsername,
                  avatar: f.picture || f.avatar,
                  customUsername: f.customUsername,
                  online: f.online,
                  isBot: f.isBot,
                  currentUserId: user?._id || user?.id,
                  raw: f,
                });
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors text-left"
            >
              <MessageSquare className="h-3.5 w-3.5 text-theme-accent" />
              <span>Message</span>
            </button>

            {/* 2. Call */}
            <button
              onClick={() => {
                const f = contextMenu.friend;
                const fId = f._id || f.id || f.customUsername;
                startCall({
                  targetUserId: fId,
                  targetName: f.name || f.customUsername,
                  targetAvatar: f.picture || f.avatar,
                  roomId: `call_${[user?._id || user?.id || 'me', fId].sort().join('_')}`,
                  isGroup: false,
                });
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white hover:bg-emerald-500/20 text-left transition"
            >
              <Phone className="h-3.5 w-3.5 text-emerald-400" />
              <span>Call</span>
            </button>

            <div className="my-1 border-t border-white/5" />

            {/* 3. Mute */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                muteFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white hover:bg-white/10 transition text-left"
            >
              <VolumeX className="h-3.5 w-3.5 text-amber-400" />
              <span>Mute</span>
            </button>

            {/* 4. Unmute */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                unmuteFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white hover:bg-white/10 transition text-left"
            >
              <Volume2 className="h-3.5 w-3.5 text-amber-300" />
              <span>Unmute</span>
            </button>

            {/* 5. Ignore */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                ignoreFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white hover:bg-white/10 transition text-left"
            >
              <EyeOff className="h-3.5 w-3.5 text-slate-400" />
              <span>Ignore</span>
            </button>

            {/* 6. Unignore */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                unignoreFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white hover:bg-white/10 transition text-left"
            >
              <Eye className="h-3.5 w-3.5 text-slate-300" />
              <span>Unignore</span>
            </button>

            <div className="my-1 border-t border-white/5" />

            {/* 7. Block */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                blockFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-300 hover:text-rose-200 hover:bg-rose-500/20 transition text-left"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
              <span>Block</span>
            </button>

            {/* 8. Unblock */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                unblockFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/20 transition text-left"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Unblock</span>
            </button>

            <div className="my-1 border-t border-white/5" />

            {/* 9. Delete */}
            <button
              onClick={() => {
                const fId = contextMenu.friend._id || contextMenu.friend.id;
                deleteFriend(fId);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400 hover:text-red-300 hover:bg-red-500/20 transition text-left"
            >
              <Trash2 className="h-3.5 w-3.5 text-red-400" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

export default SocialView;
