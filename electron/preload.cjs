const { contextBridge, ipcRenderer } = require('electron');

const INVOKE_CHANNELS = new Set(["admin:get-users", "admin:remove-user", "admin:toggle-ban", "admin:update-plan", "auth:disconnect-provider", "auth:open-provider-popup", "check-username", "liked-songs:add", "liked-songs:get", "liked-songs:remove", "liked-songs:save", "lyrics:clear-cached-translations", "lyrics:get-cached-translation", "lyrics:save-cached-translation", "mongodb:set-uri", "native:accept-session", "native:auth-callback", "native:offline-download", "native:offline-list", "native:offline-remove", "native:secure-get", "native:secure-set", "native:startup-get", "native:startup-set", "playlists:add-track", "playlists:create", "playlists:delete", "playlists:get", "playlists:remove-track", "playlists:save", "profile:get", "profile:pick-and-upload-avatar", "profile:update-details", "profile:upload-avatar", "session:local", "session:logout", "settings:get", "settings:get-cookie", "settings:save", "settings:save-cookie", "social:block-friend", "social:create-group", "social:get-friend-requests", "social:get-friends-list", "social:get-group-details", "social:get-messages", "social:get-port", "social:get-user-groups", "social:remove-friend", "social:respond-friend-request", "social:send-friend-request", "social:send-message", "social:unblock-friend", "song:download-to-pc", "spotify:refresh-token", "spotify:start-auth", "state:add-recent", "state:get", "state:save", "state:toggle-like", "subscription:update-plan", "sync:external-playlists", "system:gc", "update-profile", "update-username", "voice:get-shortcut", "voice:set-shortcut", "window:isMaximized", "youtube:clear-cookie", "youtube:get-cookie-status", "youtube:get-recommendations", "youtube:get-stream", "youtube:save-cookie", "youtube:search"]);
INVOKE_CHANNELS.add('youtube:video-streams');
INVOKE_CHANNELS.add('youtube:embed-host');
INVOKE_CHANNELS.add('native:voice-fullscreen');
INVOKE_CHANNELS.add('youtube:cancel-stream');
for (const channel of ['presence:update', 'presence:enabled', 'presence:status']) INVOKE_CHANNELS.add(channel);
const invokeAllowed = (channel, ...args) => { if (!INVOKE_CHANNELS.has(channel)) throw Error('IPC channel denied'); return ipcRenderer.invoke(channel, ...args); };

const accountSession = ipcRenderer.sendSync('session:snapshot');
const invokeSession = (channel, ...args) => invokeAllowed(channel, accountSession.version, ...args);

const presenceAPI = {
  updateDiscordPresence: payload => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(k => !['title', 'artist', 'cover', 'currentTime', 'duration', 'playing', 'filterMode'].includes(k))) throw Error('Invalid presence payload');
    return invokeSession('presence:update', payload);
  },
  setDiscordRpcEnabled: enabled => { if (typeof enabled !== 'boolean') throw Error('Invalid presence setting'); return invokeSession('presence:enabled', enabled); },
  getDiscordRpcStatus: () => invokeSession('presence:status'),
  onDiscordRpcStatus: callback => { if (typeof callback !== 'function') throw Error('Invalid status listener'); const fn = (_event, value) => callback(value); ipcRenderer.on('presence:status', fn); return () => ipcRenderer.removeListener('presence:status', fn); },
};
contextBridge.exposeInMainWorld('musify', presenceAPI);

