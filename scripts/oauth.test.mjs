import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizationRequest, googleCallbackTarget, exchangeCode } from '../server/oauth.mjs';
import { oauthErrorMessage } from '../shared/oauthErrors.mjs';

const env = { GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret', GOOGLE_CALLBACK_URL: 'http://127.0.0.1:8787/auth/google/callback' };
for (const redirect of ['http://localhost:5173/', 'musify://callback']) {
  test(`Google redirect remains exact through authorization, exchange and ${redirect}`, async () => {
    const request = authorizationRequest(env, { provider: 'google', redirect, challenge: 'test-challenge' }, 'test-state');
    assert.equal(new URL(request.url).searchParams.get('redirect_uri'), env.GOOGLE_CALLBACK_URL);
    assert.equal(new URL(request.url).searchParams.get('scope'), 'openid email profile');
    const flow = { provider: 'google', redirect, state: 'test-state', providerRedirect: request.providerRedirect };
    const target = new URL(googleCallbackTarget(flow, { code: 'test-code' }));
    assert.equal(target.searchParams.get('code'), 'test-code');
    assert.equal(target.searchParams.get('state'), 'test-state');
    assert.equal(target.origin, new URL(redirect).origin);
    await exchangeCode({ ...env, GOOGLE_CALLBACK_URL: 'https://changed.test/' }, flow, { code: 'test-code', verifier: 'test-verifier' }, async (url, options) => {
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      assert.equal(options.body.get('redirect_uri'), env.GOOGLE_CALLBACK_URL);
      return Response.json({ access_token: 'test-access-token' });
    });
  });
}
test('provider errors retain code/description but never log credentials or grants', async t => {
  const logs = []; t.mock.method(console, 'error', (...args) => logs.push(args));
  for (const code of ['invalid_client', 'redirect_uri_mismatch', 'invalid_scope']) {
    await assert.rejects(exchangeCode(env, { provider: 'google' }, { code: 'secret-code', verifier: 'secret-verifier' }, async () => Response.json({ error: code, error_description: 'Exact provider description', access_token: 'secret-token' }, { status: 401 })), error => {
      assert.equal(error.oauth.error, code);
      assert.equal(error.oauth.error_description, 'Exact provider description');
      assert.equal(oauthErrorMessage(error.oauth), `${code}: Exact provider description`);
      assert.equal(error.oauth.provider_status, 401);
      return true;
    });
  }
  const callback = new URL(googleCallbackTarget({ redirect: 'http://localhost:5173/', state: 's' }, { error: 'access_denied', error_description: 'Consent denied' }));
  assert.equal(callback.searchParams.get('error_description'), 'Consent denied');
  assert.equal(callback.searchParams.has('code'), false);
  await assert.rejects(exchangeCode(env, { provider: 'google' }, { code: 'secret-code', verifier: 'secret-verifier' }, async () => Response.json({ error: 'invalid_grant', error_description: 'test-secret secret-code secret-verifier', refresh_token: 'secret-refresh' }, { status: 400 })), /\[redacted\]/);
  assert(!/test-secret|secret-code|secret-verifier|secret-token|secret-refresh/.test(JSON.stringify(logs)));
});
