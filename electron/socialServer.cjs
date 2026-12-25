const { VOICE_EVENTS, voiceIceServers, installVoiceSignaling } = require('./voiceSignaling.cjs');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');
const mongoDb = require('./mongoDb.cjs');
const { User, Group, Message } = require('./models/index.cjs');

const DEFAULT_PORT = 3457;
let server = null;
let io = null;
let activePort = DEFAULT_PORT;
let voiceService;

/**
 * Task 2: Google OAuth Token Verification
 * Verifies that the connecting socket has a verified Google OAuth token or verified Google identity.
 */
async function verifyGoogleOAuthUser(authData) {
  if (!authData) return null;

  const idToken = authData.token || authData.idToken || authData.id_token;
  const accessToken = authData.accessToken || authData.access_token;
  const userData = authData.user || {};

  // 1. Verify via Google ID Token (Google OAuth Tokeninfo API)
  if (idToken && typeof idToken === 'string') {
    try {
      const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (res.ok) {
        const info = await res.json();
        if (info?.email && String(info.email_verified) === 'true') {
          return {
            email: info.email.toLowerCase(),
            name: info.name || userData.name || 'Google User',
            picture: info.picture || userData.picture || '',
            googleId: info.sub,
          };
        }
      }
    } catch (_e) {}

  }

  // 2. Verify via Google Access Token (Google Userinfo API)
  if (accessToken && typeof accessToken === 'string') {
    try {
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const info = await res.json();
        if (info?.email && String(info.email_verified) === 'true') {
          return {
            email: info.email.toLowerCase(),
            name: info.name || userData.name || 'Google User',
            picture: info.picture || userData.picture || '',
            googleId: info.sub,
          };
        }
      }
    } catch (_e) {}
  }

  return null;
}

// Active connected sockets map: socketId -> { user, userId, username }
const connectedSockets = new Map();
// Active VC rooms: roomId -> Map(socketId -> participantData)
const vcRooms = new Map();
// Current synced track per VC room: roomId -> trackMetadata
const syncedTracksByRoom = new Map();

