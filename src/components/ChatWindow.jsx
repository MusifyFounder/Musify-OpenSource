import { platformBridge } from '../platform/platformBridge';
import React, { useState, useRef, useEffect, memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Send,
  MessageSquare,
  Bot,
  Music,
  Users,
  Phone,
  Radio,
  Sliders,
  Play,
  Pause,
  SkipForward,
  Headphones,
  SlidersHorizontal,
} from 'lucide-react';
import { useSocialStore } from '../store/useSocialStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useAuthStore } from '../store/useAuthStore';
import { useSpotify } from '../context/SpotifyContext';
import { useWebRTC } from '../hooks/useWebRTC';
import VerifiedTick, { StandardVerifiedTick } from './VerifiedTick';
import DynamicAvatar from './DynamicAvatar';
import appLogo from '../assets/app-logo.png';

const ChatWindow = memo(function ChatWindow({ onToggleMemberList, isMemberListOpen = true }) {
  const { activeChat, messages, sendMessage, socket } = useSocialStore(useShallow((state) => ({
    activeChat: state.activeChat,
    messages: state.messages,
    sendMessage: state.sendMessage,
    socket: state.socket,
  })));
  const { user, hasVerifiedTick } = useAuthStore(useShallow((state) => ({ user: state.user, hasVerifiedTick: state.hasVerifiedTick })));
  const { startCall: startWebRTCCall, callStatus, activeCall: webrtcCall } = useWebRTC();
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    handleNext,
    is8DActive,
    toggle8DAudio,
    applyFxPreset,
    searchYouTube,
  } = useSpotify();

  const [inputText, setInputText] = useState('');
  const [activeFilterName, setActiveFilterName] = useState('Flat');
  const messagesEndRef = useRef(null);

  const currentUserId = user?._id || user?.id || user?.customUsername || 'me';
  const currentUsername = user?.customDisplayName || user?.username || user?.customUsername || user?.name || user?.email?.split('@')[0] || 'you';

  // Scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages?.length]);

  // ==========================================
  // Task 1 & Task 2: Command Interception & Sync Emission
  // ==========================================
  const handleSend = async (e) => {
    if (e) e.preventDefault();
    const rawInput = inputText.trim();
    if (!rawInput) return;

    const lower = rawInput.toLowerCase();
    const isExactMusify = lower === '@musify';
    const isPlayCommand = lower.startsWith('play ');
    const isVcActive = callStatus === 'connected';

    // Task 1: If user types exactly @musify in ANY chat:
    // Prevent default sending. Inject persistent interactive bot system message into chat DOM.
    if (isExactMusify) {
      setInputText('');
      const botMsg = {
        _id: 'bot_prompt_' + Date.now(),
        senderId: {
          _id: 'musifyofficial',
          name: 'musifyofficial',
          customUsername: 'musifyofficial',
          picture: appLogo,
          isBot: true,
          isVerified: true,
        },
        content: 'Musify enabled now you can use: play <song name> command to play any song in your vc',
        timestamp: new Date(),
        isBotPrompt: true,
      };

      useSocialStore.setState((state) => ({
        messages: [...state.messages, botMsg],
      }));
      return;
    }

    // Task 2: Intercept any message starting with "play " (e.g., play Blinding Lights)
    if (isPlayCommand) {
      setInputText('');
      const query = rawInput.slice(5).trim();
      if (!query) return;

      try {
        // Fetch song metadata via existing music backend service
        let trackData = null;
        if (platformBridge?.searchYouTube) {
          const results = await platformBridge.searchYouTube(query);
          if (results && results.length > 0) {
            trackData = results[0];
          }
        }

        if (!trackData) {
          window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: 'No matching recording was found. Try a song title and artist.' }));
          return;
        }

        const targetRoom = webrtcCall?.roomId || activeChat?.id;

        // Emit special Socket.io event: socket.emit('vc:play-song', { roomId, trackData })
        if (socket && socket.connected) {
          socket.emit('vc:play-song', {
            roomId: targetRoom,
            trackData,
            songQuery: query,
          });
        } else {
          // Local sync playback fallback if socket offline
          usePlayerStore.getState().setTrack(trackData);
        }
      } catch (err) {
        console.warn('[ChatWindow] Error executing play command:', err);
      }
      return;
    }

    // Standard Chat Message
    sendMessage(rawInput);
    setInputText('');
  };

  if (!activeChat) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center h-full bg-theme-bg p-8 text-center select-none">
        <div className="h-16 w-16 rounded-xl bg-neutral-800 border border-neutral-700 flex items-center justify-center text-neutral-400 mb-4">
          <MessageSquare className="h-8 w-8" />
        </div>
        <h3 className="text-base font-semibold text-white mb-1">Select a Conversation</h3>
        <p className="text-xs text-neutral-400 max-w-sm leading-relaxed">
          Choose a friend from your list or join a group to start chatting and synchronizing Hi-Fi audio.
        </p>
      </div>
    );
  }

  const isGroup = activeChat.type === 'group' || !!activeChat.isGroup;
  const avatarSrc = activeChat.avatar || (isGroup ? appLogo : null);

  const isCallActiveInThisChat =
    callStatus === 'connected' &&
    (String(webrtcCall?.roomId) === String(activeChat.id) ||
      String(webrtcCall?.targetId) === String(activeChat.id));

  return (
    <div className="relative flex flex-1 flex-col h-full overflow-hidden bg-theme-bg text-neutral-100 select-none">
      {/* ==========================================
          TOP HEADER: ACTIVE CHAT INFO & ACTIONS
          ========================================== */}
      <div className="flex h-16 items-center justify-between border-b border-neutral-800 px-6 bg-theme-panel shrink-0">
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="relative shrink-0">
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={activeChat.name}
                className="h-10 w-10 rounded-lg object-cover border border-neutral-700"
                onError={(e) => {
                  e.currentTarget.src = appLogo;
                }}
              />
            ) : (
              <div className="h-10 w-10 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center font-semibold text-sm text-white">
                {activeChat.name?.charAt(0).toUpperCase()}
              </div>
            )}
            {!isGroup && (
              <div
                className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-theme-panel ${
                  activeChat.online ? 'bg-emerald-500' : 'bg-neutral-600'
                }`}
              />
            )}
          </div>

          <div className="overflow-hidden">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 truncate">
              {activeChat.name}
              {activeChat.isBot && <VerifiedTick className="h-3.5 w-3.5" />}
              {isGroup && (
                <span className="px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 text-[10px] font-medium text-neutral-300">
                  Group
                </span>
              )}
            </h3>
            <p className="text-[11px] text-neutral-400 tabular-nums truncate">
              {isGroup
                ? `${activeChat.members?.length || 1} members &bull; Synced Playback Enabled`
                : activeChat.online
                ? 'Active Now'
                : activeChat.customUsername
                ? `@${activeChat.customUsername}`
                : 'Offline'}
            </p>
          </div>
        </div>

        {/* Voice Call Trigger Header Button & Member List Toggle */}
        <div className="flex items-center gap-2">
          {isCallActiveInThisChat ? (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
              <Radio className="h-3.5 w-3.5" />
              <span>In Voice Call</span>
            </div>
          ) : (
            <button
              onClick={() => {
                if (isGroup) {
                  startWebRTCCall({
                    targetUserId: activeChat.id,
                    targetName: activeChat.name,
                    targetAvatar: avatarSrc,
                    roomId: activeChat.id,
                    isGroup: true,
                    groupName: activeChat.name,
                  });
                } else {
                  startWebRTCCall({
                    targetUserId: activeChat.id,
                    targetName: activeChat.name,
                    targetAvatar: avatarSrc,
                    roomId: `call_${[currentUserId, activeChat.id].sort().join('_')}`,
                    isGroup: false,
                  });
                }
              }}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors"
              title="Start Voice Call"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Start Voice Call</span>
            </button>
          )}

          {onToggleMemberList && (
            <button
              onClick={onToggleMemberList}
              className={`p-2 rounded-lg border transition-colors ${
                isMemberListOpen
                  ? 'bg-neutral-800 border-neutral-700 text-white '
                  : 'bg-transparent border-transparent text-neutral-400 hover:text-white hover:bg-neutral-800'
              }`}
              title={isMemberListOpen ? 'Hide Member List / Overview' : 'Show Member List / Overview'}
            >
              <Users className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* ==========================================
          MIDDLE: MESSAGE THREAD (FLAT DARK)
          ========================================== */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-3">
            <div className="h-12 w-12 rounded-xl bg-neutral-800 border border-neutral-700 flex items-center justify-center text-neutral-400">
              <MessageSquare className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-neutral-200">No messages yet</p>
            <p className="text-xs text-neutral-400 max-w-sm leading-relaxed">
              Say hello or type <code className="text-theme-accent tabular-nums">@musify</code> or{' '}
              <code className="text-emerald-400 tabular-nums">play &lt;song&gt;</code> in VC for 32-bit Hi-Fi sync!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const senderObj =
              typeof msg.senderId === 'object' && msg.senderId !== null
                ? msg.senderId
                : typeof msg.sender === 'object' && msg.sender !== null
                ? msg.sender
                : typeof msg.fromUser === 'object' && msg.fromUser !== null
                ? msg.fromUser
                : {};
            const senderIdVal = senderObj._id || msg.senderId || msg.userId;
            const localUserId = user?._id || user?.id || user?.googleId;
            const isMe =
              (localUserId && String(senderIdVal) === String(localUserId)) ||
              (currentUserId && String(senderIdVal) === String(currentUserId)) ||
              (senderObj.customUsername && senderObj.customUsername === currentUsername) ||
              (senderObj.email && senderObj.email === user?.email) ||
              senderIdVal === 'me' ||
              msg.isMe === true;
            const isBot =
              msg.isBotPrompt ||
              msg.isBotControl ||
              senderObj.isBot ||
              senderObj.customUsername === 'musifyofficial' ||
              senderObj.name === 'musifyofficial' ||
              senderObj.name === 'Musify Bot';

            // ----------------------------------------------------
            // Task 1: Special @musify Bot Message & Mini Control Panel
            // ----------------------------------------------------
            if (isBot) {
              return (
                <div
                  key={msg._id}
                  className="my-3 overflow-hidden rounded-xl border border-neutral-800 bg-theme-panel p-4 animate-fade-in"
                >
                  {/* Bot Header: musifyofficial with Theme Verified Tick */}
                  <div className="flex items-center justify-between border-b border-neutral-800 pb-3 mb-3">
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-7 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center text-theme-accent">
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                      <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                        musifyofficial
                        <VerifiedTick className="h-3.5 w-3.5" />
                      </span>
                      <span className="rounded-md bg-neutral-800 border border-neutral-700 px-1.5 py-0.5 text-[9px] tabular-nums font-semibold text-theme-accent">
                        VC BOT
                      </span>
                    </div>
                    <span className="text-[10px] tabular-nums text-neutral-400">
                      {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  {/* Message Body */}
                  <p className="text-xs text-neutral-200 leading-relaxed font-normal mb-3">
                    {msg.content || msg.text || 'Musify enabled now you can use: play <song name> command to play any song in your vc'}
                  </p>

                  {/* Task 1.3: Mini Music Control Panel Directly Beneath Bubble */}
                  <div className="rounded-lg bg-neutral-900 p-3 border border-neutral-800 space-y-2.5">
                    {/* Active Track Title Display */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 overflow-hidden">
                        <div className="h-8 w-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                          <Music className="h-4 w-4" />
                        </div>
                        <div className="overflow-hidden">
                          <span className="text-[9px] font-medium text-emerald-400 block">
                            Local P2P 32-Bit Hi-Fi Sync
                          </span>
                          <span className="text-xs font-semibold text-white truncate block">
                            {msg.songQuery || currentTrack?.name || currentTrack?.title || 'Synced Musify Audio'}
                          </span>
                        </div>
                      </div>

                      {/* Primary Play, Pause, Skip Controls */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Play Button */}
                        <button
                          onClick={() => {
                            usePlayerStore.getState().play();
                            if (togglePlay && !isPlaying) togglePlay();
                            if (socket && socket.connected) {
                              socket.emit('vc:play-song', {
                                roomId: webrtcCall?.roomId || activeChat?.id,
                                action: 'play',
                                trackData: currentTrack,
                              });
                            }
                          }}
                          className={`p-2 rounded-lg transition-colors ${
                            isPlaying
                              ? 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                              : 'bg-theme-accent text-neutral-950 font-semibold'
                          }`}
                          style={!isPlaying ? { backgroundColor: 'var(--theme-accent)' } : undefined}
                          title="Play"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>

                        {/* Pause Button */}
                        <button
                          onClick={() => {
                            usePlayerStore.getState().pause();
                            if (togglePlay && isPlaying) togglePlay();
                            if (socket && socket.connected) {
                              socket.emit('vc:play-song', {
                                roomId: webrtcCall?.roomId || activeChat?.id,
                                action: 'pause',
                              });
                            }
                          }}
                          className={`p-2 rounded-lg transition-colors ${
                            !isPlaying
                              ? 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                              : 'bg-neutral-800 border border-neutral-700 text-neutral-200 hover:bg-neutral-700'
                          }`}
                          title="Pause"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>

                        {/* Skip Button */}
                        <button
                          onClick={() => {
                            usePlayerStore.getState().skip();
                            if (handleNext) handleNext();
                            if (socket && socket.connected) {
                              socket.emit('vc:play-song', {
                                roomId: webrtcCall?.roomId || activeChat?.id,
                                action: 'skip',
                              });
                            }
                          }}
                          className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white transition-colors border border-neutral-700"
                          title="Skip Track"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Filter Toggles (8D Audio, Bass Boost, Lo-Fi, Club) */}
                    <div className="flex items-center gap-1.5 pt-2 border-t border-neutral-800 flex-wrap">
                      <span className="text-[10px] text-neutral-400 font-medium shrink-0 flex items-center gap-1 mr-1">
                        <SlidersHorizontal className="h-3 w-3" /> Filters:
                      </span>

                      {/* 8D Audio Toggle */}
                      <button
                        onClick={() => {
                          toggle8DAudio();
                          if (socket && socket.connected) {
                            socket.emit('vc:play-song', {
                              roomId: webrtcCall?.roomId || activeChat?.id,
                              action: 'filter',
                              filter: '8D Audio',
                            });
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors flex items-center gap-1 ${
                          is8DActive
                            ? 'bg-theme-accent text-neutral-950 font-semibold'
                            : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                        }`}
                        title="Toggle 8D Audio Spatial Sweeper"
                      >
                        <Headphones className="h-3 w-3" /> 8D Audio
                      </button>

                      {/* Bass Boost Toggle */}
                      <button
                        onClick={() => {
                          setActiveFilterName('Bass Boost');
                          applyFxPreset('Bass Boost');
                          usePlayerStore.getState().applyPreset('Bass Boost');
                          if (socket && socket.connected) {
                            socket.emit('vc:play-song', {
                              roomId: webrtcCall?.roomId || activeChat?.id,
                              action: 'filter',
                              filter: 'Bass Boost',
                            });
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                          activeFilterName === 'Bass Boost'
                            ? 'bg-neutral-700 text-white font-semibold'
                            : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                        }`}
                      >
                        Bass Boost
                      </button>

                      {/* Lo-Fi Warmth Toggle */}
                      <button
                        onClick={() => {
                          setActiveFilterName('Lo-Fi Warmth');
                          applyFxPreset('Lo-Fi Warmth');
                          usePlayerStore.getState().applyPreset('Lo-Fi Warmth');
                          if (socket && socket.connected) {
                            socket.emit('vc:play-song', {
                              roomId: webrtcCall?.roomId || activeChat?.id,
                              action: 'filter',
                              filter: 'Lo-Fi Warmth',
                            });
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                          activeFilterName === 'Lo-Fi Warmth'
                            ? 'bg-neutral-700 text-white font-semibold'
                            : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                        }`}
                      >
                        Lo-Fi
                      </button>

                      {/* Club Dance Toggle */}
                      <button
                        onClick={() => {
                          setActiveFilterName('Club Dance');
                          applyFxPreset('Club Dance');
                          usePlayerStore.getState().applyPreset('Club Dance');
                          if (socket && socket.connected) {
                            socket.emit('vc:play-song', {
                              roomId: webrtcCall?.roomId || activeChat?.id,
                              action: 'filter',
                              filter: 'Club Dance',
                            });
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                          activeFilterName === 'Club Dance'
                            ? 'bg-neutral-700 text-white font-semibold'
                            : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                        }`}
                      >
                        Club
                      </button>
                    </div>

                    {/* Quick Play Chips for the Bot */}
                    {msg.isBotPrompt && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-neutral-800">
                        <button
                          onClick={() => {
                            setInputText('play Blinding Lights');
                            setTimeout(() => {
                              const btn = document.getElementById('chat-send-btn');
                              if (btn) btn.click();
                            }, 50);
                          }}
                          className="px-2 py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 text-[10px] tabular-nums text-neutral-300 border border-neutral-700 flex items-center gap-1 transition-colors"
                        >
                          <Music className="h-2.5 w-2.5 text-theme-accent" /> play Blinding Lights
                        </button>
                        <button
                          onClick={() => {
                            setInputText('play Starboy');
                            setTimeout(() => {
                              const btn = document.getElementById('chat-send-btn');
                              if (btn) btn.click();
                            }, 50);
                          }}
                          className="px-2 py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 text-[10px] tabular-nums text-neutral-300 border border-neutral-700 flex items-center gap-1 transition-colors"
                        >
                          <Music className="h-2.5 w-2.5 text-theme-accent" /> play Starboy
                        </button>
                        <button
                          onClick={() => {
                            setInputText('play Lo-Fi Chill Beats');
                            setTimeout(() => {
                              const btn = document.getElementById('chat-send-btn');
                              if (btn) btn.click();
                            }, 50);
                          }}
                          className="px-2 py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 text-[10px] tabular-nums text-neutral-300 border border-neutral-700 flex items-center gap-1 transition-colors"
                        >
                          <Headphones className="h-2.5 w-2.5 text-theme-accent" /> play Lo-Fi Beats
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            // Normal User Message (Task 1: Right/Left Alignment & Real Metadata)
            const avatarUrl = isMe
              ? (user?.picture || user?.avatar || user?.avatarUrl)
              : (senderObj.picture || senderObj.avatar || senderObj.avatarUrl || senderObj.photoURL);

            const displayName = isMe
              ? 'You'
              : (senderObj.customDisplayName || (senderObj.customUsername ? `@${senderObj.customUsername}` : (senderObj.username || senderObj.name || 'User')));

            const hasVerified = isMe
              ? hasVerifiedTick()
              : Boolean(
                  senderObj.subscriptionTier === 'musify' ||
                  senderObj.isVerified ||
                  senderObj.hasVerifiedTick ||
                  senderObj.plan === 'Musify Plan'
                );

            return (
              <div
                key={msg._id || `msg-${msg.timestamp}`}
                className={`flex w-full ${isMe ? 'justify-end' : 'justify-start'} my-2.5`}
              >
                <div className={`flex items-end gap-2.5 max-w-[80%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                  {/* Sender Avatar with DynamicAvatar fallback */}
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      className="h-8 w-8 rounded-lg object-cover shrink-0 border border-neutral-700"
                      onError={(e) => {
                        e.currentTarget.src = appLogo;
                      }}
                    />
                  ) : (
                    <DynamicAvatar
                      username={displayName}
                      size="h-8 w-8"
                      className="rounded-lg shrink-0 text-xs font-semibold"
                    />
                  )}

                  {/* Bubble Container */}
                  <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`flex items-center gap-1.5 text-[10px] text-neutral-400 mb-1 ${
                        isMe ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span className="font-medium text-neutral-200 flex items-center gap-1">
                        {displayName}
                        {hasVerified && <StandardVerifiedTick className="h-3 w-3" />}
                      </span>
                      <span className="tabular-nums text-neutral-500">
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <div
                      className={`rounded-xl px-4 py-2.5 text-xs font-normal leading-relaxed break-words  ${
                        isMe
                          ? 'bg-neutral-700 text-white rounded-br-none'
                          : 'bg-neutral-800 text-neutral-200 border border-neutral-700/60 rounded-bl-none'
                      }`}
                    >
                      {msg.content || msg.text}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* ==========================================
          BOTTOM: MESSAGE INPUT BAR
          ========================================== */}
      <div className="p-4 border-t border-neutral-800 bg-theme-panel shrink-0">
        <div className="flex items-center gap-2 mb-2 overflow-x-auto pb-1 text-[11px]">
          <span className="text-[10px] text-neutral-400 font-medium">Quick:</span>
          <button
            onClick={() => setInputText('@musify')}
            className="px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-750 text-theme-accent border border-neutral-700 font-medium transition-colors"
          >
            @musify
          </button>
          <button
            onClick={() => setInputText('play ')}
            className="px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-750 text-emerald-400 border border-neutral-700 font-medium transition-colors"
          >
            play &lt;song&gt;
          </button>
        </div>

        <form onSubmit={handleSend} className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={`Message ${activeChat.name} or type '@musify' / 'play <song>'...`}
            className="flex-1 rounded-lg bg-neutral-900 border border-neutral-700 px-4 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-500 transition-colors"
          />
          <button
            id="chat-send-btn"
            type="submit"
            disabled={!inputText.trim()}
            className="h-9 w-9 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 flex items-center justify-center text-white disabled:opacity-40 disabled:pointer-events-none active:opacity-90 transition-colors shrink-0"
            title="Send Message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
});

export default ChatWindow;
