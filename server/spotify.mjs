import { providerError, authorizationRequest } from './oauth.mjs';
import { mergeSpotifyLibrary } from './library.mjs';
import { fetchSpotifyPublic, spotifyReference } from './spotifyPublic.mjs';
import { spotifyRedirectURI } from './spotifyRedirect.mjs';

export function spotifyAvailability(env) {
  let redirectUri;
  try { redirectUri = spotifyRedirectURI(env); } catch (error) { return { available: false, reason: error.message }; }
  if (env.SPOTIFY_OAUTH_ENABLED === 'false') return { available: false, redirectUri, reason: 'Spotify sign-in is disabled. Public URL import is available in Library.' };
  try { authorizationRequest(env, { provider: 'spotify', challenge: 'availability', redirect: 'musify://callback' }, 'availability'); }
  catch { return { available: false, redirectUri, reason: 'Spotify sign-in is unavailable. Use Google or email; public URL import is available in Library.' }; }
  return { available: true, redirectUri };
}

export const SPOTIFY_SCOPES = 'user-read-email user-read-private playlist-read-private playlist-read-collaborative user-library-read';
export function spotifyCallbackURL(env) { return spotifyRedirectURI(env); }
export function spotifyTokenHeaders(env) {
  return env.SPOTIFY_CLIENT_SECRET ? { Authorization: `Basic ${Buffer.from(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`).toString('base64')}` } : {};
}
export async function spotifyJSON(response, stage, secrets = []) {
  let body;
  try { body = await response.json(); } catch { body = { error: 'invalid_provider_response', error_description: `Spotify returned HTTP ${response.status} without JSON.` }; }
  if (!response.ok || body?.error) {
    const apiError = body?.error;
    throw providerError('spotify', stage, {
      error: typeof apiError === 'string' ? apiError : `spotify_http_${response.status}`,
      error_description: body?.error_description || apiError?.message || (response.status === 403 ? 'Spotify denied access. Check Development Mode user access, Premium eligibility and the granted scopes in the Spotify dashboard.' : `Spotify API returned HTTP ${response.status}.`),
    }, response.status, secrets);
  }
  return body;
}
export function playlistId(value) {
  let id;
  if (typeof value !== 'string') throw Object.assign(new Error('Enter a Spotify playlist URL.'), { status: 400 });
  if (/^spotify:playlist:[A-Za-z0-9]{22}$/.test(value)) id = value.split(':')[2];
  else { try { const url = new URL(value); if (url.protocol === 'https:' && url.hostname === 'open.spotify.com') id = url.pathname.match(/^\/(?:intl-[a-z]+\/)?playlist\/([A-Za-z0-9]{22})\/?$/)?.[1]; } catch {} }
  if (!id) throw Object.assign(new Error('Use a valid https://open.spotify.com/playlist/... URL.'), { status: 400 });
  return id;
}
export function spotifyTrack(item) {
  const track = item?.track || item?.item || item;
  if (!track?.id || track.is_local || track.type === 'episode' || !track.name) return null;
  return { id: `spotify:${track.id}`, spotifyId: track.id, name: track.name, artist: (track.artists || []).map(a => a.name).filter(Boolean).join(', ') || 'Unknown artist', duration_ms: track.duration_ms || 0, album_art: track.album?.images?.[0]?.url || '', source: 'spotify-import', matchPending: true };
}
export function createSpotifyService({ env, users, providers, libraries, cipher, fetcher = fetch }) {
  const refreshing = new Map(), syncing = new Map();
  const controller = new AbortController();
  const signal = () => AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
  const key = user => String(user._id);
  async function grantFor(user, force = false) {
    const ownerId = user._id;
    const row = await providers.findOne({ ownerId, provider: 'spotify' });
    if (!row) throw Object.assign(new Error('Connect Spotify before importing its library.'), { status: 409 });
    const grant = cipher.open(row.value);
    if (!force && grant.expires > Date.now() + 30000) return grant;
    if (!refreshing.has(key(user))) refreshing.set(key(user), (async () => {
      const params = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: grant.refresh_token || '', client_id: env.SPOTIFY_CLIENT_ID });
      const response = await fetcher('https://accounts.spotify.com/api/token', { method: 'POST', body: params, headers: spotifyTokenHeaders(env), signal: signal() });
      const next = await spotifyJSON(response, 'token_refresh', [env.SPOTIFY_CLIENT_SECRET, grant.refresh_token, grant.access_token]);
      const value = { ...grant, ...next, refresh_token: next.refresh_token || grant.refresh_token, expires: Date.now() + next.expires_in * 1000 };
      await providers.updateOne({ ownerId, provider: 'spotify' }, { $set: { value: cipher.seal(value) } }); return value;
    })().finally(() => refreshing.delete(key(user))));
    return refreshing.get(key(user));
  }
  async function get(user, path) {
    const url = new URL(path, 'https://api.spotify.com/v1/');
    if (url.origin !== 'https://api.spotify.com' || !url.pathname.startsWith('/v1/')) throw Object.assign(new Error('Invalid Spotify pagination URL.'), { status: 502 });
    let grant = await grantFor(user);
    const send = () => fetcher(url.href, { headers: { Authorization: `Bearer ${grant.access_token}` }, signal: signal() });
    let response = await send(); if (response.status === 401) { grant = await grantFor(user, true); response = await send(); }
    return spotifyJSON(response, 'library_api', [env.SPOTIFY_CLIENT_SECRET, grant.access_token, grant.refresh_token]);
  }
  async function all(user, path) {
    const seen = new Set(), rows = [];
    while (path) {
      if (seen.has(path) || seen.size >= 500) throw Object.assign(new Error('Spotify pagination exceeded its safe limit.'), { status: 502 });
      seen.add(path); const page = await get(user, path); rows.push(...(page.items || [])); path = page.next;
      if (rows.length > 10000) throw Object.assign(new Error('Spotify import exceeds 10,000 items.'), { status: 413 });
    }
    return rows;
  }
  async function playlist(user, p) {
    const tracks = (await all(user, `playlists/${encodeURIComponent(p.id)}/items?limit=50`)).map(spotifyTrack).filter(Boolean);
    return { id: `spotify:${p.id}`, spotifyId: p.id, name: p.name || 'Spotify playlist', cover: p.images?.[0]?.url || '', tracks, importProvider: 'spotify', ownerId: key(user) };
  }
  function sync(user, url) {
    const reference = url ? spotifyReference(url) : null;
    const identity = key(user) + ':' + (reference ? `${reference.type}:${reference.id}` : 'library');
    if (!syncing.has(identity)) syncing.set(identity, (async () => {
      if (reference) {
        const imported = await fetchSpotifyPublic(url, { fetcher, signal: signal() });
        if (!await users.findOne({ _id: user._id, banned: { $ne: true } })) throw Object.assign(new Error('Import account is no longer active.'), { status: 403 });
        const playlists = [{ ...imported.playlist, ownerId: key(user) }];
        const library = await mergeSpotifyLibrary(libraries, user, { playlists, likedSongs: [] }, false);
        return { success: true, playlist: library.value.playlists.find(p => p.id === playlists[0].id), playlists, likedSongs: [], library, warning: imported.warning };
      }
      let playlists, likedSongs = [];
      const warnings = [], preserveIds = [];
      {
        likedSongs = (await all(user, 'me/tracks?limit=50')).map(spotifyTrack).filter(Boolean).map(t => ({ ...t, importProvider: 'spotify-liked' }));
        playlists = [];
        for (const p of await all(user, 'me/playlists?limit=50')) if (p?.id) {
          try { playlists.push(await playlist(user, p)); }
          catch (error) {
            if (![403, 404].includes(error.oauth?.provider_status)) throw error;
            warnings.push(`${p.name || p.id}: ${error.message}`);
            preserveIds.push(`spotify:${p.id}`);
          }
        }
      }
      if (!await users.findOne({ _id: user._id, banned: { $ne: true } })) throw Object.assign(new Error('Spotify import account is no longer active.'), { status: 403 });
      if (!await providers.findOne({ ownerId: user._id, provider: 'spotify' })) throw Object.assign(new Error('Spotify was disconnected during import.'), { status: 409 });
      const library = await mergeSpotifyLibrary(libraries, user, { playlists, likedSongs, preserveIds }, true);
      const warning = warnings.join('; ').slice(0, 2048);
      await providers.updateOne({ ownerId: user._id, provider: 'spotify' }, { $set: { syncStatus: 'synced', syncWarning: warning, syncedPlaylists: library.value.playlists.filter(p => p.importProvider === 'spotify').length, lastSyncedAt: new Date() }, $unset: { syncError: '' } });
      return { success: true, playlists, likedSongs, library, warning };
    })().catch(async error => {
      console.error('[Spotify import]', error.message);
      if (!reference) await providers.updateOne({ ownerId: user._id, provider: 'spotify' }, { $set: { syncStatus: 'error', syncError: error.message } });
      throw error;
    }).finally(() => syncing.delete(identity)));
    return syncing.get(identity);
  }
  return { sync, grantFor, get, close: async () => { controller.abort(); await Promise.allSettled([...syncing.values(), ...refreshing.values()]); } };
}