function initSocialServer(port = DEFAULT_PORT, authenticateAdmin = () => null, app = null, desktopUser = () => null, options = {}) {
  if (server) {
    return Promise.resolve(activePort);
  }

  return new Promise((resolve) => {
    server = options.httpServer || http.createServer(async (req, res) => {
      // CORS configuration
      const origin = req.headers.origin || '*';
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-email');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.url === '/health' || req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', port: activePort, connectedClients: connectedSockets.size }));
        return;
      }

      // ==========================================
      // Task 4: Administrator access required
      // ==========================================
      const urlPath = req.url.split('?')[0];

      if (urlPath === '/admin/users' && req.method === 'GET') {
        const callerEmail = authenticateAdmin(req.headers.authorization);
        if (!callerEmail || !mongoDb.isSuperAdminEmail(callerEmail)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '403 Forbidden: Developer access strictly required' }));
          return;
        }
        const result = await mongoDb.getAllUsers(app, callerEmail);
        res.writeHead(result.success ? 200 : 403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        return;
      }

      if (urlPath === '/admin/update-plan' && req.method === 'PUT') {
        const callerEmail = authenticateAdmin(req.headers.authorization);
        if (!callerEmail || !mongoDb.isSuperAdminEmail(callerEmail)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '403 Forbidden: Developer access strictly required' }));
          return;
        }
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const payload = JSON.parse(body || '{}');
            const result = await mongoDb.adminUpdateUserPlan(app, callerEmail, payload);
            res.writeHead(result.success ? 200 : 400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result));
          } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: e.message }));
          }
        });
        return;
      }

      if (urlPath === '/admin/toggle-ban' && req.method === 'PUT') {
        const callerEmail = authenticateAdmin(req.headers.authorization);
        if (!callerEmail || !mongoDb.isSuperAdminEmail(callerEmail)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '403 Forbidden: Developer access strictly required' }));
          return;
        }
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const payload = JSON.parse(body || '{}');
            const result = await mongoDb.adminToggleUserBan(app, callerEmail, payload);
            res.writeHead(result.success ? 200 : 400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result));
          } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: e.message }));
          }
        });
        return;
      }

      // DELETE /admin/remove-user/:userId or DELETE /admin/remove-user
      if ((urlPath.startsWith('/admin/remove-user') || urlPath === '/admin/delete-user') && req.method === 'DELETE') {
        const callerEmail = authenticateAdmin(req.headers.authorization);
        if (!callerEmail || !mongoDb.isSuperAdminEmail(callerEmail)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '403 Forbidden: Developer access strictly required' }));
          return;
        }

        const pathParts = urlPath.split('/').filter(Boolean);
        const urlUserId = pathParts.length >= 3 ? pathParts[2] : null;

        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const payload = JSON.parse(body || '{}');
            const targetUserId = urlUserId || payload.targetUserId || payload.userId;
            const targetEmail = payload.targetEmail || payload.email;

            const result = await mongoDb.adminRemoveUser(app, callerEmail, { targetUserId, targetEmail });
            res.writeHead(result.success ? 200 : (result.statusCode || 400), { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result));
          } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: e.message }));
          }
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });

    io = new Server(server, {
      cors: {
        origin: options.origins || ['http://localhost:5173', 'http://127.0.0.1:5173', 'https://localhost'],
        methods: ['GET', 'POST', 'PUT'],
      },
      pingTimeout: 30000,
      pingInterval: 10000,
    });

    // ==========================================
    // Task 2: Socket.io Authentication Middleware
    // Ensure only verified Google OAuth users can establish a connection
    // ==========================================
    voiceService = installVoiceSignaling(io, {
      areFriends: async (own, target) => mongoDb.mongoose.Types.ObjectId.isValid(target) && !!await User.exists({ _id: own, friends: target }),
      isGroupMember: async (own, group) => !!await Group.exists({ _id: group, members: own }),
      iceServers: options.voiceIce || (() => voiceIceServers()),
    });

    io.use(async (socket, next) => {
      try {
        const authData = socket.handshake.auth || {};
        const verifiedGoogleUser = await desktopUser(authData.sessionToken);

        if (!verifiedGoogleUser) {
          console.warn('[SocialServer] Socket rejected: Missing or invalid Google OAuth verification');
          return next(new Error('Authentication error: Verified Google OAuth required'));
        }

        // Look up or upsert user in MongoDB Atlas
        let userDoc = null;
        if (mongoDb.isDbConnected()) {
          try {
            userDoc = await User.findOne({ email: verifiedGoogleUser.email });
            if (userDoc && userDoc.isBanned) {
              console.warn(`[SocialServer] Socket rejected: Banned user ${userDoc.email}`);
              return next(new Error('Authentication error: This account has been suspended by an administrator.'));
            }
            if (!userDoc) {
              const defaultUsername = verifiedGoogleUser.email
                .split('@')[0]
                .toLowerCase()
                .replace(/[^a-z0-9_]/g, '_');

              userDoc = await User.create({
                email: verifiedGoogleUser.email,
                name: verifiedGoogleUser.name,
                username: verifiedGoogleUser.name || defaultUsername,
                customDisplayName: verifiedGoogleUser.name || defaultUsername,
                picture: verifiedGoogleUser.picture,
                googleId: verifiedGoogleUser.googleId,
                customUsername: defaultUsername,
                isPro: true,
                friends: [],
                friendRequests: [],
              });
            } else {
              if (verifiedGoogleUser.googleId) userDoc.googleId = verifiedGoogleUser.googleId;
              if (verifiedGoogleUser.picture && !userDoc.picture) userDoc.picture = verifiedGoogleUser.picture;
              if (!userDoc.username) userDoc.username = verifiedGoogleUser.name || userDoc.name;
              if (!userDoc.customDisplayName) userDoc.customDisplayName = userDoc.name || verifiedGoogleUser.name || '';
              await userDoc.save();
            }
          } catch (dbErr) {
            console.warn('[SocialServer] DB user query notice:', dbErr.message);
          }
        }

        // If DB not connected, create a valid memory representation with ObjectId
        if (!userDoc) {
          const providedId = verifiedGoogleUser._id;
          const validObjectId = providedId && mongoDb.mongoose.Types.ObjectId.isValid(providedId)
            ? new mongoDb.mongoose.Types.ObjectId(providedId)
            : new mongoDb.mongoose.Types.ObjectId();

          userDoc = {
            _id: validObjectId,
            email: verifiedGoogleUser.email,
            name: verifiedGoogleUser.name,
            picture: verifiedGoogleUser.picture,
            customUsername: verifiedGoogleUser.email.split('@')[0],
            friends: [],
            friendRequests: [],
          };
        }

        socket.user = userDoc;
        socket.userId = userDoc._id.toString();
        socket.username = userDoc.customUsername || userDoc.name;
        console.log(`[SocialServer] Authenticated Google user: ${userDoc.email} (ID: ${socket.userId})`);
        return next();
      } catch (err) {
        console.error('[SocialServer] Socket auth error:', err);
        return next(new Error('Internal authentication error'));
      }
    });

    // ==========================================
    // Task 2: Core Room-Joining Logic Upon Connection
    // 1. Join user's personal room (userId)
    // 2. Join rooms for every groupId they belong to
    // ==========================================
    io.on('connection', async (socket) => {
      const userId = socket.userId;
      const user = socket.user;
      let packetWindow = Date.now(), packetCount = 0, voicePacketCount = 0;
      socket.use(async ([event, payload = {}], next) => {
        try {
          const verified = await desktopUser(event === 'session:refresh' ? payload.sessionToken : socket.handshake.auth.sessionToken);
          if (!verified || verified.email !== user.email) throw Error('Session expired.');
          if (event === 'session:refresh') socket.handshake.auth.sessionToken = payload.sessionToken;
          if (Date.now() - packetWindow > 60000) { packetWindow = Date.now(); packetCount = 0; voicePacketCount = 0; }
          if ((VOICE_EVENTS.has(event) ? ++voicePacketCount > 480 : ++packetCount > 180) || JSON.stringify(payload).length > 100000) throw Error('Too many requests.');
          const inspect = value => { if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { if (key.startsWith('$') || key.includes('.') || ['__proto__','constructor','prototype'].includes(key)) throw Error('Invalid fields.'); inspect(child); } };
          inspect(payload);
          if (payload.groupId && (!mongoDb.mongoose.Types.ObjectId.isValid(payload.groupId) || !await Group.exists({ _id: payload.groupId, members: user._id }))) throw Error('Group access denied.');
          if (!VOICE_EVENTS.has(event) && payload.roomId && !socket.rooms.has(payload.roomId)) {
            const groupRoom = mongoDb.mongoose.Types.ObjectId.isValid(payload.roomId) && await Group.exists({ _id: payload.roomId, members: user._id });
            const callRoom = typeof payload.roomId === 'string' && payload.roomId.startsWith('call_') && payload.roomId.split('_').includes(userId);
            if (!groupRoom && !callRoom) throw Error('Room access denied.');
          }
          next();
        } catch (error) { next(error); }
      });

      socket.on('session:refresh', (_payload, ack) => { if (typeof ack === 'function') ack({ success: true }); });
      socket.on('error', error => { socket.emit('vc:error', { error: error.message }); if (error.message === 'Session expired.') socket.disconnect(true); });

      connectedSockets.set(socket.id, {
        userId,
        username: socket.username,
        email: user.email,
        name: user.name,
        picture: user.picture,
      });

      // 1. Core room-joining logic: User's personal room
      socket.join(userId);
      voiceService.attach(socket);
      socket.emit('social:identity', { userId });
      console.log(`[SocialServer] User ${userId} (${user.email}) joined personal direct room: ${userId}`);

      // 2. Core room-joining logic: Join all group rooms where user is a member
      if (mongoDb.isDbConnected()) {
        try {
          const userGroups = await Group.find({ members: user._id });
          for (const group of userGroups) {
            const groupRoomId = group._id.toString();
            socket.join(groupRoomId);
            console.log(`[SocialServer] User ${userId} auto-joined group room: ${groupRoomId} (${group.name})`);
          }
        } catch (grpErr) {
          console.warn('[SocialServer] Error querying group rooms:', grpErr.message);
        }
      }

      // Broadcast user online presence to friends
      io.emit('user:presence', {
        userId,
        username: socket.username,
        online: true,
      });

      // ==========================================
      // Direct 1-on-1 and Group Chat Messaging
      // (Supports both 'send-message' & 'chat:send-message')
      // ==========================================
      const handleSendMessageEvent = async (payload) => {
        const content = payload?.content || payload?.text;
        const receiverId = payload?.receiverId;
        const groupId = payload?.groupId;

        if (!content || !content.trim()) return;

        try {
          // Save message to MongoDB
          const saveRes = await mongoDb.saveMessage({
            senderId: userId,
            receiverId: receiverId || null,
            groupId: groupId || null,
            content: content.trim(),
          });

          if (!saveRes.success) return;
          const messageObj = saveRes.message || {
            _id: new mongoDb.mongoose.Types.ObjectId().toString(),
            senderId: {
              _id: userId,
              name: user.name,
              customUsername: socket.username,
              picture: user.picture,
            },
            receiverId,
            groupId,
            content: content.trim(),
            timestamp: new Date(),
          };

          if (groupId) {
            // Broadcast to the group room
            io.to(groupId.toString()).emit('receive-message', messageObj);
            io.to(groupId.toString()).emit('chat:message', messageObj);
          } else if (receiverId) {
            // Direct 1-on-1: send to receiver's personal room and sender's personal room
            io.to(receiverId.toString()).emit('receive-message', messageObj);
            io.to(receiverId.toString()).emit('chat:message', messageObj);
            io.to(userId).emit('receive-message', messageObj);
            io.to(userId).emit('chat:message', messageObj);
          }

          // Check for @musify bot commands
          handleBotCommands(content.trim(), groupId || receiverId, socket);
        } catch (err) {
          console.error('[SocialServer] Send message error:', err);
        }
      };

      socket.on('send-message', handleSendMessageEvent);
      socket.on('chat:send-message', handleSendMessageEvent);

      // Friend Request socket notifications
      socket.on('send-friend-request', async ({ targetUsername, targetUserId }) => {
        try {
          const res = await mongoDb.sendFriendRequest(userId, targetUsername || targetUserId);
          if (res.success && res.targetId) {
            io.to(res.targetId.toString()).emit('friend-request', {
              fromUser: {
                _id: userId,
                name: user.name,
                customUsername: socket.username,
                picture: user.picture,
              },
              timestamp: new Date(),
            });
          }
          socket.emit('friend-request-sent', res);
        } catch (e) {
          socket.emit('friend-request-error', { error: e.message });
        }
      });

      // Friend removal & status events
      socket.on('friend:remove', async ({ targetUserId }) => {
        try {
          await mongoDb.removeFriend(userId, targetUserId);
          if (targetUserId) {
            io.to(targetUserId.toString()).emit('friend:removed', { removedBy: userId });
          }
          socket.emit('friend:removed', { friendId: targetUserId });
        } catch (_e) {}
      });

      socket.on('friend:block', ({ targetUserId }) => {
        socket.emit('friend:blocked', { friendId: targetUserId });
      });

      socket.on('friend:unblock', ({ targetUserId }) => {
        socket.emit('friend:unblocked', { friendId: targetUserId });
      });

      socket.on('friend:mute', ({ targetUserId }) => {
        socket.emit('friend:muted', { friendId: targetUserId });
      });

      socket.on('friend:unmute', ({ targetUserId }) => {
        socket.emit('friend:unmuted', { friendId: targetUserId });
      });

      // Group update broadcast
      socket.on('group-update', ({ groupId, group }) => {
        if (groupId) {
          io.to(groupId.toString()).emit('group-updated', group || { _id: groupId });
        }
      });

      // Dynamic Group Room Join (when creating or added to group)
      socket.on('group:join-room', ({ groupId }) => {
        if (groupId) {
          socket.join(groupId.toString());
          console.log(`[SocialServer] User ${userId} joined room for group: ${groupId}`);
        }
      });

      // ==========================================
      // WebRTC Signaling & Voice Calls (Task 1)
      // ==========================================
      // Voice rooms and signaling are authorized by voiceSignaling.cjs.
      socket.on('vc:play-song', (payload) => {
        const roomId = payload?.roomId;
        if (!roomId) return;

        const trackData = payload.trackData;
        const songTitle = trackData?.name || trackData?.title || payload.songQuery || 'Track';

        const syncPayload = {
          roomId: roomId.toString(),
          trackData: trackData || null,
          songQuery: songTitle,
          requestedBy: socket.username || socket.user?.name || 'User',
          timestamp: Date.now(),
        };

        // Broadcast vc:play-song event to all users in that specific VC room
        io.to(roomId.toString()).emit('vc:play-song', syncPayload);

        // Also inject bot confirmation message to the chat
        const botConfirm = {
          _id: 'bot_sync_' + Date.now(),
          senderId: {
            _id: 'musifyofficial',
            name: 'musifyofficial',
            customUsername: 'musifyofficial',
            picture: '',
            isBot: true,
            isVerified: true,
          },
          content: `Now synchronizing playback in VC: "${songTitle}" requested by @${socket.username}`,
          timestamp: new Date(),
          isBotControl: true,
          trackData: trackData || null,
          songQuery: songTitle,
        };

        io.to(roomId.toString()).emit('receive-message', botConfirm);
        io.to(roomId.toString()).emit('chat:message', botConfirm);
      });

      socket.on('vc:control', (payload) => {
        if (payload?.roomId) {
          io.to(payload.roomId.toString()).emit('vc:control-action', payload);
        }
      });

      // Disconnect lifecycle
      socket.on('disconnect', () => {
        connectedSockets.delete(socket.id);
        io.emit('user:presence', {
          userId,
          username: socket.username,
          online: false,
        });
      });
    });

    if (options.httpServer) {
      activePort = server.address()?.port || port;
      resolve(activePort);
      return;
    }

    server.on('error', (err) => {
      console.warn(`[SocialServer] Port ${port} notice (${err.code}), attempting dynamic fallback...`);
      if (err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1', () => {
          activePort = server.address().port;
          console.log(`[SocialServer] Running on fallback port ${activePort}`);
          resolve(activePort);
        });
      } else {
        resolve(null);
      }
    });

    server.listen(port, options.host || '127.0.0.1', () => {
      activePort = server.address().port;
      console.log(`[SocialServer] Socket.io social signaling server listening on port ${activePort}`);
      resolve(activePort);
    });
  });
}

