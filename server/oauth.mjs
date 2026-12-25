import { oauthErrorMessage } from '../shared/oauthErrors.mjs';
import { spotifyRedirectURI } from './spotifyRedirect.mjs';

// Only selected diagnostic fields leave the server. Never log the token response/body.
function diagnostic(value, secrets = []) {
  let text = typeof value === 'string' ? value : '';
  for (const secret of secrets.filter(Boolean)) text = text.split(secret).join('[redacted]');
  return text.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 2048);
}
export function providerError(provider, stage, body, status, secrets = []) {
  const details = {
    provider, stage, provider_status: status,
    error: diagnostic(body?.error, secrets) || 'oauth_provider_error',
    error_description: diagnostic(body?.error_description, secrets),
  };
  console.error('[OAuth]', details);
  return Object.assign(new Error(oauthErrorMessage(details)), { status: 400, oauth: details });
}
export function authorizationRequest(env, input, state) {
  const google = input.provider === 'google';
  const id = google ? env.GOOGLE_CLIENT_ID : env.SPOTIFY_CLIENT_ID;
  if (!id || (google && (!env.GOOGLE_CALLBACK_URL || !env.GOOGLE_CLIENT_SECRET))) {
    throw Object.assign(new Error(`${input.provider} sign-in requires ${google ? 'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_CALLBACK_URL' : 'SPOTIFY_CLIENT_ID'} on the server.`), { status: 503, expose: true });
  }
  const providerRedirect = google ? env.GOOGLE_CALLBACK_URL : spotifyRedirectURI(env);
  const params = new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: providerRedirect, state,
    scope: google ? 'openid email profile' : 'user-read-email user-read-private playlist-read-private playlist-read-collaborative user-library-read', code_challenge: input.challenge, code_challenge_method: 'S256' });
  return { providerRedirect, url: `${google ? 'https://accounts.google.com/o/oauth2/v2/auth' : 'https://accounts.spotify.com/authorize'}?${params}` };
}
export function googleCallbackTarget(flow, query) {
  const target = new URL(flow.redirect);
  target.searchParams.set('state', flow.state);
  if (query.error) {
    const error = providerError('google', 'authorization', query, 400);
    target.searchParams.set('error', error.oauth.error);
    target.searchParams.set('error_description', error.oauth.error_description);
  } else target.searchParams.set('code', String(query.code || ''));
  return target.href;
}
export async function exchangeCode(env, flow, input, fetcher = fetch) {
  const google = flow.provider === 'google';
  // Pin the exact redirect sent at authorization time, even if configuration changes mid-flow.
  const redirect = flow.providerRedirect || (google ? env.GOOGLE_CALLBACK_URL : flow.redirect);
  const params = new URLSearchParams({ grant_type: 'authorization_code', code: input.code, code_verifier: input.verifier,
    client_id: google ? env.GOOGLE_CLIENT_ID : env.SPOTIFY_CLIENT_ID, redirect_uri: redirect });
  if (google) params.set('client_secret', env.GOOGLE_CLIENT_SECRET || '');
  const headers = !google && env.SPOTIFY_CLIENT_SECRET ? { Authorization: `Basic ${Buffer.from(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`).toString('base64')}` } : {};
  const response = await fetcher(google ? 'https://oauth2.googleapis.com/token' : 'https://accounts.spotify.com/api/token', { method: 'POST', body: params, headers, signal: AbortSignal.timeout(15000) });
  let body;
  try { body = await response.json(); } catch { body = { error: 'invalid_provider_response', error_description: `Token endpoint returned HTTP ${response.status} without a JSON OAuth response.` }; }
  if (!body || !response.ok || body.error) throw providerError(flow.provider, 'token_exchange', body, response.status, [env.GOOGLE_CLIENT_SECRET, env.SPOTIFY_CLIENT_SECRET, input.code, input.verifier, body?.access_token, body?.refresh_token, body?.id_token]);
  return body;
}

export function spotifyCallbackTarget(flow, query) {
  const target = new URL(flow.redirect); target.searchParams.set('state', flow.state);
  if (query.error) {
    const error = providerError('spotify', 'authorization', query, 400);
    target.searchParams.set('error', error.oauth.error); target.searchParams.set('error_description', error.oauth.error_description);
  } else target.searchParams.set('code', String(query.code || ''));
  return target.href;
}
