import { platformBridge } from '../platform/platformBridge';
import { create } from 'zustand';
import { acquireSocialSocket } from '../services/socialSocket.mjs';
import appLogo from '../assets/app-logo.png';


export const useSocialStore = create((set, get) => ({
  friends: [],
  groups: [],
  friendRequests: [],
  activeChat: null,
  messages: [],
  mutedFriends: [],
  ignoredFriends: [],
  blockedFriends: [],
  socket: null,
  isConnected: false,
  isLoading: false,

  // ==========================================
  // Task 1: Socket Connection & Real-Time Listeners
  // ==========================================
  initSocket: async (userData) => {
    if (!platformBridge.socialUrl) return;
    const identity = userData?.email || platformBridge.accountSession.scope;
    if (get().socket && get().socketIdentity === identity) {
      if (!get().socket.connected && !get().socket.active) get().socket.connect();
      return;
    }
    get().disconnectSocket();
    const socketUrl = platformBridge.socialUrl;
    const user = userData || {};

    const socket = acquireSocialSocket({ key: identity, url: socketUrl,
      auth: async callback => { callback({ sessionToken: await platformBridge.getSessionToken() }); },
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      timeout: 10000,
    });

    // 1. Connection lifecycle
    socket.on('connect', () => {
      console.log('[SocialStore] Socket connected to:', socketUrl);
      set({ socket, isConnected: true });
      get().fetchFriendsAndGroups(user);
    });

    socket.on('disconnect', () => {
      console.log('[SocialStore] Socket disconnected');
      set({ isConnected: false });
    });

    socket.on('connect_error', (err) => {
      console.warn('[SocialStore] Socket connect error:', err.message);
      set({ isConnected: false });
    });

    // 2. Real-Time Listener: receive-message & chat:message
    const handleIncomingMessage = (message) => {
      const { activeChat, messages } = get();
      if (!message) return;

      const isCurrentChat =
        (activeChat?.type === 'group' && String(message.groupId) === String(activeChat?.id)) ||
        (activeChat?.type === 'friend' &&
          (String(message.senderId?._id || message.senderId) === String(activeChat?.id) ||
            String(message.receiverId?._id || message.receiverId) === String(activeChat?.id)));

      if (isCurrentChat) {
        // Prevent duplicate messages
        if (!messages.some((m) => String(m._id) === String(message._id))) {
          set({ messages: [...messages, message] });
        }
      }
    };

    socket.on('receive-message', handleIncomingMessage);
    socket.on('chat:message', handleIncomingMessage);

    // 3. Real-Time Listener: friend-request
    socket.on('friend-request', (requestData) => {
      console.log('[SocialStore] Received friend-request:', requestData);
      set((state) => ({
        friendRequests: [requestData, ...state.friendRequests],
      }));
    });

    // 4. Real-Time Listener: group-updated
    socket.on('group-updated', (updatedGroup) => {
      console.log('[SocialStore] Received group-updated:', updatedGroup);
      set((state) => ({
        groups: state.groups.map((g) => (String(g._id) === String(updatedGroup._id) ? { ...g, ...updatedGroup } : g)),
        activeChat:
          state.activeChat?.id === updatedGroup._id ? { ...state.activeChat, ...updatedGroup } : state.activeChat,
      }));
    });

    // 5. Presence detection
    socket.on('user:presence', ({ userId, username, online }) => {
      set((state) => ({
        friends: state.friends.map((f) =>
          String(f._id) === String(userId) || f.customUsername === username ? { ...f, online } : f
        ),
      }));
    });

    // 6. Task 3: Local Sync Playback Engine (Zero Quality Loss)
    // DO NOT route audio through WebRTC! Push trackData directly into usePlayerStore!
    // SocialProvider owns synchronized music commands on the shared connection.

    set({ socket, socketIdentity: identity });
  },

  disconnectSocket: () => {
    const { socket } = get();
    if (socket) {
      socket.removeAllListeners(); socket.disconnect();
      set({ socket: null, socketIdentity: null, isConnected: false, friends: [], groups: [], messages: [], activeChat: null });
    }
  },

  // ==========================================
  // Fetch Friends, Groups & Requests via IPC
  // ==========================================
  fetchFriendsAndGroups: async (user) => {
    const owner = get().socketIdentity;
    const userIdentifier = user?.email || user?._id || user?.customUsername;
    set({ isLoading: true });

    try {
      // 1. Fetch Friends List
      if (platformBridge?.getFriendsList) {
        const friendsRes = await platformBridge.getFriendsList(userIdentifier);
        if (get().socketIdentity !== owner) return;
        if (friendsRes?.success && Array.isArray(friendsRes.friends)) {
          set({ friends: friendsRes.friends });
        }
      }

      // 2. Fetch User Groups
      if (platformBridge?.getUserGroups) {
        const groupsRes = await platformBridge.getUserGroups(userIdentifier);
        if (get().socketIdentity !== owner) return;
        if (groupsRes?.success && Array.isArray(groupsRes.groups)) {
          set({ groups: groupsRes.groups });
        }
      }

      // 3. Fetch Friend Requests
      if (platformBridge?.getFriendRequests) {
        const reqsRes = await platformBridge.getFriendRequests(userIdentifier);
        if (get().socketIdentity !== owner) return;
        if (reqsRes?.success && Array.isArray(reqsRes.requests)) {
          set({ friendRequests: reqsRes.requests });
        }
      }
    } catch (e) {
      console.warn('[SocialStore] Fetch error:', e);
    } finally {
      if (get().socketIdentity === owner) set({ isLoading: false });
    }
  },

  // ==========================================
  // Active Chat Selection & Message Loading
  // ==========================================
  setActiveChat: async (chat) => {
    if (!chat) return;
    set({ activeChat: chat });

    // Join socket group room if it's a group
    const { socket } = get();
    if (chat.type === 'group' && socket) {
      socket.emit('group:join-room', { groupId: chat.id });
    }

    // Load conversation history via IPC if available
    if (platformBridge?.getMessages) {
      try {
        const filter = chat.type === 'group' ? { groupId: chat.id } : { user1Id: chat.currentUserId, user2Id: chat.id };
        const res = await platformBridge.getMessages(filter);
        if (res?.success && Array.isArray(res.messages) && res.messages.length > 0) {
          set({ messages: res.messages });
          return;
        }
      } catch (_e) {}
    }

    // Fallback default message if empty
    set({
      messages: [
        {
          _id: 'init_' + chat.id,
          senderId: {
            _id: 'musifyofficial',
            name: 'Musify Bot',
            customUsername: 'musifyofficial',
            picture: appLogo,
            isBot: true,
            isVerified: true,
          },
          content: `Connected to ${chat.name}. Type a message or '@musify play <song>' to sync playback!`,
          timestamp: new Date(),
          isBotPrompt: true,
        },
      ],
    });
  },

  // ==========================================
  // Send Message via Socket & IPC
  // ==========================================
  sendMessage: (content) => {
    const { activeChat, socket, messages } = get();
    if (!content || !content.trim() || !activeChat) return;

    const trimmed = content.trim();
    const payload = {
      content: trimmed,
      text: trimmed,
      receiverId: activeChat.type === 'friend' ? activeChat.id : null,
      groupId: activeChat.type === 'group' ? activeChat.id : null,
      timestamp: new Date(),
    };

    // Emit to Socket.io server
    if (socket && socket.connected) {
      socket.emit('send-message', payload);
    } else {
      // Optimistic local fallback
      const optimisticMsg = {
        _id: 'local_' + Date.now(),
        senderId: {
          _id: 'me',
          name: 'You',
          customUsername: 'you',
        },
        receiverId: payload.receiverId,
        groupId: payload.groupId,
        content: trimmed,
        timestamp: new Date(),
      };
      set({ messages: [...messages, optimisticMsg] });
    }

    // Also persist via IPC if available
    if (platformBridge?.sendMessage) {
      platformBridge.sendMessage(payload).catch((e) => console.warn('IPC sendMessage warning:', e));
    }
  },

  // ==========================================
  // Social Actions (Friend Requests & Groups)
  // ==========================================
  sendFriendRequest: async (targetUsername) => {
    const clean = (targetUsername || '').trim().replace(/^@/, '');
    if (!clean) return { success: false, error: 'Username required' };

    try {
      if (platformBridge?.sendFriendRequest) {
        const res = await platformBridge.sendFriendRequest({ targetUsername: clean });
        return res;
      }
      const { socket } = get();
      if (socket) {
        socket.emit('send-friend-request', { targetUsername: clean });
        return { success: true, message: `Friend request sent to @${clean}` };
      }
    } catch (e) {
      return { success: false, error: e.message };
    }
    return { success: true, message: `Request sent to @${clean}` };
  },

  respondFriendRequest: async (requesterId, action) => {
    try {
      if (platformBridge?.respondFriendRequest) {
        await platformBridge.respondFriendRequest({ requesterId, action });
      }
      set((state) => ({
        friendRequests: state.friendRequests.filter(
          (r) => String(r._id) !== String(requesterId) && String(r.fromUser?._id) !== String(requesterId)
        ),
      }));
      get().fetchFriendsAndGroups();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  },

  createGroup: async (name, avatar, members = []) => {
    const cleanName = (name || '').trim();
    if (!cleanName) return { success: false, error: 'Group name required' };

    const groupPayload = {
      name: cleanName,
      avatar: avatar || appLogo,
      members,
    };

    try {
      if (platformBridge?.createGroup) {
        const res = await platformBridge.createGroup(groupPayload);
        if (res?.success && res.group) {
          set((state) => ({
            groups: [res.group, ...state.groups],
          }));
          get().setActiveChat({
            type: 'group',
            id: res.group._id,
            name: res.group.name,
            avatar: res.group.avatar || appLogo,
            members: res.group.members,
            isGroup: true,
          });
          return { success: true, group: res.group };
        }
      }
    } catch (e) {
      return { success: false, error: e.message };
    }

    // Local fallback
    const newLocalGroup = {
      _id: 'grp_' + Date.now(),
      name: cleanName,
      avatar: avatar || appLogo,
      members: members.length > 0 ? members : ['You'],
      admins: ['You'],
      createdAt: new Date().toISOString(),
    };

    set((state) => ({
      groups: [newLocalGroup, ...state.groups],
    }));

    get().setActiveChat({
      type: 'group',
      id: newLocalGroup._id,
      name: newLocalGroup.name,
      avatar: newLocalGroup.avatar,
      members: newLocalGroup.members,
      isGroup: true,
    });

    return { success: true, group: newLocalGroup };
  },

  // ==========================================
  // Task 2: Friend Context Menu Actions
  // ==========================================
  muteFriend: (friendId) => {
    set((state) => ({
      mutedFriends: state.mutedFriends.includes(friendId) ? state.mutedFriends : [...state.mutedFriends, friendId],
    }));
  },

  unmuteFriend: (friendId) => {
    set((state) => ({
      mutedFriends: state.mutedFriends.filter((id) => id !== friendId),
    }));
  },

  ignoreFriend: (friendId) => {
    set((state) => ({
      ignoredFriends: state.ignoredFriends.includes(friendId) ? state.ignoredFriends : [...state.ignoredFriends, friendId],
    }));
  },

  unignoreFriend: (friendId) => {
    set((state) => ({
      ignoredFriends: state.ignoredFriends.filter((id) => id !== friendId),
    }));
  },

  blockFriend: async (friendId) => {
    set((state) => ({
      blockedFriends: state.blockedFriends.includes(friendId) ? state.blockedFriends : [...state.blockedFriends, friendId],
    }));
    try {
      if (platformBridge?.blockFriend) {
        await platformBridge.blockFriend({ friendId });
      }
      const { socket } = get();
      if (socket) {
        socket.emit('friend:block', { targetUserId: friendId });
      }
    } catch (_e) {}
  },

  unblockFriend: async (friendId) => {
    set((state) => ({
      blockedFriends: state.blockedFriends.filter((id) => id !== friendId),
    }));
    try {
      if (platformBridge?.unblockFriend) {
        await platformBridge.unblockFriend({ friendId });
      }
      const { socket } = get();
      if (socket) {
        socket.emit('friend:unblock', { targetUserId: friendId });
      }
    } catch (_e) {}
  },

  deleteFriend: async (friendId) => {
    // 1. Optimistic removal from store
    set((state) => ({
      friends: state.friends.filter((f) => String(f._id || f.id) !== String(friendId)),
      activeChat:
        state.activeChat?.id === friendId && state.activeChat?.type === 'friend' ? null : state.activeChat,
    }));

    // 2. Call IPC / Socket if available
    try {
      if (platformBridge?.removeFriend) {
        await platformBridge.removeFriend({ friendId });
      }
      const { socket } = get();
      if (socket) {
        socket.emit('friend:remove', { targetUserId: friendId });
      }
    } catch (err) {
      console.warn('[SocialStore] Error deleting friend:', err);
    }
  },
}));