function handleBotCommands(text, targetRoom, socket) {
  const lower = text.toLowerCase();
  const isBotMention = lower.startsWith('@musify') || lower === '@musify';
  const isPlayCommand = lower.startsWith('play ') || lower.startsWith('/play ') || lower.startsWith('@musify play ');

  if (isBotMention && !isPlayCommand) {
    const botMsg = {
      _id: 'bot_' + Date.now(),
      senderId: {
        _id: 'musifyofficial',
        name: 'Musify Bot',
        customUsername: 'musifyofficial',
        isBot: true,
        isVerified: true,
      },
      content: 'Musify enabled now you can use: play <song name> command to play any song in your vc',
      timestamp: new Date(),
      isBotPrompt: true,
    };
    io.to(targetRoom.toString()).emit('receive-message', botMsg);
    io.to(targetRoom.toString()).emit('chat:message', botMsg);
  } else if (isPlayCommand) {
    let songQuery = '';
    if (lower.startsWith('@musify play ')) songQuery = text.slice(13).trim();
    else if (lower.startsWith('/play ')) songQuery = text.slice(6).trim();
    else if (lower.startsWith('play ')) songQuery = text.slice(5).trim();

    if (songQuery) {
      const syncPayload = {
        roomId: targetRoom.toString(),
        songQuery,
        requestedBy: socket.user.name || socket.username,
        timestamp: Date.now(),
      };
      io.to(targetRoom.toString()).emit('vc:play-song', syncPayload);

      const botConfirm = {
        _id: 'bot_' + Date.now(),
        senderId: {
          _id: 'musifyofficial',
          name: 'Musify Bot',
          customUsername: 'musifyofficial',
          isBot: true,
          isVerified: true,
        },
        content: `Now synchronizing playback in VC: "${songQuery}" requested by @${socket.username}`,
        timestamp: new Date(),
        isBotControl: true,
        songQuery,
      };
      io.to(targetRoom.toString()).emit('receive-message', botConfirm);
      io.to(targetRoom.toString()).emit('chat:message', botConfirm);
    }
  }
}

function destroySocialServer() {
  voiceService?.close(); voiceService = null;
  if (io) {
    try {
      io.close();
    } catch (_e) {}
    io = null;
  }
  if (server) {
    try {
      server.close();
    } catch (_e) {}
    server = null;
  }
  connectedSockets.clear();
  vcRooms.clear();
  syncedTracksByRoom.clear();
  console.log('[SocialServer] Destroyed safely');
}

function getSocialServerPort() {
  return activePort;
}

function getIO() {
  return io;
}

module.exports = {
  initSocialServer,
  destroySocialServer,
  getSocialServerPort,
  getIO,
};
