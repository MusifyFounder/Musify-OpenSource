import './fixtures/admin.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from '../server/index.mjs';
import { rankTracks } from '../server/matcher.mjs';
import { hash, tokenCodec, publicProfile } from '../server/security.mjs';

const mongoUri = process.env.MUSIFY_TEST_MONGODB_URI;
async function testServer(t, extra = {}) {
  const state = await createServer({ MONGODB_URI: mongoUri, MONGODB_DATABASE: `musify_test_${randomBytes(10).toString('hex')}`, JWT_SECRET: randomBytes(48).toString('hex'), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'), ...extra });
  t.after(async () => { await state.db.dropDatabase(); await state.close(); });
  return state;
}


test('sessions rotate, replay revokes the family, and accounts cannot cross library/admin boundaries', { skip: !mongoUri && 'Set MUSIFY_TEST_MONGODB_URI to run Atlas integration checks' }, async t => {
  const { app, db } = await testServer(t);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const call = async (path, body, token, method) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) });
    return { status: r.status, data: await r.json() };
  };
  const first = (await call('/auth/register', { name: 'A', email: 'a@example.test', password: 'correct horse battery' })).data;
  const second = (await call('/auth/register', { name: 'B', email: 'b@example.test', password: 'another secure password' })).data;
  assert.equal((await call('/auth/login', { email: 'a@example.test', password: 'wrong' })).status, 401);
  assert.equal((await call('/auth/login', { email: { $ne: null }, password: 'wrong' })).status, 400);
  assert.equal((await call('/admin/users', null, first.accessToken)).status, 403);
  assert.equal((await call('/username', { username: 'listener_a', email: 'b@example.test' }, first.accessToken)).status, 200);
  assert.equal((await call('/me', null, second.accessToken)).data.customUsername, '');
  assert.equal((await call('/username', { username: 'listener_a' }, second.accessToken)).status, 409);
  const profile = await call('/me', { phoneNumber: '+91 12345', avatar: 'data:image/gif;base64,R0lGODlh' }, first.accessToken, 'PATCH');
  assert.equal(profile.data.profile.phoneNumber, '+91 12345');
  assert.equal((await call('/me', { avatar: 'javascript:alert(1)' }, first.accessToken, 'PATCH')).status, 400);
  assert.equal((await call('/me', { subscriptionTier: 'musify', isSuperAdmin: true }, first.accessToken, 'PATCH')).data.profile.subscriptionTier, 'free');
  assert.equal((await call('/library', { revision: 0, value: { likedSongs: [{ id: 'private' }] } }, first.accessToken, 'PUT')).status, 200);
  assert.deepEqual((await call('/library', null, second.accessToken)).data.value, {});
  assert.equal((await call('/library', { revision: 0, value: {} }, first.accessToken, 'PUT')).status, 409);
  const results = await Promise.all([1, 2].map(() => call('/library', { revision: 1, value: { playlists: [] } }, first.accessToken, 'PUT')));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const rotated = (await call('/auth/refresh', { refreshToken: first.refreshToken })).data;
  assert.notEqual(rotated.refreshToken, first.refreshToken);
  assert.equal((await call('/auth/refresh', { refreshToken: first.refreshToken })).status, 401);
  assert.equal((await call('/me', null, rotated.accessToken)).status, 401);
  assert.equal((await call('/auth/register', { name: 'Impersonator', email: 'admin@example.test', password: 'a long test password' })).status, 409);
});

test('admin identity requires verified Google provenance, not an email-shaped claim', () => {
  for (const provider of ['email', 'spotify', 'google']) for (const verified of [0, 1]) {
    const p = publicProfile({ email: 'admin@example.test', provider, verified, tier: 'free' });
    assert.equal(p.isSuperAdmin, provider === 'google' && verified === 1);
  }
  assert.throws(() => tokenCodec('weak'));
});

test('PKCE rejects invalid redirect, state, verifier and expired transactions', { skip: !mongoUri && 'Set MUSIFY_TEST_MONGODB_URI to run Atlas integration checks' }, async t => {
  const { app, db } = await testServer(t, { SPOTIFY_CLIENT_ID: 'test-public-id' });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const post = async (path, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const verifier = randomBytes(48).toString('base64url');
  assert.equal((await post('/auth/start', { provider: 'spotify', challenge: hash(verifier), redirect: 'https://attacker.test/' })).status, 400);
  const response = await post('/auth/start', { provider: 'spotify', challenge: hash(verifier), redirect: 'musify://callback' });
  const flow = await response.json();
  await db.collection('api_oauth').updateOne({ state: flow.state }, { $set: { expires: new Date(0) } });
  assert.equal((await post('/auth/complete', { state: flow.state, verifier, code: 'expired' })).status, 400);
  assert.equal(new URL(flow.url).searchParams.get('code_challenge_method'), 'S256');
  assert.equal((await post('/auth/complete', { state: flow.state, verifier: 'x'.repeat(43), code: 'stolen' })).status, 400);
});

test('matcher favors official, duration-aligned recordings and excludes unrequested variants', () => {
  const track = { name: 'Artist - Song', artist: 'Artist', duration_ms: 200000 };
  const ranked = rankTracks([{ ...track, id: 'cover', name: 'Song cover' }, { ...track, id: 'official', name: 'Artist - Song (Official Audio)' }, { ...track, id: 'loop', duration_ms: 3600000 }, { ...track, id: 'short', duration_ms: 30000 }, { ...track, id: 'wrong', name: 'Something else' }], { title: 'Song', artist: 'Artist', duration_ms: 200000 });
  assert.equal(ranked[0].id, 'official'); assert.equal(ranked[0].matchConfidence, 'high');
  assert.ok(!ranked.some(t => ['cover', 'loop', 'short'].includes(t.id)));
  assert.equal(rankTracks([{ ...track, name: 'Song cover' }], 'Song cover').length, 1);
});


test('startup rejects absent Atlas configuration without opening a local database', async () => {
  await assert.rejects(createServer({ JWT_SECRET: randomBytes(48).toString('hex'), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') }), /MONGODB_URI is required/);
});
