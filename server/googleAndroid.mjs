import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { random, safeEqual } from './security.mjs';

const androidAudience = env => env.GOOGLE_ANDROID_WEB_CLIENT_ID || env.GOOGLE_CLIENT_ID || '';

export function androidGoogleConfigured(env) {
  return env.GOOGLE_ANDROID_ENABLED === 'true' && /^[A-Za-z0-9-]{10,120}\.apps\.googleusercontent\.com$/.test(androidAudience(env));
}

export function installAndroidGoogle(app, { env, oauth, users, issue, fail, verifier = new OAuth2Client({ issuers: ['accounts.google.com', 'https://accounts.google.com'] }) }) {
  const provider = 'google-android';
  const requireConfiguration = () => {
    if (!androidGoogleConfigured(env)) {
      throw Object.assign(fail(503, 'Android Google Sign-In has not been configured on the Musify server.'),
        { expose: true, code: 'GOOGLE_CONFIG' });
    }
  };
  app.post('/auth/google/android/challenge', async (_req, res) => {
    requireConfiguration();
    const state = random(), nonce = random();
    await oauth.insertOne({ state, nonce, provider, expires: new Date(Date.now() + 300_000) });
    res.json({ state, nonce, clientId: androidAudience(env) });
  });

  app.post('/auth/google/android/complete', async (req, res) => {
    requireConfiguration();
    const { state, idToken } = z.object({
      state: z.string().regex(/^[\w-]{32,128}$/),
      idToken: z.string().max(8192).regex(/^[\w-]+\.[\w-]+\.[\w-]+$/),
    }).strict().parse(req.body);
    const filter = { state, provider, expires: { $gt: new Date() } };
    const flow = await oauth.findOne(filter);
    if (!flow) throw fail(400, 'Android sign-in expired. Try again.');
    let profile;
    try {
      profile = (await verifier.verifyIdToken({ idToken, audience: androidAudience(env) })).getPayload();
    } catch { throw fail(401, 'Google could not verify this sign-in.'); }
    if (!profile?.email_verified || typeof profile.sub !== 'string' || !profile.sub ||
        typeof profile.nonce !== 'string' || !safeEqual(profile.nonce, flow.nonce)) {
      throw fail(401, 'Google identity does not match this sign-in request.');
    }
    const email = z.email().max(254).parse(profile.email).toLowerCase();
    if (!(await oauth.deleteOne({ ...filter, _id: flow._id })).deletedCount) throw fail(400, 'Sign-in request already used.');
    const existing = await users.findOne({ email });
    if (existing && existing.provider !== 'google') throw fail(409, 'Use the original sign-in provider for this account.');
    if (existing?.banned || existing?.googleSub && existing.googleSub !== profile.sub) throw fail(403, 'This Google account cannot sign in.');
    const condition = { email, provider: 'google', banned: { $ne: true },
      $or: [{ googleSub: profile.sub }, { googleSub: { $exists: false } }] };
    await users.updateOne(condition, {
      $set: { verified: 1, googleSub: profile.sub },
      $setOnInsert: { email, name: String(profile.name || email.split('@')[0]).slice(0, 80),
        picture: typeof profile.picture === 'string' && profile.picture.startsWith('https://') ? profile.picture.slice(0, 500) : '',
        provider: 'google', tier: 'free', banned: false },
    }, { upsert: true });
    res.json(await issue(email));
  });
}
