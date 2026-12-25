import { cleanRetiredState, isRetiredKey } from '../../shared/retiredIntegrations.mjs';
import { oauthErrorMessage } from '../../shared/oauthErrors.mjs';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { StatusBar, Style } from '@capacitor/status-bar';
import { androidEndpoint } from './androidEndpoints.mjs';
import { normalizeAndroidPlayback, savedPlaybackTracks } from './androidPlaybackSource.mjs';
import { rankCatalog, uniqueRecordings } from './catalogRanking.mjs';
import { createAndroidBackend } from './androidBackend.mjs';
import { createAndroidCloudReadiness } from './androidCloud.mjs';

const desktop = window.electronAPI;
const Native = registerPlugin('MusifyNative');
const NativeGoogle = registerPlugin('MusifyGoogle');
export const platform = Object.freeze({ isElectron: !!desktop, isAndroid: Capacitor.getPlatform() === 'android', name: desktop ? 'windows' : Capacitor.getPlatform() });
const base = platform.isAndroid ? androidEndpoint(import.meta.env.VITE_ANDROID_API_URL || import.meta.env.VITE_API_URL) : (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
let catalogRetryAt = 0;
const android = platform.isAndroid ? createAndroidBackend(Native, { async searchYouTube(term, { signal, page }) {
  if (!base || Date.now() < catalogRetryAt || term.length < 2) return { status: 'unconfigured' };
  const region = new Intl.Locale(navigator.language || 'en').region;
  const query = new URLSearchParams({ q: term, ...(region && { region }), ...(page && { page }) });
  try {
    const response = await fetch(base + '/catalog/youtube?' + query, { signal, redirect: 'error', credentials: 'omit' });
    if (response.status === 404) {
      catalogRetryAt = Date.now() + 60000;
      return { status: 'unconfigured' };
    }
    if (response.status === 429) return { status: 'quota' };
    if (!response.ok) return { status: 'unavailable' };
    const result = await response.json();
    if (result.status === 'unconfigured') catalogRetryAt = Date.now() + 60000;
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    return { status: 'unavailable' };
  }
} }) : null;
const cloudReady = android && base ? createAndroidCloudReadiness(base) : null;
async function waitForAndroidCloud() {
  if (!cloudReady) return;
  try {
    if (navigator.onLine === false) throw Object.assign(Error('The phone has no network connection.'), { code: 'NETWORK_OFFLINE' });
    await cloudReady();
  } catch (error) { lastCloudError = error.code; throw error; }
}

const events = new EventTarget();
let spotifyPoll;
let lastCloudError = '';
let session = null, state = {}, revision = 0, pendingWrite = Promise.resolve(), accountEpoch = 0, transitioning = false;
let androidDirty = false, androidLibraryChange = 0;
const cancelled = () => new DOMException('Account session changed', 'AbortError');
function resetAccount() {
  const oldScope = platformBridge.accountSession.scope;
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(`musify_user_${oldScope}:`) && /(?:app_state|liked_songs|recent_tracks|playlists|last_playback|search_history|spotify_.*(?:token|secret))$/.test(key)) localStorage.removeItem(key);
    if (/spotify_.*(?:access_token|refresh_token|client_secret)$/.test(key)) localStorage.removeItem(key);
  }
  sessionStorage.removeItem('musify_sync_notice');
  sessionStorage.removeItem('musify_auth_error');
  accountEpoch++; transitioning = true; refreshing = null;
  window.__musifyPause?.();
  if (platform.isAndroid) void Native.stop().catch(() => {});
  state = {}; revision = 0; pendingWrite = Promise.resolve();
  clearInterval(spotifyPoll); spotifyPoll = null;
  platformBridge.accountSession = { scope: 'guest', profile: null };
  window.dispatchEvent(new Event('musify:account-reset'));
}
const on = (name, callback) => { const fn = e => callback(e.detail); events.addEventListener(name, fn); return () => events.removeEventListener(name, fn); };
const emit = (name, detail) => events.dispatchEvent(new CustomEvent(name, { detail }));
const vault = {
  async get(key) { if (desktop) return desktop.secureGet(key); if (platform.isAndroid) return (await Native.secureGet({ key })).value; return sessionStorage.getItem(key); },
  async set(key, value) { if (desktop) return desktop.secureSet(key, value); if (platform.isAndroid) return Native.secureSet({ key, value }); if (value == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); },
};
const request = async (path, options = {}) => {
  if (!base) {
    lastCloudError = 'CLOUD_UNCONFIGURED';
    throw Object.assign(Error('Cloud sign-in and account sync require a configured Musify service.'), { code: lastCloudError });
  }
  const epoch = accountEpoch;
  let response;
  try {
    const headers = { ...(options.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(session?.accessToken && options.authenticated !== false ? { Authorization: 'Bearer ' + session.accessToken } : {}), ...options.headers };
    response = await fetch(base + path, { ...options, headers, ...(android ? { redirect: 'error' } : {}),
      signal: options.signal || AbortSignal.timeout(android ? 12000 : 60000) });
  } catch (error) {
    if (!android || error.name === 'AbortError' || options.signal?.aborted) throw error;
    const native = await Native.health().catch(() => null);
    lastCloudError = native?.network === 'Offline' ? 'NETWORK_OFFLINE' : error.name === 'TimeoutError' ? 'CLOUD_TIMEOUT' : 'CLOUD_UNREACHABLE';
    throw Object.assign(Error(lastCloudError === 'NETWORK_OFFLINE' ? 'The phone has no network connection.' :
      lastCloudError === 'CLOUD_TIMEOUT' ? 'The Musify service did not respond in time.' : 'The Musify cloud API could not be reached.'), { code: lastCloudError });
  }
  const value = await response.json().catch(() => ({ error: `HTTP ${response.status}: API returned an invalid response.` }));
  if (epoch !== accountEpoch) throw cancelled();
  if (!response.ok) {
    if (android) lastCloudError = typeof value.code === 'string' && /^[A-Z_]{3,40}$/.test(value.code) ? value.code : 'CLOUD_HTTP_' + response.status;
    throw Object.assign(new Error(oauthErrorMessage(value)), { status: response.status, code: value.code, oauth: value.provider ? value : undefined });
  }
  return value;
};
let refreshing;
async function refresh() {
  if (!session?.refreshToken) return;
  const epoch = accountEpoch;
  refreshing ||= request('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: session.refreshToken }) }).then(async value => {
    if (epoch !== accountEpoch) throw cancelled();
    session = value; await vault.set('session', JSON.stringify(value));
  }).finally(() => { if (epoch === accountEpoch) refreshing = null; });
  return refreshing;
}
export async function api(path, body, method, requestOptions = {}) {
  if (transitioning) throw cancelled();
  const epoch = accountEpoch;
  const options = { ...requestOptions, ...(body === undefined ? {} : { method: method || 'POST', body: JSON.stringify(body) }) };
  try { return await request(path, options); } catch (error) {
    if (epoch !== accountEpoch) throw cancelled();
    if ((path.startsWith('/auth/') && error.code !== 'SPOTIFY_SESSION_EXPIRED') || error.status !== 401 || !session?.refreshToken) throw error;
    await refresh(); return request(path, options);
  }
}
async function saveSession(value) {
  resetAccount();
  session = value; await vault.set('session', JSON.stringify(value));
  if (value.syncWarning) sessionStorage.setItem('musify_sync_notice', value.syncWarning);
  if (desktop) await desktop.acceptSession(value.accessToken);
  sessionStorage.setItem('musify_active_account', value.profile.email);
  window.location.replace(window.location.pathname + window.location.hash);
}
export async function signIn(provider) {
  if (android && /^(google|youtube)$/i.test(provider)) {
    try {
      const epoch = accountEpoch;
      await waitForAndroidCloud();
      if (epoch !== accountEpoch) throw cancelled();
      const { state, nonce, clientId } = await api('/auth/google/android/challenge', {}, 'POST', { authenticated: false });
      const { idToken } = await NativeGoogle.signIn({ clientId, nonce });
      if (epoch !== accountEpoch) throw cancelled();
      await saveSession(await api('/auth/google/android/complete', { state, idToken }, 'POST', { authenticated: false }));
      return { success: true };
    } catch (error) {
      if (/^GOOGLE_[A-Z_]+$/.test(error.code || '')) lastCloudError = error.code;
      throw error;
    }
  }
  const verifier = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(48)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const redirect = platform.isElectron ? 'musify://callback' : platform.isAndroid ? 'com.reyansh.musify://callback' : window.location.origin + '/';
  const result = await api('/auth/start', { provider: provider.toLowerCase() === 'youtube' ? 'google' : provider.toLowerCase(), challenge, redirect });
  await vault.set('oauth', JSON.stringify({ verifier, state: result.state, expires: Date.now() + 600000 }));
  if (desktop) desktop.openExternal(result.url);
  else if (platform.isAndroid) await Browser.open({ url: result.url });
  else window.location.assign(result.url);
  return { success: true };
}
async function callback(url) {
  try {
    const target = new URL(url);
    const valid = platform.isElectron ? target.protocol === 'musify:' && target.hostname === 'callback' : platform.isAndroid ? target.protocol === 'com.reyansh.musify:' && target.hostname === 'callback' : target.origin === location.origin;
    if (!target.searchParams.has('state')) return;
    if (!valid) throw Error('OAuth callback origin or app scheme does not match this app. Restart sign-in from the same browser origin.');
    const flow = JSON.parse(await vault.get('oauth') || 'null');
    if (!flow || flow.expires < Date.now() || flow.state !== target.searchParams.get('state')) throw Error('Sign-in request expired. Try again.');
    await vault.set('oauth', null);
    if (!desktop && !platform.isAndroid) history.replaceState(null, '', location.pathname + location.hash);
    if (target.searchParams.has('error')) throw Error(oauthErrorMessage(Object.fromEntries(target.searchParams)));
    sessionStorage.removeItem('musify_auth_error');
    const value = await api('/auth/complete', { state: flow.state, verifier: flow.verifier, code: target.searchParams.get('code') });
    if (platform.isAndroid) await Browser.close().catch(() => {});
    await saveSession(value);
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error('[OAuth]', error.oauth || { error: error.message });
    if (!desktop && !platform.isAndroid) history.replaceState(null, '', location.pathname + location.hash);
    if (platform.isAndroid) await Browser.close().catch(() => {});
    sessionStorage.setItem('musify_auth_error', error.message); emit('auth-error', error.message);
  }
}
async function persistState(updates) {
  if (transitioning) throw cancelled();
  const epoch = accountEpoch;
  state = cleanRetiredState({ ...state, ...updates });
  const scope = platformBridge.accountSession.scope;
  if (android) {
    if ('lastPlaybackState' in updates && Object.keys(updates).length === 1) {
      await Preferences.set({ key: 'playback:' + scope, value: JSON.stringify(updates.lastPlaybackState) });
      return { success: true, state };
    }
    if (['playlists', 'likedSongs', 'recentlyPlayed'].some(key => key in updates)) {
      androidLibraryChange++;
      androidDirty ||= !!session;
    }
    await saveAndroidLibrary(scope);
    if (androidDirty) void syncAndroidLibrary().catch(reportSyncError);
    return { success: true, state };
  }
  localStorage.setItem(`musify_user_${scope}:musify_app_state`, JSON.stringify(state));
  if (desktop) await desktop.saveAppState(updates);
  if (session && ['playlists', 'likedSongs', 'recentlyPlayed'].some(key => key in updates)) {
    const snapshot = structuredClone({ playlists: state.playlists || [], likedSongs: state.likedSongs || [], recentlyPlayed: (state.recentlyPlayed || []).slice(0, 200) });
    pendingWrite = pendingWrite.catch(() => {}).then(async () => { if (epoch !== accountEpoch) throw cancelled(); const result = await api('/library', { revision, value: snapshot }, 'PUT'); if (epoch === accountEpoch) revision = result.revision; });
    pendingWrite.catch(error => { if (epoch === accountEpoch && error.name !== 'AbortError') window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message })); });
  }
  return { success: true, state };
}

