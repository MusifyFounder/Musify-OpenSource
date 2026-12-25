import { z } from 'zod';
import { publicProfile } from './security.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status });
export async function recordLogin(users, email) {
  const user = await users.findOne({ email });
  if (!user) throw fail(401, 'Account no longer exists. Sign in again.');
  const profile = publicProfile(user), now = new Date();
  return users.findOneAndUpdate({ email }, { $set: {
    displayName: user.name || email.split('@')[0], avatar: user.picture || '',
    plan: profile.subscriptionTier, status: user.banned ? 'banned' : 'active',
    role: profile.isSuperAdmin ? 'admin' : 'user',
    createdAt: user.createdAt || user._id?.getTimestamp?.() || now, lastLoginAt: now,
  } }, { returnDocument: 'after' });
}
export function installAdminDirectory(app, { auth, admin, users }) {
  const run = fn => async (req, res, next) => {
    try { await fn(req, res); } catch (error) {
      console.error('[Admin directory]', error);
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues.map(i => i.message).join('; ') });
      res.status(error.status || 502).json({ error: error.message });
    }
  };
  app.get('/admin/users', auth, admin, run(async (_req, res) => {
    const rows = await users.find({}, { projection: { password: 0, passwordHash: 0, tokens: 0, refreshToken: 0 } }).toArray();
    res.set('Cache-Control', 'no-store').json({ success: true, users: rows.map(publicProfile), total: rows.length });
  }));

}
