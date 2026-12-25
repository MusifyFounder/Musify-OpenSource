import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { androidGoogleConfigured, installAndroidGoogle } from '../server/googleAndroid.mjs';

test('Android Google usage must be explicitly enabled on the account service', () => {
  const GOOGLE_CLIENT_ID = '12345-web-client.apps.googleusercontent.com';
  assert.equal(androidGoogleConfigured({ GOOGLE_CLIENT_ID }), false);
  assert.equal(androidGoogleConfigured({ GOOGLE_CLIENT_ID, GOOGLE_ANDROID_ENABLED: 'true' }), true);
});

test('Android Google verifies expected audience and nonce and preserves the existing account', async () => {
  const env = {
    GOOGLE_CLIENT_ID: '12345-desktop-client.apps.googleusercontent.com',
    GOOGLE_ANDROID_WEB_CLIENT_ID: '12345-web-client.apps.googleusercontent.com',
    GOOGLE_ANDROID_ENABLED: 'true',
  };
  const handlers = new Map(), flows = new Map();
  const original = { email: 'account@example.test', provider: 'google', _id: 'existing-id', tier: 'pro' };
  let tokenNonce = 'wrong', issued = 0;
  installAndroidGoogle({ post: (path, fn) => handlers.set(path, fn) }, {
    env,
    oauth: {
      insertOne: async flow => flows.set(flow.state, { ...flow, _id: flow.state }),
      findOne: async query => flows.get(query.state),
      deleteOne: async query => ({ deletedCount: Number(flows.delete(query.state)) }),
    },
    users: {
      findOne: async () => original,
      updateOne: async (match, change) => {
        assert.equal(match.email, original.email);
        assert.equal(match.provider, 'google');
        assert.equal(change.$set.googleSub, 'google-subject');
        assert.equal(change.$set.tier, undefined);
      },
    },
    verifier: {
      async verifyIdToken({ audience }) {
        assert.equal(audience, env.GOOGLE_ANDROID_WEB_CLIENT_ID);
        return { getPayload: () => ({ email_verified: true, email: 'Account@example.test', sub: 'google-subject', nonce: tokenNonce }) };
      },
    },
    issue: async email => { issued++; assert.equal(email, original.email); return { profile: original }; },
    fail: (status, message) => Object.assign(Error(message), { status }),
  });
  let payload;
  const response = { json: value => { payload = value; } };
  await handlers.get('/auth/google/android/challenge')({}, response);
  const challenge = payload;
  assert.equal(challenge.clientId, env.GOOGLE_ANDROID_WEB_CLIENT_ID);
  const complete = () => handlers.get('/auth/google/android/complete')({ body: { state: challenge.state, idToken: 'abc.def.ghi' } }, response);
  await assert.rejects(complete(), { status: 401 });
  tokenNonce = challenge.nonce;
  await complete();
  assert.deepEqual(payload, { profile: original });
  await assert.rejects(complete(), { status: 400 });
  assert.equal(issued, 1);
});

test('Android Google verifier rejects invalid signature, issuer, audience and expiration', async () => {
  const audience = '12345-web-client.apps.googleusercontent.com';
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const original = OAuth2Client.prototype.getFederatedSignonCertsAsync;
  OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => ({
    certs: { test: keys.publicKey.export({ type: 'spki', format: 'pem' }) },
  });
  try {
    const handlers = new Map();
    let flow, issuances = 0;
    installAndroidGoogle({ post: (url, fn) => handlers.set(url, fn) }, {
      env: { GOOGLE_ANDROID_ENABLED: 'true', GOOGLE_ANDROID_WEB_CLIENT_ID: audience },
      oauth: {
        insertOne: async input => { flow = { ...input, _id: 'test' }; },
        findOne: async () => flow,
        deleteOne: async () => ({ deletedCount: 1 }),
      },
      users: { findOne: async () => null, updateOne: async () => {} },
      issue: async () => { issuances++; },
      fail: (status, message) => Object.assign(Error(message), { status }),
    });
    const response = { json() {} };
    await handlers.get('/auth/google/android/challenge')({}, response);
    const claims = {
      iss: 'https://accounts.google.com', aud: audience, sub: 'test-sub',
      email: 'listener@example.test', email_verified: true, nonce: flow.nonce,
      exp: Math.floor(Date.now() / 1000) + 300,
    };
    const complete = (idToken) => handlers.get('/auth/google/android/complete')({ body: { idToken, state: flow.state } }, response);
    const signed = (overrides = {}, key = keys.privateKey) =>
      jwt.sign({ ...claims, ...overrides }, key, { algorithm: 'RS256', keyid: 'test' });
    for (const token of [
      signed({}, other.privateKey), signed({ iss: 'https://evil.example' }), signed({ iss: 'googleapis.com' }),
      signed({ aud: 'different-client' }), signed({ exp: Math.floor(Date.now() / 1000) - 600 }),
    ]) await assert.rejects(complete(token), { status: 401 });
    await complete(signed());
    assert.equal(issuances, 1);
  } finally {
    OAuth2Client.prototype.getFederatedSignonCertsAsync = original;
  }
});