const reportSyncError = error => {
  if (error.name !== 'AbortError') window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: error.message }));
};
async function saveAndroidLibrary(scope = platformBridge.accountSession.scope) {
  const record = { value: state, revision, dirty: androidDirty };
  if (android.ready) await android.writeLibrary(record);
  else await Preferences.set({ key: `library:${scope}`, value: JSON.stringify(record) });
}

let syncInFlight;
function syncAndroidLibrary() {
  if (!base || !session || transitioning) return Promise.resolve();
  if (syncInFlight) return syncInFlight;
  const epoch = accountEpoch;
  syncInFlight = (async () => {
    await waitForAndroidCloud();
    if (epoch !== accountEpoch) return;
    const profile = await api('/me');
    if (epoch !== accountEpoch) return;
    session.profile = profile;
    platformBridge.accountSession.profile = profile;
    await vault.set('session', JSON.stringify(session));
    emit('profile', profile);
    const change = androidLibraryChange;
    const cloud = await api('/library');
    if (epoch !== accountEpoch) return;
    if (androidDirty) {
      if (revision !== cloud.revision) throw Error('Library changed on another device. Local edits are still saved on this phone.');
      const snapshot = { playlists: state.playlists || [], likedSongs: state.likedSongs || [], recentlyPlayed: (state.recentlyPlayed || []).slice(0, 200) };
      const saved = await api('/library', { revision, value: snapshot }, 'PUT');
      if (epoch !== accountEpoch) return;
      revision = saved.revision;
      androidDirty = change !== androidLibraryChange;
    } else {
      revision = cloud.revision;
      state = { ...state, playlists: cloud.value?.playlists || [], likedSongs: cloud.value?.likedSongs || [], recentlyPlayed: cloud.value?.recentlyPlayed || [] };
      emit('library', state);
      emit('playlists', state.playlists);
    }
    await saveAndroidLibrary();
  })().catch(async error => {
    if (epoch === accountEpoch && (error.status === 401 || error.status === 403 && error.code === 'ACCOUNT_BANNED')) {
      resetAccount();
      session = null;
      await vault.set('session', null);
      location.reload();
      return;
    }
    throw error;
  }).finally(() => { syncInFlight = null; });
  return syncInFlight;
}
export const platformBridge = {
  ...desktop,
  platform: platform.name,
  apiUrl: base,
  socialUrl: android ? (androidEndpoint(import.meta.env.VITE_ANDROID_SOCIAL_URL || import.meta.env.VITE_SOCIAL_URL) || base) : import.meta.env.VITE_SOCIAL_URL || 'http://127.0.0.1:3457',
  get localBackendReady() { return android?.ready === true; },
  async getAndroidDiagnostics(signal) {
    if (!android) return null;
    const native = await Native.health().catch(() => null);
    const checkSignal = signal || AbortSignal.timeout(10000);
    const cloud = base ? request('/health', { signal: checkSignal, authenticated: false })
      .catch(error => ({ status: 'unavailable', code: error.code || (error.status ? 'HTTP ' + error.status : 'Network failure') })) : null;
    const search = android.checkCatalog(checkSignal).catch(() => android.searchStatus);
    const [health, catalog] = await Promise.all([cloud, search]);
    return {
      'Application ID': native?.applicationId || 'com.reyansh.musify',
      Version: native?.version || 'Unknown', Build: native?.build || 'Unknown',
      'Native bridge': native ? 'Responding' : 'Unavailable',
      'Local startup': android.state, 'Local SQLite': native?.storage || 'Unavailable',
      Network: native?.network || 'Unknown',
      'Cloud API': !base ? 'Not configured' : health?.status === 'ok' ? 'Reachable' : health?.code || 'Unavailable',
      'Cloud database': health?.database || 'Unverified',
      'Google authentication': health?.authentication?.googleAndroid ? 'Configured' : !base ? 'Cloud required' : health?.status === 'ok' ? 'Requires Android OAuth registration' : 'Unverified',
      'Email authentication': health?.authentication?.email ? (session ? 'Session stored' : 'Sign-in required') : !base ? 'Cloud required' : 'Unverified',
      'Catalog provider': catalog,
      'Native playback service': native?.mediaService ? 'Active' : 'Idle',
      'Last service error': [lastCloudError, android.lastSearchError].filter(Boolean).join(', ') || 'None observed',
    };
  },
  getSessionToken: async () => { if (transitioning) throw cancelled(); const epoch = accountEpoch; await refresh(); if (epoch !== accountEpoch) throw cancelled(); return session?.accessToken; },
  getFriendsList: () => api('/social/friends', {}),
  getFriendRequests: () => api('/social/requests', {}),
  getUserGroups: () => api('/social/groups', {}),
  sendFriendRequest: data => api('/social/request', data),
  respondFriendRequest: data => api('/social/respond', data),
  removeFriend: data => api('/social/remove', data),
  createGroup: data => api('/social/create', data),
  getMessages: data => api('/social/messages', data),
  sendMessage: data => api('/social/send', data),
  accountSession: desktop?.accountSession || { scope: 'guest', profile: null },
  async openProviderAuth(provider) { return signIn(provider); },
  startSpotifyAuth: () => signIn('spotify'),
  onGoogleAuthError: callback => on('auth-error', callback),
  async loginWithPassword(input, register = false) {
    const epoch = accountEpoch;
    await waitForAndroidCloud();
    if (epoch !== accountEpoch) throw cancelled();
    await saveSession(await api(register ? '/auth/register' : '/auth/login', input));
  },
  async logout() {
    const previous = session;
    resetAccount(); session = null;
    await vault.set('session', null); await vault.set('oauth', null);
    if (android && previous?.profile?.provider === 'google') await NativeGoogle.clear().catch(() => {});
    if (previous) await request('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken: previous.refreshToken }), headers: { Authorization: `Bearer ${previous.accessToken}` }, signal: AbortSignal.timeout(5000) }).catch(() => {});
    sessionStorage.removeItem('musify_active_account');
    if (desktop) await desktop.logout(); else location.reload();
  },
  openExternal: async url => { if (!/^https:\/\//.test(url)) return; if (desktop) desktop.openExternal(url); else if (platform.isAndroid) await Browser.open({ url }); else window.open(url, '_blank', 'noopener,noreferrer'); },
  searchYouTube: async (query, { signal } = {}) => {
    signal?.throwIfAborted();
    if (android) return android.search(query, { signal });
    const result = desktop ? await desktop.searchYouTube(query) : await api('/music/search?q=' + encodeURIComponent(query), undefined, undefined, { signal });
    signal?.throwIfAborted();
    return Array.isArray(result) ? result : result?.tracks || [];
  },
  async searchCatalog(query, { signal, cursor } = {}) {
    if (!android) return { tracks: await platformBridge.searchYouTube(query, { signal }) };
    const epoch = accountEpoch;
    const [page, imports, downloads] = await Promise.all([
      navigator.onLine === false && !/^https:\/\//i.test(query) ? { tracks: [], providers: { audius: 'offline', youtube: 'offline' } }
        : android.searchPage(query, { signal, cursor }),
      cursor ? [] : platformBridge.listOffline().catch(() => []),
      cursor ? [] : platformBridge.phoneDownloads().catch(() => []),
    ]);
    if (epoch !== accountEpoch) throw cancelled();
    signal?.throwIfAborted();
    const local = rankCatalog([...imports.filter(track => track.source === 'offline' && track.audio_stream),
      ...downloads.filter(item => item.state === 'complete' && item.uri).map(platformBridge.phoneDownloadTrack)], query);
    const saved = cursor || navigator.onLine === false || /^https:\/\//i.test(query)
      ? [] : rankCatalog(savedPlaybackTracks(state), query);
    const tracks = uniqueRecordings([...local, ...saved, ...page.tracks]);
    const ranked = rankCatalog(tracks, query);
    return { ...page, tracks: uniqueRecordings([...ranked, ...tracks]) };
  },
  async getYouTubeStream(id, { signal } = {}) {
    signal?.throwIfAborted();
    if (android) return { success: false, fallbackToIframe: true, error: 'YouTube playback uses its visible player on Android.' };
    if (desktop) {
      const requestId = crypto.randomUUID();
      const cancel = () => { void Promise.resolve(desktop.cancelYouTubeStream?.(requestId)).catch(() => {}); };
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const result = await desktop.getYouTubeStream(id, requestId);
        signal?.throwIfAborted();
        return { ...result, requestId };
      } finally { signal?.removeEventListener('abort', cancel); }
    }
    const result = await api('/music/resolve/' + encodeURIComponent(id), undefined, undefined, { signal });
    return { ...result, streamUrl: base + result.streamUrl };
  },
  cancelYouTubeStream: value => value.requestId && desktop?.cancelYouTubeStream ? desktop.cancelYouTubeStream(value.requestId) : Promise.resolve(),
  async getVideoStreams(id, { signal, quality = 'auto' } = {}) {
    if (android) throw Error('Video quality is managed by the YouTube player.');
    const result = desktop ? await desktop.getYouTubeVideoStreams(id, quality.replace(/p$/, '')) : await request('/music/video-streams/' + encodeURIComponent(id) + '?quality=' + encodeURIComponent(quality.replace(/p$/, '')), { signal });
    if (!result?.success) throw Error(result?.error || 'Video is unavailable for this track.');
    for (const stream of Object.values(result.qualities || {}).flat()) {
      const url = new URL(stream.streamUrl, base);
      if (url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com')) throw Error('Video requires a proxied stream.');
    }
    return { ...result, qualities: Object.fromEntries(Object.entries(result.qualities).map(([quality, group]) => [quality, group.map(stream => ({ ...stream, streamUrl: stream.streamUrl.startsWith('/') ? base + stream.streamUrl : stream.streamUrl }))])) };
  },
  async resolveAndroidLocal(track, signal) {
    const epoch = accountEpoch;
    const [imports, downloads] = await Promise.all([platformBridge.listOffline(), platformBridge.phoneDownloads()]);
    if (epoch !== accountEpoch) throw cancelled();
    signal?.throwIfAborted();
    const owned = [...imports, ...downloads.filter(item => item.state === 'complete' && item.uri)
      .map(platformBridge.phoneDownloadTrack)].find(item => item.id === track.id);
    const playback = normalizeAndroidPlayback(owned);
    if (!playback) throw Error('This audio file is saved on another device or has been removed from this phone.');
    return playback;
  },
  async rememberAndroidMatch(original, played, scope) {
    if (!android || scope !== platformBridge.accountSession.scope || !original.id || !played.playbackSource) return;
    const attach = item => item.id === original.id && item.source === original.source
      ? { ...item, playbackSource: played.playbackSource, ...(item.thumbnail ? {} : { thumbnail: played.thumbnail }) } : item;
    let changed = false;
    const remember = item => {
      const bound = attach(item);
      changed ||= bound !== item;
      return bound;
    };
    const playlists = (state.playlists || []).map(playlist => ({ ...playlist, tracks: (playlist.tracks || []).map(remember) }));
    const likedSongs = (state.likedSongs || []).map(remember);
    const recentlyPlayed = (state.recentlyPlayed || []).map(remember);
    if (!changed) return;
    await persistState({ playlists, likedSongs, recentlyPlayed });
    emit('playlists', state.playlists); emit('library', state);
  },
  async matchTrack(track, { signal } = {}) {
    const epoch = accountEpoch;
    const input = { title: track.name, artist: track.artist, duration_ms: track.duration_ms };
    let matches;
    if (android) {
      const existing = android.match(savedPlaybackTracks(state), input);
      if (existing.length) matches = uniqueRecordings(existing);
      else {
        const query = [input.title, input.artist].filter(Boolean).join(' ');
        const page = await android.searchPage(query, { signal, fresh: true });
        matches = android.match(page.tracks, input);
        if (!matches.length && input.artist && input.title && Object.values(page.providers).includes('ready')) {
          const titlePage = await android.searchPage(input.title, { signal, fresh: true });
          matches = android.match(titlePage.tracks, input);
        }
        if (!matches.length) {
          if (page.providers.audius === 'unavailable' && page.providers.youtube !== 'ready') {
            throw Error('Music lookup could not reach the catalogs. Check your connection and retry this saved track.');
          }
          if (page.providers.youtube !== 'ready') {
            throw Error('This saved track has no playable source on this phone. YouTube title lookup is unavailable. An exact recording saved from Windows or its YouTube link can play here.');
          }
          throw Error('The catalogs returned no playable recording with this title, artist, version and duration.');
        }
        matches = uniqueRecordings(matches);
      }
      signal?.throwIfAborted();
      if (matches.length > 1) throw Error('Several playable recordings match this entry. Choose the intended recording in Musify Search.');
    } else {
      matches = await api('/music/match', input);
    }
    if (!matches.length) throw Error('No confident match found. Search for this track to choose a recording.');
    const recording = matches[0], videoId = recording.source === 'audius' ? undefined : recording.videoId || recording.id;
    const candidate = track.thumbnail || track.coverUrl || track.album_art;
    const oldPlaylistFallback = !track.artworkSource && (state.playlists || []).some(p => p.cover === candidate && p.tracks?.some(t => t.id === track.id));
    const ownCover = track.artworkSource !== 'playlist' && !oldPlaylistFallback && candidate;
    const cover = ownCover || recording.thumbnail || recording.album_art || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '') || track.album_art || '';
    const matched = { ...track, ...recording, id: track.id, videoId, spotifyId: track.spotifyId, name: track.name || recording.name, artist: track.artist || recording.artist, thumbnail: cover, coverUrl: cover, album_art: cover, artworkSource: ownCover ? track.artworkSource : recording.source, matchPending: false };
    if (android) {
      if (epoch !== accountEpoch) throw cancelled();
      return normalizeAndroidPlayback(matched);
    }
    // Persist fallback artwork in this verified account's existing owned library only.
    const replace = item => item.id === track.id ? { ...item, thumbnail: cover, coverUrl: cover, album_art: cover, artworkSource: matched.artworkSource } : item;
    await persistState({ playlists: (state.playlists || []).map(p => ({ ...p, tracks: (p.tracks || []).map(replace) })), likedSongs: (state.likedSongs || []).map(replace) });
    if (epoch !== accountEpoch) throw cancelled();
    emit('playlists', state.playlists); emit('library', state);
    return matched;
  },
  getAppState: async () => state,
  saveAppState: persistState,
  getLikedSongs: async () => state.likedSongs || [],
  saveLikedSongs: likedSongs => persistState({ likedSongs }),
  getPlaylists: async () => state.playlists || [],
  savePlaylists: playlists => persistState({ playlists }),
  async createPlaylist(input) { const playlist = { id: crypto.randomUUID(), ...input, tracks: input.tracks || [] }; await persistState({ playlists: [...(state.playlists || []), playlist] }); return { success: true, playlist }; },
  async deletePlaylist(id) { return persistState({ playlists: (state.playlists || []).filter(p => p.id !== id) }); },
  async addTrackToPlaylist(id, track) { return persistState({ playlists: (state.playlists || []).map(p => p.id === id ? { ...p, tracks: [...p.tracks.filter(t => t.id !== track.id), track] } : p) }); },
  async removeTrackFromPlaylist(id, trackId) { return persistState({ playlists: (state.playlists || []).map(p => p.id === id ? { ...p, tracks: p.tracks.filter(t => t.id !== trackId) } : p) }); },
  addRecentTrack: track => persistState({ recentlyPlayed: [track, ...(state.recentlyPlayed || []).filter(t => t.id !== track.id)].slice(0, 100) }),
  async syncExternalPlaylists(_provider, url) {
    const epoch = accountEpoch;
    if (android) {
      const { playlist, warning } = await android.importSpotify(url);
      if (epoch !== accountEpoch || transitioning) throw cancelled();
      const playlists = [...(state.playlists || []).filter(item => item.id !== playlist.id), playlist];
      await persistState({ playlists });
      emit('playlists', playlists);
      emit('library', state);
      return { success: true, playlist, playlists, syncedPlaylists: 1, warning };
    }
    const result = await api('/spotify/import', url ? { url } : {}, 'POST');
    if (epoch !== accountEpoch || transitioning) throw cancelled();
    revision = result.library.revision;
    state = { ...state, ...result.library.value };
    const scope = platformBridge.accountSession.scope;
    localStorage.setItem(`musify_user_${scope}:musify_app_state`, JSON.stringify(state));
    if (desktop) await desktop.saveAppState(result.library.value);
    if (platform.isAndroid) await Preferences.set({ key: `library:${scope}`, value: JSON.stringify(state) });
    emit('playlists', state.playlists); emit('library', result.library.value);
    if (result.warning) window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: result.warning }));
    return { success: true, playlist: result.playlist || result.playlists[0], playlists: state.playlists, syncedPlaylists: result.playlists.length, warning: result.warning };
  },
  onLibraryUpdated: callback => on('library', callback),
  getSpotifyStatus: () => api('/spotify/status'),
  getAuthProviders: () => api('/auth/providers'),
  onSpotifyStatus: callback => on('spotify-status', callback),
  async disconnectProvider(provider) {
    if (provider.toLowerCase() !== 'spotify') return desktop?.disconnectProvider?.(provider);
    const result = await api('/spotify/disconnect', {});
    emit('spotify-status', { connected: false, syncedPlaylists: 0, profile: {} });
    return result;
  },
  onPlaylistsUpdated: callback => on('playlists', callback),
  getProfile: async () => ({ success: true, profile: session?.profile || platformBridge.accountSession.profile }),
  async updateProfile(details) { const result = await api('/me', details, 'PATCH'); session.profile = result.profile; await vault.set('session', JSON.stringify(session)); emit('profile', result.profile); return result; },
  updateProfileDetails: details => platformBridge.updateProfile(details),
  checkUsername: username => api('/username?value=' + encodeURIComponent(username)),
  async updateUsername({ username }) { const result = await api('/username', { username }); session.profile = result.profile; await vault.set('session', JSON.stringify(session)); emit('profile', result.profile); return result; },
  async uploadAvatar({ dataUrl }) { const result = await platformBridge.updateProfile({ avatar: dataUrl }); return { ...result, dataUrl: result.profile.picture }; },
  // Use the shared file input so the chosen image is synced on every platform.
  pickAndUploadAvatar: undefined,
  onProfileUpdated: callback => on('profile', callback),
  adminGetUsers: () => api('/admin/users'),
  adminUpdatePlan: input => api('/admin/plan', input),
  adminToggleBan: input => api('/admin/ban', input),
  adminRemoveUser: input => api('/admin/remove', input),
  async updateSubscriptionPlan({ tier }) { const profile = await api('/me'); emit('profile', profile); return { success: profile.subscriptionTier === tier, ...profile }; },
  async phoneDownloads() {
    const epoch = accountEpoch;
    const { items } = await Native.phoneDownload({ action: 'list' });
    return epoch === accountEpoch ? items : [];
  },
  phoneDownloadTrack(item) {
    return {
      id: 'download:' + item.audiusId, audiusId: item.audiusId, name: item.name, artist: item.artist, source: 'offline',
      duration_ms: item.duration_ms, audio_stream: Capacitor.convertFileSrc(item.uri),
    };
  },
  async downloadOffline(track) {
    if (android) {
      if (track.source !== 'audius' || !track.audiusId) throw Error('Download to Phone requires an Audius recording with downloads enabled by the artist. To play a file you already own, use Add audio file.');
      await Native.phoneDownload({ action: 'start', audiusId: track.audiusId });
      window.dispatchEvent(new Event('musify:phone-download-changed'));
      return;
    }
    if (track.source === 'spotify-import') track = await platformBridge.matchTrack(track);
    if (desktop) return desktop.downloadOffline(track);
    throw Error('Offline downloads are available in the installed app.');
  },
  async importOffline() {
    const scope = platformBridge.accountSession.scope, epoch = accountEpoch;
    const item = await Native.pickAudio();
    if (item.cancelled) return;
    if (epoch !== accountEpoch) throw cancelled();
    const items = await platformBridge.listOffline();
    if (epoch !== accountEpoch) throw cancelled();
    await Preferences.set({ key: 'offline:' + scope, value: JSON.stringify([...items, item]) });
  },
  async listOffline() {
    if (desktop) return desktop.listOffline();
    if (!android) return [];
    const scope = platformBridge.accountSession.scope;
    const items = JSON.parse((await Preferences.get({ key: 'offline:' + scope })).value || '[]');
    const prefix = 'offline/' + encodeURIComponent(scope) + '/';
    return Promise.all(items.filter(item => item.offlinePath?.startsWith(prefix) && !item.offlinePath.slice(prefix.length).includes('/'))
      .map(async item => ({ ...item, audio_stream: Capacitor.convertFileSrc((await Filesystem.getUri({ path: item.offlinePath, directory: Directory.Data })).uri) })));
  },
  async removeOffline(track) {
    if (desktop) return desktop.removeOffline(track.id);
    if (!android) return;
    const scope = platformBridge.accountSession.scope, epoch = accountEpoch;
    const items = await platformBridge.listOffline();
    const owned = items.find(item => item.id === track.id);
    if (epoch !== accountEpoch || !owned) return;
    await Filesystem.deleteFile({ path: owned.offlinePath, directory: Directory.Data });
    await Preferences.set({ key: 'offline:' + scope, value: JSON.stringify(items.filter(item => item.id !== track.id)) });
  },
  nativeAudio: Native,
  localLyrics: (input, signal) => android?.lyrics(input, signal),
};