contextBridge.exposeInMainWorld('electronAPI', {
  ...presenceAPI,
  accountSession,
  secureGet: key => { if (!['session', 'oauth'].includes(key)) throw Error('Invalid vault key'); return invokeAllowed('native:secure-get', key); },
  secureSet: (key, value) => { if (!['session', 'oauth'].includes(key) || (value !== null && (typeof value !== 'string' || value.length > 65536))) throw Error('Invalid vault value'); return invokeAllowed('native:secure-set', key, value); },
  acceptSession: async token => { if (typeof token !== 'string' || token.length > 8192) throw Error('Invalid session token'); await invokeAllowed('native:accept-session', token); Object.assign(accountSession, ipcRenderer.sendSync('session:snapshot')); return accountSession; },
  getAuthCallback: () => invokeAllowed('native:auth-callback'),
  getStartup: () => invokeAllowed('native:startup-get'),
  setVoiceFullscreen: enabled => { if (typeof enabled !== 'boolean') throw Error('Invalid fullscreen value'); return invokeAllowed('native:voice-fullscreen', enabled); },
  setStartup: enabled => invokeAllowed('native:startup-set', enabled),
  listOffline: () => invokeAllowed('native:offline-list'),
  downloadOffline: track => invokeAllowed('native:offline-download', track),
  removeOffline: id => invokeAllowed('native:offline-remove', id),
  onAuthCallback: callback => { const fn = (_e, url) => callback(url); ipcRenderer.on('auth:callback', fn); return () => ipcRenderer.removeListener('auth:callback', fn); },
  onMediaAction: callback => { const fn = (_e, action) => callback(action); ipcRenderer.on('native:media-action', fn); return () => ipcRenderer.removeListener('native:media-action', fn); },
  onSessionReset: callback => {
    const listener = () => callback();
    ipcRenderer.on('session:reset', listener);
    return () => ipcRenderer.removeListener('session:reset', listener);
  },
  downloadSong: track => invokeSession('song:download-to-pc', track),
  onDownloadStatus: callback => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('song:download-status', listener);
    return () => ipcRenderer.removeListener('song:download-status', listener);
  },
  logout: () => invokeSession('session:logout'),
  localLogin: (profile) => invokeSession('session:local', profile),
  platform: process.platform,

  // Window Controls
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => invokeAllowed('window:isMaximized'),

  // External Links & System GC
  openExternal: (url) => ipcRenderer.send('shell:openExternal', url),
  triggerGc: () => invokeAllowed('system:gc'),

  // App Visibility & Throttling
  onVisibilityChange: (callback) => {
    const subscription = (_event, state) => callback(state);
    ipcRenderer.on('window:visibility', subscription);
    return () => ipcRenderer.removeListener('window:visibility', subscription);
  },

  // Headless YouTube Search & Stream API
  searchYouTube: (query) => invokeAllowed('youtube:search', query),
  getYouTubeRecommendations: (lastSong) => invokeAllowed('youtube:get-recommendations', lastSong),
  getYouTubeStream: (videoId, requestId) => {
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-f\d-]{36}$/i.test(requestId))) throw Error('Invalid stream request');
    return invokeAllowed('youtube:get-stream', videoId, requestId);
  },
  cancelYouTubeStream: requestId => {
    if (typeof requestId !== 'string' || !/^[a-f\d-]{36}$/i.test(requestId)) throw Error('Invalid stream request');
    return invokeAllowed('youtube:cancel-stream', requestId);
  },
  getYouTubeEmbedHost: () => invokeAllowed('youtube:embed-host'),
  getYouTubeVideoStreams: (videoId, quality = 'auto') => invokeAllowed('youtube:video-streams', videoId, quality),
  releaseAudioSource: (streamId) => ipcRenderer.send('audio:release-source', streamId),
  saveYouTubeCookie: (cookie) => invokeSession('youtube:save-cookie', cookie),
  saveCookie: (cookie) => invokeSession('settings:save-cookie', cookie),
  getCookie: () => invokeSession('settings:get-cookie'),
  getYouTubeCookieStatus: () => invokeSession('youtube:get-cookie-status'),
  clearYouTubeCookie: () => invokeSession('youtube:clear-cookie'),
  onYouTubeAuthExpired: (callback) => {
    const subscription = (_event, data) => callback(data);
    ipcRenderer.on('youtube:auth-expired', subscription);
    return () => ipcRenderer.removeListener('youtube:auth-expired', subscription);
  },

  // Multi-Provider Secure BrowserWindow OAuth & Library Sync Flow
  startSpotifyAuth: (credentials) => invokeSession('spotify:start-auth', credentials),
  refreshSpotifyToken: (credentials) => invokeSession('spotify:refresh-token', credentials),
  openProviderAuth: (provider, options = {}) => invokeSession('auth:open-provider-popup', { provider, ...options }),
  disconnectProvider: (provider) => invokeSession('auth:disconnect-provider', provider),
  syncExternalPlaylists: (provider) => invokeSession('sync:external-playlists', { provider }),
  onSpotifyToken: (callback) => {
    const subscription = (_event, tokenData) => callback(tokenData);
    ipcRenderer.on('spotify:token-received', subscription);
    return () => ipcRenderer.removeListener('spotify:token-received', subscription);
  },
  onSpotifyAuthError: (callback) => {
    const subscription = (_event, error) => callback(error);
    ipcRenderer.on('spotify:auth-error', subscription);
    return () => ipcRenderer.removeListener('spotify:auth-error', subscription);
  },

  // Google Loopback Authentication Events (http://localhost:3456/callback)
  onGoogleAuthSuccess: (callback) => {
    const subscription = (_event, data) => callback(data);
    ipcRenderer.on('auth:google-success', subscription);
    return () => ipcRenderer.removeListener('auth:google-success', subscription);
  },
  onGoogleAuthError: (callback) => {
    const subscription = (_event, error) => callback(error);
    ipcRenderer.on('auth:google-error', subscription);
    return () => ipcRenderer.removeListener('auth:google-error', subscription);
  },

  // Customizable User Profile & Local Image/GIF Avatar Storage Engine
  getProfile: () => invokeSession('profile:get'),
  updateProfileDetails: (details) => invokeSession('profile:update-details', details),
  updateProfile: (details) => invokeSession('update-profile', details),
  updateSubscriptionPlan: (payload) => invokeSession('subscription:update-plan', payload),
  adminGetUsers: (payload) => invokeSession('admin:get-users', payload),
  adminUpdatePlan: (payload) => invokeSession('admin:update-plan', payload),
  adminToggleBan: (payload) => invokeSession('admin:toggle-ban', payload),
  adminRemoveUser: (payload) => invokeSession('admin:remove-user', payload),
  uploadAvatar: (payload) => invokeSession('profile:upload-avatar', payload),
  pickAndUploadAvatar: () => invokeSession('profile:pick-and-upload-avatar'),
  checkUsername: (username, userEmail) => invokeSession('check-username', username, userEmail),
  updateUsername: (payload) => invokeSession('update-username', payload),
  setMongoDbUri: (uri) => invokeSession('mongodb:set-uri', uri),
  onProfileUpdated: (callback) => {
    const subscription = (_event, profile) => callback(profile);
    ipcRenderer.on('profile:updated', subscription);
    return () => ipcRenderer.removeListener('profile:updated', subscription);
  },
  onStateUpdated: (callback) => {
    const subscription = (_event, state) => callback(state);
    ipcRenderer.on('state:updated', subscription);
    return () => ipcRenderer.removeListener('state:updated', subscription);
  },
  onPlaylistsUpdated: (callback) => {
    const subscription = (_event, playlists) => callback(playlists);
    ipcRenderer.on('playlists:updated', subscription);
    return () => ipcRenderer.removeListener('playlists:updated', subscription);
  },

  // Local Platform-Agnostic Playlist Storage API
  getPlaylists: () => invokeSession('playlists:get'),
  savePlaylists: (playlists) => invokeSession('playlists:save', playlists),
  createPlaylist: (playlistData) => invokeSession('playlists:create', playlistData),
  deletePlaylist: (playlistId) => invokeSession('playlists:delete', playlistId),
  addTrackToPlaylist: (playlistId, track) => invokeSession('playlists:add-track', { playlistId, track }),
  removeTrackFromPlaylist: (playlistId, trackId) => invokeSession('playlists:remove-track', { playlistId, trackId }),

  // System-Wide Floating Notch IPC
  resizeNotch: (dimensions) => ipcRenderer.send('notch:resize', dimensions),
  setDesktopNotchVisible: visible => ipcRenderer.send('notch:visibility', visible),
  setNotchInteraction: state => ipcRenderer.send('notch:interaction', state),
  focusNotch: () => ipcRenderer.send('notch:focus'),
  collapseNotch: () => ipcRenderer.send('notch:collapse-window'),
  onNotchCollapse: callback => { const fn = () => callback(); ipcRenderer.on('notch:collapse', fn); return () => ipcRenderer.removeListener('notch:collapse', fn); },
  broadcastNotchState: (state) => ipcRenderer.send('notch:broadcast-state', accountSession.version, state),
  sendNotchAction: (payload) => ipcRenderer.send('notch:action', accountSession.version, payload),
  requestNotchSync: () => ipcRenderer.send('notch:request-sync'),
  onNotchStateUpdate: (callback) => {
    const subscription = (_event, state) => callback(state);
    ipcRenderer.on('notch:state-updated', subscription);
    return () => ipcRenderer.removeListener('notch:state-updated', subscription);
  },
  onNotchExecuteAction: (callback) => {
    const subscription = (_event, action) => callback(action);
    ipcRenderer.on('notch:execute-action', subscription);
    return () => ipcRenderer.removeListener('notch:execute-action', subscription);
  },
  onNotchGetState: (callback) => {
    const subscription = (_event) => callback();
    ipcRenderer.on('notch:get-state', subscription);
    return () => ipcRenderer.removeListener('notch:get-state', subscription);
  },

  // Push-to-Talk (PTT) Global Voice IPC
  onStartVoiceRecording: (callback) => {
    const subscription = (_event) => callback();
    ipcRenderer.on('start-voice-recording', subscription);
    return () => ipcRenderer.removeListener('start-voice-recording', subscription);
  },
  onStopVoiceRecording: (callback) => {
    const subscription = (_event) => callback();
    ipcRenderer.on('stop-voice-recording', subscription);
    return () => ipcRenderer.removeListener('stop-voice-recording', subscription);
  },
  onToggleListening: (callback) => {
    const subscription = (_event, data) => callback(data);
    ipcRenderer.on('agent:toggle-listening', subscription);
    return () => ipcRenderer.removeListener('agent:toggle-listening', subscription);
  },
  getVoiceShortcut: () => invokeSession('voice:get-shortcut'),
  setVoiceShortcut: (shortcut) => invokeSession('voice:set-shortcut', shortcut),
  getSettings: () => invokeSession('settings:get'),
  saveSettings: (updates) => invokeSession('settings:save', updates),

  // Persistent Application State API (The "Save Everything" Engine)
  getAppState: () => invokeSession('state:get'),
  saveAppState: (updates) => invokeSession('state:save', updates),
  toggleLikeTrack: (track) => invokeSession('state:toggle-like', track),
  addRecentTrack: (track) => invokeSession('state:add-recent', track),

  // Dedicated Liked Songs Local Storage API
  getLikedSongs: () => invokeSession('liked-songs:get'),
  saveLikedSongs: (songs) => invokeSession('liked-songs:save', songs),
  addLikedSong: (track) => invokeSession('liked-songs:add', track),
  removeLikedSong: (trackId) => invokeSession('liked-songs:remove', trackId),

  // AI Dual-Language Lyrics Cache API
  getCachedTranslation: (key) => invokeSession('lyrics:get-cached-translation', key),
  saveCachedTranslation: (key, lyrics) => invokeSession('lyrics:save-cached-translation', { key, lyrics }),
  clearCachedTranslations: () => invokeSession('lyrics:clear-cached-translations'),

  // Notch Live Volume Control Bridge
  sendNotchVolumeChange: (volume) => ipcRenderer.send('notch-volume-change', accountSession.version, volume),
  onUpdatePlayerVolume: (callback) => {
    const subscription = (_event, val) => callback(val);
    ipcRenderer.on('update-player-volume', subscription);
    return () => ipcRenderer.removeListener('update-player-volume', subscription);
  },

  // Social & Real-Time Signaling API
  getSocialPort: () => invokeSession('social:get-port'),
  getFriendsList: (userIdOrEmail) => invokeSession('social:get-friends-list', userIdOrEmail),
  sendFriendRequest: (payload) => invokeSession('social:send-friend-request', payload),
  respondFriendRequest: (payload) => invokeSession('social:respond-friend-request', payload),
  removeFriend: (payload) => invokeSession('social:remove-friend', payload),
  blockFriend: (payload) => invokeSession('social:block-friend', payload),
  unblockFriend: (payload) => invokeSession('social:unblock-friend', payload),
  getFriendRequests: (userIdOrEmail) => invokeSession('social:get-friend-requests', userIdOrEmail),
  createGroup: (payload) => invokeSession('social:create-group', payload),
  getUserGroups: (userIdOrEmail) => invokeSession('social:get-user-groups', userIdOrEmail),
  getGroupDetails: (groupId) => invokeSession('social:get-group-details', groupId),
  sendMessage: (payload) => invokeSession('social:send-message', payload),
  getMessages: (payload) => invokeSession('social:get-messages', payload),
});
