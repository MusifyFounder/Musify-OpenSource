import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { resolve } from 'node:path';
import { connectDatabase } from './mongo.mjs';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { ADMIN, hash, random, tokenCodec, encryption, publicProfile, safeEqual, rejectMongoOperators } from './security.mjs';
import { searchTracks, resolveTrack, resolveVideoStreams } from './resolver.mjs';
import { installSocialRoutes, startSocial } from './integrations.mjs';
import { installAI } from './ai.mjs';
import { installVoice } from './voice.mjs';
import { androidGoogleConfigured, installAndroidGoogle } from './googleAndroid.mjs';
import { installLyrics } from './lyrics.mjs';
import { installYouTubeCatalog } from './youtubeCatalog.mjs';
import { authorizationRequest, googleCallbackTarget, spotifyCallbackTarget, exchangeCode } from './oauth.mjs';
import { initializeOwnership, ownedLibrary } from './library.mjs';
import { createSpotifyService, spotifyJSON, spotifyAvailability } from './spotify.mjs';
import { boundedMediaRange } from '../shared/mediaRange.mjs';
import { recordLogin, installAdminDirectory } from './users.mjs';
import { stopResolverProcesses } from './ytDlp.mjs';
import { fetchYouTubeAudio } from '../shared/youtubeAudio.cjs';