export function applyIslandGeometry(value) {
  const style=document.documentElement.style;
  style.setProperty('--island-x',value.x+'%');
  style.setProperty('--island-y',String(value.y/100));
  style.setProperty('--island-width',String(value.width/100));
  style.setProperty('--island-height',String(value.height/100));
}
export async function initializePlatform() {
  if (android) await Native.getIsland().then(applyIslandGeometry).catch(() => {});
  document.documentElement.dataset.platform = platform.name;
  // The notch is an isolated view: it receives playback state over its restricted IPC channels.
  if (desktop && (location.hash === '#notch' || location.search.includes('window=notch'))) return;
  for (const key of Object.keys(localStorage)) {
    if (isRetiredKey(key)) { localStorage.removeItem(key); continue; }
    if (/spotify_.*(?:access_token|refresh_token|client_secret)$/.test(key)) localStorage.removeItem(key);
    if (key.startsWith('musify_user_') && key.endsWith(':musify_app_state')) {
      try { const clean = JSON.parse(localStorage.getItem(key), (name, value) => /^(?:access_token|refresh_token|client_secret|accessToken|refreshToken|clientSecret|token)$/.test(name) ? undefined : value); localStorage.setItem(key, JSON.stringify(cleanRetiredState(clean))); } catch {}
    }
  }
  try {
    const saved = JSON.parse(await vault.get('session') || 'null'); session = cleanRetiredState(saved);
    if (JSON.stringify(saved) !== JSON.stringify(session)) await vault.set('session', JSON.stringify(session));
  } catch { session = null; }
  if (session) {
    if (!android) try { await refresh(); } catch (error) { if (error.status === 401) { session = null; await vault.set('session', null); } }
    if (session) {
      // The identity namespace is frozen for this renderer lifetime.
      platformBridge.accountSession = { ...desktop?.accountSession, scope: session.profile._id || desktop?.accountSession?.scope || session.profile.email, profile: session.profile, socialToken: session.accessToken };
      if (desktop) { const snapshot = await desktop.acceptSession(session.accessToken).catch(() => null); if (snapshot) platformBridge.accountSession = { ...snapshot, scope: session.profile._id || snapshot.scope, profile: session.profile }; }
    }
  }
  if (!session) {
    platformBridge.accountSession = { scope: 'guest', profile: null };
    if (desktop?.accountSession?.profile?.email && desktop.accountSession.profile.email !== 'guest@musify.local') { await desktop.logout(); return; }
  }
  const scope = platformBridge.accountSession.scope;
  if (session?.profile?._id) {
    const legacyScope = desktop?.accountSession?.scope || session.profile.email;
    // Preserve EQ preferences when adopting immutable account IDs; libraries hydrate from Atlas.
    const target = `musify_user_${scope}:audio-preferences`, old = `musify_user_${legacyScope}:audio-preferences`;
    if (!localStorage.getItem(target)) {
      const value = localStorage.getItem(old) || (platform.isAndroid ? (await Preferences.get({ key: old })).value : null);
      if (value) { localStorage.setItem(target, value); if (platform.isAndroid) await Preferences.set({ key: target, value }); }
    }
  }
  if (session) platformBridge.accountSession.socialToken = session.accessToken;
  if (platform.isAndroid) {
    const { keys } = await Preferences.keys();
    for (const key of keys.filter(isRetiredKey)) await Preferences.remove({ key });
    for (const key of keys.filter(key => !isRetiredKey(key) && key.startsWith(`musify_user_${scope}:`))) { const { value } = await Preferences.get({ key }); if (value !== null) localStorage.setItem(key, value); }
  }
  if (android) {
    try { await android.initialize(scope); } catch { sessionStorage.setItem('musify_sync_notice', 'Local database unavailable. Musify is using app preferences for your library.'); }
    let record = await android.readLibrary();
    if (!record) {
      try {
        const legacy = JSON.parse((await Preferences.get({ key: 'library:' + scope })).value || '{}');
        record = legacy.value && typeof legacy.revision === 'number' ? legacy : { value: legacy, revision: 0, dirty: false };
      } catch { record = { value: {}, revision: 0, dirty: false }; }
    }
    state = record.value || {};
    try {
      const playback = (await Preferences.get({ key: 'playback:' + scope })).value;
      if (playback) state.lastPlaybackState = JSON.parse(playback);
    } catch { /* Keep the previous library snapshot. */ }
    revision = record.revision || 0;
    androidDirty = !!record.dirty;
    await Native.stop().catch(() => {});
  } else try { state = desktop ? (session ? await desktop.getAppState() : {}) : JSON.parse(localStorage.getItem(`musify_user_${scope}:musify_app_state`) || '{}'); } catch { state = {}; }
  state = cleanRetiredState(state);
  if (android) {
    await saveAndroidLibrary().catch(reportSyncError);
  } else if (session) {
    state = { ...state, playlists: [], likedSongs: [], recentlyPlayed: [] };
    try {
      const profile = await api('/me'); session.profile = profile; platformBridge.accountSession.profile = profile; state.userProfile = profile;
      const cloud = await api('/library'); revision = cloud.revision;
      state = { ...state, playlists: cloud.value?.playlists || [], likedSongs: cloud.value?.likedSongs || [], recentlyPlayed: cloud.value?.recentlyPlayed || [] };
    } catch { /* Authenticated online data never hydrates from another or stale local library. */ }
    const epoch = accountEpoch;
    let checking = false;
    spotifyPoll = setInterval(async () => {
      if (checking || epoch !== accountEpoch) return;
      checking = true;
      try {
        const status = await api('/spotify/status');
        emit('spotify-status', status);
        if (!status.connected || status.status !== 'pending') {
          clearInterval(spotifyPoll); spotifyPoll = null;
          if (status.error) window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: status.error }));
          if (status.warning) window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: status.warning }));
          if (status.status === 'synced') {
            const cloud = await api('/library');
            if (epoch !== accountEpoch) return;
            revision = cloud.revision; state = { ...state, ...cloud.value };
            emit('library', cloud.value); emit('playlists', cloud.value.playlists || []);
          }
        }
      } catch (error) { if (error.name !== 'AbortError') { clearInterval(spotifyPoll); spotifyPoll = null; } }
      finally { checking = false; }
    }, 2000);
  }
  const notice = sessionStorage.getItem('musify_sync_notice');
  if (notice) setTimeout(() => window.dispatchEvent(new CustomEvent('musify:sync-error', { detail: notice })), 1500);
  if (desktop) { desktop.onAuthCallback(url => void callback(url)); const url = await desktop.getAuthCallback(); if (url) await callback(url); }
  if (platform.isAndroid) {
    await App.addListener('appUrlOpen', ({ url }) => void callback(url));
    const launch = await App.getLaunchUrl(); if (launch?.url) await callback(launch.url);
    await StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    await App.addListener('backButton', () => window.dispatchEvent(new CustomEvent('musify:back')));
    const sync = () => { void syncAndroidLibrary().catch(reportSyncError); };
    window.addEventListener('online', sync);
    await App.addListener('appStateChange', ({ isActive }) => { if (isActive) sync(); });
    // The first cloud snapshot is applied after the renderer has mounted.
    window.addEventListener('musify:local-ready', sync, { once: true });
  } else if (!desktop) await callback(location.href);
}
