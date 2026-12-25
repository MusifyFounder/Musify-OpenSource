import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { SUPER_ADMIN_EMAIL as ADMIN, isSuperAdminEmail } from '../shared/accountAccess.mjs';
export { ADMIN };
export const hash = text => crypto.createHash('sha256').update(text).digest('base64url');
export const random = () => crypto.randomBytes(32).toString('base64url');
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
export function rejectMongoOperators(value, depth = 0) {
  if (depth > 32) throw Object.assign(new Error('Request nesting exceeds its safe limit.'), { status: 400 });
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key.includes('$') || key.includes('.') || ['__proto__','constructor','prototype'].includes(key)) throw Object.assign(new Error('Unsafe request field.'), { status: 400 });
    rejectMongoOperators(child, depth + 1);
  }
}
export function tokenCodec(secret) {
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 random characters.');
  return {
    sign: (subject, session) => jwt.sign({ sid: session }, secret, { subject, issuer: 'musify', audience: 'musify-app', expiresIn: '10m', algorithm: 'HS256' }),
    verify: token => jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'musify', audience: 'musify-app' }),
  };
}
export function encryption(secret) {
  const key = Buffer.from(secret || '', 'base64');
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be a base64 encoded 32 byte key.');
  return {
    seal(value) { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const data = Buffer.concat([c.update(JSON.stringify(value)), c.final()]); return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64'); },
    open(value) { const b = Buffer.from(value, 'base64'); const c = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); c.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]).toString()); },
  };
}
export function publicProfile(user) {
  const admin = user.provider === 'google' && isSuperAdminEmail(user.email) && user.verified === 1;
  const tier = admin ? 'musify' : user.expiry && user.expiry <= Date.now() ? 'free' : ['free','budget','pro','musify'].includes(user.tier) ? user.tier : 'free';
  return { _id: user._id?.toString(), username: user.username || '', displayName: user.name || user.displayName || '', plan: tier, status: user.banned ? 'banned' : 'active', role: admin ? 'admin' : 'user', createdAt: user.createdAt || user._id?.getTimestamp?.() || null, lastLoginAt: user.lastLoginAt || null, email: user.email, name: user.name, customDisplayName: user.name, picture: user.picture, avatar: user.picture,
    customUsername: user.username || '', phoneNumber: user.phone || '',
    provider: user.provider, isSuperAdmin: admin, subscriptionTier: tier, currentPlan: tier[0].toUpperCase() + tier.slice(1),
    subscriptionExpiry: user.expiry ? new Date(user.expiry).toISOString() : null, isBanned: !!user.banned };
}