export async function createServer(env = process.env) {
  const tokens = tokenCodec(env.JWT_SECRET), cipher = encryption(env.TOKEN_ENCRYPTION_KEY);
  const { client, db, collections: { users, sessions, libraries, oauth, providers } } = await connectDatabase(env);
  try { await initializeOwnership({ users, libraries, providers }); } catch (error) { await client.close(); throw error; }
  const spotify = createSpotifyService({ env, users, providers, libraries, cipher });
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  const origins = (env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,https://localhost,capacitor://localhost').split(',').map(origin => origin.trim());
  app.use(helmet(), cors({ origin(origin, cb) { const allowed = !origin || origins.includes(origin) || (origin === 'null' && env.SOCIAL_SHARED_PORT !== '1'); cb(allowed ? null : Object.assign(new Error('Origin is not allowed.'), { status: 403 }), allowed); } }), express.json({ limit: '2mb' }));
  app.use(rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use((req, res, next) => {
    try {
      rejectMongoOperators(req.body); rejectMongoOperators(req.query);
      if (req.url.startsWith('/api/')) req.url = req.url.slice(4);
      if (/^\/(?:auth|me|library|spotify|social|admin)(?:\/|$)/.test(req.path)) res.set('Cache-Control', 'no-store');
      if (req.path === '/auth/spotify' && req.method === 'POST') { req.body = { ...req.body, provider: 'spotify' }; req.url = '/auth/start'; }
      next();
    } catch (error) { next(error); }
  });
  app.use('/admin', rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/auth', rateLimit({ windowMs: 900_000, limit: 40, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/music/resolve', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));
  const userByEmail = email => users.findOne({ email });
  const verifySession = async token => {
    try {
      const claim = tokens.verify(token);
      const row = await sessions.findOne({ id: claim.sid, email: claim.sub, revoked: false, expires: { $gt: new Date() } });
      const user = row && await userByEmail(claim.sub);
      return user && !user.banned ? user : null;
    } catch { return null; }
  };
  const issue = async email => {
    await recordLogin(users, email);
    const id = random(), refreshToken = random();
    await sessions.insertOne({ id, email, hash: hash(refreshToken), usedHashes: [], expires: new Date(Date.now() + 30 * 86400_000), revoked: false });
    return { accessToken: tokens.sign(email, id), refreshToken, profile: publicProfile(await userByEmail(email)) };
  };
  const auth = async (req, res, next) => {
    try {
      const claim = tokens.verify((req.headers.authorization || '').replace(/^Bearer /, ''));
      const session = await sessions.findOne({ id: claim.sid, email: claim.sub, revoked: false, expires: { $gt: new Date() } });
      const user = session && await userByEmail(claim.sub);
      if (!user || user.banned) return res.status(401).json({ error: 'Sign in again to continue.' });
      req.user = user; req.session = session;
    } catch { return res.status(401).json({ error: 'Sign in again to continue.' }); }
    next();
  };
  const admin = (req, res, next) => publicProfile(req.user).isSuperAdmin ? next() : res.status(403).json({ error: 'Administrator access required.' });
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const ownProfile = async user => { const current = await users.findOne({ _id: user._id }); if (!current) throw fail(401, 'Account no longer exists.'); return publicProfile(current); };
  app.get('/health', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await db.command({ ping: 1 }, { timeoutMS: 2500 });
      res.json({ status: 'ok', database: 'ready', authentication: { email: true, googleAndroid: androidGoogleConfigured(env) } });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'unavailable' });
    }
  });
  installAndroidGoogle(app, { env, oauth, users, issue, fail });
  app.post('/auth/register', async (req, res) => {
    const input = z.object({ email: z.email().max(254), password: z.string().min(12).max(72), name: z.string().trim().min(1).max(80) }).parse(req.body);
    const email = input.email.toLowerCase();
    if (email === ADMIN || await userByEmail(email)) throw fail(409, 'Account unavailable. Try signing in with your provider.');
    const password = await bcrypt.hash(input.password, 12);
    await users.insertOne({ email, name: input.name, provider: 'email', password, tier: 'free', verified: 0, banned: false, picture: '' });
    res.status(201).json(await issue(email));
  });
  app.post('/auth/login', async (req, res) => {
    const input = z.object({ email: z.email(), password: z.string().max(72) }).parse(req.body);
    const user = await userByEmail(input.email.toLowerCase());
    if (!user?.password || !(await bcrypt.compare(input.password, user.password)) || user.banned) throw fail(401, 'Email or password is incorrect.');
    res.json(await issue(user.email));
  });
  app.post('/auth/refresh', async (req, res) => {
    const input = z.object({ refreshToken: z.string().min(40).max(100) }).parse(req.body);
    const digest = hash(input.refreshToken), refreshToken = random();
    // Rotation and replay history change together in one atomic MongoDB document update.
    const session = await sessions.findOneAndUpdate(
      { hash: digest, revoked: false, expires: { $gt: new Date() } },
      { $set: { hash: hash(refreshToken) }, $push: { usedHashes: digest } },
      { returnDocument: 'after' });
    if (!session) {
      await sessions.updateOne({ usedHashes: digest }, { $set: { revoked: true } });
      throw fail(401, 'Session expired or refresh token reused. Sign in again.');
    }
    const user = await userByEmail(session.email);
    if (!user || user.banned) { await sessions.updateOne({ id: session.id }, { $set: { revoked: true } }); throw fail(401, 'Session expired.'); }
    res.json({ accessToken: tokens.sign(session.email, session.id), refreshToken, profile: publicProfile(user) });
  });
  app.post('/auth/logout', async (req, res) => {
    if (req.body.refreshToken) { const value = z.string().min(40).max(100).parse(req.body.refreshToken); const digest = hash(value); await sessions.updateOne({ $or: [{ hash: digest }, { usedHashes: digest }] }, { $set: { revoked: true } }); }
    else { const claim = tokens.verify((req.headers.authorization || '').replace(/^Bearer /, '')); await sessions.updateOne({ id: claim.sid, email: claim.sub }, { $set: { revoked: true } }); }
    res.json({ success: true });
  });
  app.post('/auth/revoke-all', auth, async (req, res) => {
    await sessions.updateMany({ email: req.user.email, revoked: false }, { $set: { revoked: true } });
    res.json({ success: true });
  });
  const redirects = (env.OAUTH_APP_REDIRECTS || 'musify://callback,com.reyansh.musify://callback,http://127.0.0.1:5173/,http://localhost:5173/').split(',');
  app.get('/auth/providers', (_req, res) => res.json({ spotify: spotifyAvailability(env), publicSpotifyImport: true }));
  app.post('/auth/start', async (req, res) => {
    const input = z.object({ provider: z.enum(['google', 'spotify']), challenge: z.string().regex(/^[\w-]{43}$/), redirect: z.string().max(2048) }).parse(req.body);
    if (input.provider === 'spotify' && env.SPOTIFY_OAUTH_ENABLED === 'false') throw Object.assign(fail(503, spotifyAvailability(env).reason), { expose: true });
    if (!redirects.includes(input.redirect)) throw fail(400, 'Unregistered app callback.');
    const state = random();
    const request = authorizationRequest(env, input, state);
    const owner = input.provider !== 'google' ? await verifySession((req.headers.authorization || '').replace(/^Bearer /, '')) : null;
    if (input.provider === 'spotify' && req.headers.authorization && !owner) throw Object.assign(fail(401, 'Your Musify session expired before connecting Spotify.'), { code: 'SPOTIFY_SESSION_EXPIRED' });
    await oauth.insertOne({ state, provider: input.provider, challenge: input.challenge, redirect: input.redirect, providerRedirect: request.providerRedirect, expires: new Date(Date.now() + 600_000), owner: owner?.email || null, ownerId: owner?._id || null });
    res.json({ state, url: request.url });
  });
  app.get('/auth/google/callback', async (req, res) => {
    const state = String(req.query.state || '');
    const flow = await oauth.findOne({ state, provider: 'google', expires: { $gt: new Date() } });
    if (!flow) throw fail(400, 'Expired sign-in request.');
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.redirect(googleCallbackTarget(flow, req.query));
  });
  app.get('/auth/spotify/callback', async (req, res) => {
    const state = z.string().max(100).parse(req.query.state);
    const flow = await oauth.findOne({ state, provider: 'spotify', expires: { $gt: new Date() } });
    if (!flow) throw fail(400, 'Expired Spotify sign-in request.');
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer').redirect(spotifyCallbackTarget(flow, req.query));
  });
  app.post('/auth/complete', async (req, res) => {
    const input = z.object({ state: z.string().max(100), code: z.string().min(1).max(4096), verifier: z.string().regex(/^[\w-]{43,128}$/) }).parse(req.body);
    const flow = await oauth.findOne({ state: input.state, expires: { $gt: new Date() } });
    if (!flow || !safeEqual(hash(input.verifier), flow.challenge)) throw fail(400, 'Invalid sign-in state or PKCE verifier.');
    if (flow.owner) {
      const owner = await verifySession((req.headers.authorization || '').replace(/^Bearer /, ''));
      if (!owner) throw Object.assign(fail(401, 'Your Musify session expired while connecting Spotify.'), { code: 'SPOTIFY_SESSION_EXPIRED' });
      if (owner.email !== flow.owner || (flow.ownerId && String(owner._id) !== String(flow.ownerId))) throw fail(403, 'Spotify linking belongs to a different account session. Start again.');
    }
    if (!(await oauth.deleteOne({ _id: flow._id })).deletedCount) throw fail(400, 'Sign-in request already used.');
    const google = flow.provider === 'google';
    const grant = await exchangeCode(env, flow, input);
    let identity;
    if (google) {
      const ticket = await new OAuth2Client(env.GOOGLE_CLIENT_ID).verifyIdToken({ idToken: grant.id_token, audience: env.GOOGLE_CLIENT_ID });
      identity = ticket.getPayload();
      if (!identity.email_verified) throw fail(403, 'A verified Google email is required.');
    } else {
      const response = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${grant.access_token}` }, signal: AbortSignal.timeout(15000) });
      const profile = await spotifyJSON(response, 'profile_api', [grant.access_token, grant.refresh_token]);
      identity = { email: profile.email, name: profile.display_name, picture: profile.images?.[0]?.url, spotifyId: profile.id };
    }
    const email = flow.owner || z.email().parse(identity.email).toLowerCase();
    if (email === ADMIN && !google && !flow.owner) throw fail(403, 'Administrator must sign in with Google.');
    const existing = await userByEmail(email);
    // Provider linking is explicit: never let an unverified email registration claim a provider identity.
    if (existing && existing.provider !== flow.provider && !flow.owner) throw fail(409, 'Use the original sign-in provider for this account.');
    if (flow.owner && !existing) throw fail(401, 'Original account no longer exists.');
    if (!flow.owner) await users.updateOne({ email, provider: flow.provider }, { $set: { verified: google ? 1 : 0 }, $setOnInsert: { email, name: identity.name || email.split('@')[0], picture: identity.picture || '', provider: flow.provider, tier: 'free', banned: false } }, { upsert: true });
    if ((await userByEmail(email)).banned) throw fail(403, 'Account suspended.');
    if (!google) {
      const owner = await userByEmail(email);
      await providers.updateOne({ email, provider: 'spotify' }, { $set: { ownerId: owner._id, providerUserId: identity.spotifyId, profile: { email: identity.email, name: identity.name, picture: identity.picture || '' }, syncStatus: 'pending', value: cipher.seal({ ...grant, expires: Date.now() + grant.expires_in * 1000 }) } }, { upsert: true });
      void spotify.sync(owner).catch(() => {});
    }
    res.json(await issue(email));
  });
  app.get('/me', auth, (req, res) => res.json(publicProfile(req.user)));
  app.patch('/me', auth, async (req, res) => {
    const input = z.object({ name: z.string().trim().min(1).max(80).optional(), customDisplayName: z.string().trim().min(1).max(80).optional(), phoneNumber: z.string().trim().max(32).optional(), avatar: z.string().max(1500000).optional() }).parse(req.body);
    const picture = input.avatar || req.user.picture;
    if (picture && !/^https:\/\/|^data:image\/(?:png|jpeg|webp|gif);base64,/.test(picture)) throw fail(400, 'Invalid avatar.');
    await users.updateOne({ _id: req.user._id }, { $set: { name: input.customDisplayName || input.name || req.user.name, picture, phone: input.phoneNumber ?? req.user.phone ?? '' } });
    res.json({ success: true, profile: await ownProfile(req.user) });
  });
  app.post('/me/password', auth, async (req, res) => {
    if (req.user.provider !== 'email' || !req.user.password) throw fail(400, 'Password changes are available for email accounts.');
    const input = z.object({ currentPassword: z.string().min(1).max(72), newPassword: z.string().min(12).max(72) }).strict().parse(req.body);
    if (!(await bcrypt.compare(input.currentPassword, req.user.password))) throw fail(401, 'Current password is incorrect.');
    await users.updateOne({ _id: req.user._id, provider: 'email' }, { $set: { password: await bcrypt.hash(input.newPassword, 12) } });
    await sessions.updateMany({ email: req.user.email, id: { $ne: req.session.id }, revoked: false }, { $set: { revoked: true } });
    res.json({ success: true });
  });
  const usernameSchema = z.string().regex(/^[a-z0-9_]{3,24}$/);
  app.get('/username', auth, async (req, res) => {
    const username = usernameSchema.parse(req.query.value);
    const row = await users.findOne({ username });
    res.json({ available: !row, isCurrent: String(row?._id) === String(req.user._id) });
  });
  app.post('/username', auth, async (req, res) => {
    const username = usernameSchema.parse(req.body.username);
    const row = await users.findOne({ username });
    if (row && String(row._id) !== String(req.user._id)) throw fail(409, 'Username already taken.');
    await users.updateOne({ _id: req.user._id }, { $set: { username } });
    res.json({ success: true, profile: await ownProfile(req.user) });
  });
  app.get('/library', auth, async (req, res) => { const row = await libraries.findOne({ ownerId: req.user._id }); res.json({ value: row?.value || {}, revision: row?.revision || 0 }); });
  app.put('/library', auth, async (req, res) => {
    const input = z.object({ revision: z.number().int().nonnegative(), value: z.object({ playlists: z.array(z.record(z.string(), z.unknown())).max(1000).optional(), likedSongs: z.array(z.record(z.string(), z.unknown())).max(10000).optional(), recentlyPlayed: z.array(z.record(z.string(), z.unknown())).max(200).optional() }) }).parse(req.body);
    try {
      const result = await libraries.updateOne({ email: req.user.email, ownerId: req.user._id, revision: input.revision }, { $set: { value: ownedLibrary(input.value, req.user), ownerId: req.user._id }, $inc: { revision: 1 } }, { upsert: input.revision === 0 });
      if (!result.matchedCount && !result.upsertedCount) throw fail(409, 'Library changed on another device. Reload before saving.');
    } catch (error) { if (error.code === 11000) throw fail(409, 'Library changed on another device. Reload before saving.'); throw error; }
    res.json({ revision: input.revision + 1 });
  });
  installAdminDirectory(app, { auth, admin, users });
  app.post('/admin/plan', auth, admin, async (req, res) => {
    const input = z.object({ targetEmail: z.email(), tier: z.enum(['free', 'budget', 'pro', 'musify']), expiryDays: z.number().int().min(1).max(366).default(30) }).parse(req.body);
    await users.updateOne({ email: input.targetEmail.toLowerCase() }, { $set: { tier: input.tier, plan: input.tier, expiry: Date.now() + input.expiryDays * 86400_000 } });
    res.json({ success: true });
  });
  app.post('/admin/ban', auth, admin, async (req, res) => { const input = z.object({ targetEmail: z.email(), isBanned: z.boolean() }).parse(req.body); if (input.targetEmail.toLowerCase() === ADMIN) throw fail(403, 'Cannot ban administrator.'); await users.updateOne({ email: input.targetEmail.toLowerCase() }, { $set: { banned: input.isBanned, status: input.isBanned ? 'banned' : 'active' } }); res.json({ success: true }); });
  app.post('/admin/remove', auth, admin, async (req, res) => { const email = z.email().parse(req.body.targetEmail).toLowerCase(); if (email === ADMIN) throw fail(403, 'Cannot remove administrator.'); await client.withSession(session => session.withTransaction(async () => { for (const collection of [users, sessions, libraries, providers]) await collection.deleteMany({ email }, { session }); await oauth.deleteMany({ owner: email }, { session }); })); res.json({ success: true }); });
  installYouTubeCatalog(app, env.YOUTUBE_DATA_API_KEY?.trim());
  if (env.MUSIFY_ACCOUNT_SERVICE_ONLY === '1') {
    app.use(['/music', '/search', '/youtube/search', '/video-streams', '/media'], (_req, res) =>
      res.status(404).json({ error: 'This service provides account and library endpoints.' }));
  }
  app.get(['/music/search', '/search', '/youtube/search'], async (req, res) => {
    const q = z.string().trim().max(200).safeParse(req.query.q);
    if (!q.success || !q.data) return res.json({ tracks: [] });
    try { res.json({ tracks: await searchTracks(q.data) }); }
    catch (error) { console.warn('[YouTube search] All search tiers failed:', error.message); res.json({ tracks: [] }); }
  });
  app.post('/music/match', async (req, res) => { const input = z.object({ title: z.string().max(200), artist: z.string().max(200), duration_ms: z.number().optional() }).parse(req.body); const results = await searchTracks(input); res.json(results.filter(t => t.matchConfidence === 'high')); });
  const streams = new Map();
  app.get(['/music/video-streams/:id', '/video-streams/:id'], async (req, res) => {
    const id = z.string().regex(/^[\w-]{11}$/).parse(req.params.id);
    const quality = z.enum(['auto','1440','1080','720','480','360']).default('auto').parse(req.query.quality);
    const result = await resolveVideoStreams(id, quality);
    for (const [key, value] of streams) if (value.expires < Date.now()) streams.delete(key);
    const count = Object.values(result.qualities).reduce((sum, group) => sum + group.length, 0);
    if (streams.size + count > 500) throw fail(503, 'Resolver busy. Try again.');
    const qualities = Object.fromEntries(Object.entries(result.qualities).map(([quality, group]) => [quality, group.map(stream => {
      const ticket = random();
      streams.set(ticket, { ...stream, expires: result.expiresAt });
      return { ...stream, streamUrl: `/media/${ticket}` };
    })]));
    res.set('Cache-Control', 'no-store').json({ ...result, qualities });
  });
  app.get('/music/resolve/:id', async (req, res) => {
    const id = z.string().regex(/^[\w-]{11}$/).parse(req.params.id);
    const controller = new AbortController(), disconnect = () => controller.abort();
    res.once('close', disconnect);
    let result;
    try { result = await resolveTrack(id, { signal: controller.signal }); }
    catch (error) { if (controller.signal.aborted) return; throw error; }
    finally { res.off('close', disconnect); }
    if (controller.signal.aborted || res.destroyed) return;
    if (!result.success || result.fallbackToIframe) return res.json(result);
    const ticket = random();
    for (const [key, value] of streams) if (value.expires < Date.now()) streams.delete(key);
    if (streams.size > 500) throw fail(503, 'Resolver busy. Try again.');
    streams.set(ticket, { ...result, expires: Date.now() + 3600_000 });
    res.json({ success: true, videoId: id, duration_ms: result.duration_ms, streamUrl: `/media/${ticket}` });
  });
  app.get('/media/:ticket', async (req, res) => {
    const stream = streams.get(req.params.ticket);
    if (!stream || stream.expires < Date.now()) throw fail(410, 'Stream expired. Replay the track.');
    const controller = new AbortController(); res.on('close', () => controller.abort());
    const headers = { ...stream.httpHeaders, Range: boundedMediaRange(req.headers.range, stream.contentLength) };
    // Native offline downloads need the entire file, not just the first media chunk.
    const upstream = !req.headers.range && /^audio\//.test(stream.mimeType)
      ? await fetchYouTubeAudio(stream.streamUrl, { signal: controller.signal, userAgent: stream.httpHeaders?.['User-Agent'] })
      : await fetch(stream.streamUrl, { headers, signal: controller.signal, redirect: 'error' });
    res.status(upstream.status);
    for (const key of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (upstream.headers.has(key)) res.set(key, upstream.headers.get(key));
    res.set('Cache-Control', 'private, no-store');
    try { await pipeline(Readable.fromWeb(upstream.body), res); } catch (e) { if (!controller.signal.aborted) throw e; }
  });
  app.get('/spotify/status', auth, async (req,res) => {
    const row = await providers.findOne({ ownerId: req.user._id, provider: 'spotify' }, { projection: { syncStatus: 1, syncError: 1, syncWarning: 1, lastSyncedAt: 1, profile: 1, syncedPlaylists: 1 } });
    res.json({ connected: !!row, status: row?.syncStatus || 'disconnected', error: row?.syncError || '', warning: row?.syncWarning || '', lastSyncedAt: row?.lastSyncedAt || null, profile: row?.profile || {}, syncedPlaylists: row?.syncedPlaylists || 0 });
  });
  app.post('/spotify/disconnect', auth, async (req, res) => {
    await providers.deleteOne({ ownerId: req.user._id, provider: 'spotify' });
    res.json({ success: true, connected: false });
  });
  app.post('/spotify/import', auth, async (req, res) => {
    const input = z.object({ url: z.string().max(2048).optional() }).strict().parse(req.body);
    res.json(await spotify.sync(req.user, input.url));
  });
  installSocialRoutes(app, auth);
  installAI(app, auth, env);
  installVoice(app, auth, env);
  installLyrics(app);
  app.use((error, req, res, _next) => {
    if (res.headersSent) return res.destroy();
    if (req.path.startsWith('/admin/')) { console.error('[Admin API]', error); const status = error instanceof z.ZodError ? 400 : error.status || 502; return res.status(status).json({ error: status >= 500 && !error.expose ? 'Administrative service is temporarily unavailable.' : error.message }); }
    if (error.oauth) return res.status(error.status).json(error.oauth);
    const status = error instanceof z.ZodError ? 400 : error.code === 11000 ? 409 : error.status || 502;
    res.status(status).json({ error: error instanceof z.ZodError ? 'Invalid request fields.' : error.code === 11000 ? 'Account or username already exists.' : status >= 500 && !error.expose ? 'Service temporarily unavailable. Check server configuration and provider availability.' : error.message, ...(['SPOTIFY_SESSION_EXPIRED', 'GOOGLE_CONFIG'].includes(error.code) && { code: error.code }) });
  });
  return { app, db, client, verifySession, closeSpotify: spotify.close, close: async () => { await spotify.close(); await client.close(); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const serverState = await createServer().catch(error => {
    const kind = /^[A-Za-z]{1,50}$/.test(error?.name || '') ? error.name : 'Error';
    console.error(`Musify startup failed (${kind}). Check the server secrets, Atlas access list, database user and index permissions.`);
    process.exit(1);
  });
  const { app, verifySession } = serverState;
  const port = Number(process.env.PORT || 8787);
  const listener = app.listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log('Musify API listening.');
    void startSocial(process.env, verifySession, process.env.SOCIAL_SHARED_PORT === '1' ? listener : undefined)
      .catch(() => console.warn('Social service unavailable. Check the server MongoDB configuration.'));
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    void Promise.allSettled([stopResolverProcesses(), serverState.close()]).finally(() => { listener.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref(); });
  });
}
