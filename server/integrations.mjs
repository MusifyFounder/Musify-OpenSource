import { createRequire } from 'node:module';
import { z } from 'zod';
import { publicProfile } from './security.mjs';
const require = createRequire(import.meta.url);
const mongo = require('../electron/mongoDb.cjs');

export function installSocialRoutes(app, auth) {
  const social = (req, res, next) => publicProfile(req.user).subscriptionTier === 'musify' && mongo.isDbConnected() ? next() : res.status(403).json({ error: 'Musify and a configured social service are required.' });
  const identifier = z.string().min(1).max(254);
  app.post('/social/:action', auth, social, async (req, res) => {
    const own = req.user.email, p = req.body || {};
    const calls = {
      friends: () => mongo.getFriendsList(own), requests: () => mongo.getFriendRequests(own), groups: () => mongo.getUserGroups(own),
      request: () => mongo.sendFriendRequest(own, identifier.parse(p.targetUsername)),
      respond: () => mongo.respondFriendRequest(own, identifier.parse(p.requesterId), z.enum(['accept', 'reject']).parse(p.action)),
      remove: () => mongo.removeFriend(own, identifier.parse(p.friendId)),
      create: () => mongo.createGroup(own, z.object({ name: z.string().min(1).max(100), avatar: z.string().max(500000).default(''), memberIds: z.array(identifier).max(100).default([]) }).parse({ ...p, memberIds: p.members || [] })),
      messages: () => mongo.getMessages({ user1Id: own, user2Id: p.user2Id ? identifier.parse(p.user2Id) : null, groupId: p.groupId ? identifier.parse(p.groupId) : null, limit: 100 }),
      send: () => mongo.saveMessage({ senderId: own, receiverId: p.receiverId ? identifier.parse(p.receiverId) : null, groupId: p.groupId ? identifier.parse(p.groupId) : null, content: z.string().trim().min(1).max(5000).parse(p.content) }),
    };
    if (!Object.hasOwn(calls, req.params.action)) return res.status(404).json({ error: 'Unknown social action.' });
    res.json(await calls[req.params.action]());
  });
}

export async function startSocial(env, verifySession, httpServer) {
  if (!env.MONGODB_URI) return;
  const connection = await mongo.initMongoDB(env.MONGODB_URI);
  if (!connection.connected) throw Error('Social MongoDB connection unavailable.');
  const social = require('../electron/socialServer.cjs');
  await social.initSocialServer(Number(env.SOCIAL_PORT || 3457), () => null, null, async token => {
    const user = await verifySession(token); return user && publicProfile(user).subscriptionTier === 'musify' ? publicProfile(user) : null;
  }, { voiceIce: () => require('../electron/voiceSignaling.cjs').voiceIceServers(env), host: env.HOST || '127.0.0.1', origins: (env.ALLOWED_ORIGINS || 'https://localhost,http://localhost:5173,http://127.0.0.1:5173').split(',').map(origin => origin.trim()), httpServer });
}
