import React, { useState, useRef, useEffect, memo } from 'react';
import {
  Users,
  UserPlus,
  Phone,
  PhoneCall,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Plus,
  MessageSquare,
  Send,
  Check,
  X,
  Music,
  Headphones,
  Bot,
  Sliders,
  Play,
  Pause,
  SkipForward,
  Radio,
  Share2,
  ShieldCheck,
  UserCheck,
  Info,
} from 'lucide-react';
import { useSocial } from '../context/SocialContext';
import { useSpotify } from '../context/SpotifyContext';
import VerifiedTick from './VerifiedTick';

const SocialTab = memo(function SocialTab() {
  const {
    isConnected,
    friends,
    incomingRequests,
    outgoingRequests,
    groups,
    allUsers,
    activeChat,
    setActiveChat,
    messagesByRoom,
    activeCall,
    syncedVcTrack,
    startCall,
    endCall,
    sendMessage,
    sendVcControl,
    sendFriendRequest,
    respondFriendRequest,
    createGroup,
    currentUsername,
    currentDisplayName,
    currentUserAvatar,
  } = useSocial();

  const { isPlaying, togglePlay, handleNext, is8DActive, toggle8DAudio, applyFxPreset, currentTrack } = useSpotify();

  // Tab mode for sidebar: 'friends' or 'groups'
  const [sidebarMode, setSidebarMode] = useState('friends');
  const [inputText, setInputText] = useState('');
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [addFriendInput, setAddFriendInput] = useState('');
  const [addFriendFeedback, setAddFriendFeedback] = useState({ type: '', message: '' });

  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedGroupMembers, setSelectedGroupMembers] = useState([]);

  const messagesEndRef = useRef(null);

  // Derive current room ID for chat
  const currentRoomId = activeChat.type === 'group'
    ? activeChat.id
    : `dm_${[currentUsername, activeChat.id].sort().join('_')}`;

  const currentMessages = messagesByRoom[currentRoomId] || [];

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentMessages.length]);

  // Find active chat target details
  const activeFriend = activeChat.type === 'friend'
    ? friends.find((f) => f.username === activeChat.id) || { username: activeChat.id, name: activeChat.id }
    : null;

  const activeGroup = activeChat.type === 'group'
    ? groups.find((g) => g.id === activeChat.id) || { id: activeChat.id, name: 'Group' }
    : null;

  const handleSendMessage = (e) => {
    if (e) e.preventDefault();
    if (!inputText.trim()) return;
    sendMessage(currentRoomId, inputText);
    setInputText('');
  };

  const handleSendFriendRequest = (e) => {
    e.preventDefault();
    const target = addFriendInput.trim().toLowerCase();
    if (!target) return;
    if (target === currentUsername) {
      setAddFriendFeedback({ type: 'error', message: 'You cannot add yourself' });
      return;
    }
    sendFriendRequest(target);
    setAddFriendFeedback({ type: 'success', message: `Friend request sent to @${target}` });
    setAddFriendInput('');
    setTimeout(() => {
      setShowAddFriendModal(false);
      setAddFriendFeedback({ type: '', message: '' });
    }, 1500);
  };

  const handleCreateGroup = (e) => {
    e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    createGroup(name, '', selectedGroupMembers);
    setNewGroupName('');
    setSelectedGroupMembers([]);
    setShowCreateGroupModal(false);
  };

  const toggleSelectMember = (username) => {
    setSelectedGroupMembers((prev) =>
      prev.includes(username) ? prev.filter((u) => u !== username) : [...prev, username]
    );
  };

  const isCallActiveInThisChat =
    (activeCall.status === 'connected' || activeCall.status === 'calling') &&
    (activeCall.roomId === currentRoomId || activeCall.chatId === activeChat.id);

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-theme-bg text-neutral-100">
      {/* ==========================================
          LEFT SUB-NAVBAR: FRIENDS & GROUPS LIST
          ========================================== */}
      <div className="flex w-72 flex-col border-r border-neutral-800 bg-theme-panel">
        {/* Header & Status Indicator */}
        <div className="p-4 border-b border-neutral-800">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-[var(--theme-accent,#38bdf8)]" />
              Friends & Groups
            </h2>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 text-[10px] tabular-nums">
              <div
                className={`h-2 w-2 rounded-full ${
                  isConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span className="text-neutral-400">{isConnected ? 'Online' : 'Connecting'}</span>
            </div>
          </div>

          {/* User profile tag */}
          <div className="flex items-center gap-2.5 p-2 rounded-lg bg-neutral-900 border border-neutral-800">
            {currentUserAvatar ? (
              <img src={currentUserAvatar} alt={currentDisplayName} className="h-8 w-8 rounded-lg object-cover" />
            ) : (
              <div className="h-8 w-8 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-xs text-white">
                {currentDisplayName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="overflow-hidden flex-1">
              <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                {currentDisplayName}
                <VerifiedTick className="h-3 w-3" />
              </div>
              <div className="text-[10px] text-neutral-400 tabular-nums truncate">@{currentUsername}</div>
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-neutral-900 p-1 border border-neutral-800">
            <button
              onClick={() => setSidebarMode('friends')}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                sidebarMode === 'friends'
                  ? 'bg-neutral-800 text-white font-semibold'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Friends ({friends.length})
            </button>
            <button
              onClick={() => setSidebarMode('groups')}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                sidebarMode === 'groups'
                  ? 'bg-neutral-800 text-white font-semibold'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              Groups ({groups.length})
            </button>
          </div>
        </div>

        {/* Incoming Friend Requests Alert Banner */}
        {incomingRequests.length > 0 && (
          <div className="p-3 bg-neutral-900 border-b border-neutral-800">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-300 mb-2">
              <span className="flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-theme-accent" />
                Requests ({incomingRequests.length})
              </span>
            </div>
            <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
              {incomingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-neutral-800 border border-neutral-700 text-xs"
                >
                  <div className="overflow-hidden pr-2">
                    <span className="font-semibold text-white block truncate">
                      @{req.fromUsername}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => respondFriendRequest(req.id, 'accept')}
                      className="p-1 rounded-md bg-emerald-950/60 text-emerald-400 hover:bg-emerald-900/60 border border-emerald-800/60 transition-colors"
                      title="Accept"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => respondFriendRequest(req.id, 'decline')}
                      className="p-1 rounded-md bg-rose-950/60 text-rose-400 hover:bg-rose-900/60 border border-rose-800/60 transition-colors"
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
          {sidebarMode === 'friends' ? (
            <>
              <div className="flex items-center justify-between px-2 py-1.5 text-[11px] font-semibold text-neutral-400">
                <span>Direct Messages</span>
                <button
                  onClick={() => setShowAddFriendModal(true)}
                  className="flex items-center gap-1 text-[var(--theme-accent,#38bdf8)] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add Friend
                </button>
              </div>

              {friends.length === 0 ? (
                <div className="p-4 text-center text-xs text-neutral-500">
                  No friends added yet. Click &quot;Add Friend&quot; to connect by username!
                </div>
              ) : (
                friends.map((friend) => {
                  const isActive = activeChat.type === 'friend' && activeChat.id === friend.username;
                  return (
                    <div
                      key={friend.username}
                      onClick={() => setActiveChat({ id: friend.username, type: 'friend' })}
                      className={`group relative flex items-center justify-between p-2.5 rounded-lg cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-neutral-800 text-white border border-neutral-700'
                          : 'hover:bg-neutral-800/60 text-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div className="relative shrink-0">
                          {friend.avatar ? (
                            <img src={friend.avatar} alt={friend.name} className="h-9 w-9 rounded-lg object-cover" />
                          ) : (
                            <div className="h-9 w-9 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-xs text-white">
                              {(friend.name || friend.username).charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div
                            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-theme-panel ${
                              friend.online ? 'bg-emerald-400' : 'bg-neutral-600'
                            }`}
                          />
                        </div>
                        <div className="overflow-hidden">
                          <div className="text-xs font-semibold truncate flex items-center gap-1 text-white">
                            {friend.name || friend.username}
                            {friend.isBot && <VerifiedTick className="h-3 w-3" />}
                          </div>
                          {friend.currentTrack ? (
                            <div className="text-[10px] text-[var(--theme-accent,#38bdf8)] flex items-center gap-1 truncate">
                              <Music className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{friend.currentTrack.title}</span>
                            </div>
                          ) : (
                            <div className="text-[10px] text-neutral-400 truncate">
                              {friend.online ? 'Active now' : 'Offline'}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Quick Call Icon */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          startCall(friend.username, false);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg bg-neutral-700 hover:bg-neutral-600 text-neutral-200 transition-colors shrink-0"
                        title="Start Voice Call"
                      >
                        <Phone className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between px-2 py-1.5 text-[11px] font-semibold text-neutral-400">
                <span>Voice & Text Groups</span>
                <button
                  onClick={() => setShowCreateGroupModal(true)}
                  className="flex items-center gap-1 text-[var(--theme-accent,#38bdf8)] hover:underline"
                >
                  <Plus className="h-3 w-3" /> New Group
                </button>
              </div>

              {groups.map((group) => {
                const isActive = activeChat.type === 'group' && activeChat.id === group.id;
                const hasActiveVc = group.vcParticipants && group.vcParticipants.length > 0;

                return (
                  <div
                    key={group.id}
                    onClick={() => setActiveChat({ id: group.id, type: 'group' })}
                    className={`group relative flex items-center justify-between p-2.5 rounded-lg cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-neutral-800 text-white border border-neutral-700'
                        : 'hover:bg-neutral-800/60 text-neutral-300'
                    }`}
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <div className="relative shrink-0">
                        {group.avatar ? (
                          <img src={group.avatar} alt={group.name} className="h-9 w-9 rounded-lg object-cover" />
                        ) : (
                          <div className="h-9 w-9 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-xs text-white">
                            {group.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        {hasActiveVc && (
                          <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 border-2 border-theme-panel" />
                        )}
                      </div>
                      <div className="overflow-hidden">
                        <div className="text-xs font-semibold truncate text-white">{group.name}</div>
                        <div className="text-[10px] text-neutral-400 flex items-center gap-1 truncate">
                          {hasActiveVc ? (
                            <span className="text-emerald-400 font-semibold flex items-center gap-1">
                              <Radio className="h-2.5 w-2.5" /> {group.vcParticipants.length} in VC
                            </span>
                          ) : (
                            `${group.members?.length || 1} members`
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        startCall(group.name, true, group.id);
                      }}
                      className="p-1.5 rounded-lg bg-neutral-700 hover:bg-neutral-600 text-neutral-200 transition-colors shrink-0 text-[10px] font-semibold flex items-center gap-1"
                    >
                      <Radio className="h-3 w-3 text-emerald-400" /> Join VC
                    </button>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* ==========================================
          MAIN AREA: ACTIVE CHAT & @musify BOT PANEL
          ========================================== */}
      <div className="flex flex-1 flex-col overflow-hidden bg-theme-bg">
        {/* Chat Room Header */}
        <div className="flex h-16 items-center justify-between border-b border-neutral-800 px-6 bg-theme-panel">
          <div className="flex items-center gap-3 overflow-hidden">
            {activeChat.type === 'friend' ? (
              <>
                <div className="relative">
                  {activeFriend?.avatar ? (
                    <img
                      src={activeFriend.avatar}
                      alt={activeFriend.name}
                      className="h-10 w-10 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-white">
                      {(activeFriend?.name || activeChat.id).charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div
                    className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-theme-panel ${
                      activeFriend?.online ? 'bg-emerald-400' : 'bg-neutral-600'
                    }`}
                  />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    {activeFriend?.name || activeFriend?.username}
                    {activeFriend?.isBot && <VerifiedTick className="h-3.5 w-3.5" />}
                  </h3>
                  <p className="text-[11px] text-neutral-400 tabular-nums">
                    {activeFriend?.currentTrack ? (
                      <span className="text-[var(--theme-accent,#38bdf8)] flex items-center gap-1">
                        <Music className="h-3 w-3" /> Listening to {activeFriend.currentTrack.title}
                      </span>
                    ) : (
                      `@${activeFriend?.username}`
                    )}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="h-10 w-10 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-white">
                  {activeGroup?.name?.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    {activeGroup?.name}
                    <span className="px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 text-[10px] font-normal text-neutral-300">
                      Group Chat & VC
                    </span>
                  </h3>
                  <p className="text-[11px] text-neutral-400 tabular-nums">
                    {activeGroup?.members?.length || 1} members &bull; Hi-Fi P2P Music Sync Enabled
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Voice Call Actions Header */}
          <div className="flex items-center gap-3">
            {isCallActiveInThisChat ? (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-800/60 text-emerald-400 text-xs font-semibold">
                <div className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>Connected in VC</span>
                <button
                  onClick={endCall}
                  className="ml-2 p-1 rounded-md bg-rose-950/60 border border-rose-800/60 text-rose-400 hover:bg-rose-900/60 transition-colors"
                  title="Disconnect"
                >
                  <PhoneOff className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => {
                  if (activeChat.type === 'friend') {
                    startCall(activeFriend.username, false);
                  } else {
                    startCall(activeGroup.name, true, activeGroup.id);
                  }
                }}
                className="flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition-colors"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>{activeChat.type === 'group' ? 'Join Group VC' : 'Start Voice Call'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Message Thread */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {currentMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-3">
              <div className="h-12 w-12 rounded-lg bg-neutral-900 flex items-center justify-center text-neutral-400 border border-neutral-800">
                <MessageSquare className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-neutral-300">Start the conversation</p>
              <p className="text-xs text-neutral-500 max-w-sm">
                Mention <code className="text-[var(--theme-accent,#38bdf8)] tabular-nums">@musify</code> or type{' '}
                <code className="text-emerald-400 tabular-nums">play &lt;song&gt;</code> to synchronize Hi-Fi local
                playback for everyone in your VC!
              </p>
            </div>
          ) : (
            currentMessages.map((msg) => {
              const isMe = msg.sender.username === currentUsername;
              const isBot = msg.sender.isBot || msg.sender.username === 'musifyofficial';

              // ----------------------------------------------------
              // Render @musify Bot Message (Special Rich UI Card)
              // ----------------------------------------------------
              if (isBot) {
                return (
                  <div
                    key={msg.id}
                    className="my-3 overflow-hidden rounded-xl border border-neutral-800 bg-theme-panel p-4 animate-fade-in"
                  >
                    {/* Bot Header */}
                    <div className="flex items-center justify-between border-b border-neutral-800 pb-3 mb-3">
                      <div className="flex items-center gap-2">
                        <div className="h-7 w-7 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center text-[var(--theme-accent,#38bdf8)]">
                          <Bot className="h-3.5 w-3.5" />
                        </div>
                        <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                          musifyofficial
                          <VerifiedTick className="h-3.5 w-3.5" />
                        </span>
                        <span className="rounded-md bg-neutral-800 border border-neutral-700 px-1.5 py-0.5 text-[9px] tabular-nums font-semibold text-neutral-300">
                          VC BOT
                        </span>
                      </div>
                      <span className="text-[10px] tabular-nums text-neutral-400">
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    {/* Bot Text Message */}
                    <p className="text-xs text-neutral-200 leading-relaxed font-normal mb-3">
                      {msg.text}
                    </p>

                    {/* If Bot Prompt Guide: Show quick command buttons */}
                    {msg.isBotPrompt && (
                      <div className="flex flex-wrap gap-2 pt-1 border-t border-neutral-800">
                        <button
                          onClick={() => sendMessage(currentRoomId, 'play Blinding Lights')}
                          className="px-2.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-[11px] tabular-nums text-[var(--theme-accent,#38bdf8)] border border-neutral-800 flex items-center gap-1 transition-colors"
                        >
                          <Music className="h-3 w-3" /> play Blinding Lights
                        </button>
                        <button
                          onClick={() => sendMessage(currentRoomId, 'play Starboy')}
                          className="px-2.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-[11px] tabular-nums text-[var(--theme-accent,#38bdf8)] border border-neutral-800 flex items-center gap-1 transition-colors"
                        >
                          <Music className="h-3 w-3" /> play Starboy
                        </button>
                        <button
                          onClick={() => sendMessage(currentRoomId, 'play Lo-Fi Beats to Relax')}
                          className="px-2.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-[11px] tabular-nums text-[var(--theme-accent,#38bdf8)] border border-neutral-800 flex items-center gap-1 transition-colors"
                        >
                          <Headphones className="h-3 w-3" /> play Lo-Fi Beats
                        </button>
                      </div>
                    )}

                    {/* If Bot Control / Playback Active: Rich Inline Control Panel */}
                    {(msg.isBotControl || syncedVcTrack) && (
                      <div className="mt-3 rounded-lg bg-neutral-900 p-3 border border-neutral-800">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2.5 overflow-hidden">
                            <div className="h-9 w-9 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center shrink-0">
                              <Music className="h-4 w-4 text-white" />
                            </div>
                            <div className="overflow-hidden">
                              <span className="text-[10px] font-medium text-emerald-400 block">
                                Synced 32-bit Hi-Fi Playback
                              </span>
                              <p className="text-xs font-semibold text-white truncate">
                                {msg.songQuery || syncedVcTrack?.query || currentTrack?.title || 'Synchronized Track'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            {/* Play/Pause Button */}
                            <button
                              onClick={() => {
                                togglePlay();
                                sendVcControl('toggle-play');
                              }}
                              className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white transition-colors"
                              title="Play / Pause Sync"
                            >
                              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            </button>

                            {/* Skip Track Button */}
                            <button
                              onClick={() => {
                                handleNext();
                                sendVcControl('skip');
                              }}
                              className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white transition-colors"
                              title="Skip Track Sync"
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Inline DJ & 8D Audio Filters for the VC */}
                        <div className="flex items-center gap-2 pt-2 border-t border-neutral-800">
                          <span className="text-[10px] text-neutral-400 font-medium shrink-0 flex items-center gap-1">
                            <Sliders className="h-3 w-3" /> VC FX:
                          </span>

                          <button
                            onClick={() => {
                              toggle8DAudio();
                              sendVcControl('toggle-8d');
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors flex items-center gap-1 ${
                              is8DActive
                                ? 'bg-cyan-600 text-white'
                                : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                            }`}
                          >
                            <Headphones className="h-3 w-3" /> 8D Audio
                          </button>

                          <button
                            onClick={() => {
                              applyFxPreset('Bass Boost');
                              sendVcControl('preset', { presetName: 'Bass Boost' });
                            }}
                            className="px-2 py-1 rounded-md text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 transition-colors"
                          >
                            Bass Boost
                          </button>

                          <button
                            onClick={() => {
                              applyFxPreset('Lo-Fi Warmth');
                              sendVcControl('preset', { presetName: 'Lo-Fi Warmth' });
                            }}
                            className="px-2 py-1 rounded-md text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 transition-colors"
                          >
                            Lo-Fi
                          </button>

                          <button
                            onClick={() => {
                              applyFxPreset('Club Dance');
                              sendVcControl('preset', { presetName: 'Club Dance' });
                            }}
                            className="px-2 py-1 rounded-md text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 transition-colors"
                          >
                            Club
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              // Normal User Message
              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-3 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  {/* Sender Avatar */}
                  {msg.sender.avatar ? (
                    <img
                      src={msg.sender.avatar}
                      alt={msg.sender.name}
                      className="h-8 w-8 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="h-8 w-8 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-xs text-white shrink-0">
                      {(msg.sender.name || msg.sender.username).charAt(0).toUpperCase()}
                    </div>
                  )}

                  {/* Message Bubble */}
                  <div className={`max-w-[75%] space-y-1 ${isMe ? 'items-end' : 'items-start'}`}>
                    <div className={`flex items-center gap-2 text-[10px] text-neutral-400 ${isMe ? 'justify-end' : 'justify-start'}`}>
                      <span className="font-medium text-neutral-300">
                        {isMe ? 'You' : msg.sender.name || msg.sender.username}
                      </span>
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <div
                      className={`rounded-xl px-4 py-2.5 text-xs font-normal leading-relaxed break-words  ${
                        isMe
                          ? 'bg-neutral-700 text-white rounded-tr-none'
                          : 'bg-neutral-800 text-neutral-100 border border-neutral-700/60 rounded-tl-none'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Chat Input & Quick Command Chips */}
        <div className="p-4 border-t border-neutral-800 bg-theme-panel">
          {/* Quick command pills */}
          <div className="flex items-center gap-2 mb-2 overflow-x-auto pb-1 text-[11px]">
            <span className="text-[10px] text-neutral-400 font-medium">Quick:</span>
            <button
              onClick={() => setInputText('@musify ')}
              className="px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-cyan-300 border border-neutral-700 font-medium transition-colors"
            >
              @musify
            </button>
            <button
              onClick={() => setInputText('play ')}
              className="px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-emerald-300 border border-neutral-700 font-medium transition-colors"
            >
              play &lt;song&gt;
            </button>
            <button
              onClick={() => {
                if (activeChat.type === 'friend') startCall(activeFriend.username, false);
                else startCall(activeGroup.name, true, activeGroup.id);
              }}
              className="px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-emerald-400 border border-neutral-700 font-semibold transition-colors flex items-center gap-1"
            >
              <Phone className="h-2.5 w-2.5" /> Call VC
            </button>
          </div>

          <form onSubmit={handleSendMessage} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Type a message or '@musify play <song>'..."
              className="flex-1 rounded-lg bg-neutral-900 border border-neutral-700 px-4 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500 transition-colors"
            />
            <button
              type="submit"
              disabled={!inputText.trim()}
              className="h-9 w-9 rounded-lg bg-theme-accent flex items-center justify-center text-neutral-950 disabled:opacity-40 disabled:pointer-events-none hover:brightness-110 active:brightness-95 transition-colors shrink-0"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>

      {/* ==========================================
          MODAL: ADD FRIEND BY USERNAME
          ========================================== */}
      {showAddFriendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-fade-in">
          <div className="w-full max-w-sm rounded-xl bg-theme-panel border border-neutral-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[var(--theme-accent,#38bdf8)]" />
                Add Friend
              </h3>
              <button
                onClick={() => {
                  setShowAddFriendModal(false);
                  setAddFriendFeedback({ type: '', message: '' });
                }}
                className="text-neutral-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-neutral-400">
              Enter their unique Musify username to send an instant friend request:
            </p>

            <form onSubmit={handleSendFriendRequest} className="space-y-3">
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-neutral-500 text-xs tabular-nums">@</span>
                <input
                  type="text"
                  value={addFriendInput}
                  onChange={(e) => setAddFriendInput(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-lg bg-neutral-900 border border-neutral-700 pl-7 pr-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                  autoFocus
                />
              </div>

              {addFriendFeedback.message && (
                <div
                  className={`text-xs p-2 rounded-lg font-medium ${
                    addFriendFeedback.type === 'error'
                      ? 'bg-rose-950/40 border border-rose-800/60 text-rose-300'
                      : 'bg-emerald-950/40 border border-emerald-800/60 text-emerald-300'
                  }`}
                >
                  {addFriendFeedback.message}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddFriendModal(false)}
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!addFriendInput.trim()}
                  className="px-4 py-1.5 rounded-lg bg-theme-accent text-xs font-semibold text-neutral-950 disabled:opacity-50 transition-colors hover:brightness-110 active:brightness-95"
                >
                  Send Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==========================================
          MODAL: CREATE GROUP
          ========================================== */}
      {showCreateGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-fade-in">
          <div className="w-full max-w-md rounded-xl bg-theme-panel border border-neutral-800 p-6 space-y-4">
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

            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-neutral-300 block mb-1">Group Name</label>
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="e.g. Synthwave Enthusiasts"
                  className="w-full rounded-lg bg-neutral-900 border border-neutral-700 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-xs font-medium text-neutral-300 block mb-1">
                  Add Friends ({selectedGroupMembers.length} selected)
                </label>
                <div className="max-h-40 overflow-y-auto space-y-1.5 rounded-lg bg-neutral-900 p-2 border border-neutral-800">
                  {friends.length === 0 ? (
                    <div className="p-2 text-center text-xs text-neutral-500">No friends available to add.</div>
                  ) : (
                    friends.map((f) => {
                      const isSelected = selectedGroupMembers.includes(f.username);
                      return (
                        <div
                          key={f.username}
                          onClick={() => toggleSelectMember(f.username)}
                          className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs transition-colors ${
                            isSelected ? 'bg-neutral-800 border border-neutral-700' : 'hover:bg-neutral-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white">{f.name || f.username}</span>
                            <span className="text-[10px] text-neutral-400 tabular-nums">@{f.username}</span>
                          </div>
                          <div
                            className={`h-4 w-4 rounded-md border flex items-center justify-center ${
                              isSelected
                                ? 'bg-theme-accent border-theme-accent text-neutral-950 font-semibold'
                                : 'border-neutral-700'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3" />}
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
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newGroupName.trim()}
                  className="px-4 py-1.5 rounded-lg bg-theme-accent text-xs font-semibold text-neutral-950 disabled:opacity-50 transition-colors hover:brightness-110 active:brightness-95"
                >
                  Create Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});

export default SocialTab;
