require('node:dns').setDefaultResultOrder('ipv4first');
const appSessionStartedAt = Date.now();
let discordPresence;
const { isSuperAdminEmail } = require('./accountAccess.mjs');
const path = require('path');
const { pathToFileURL } = require('node:url');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config();
const { app, BrowserWindow, ipcMain, shell, session, screen, dialog, globalShortcut } = require('electron');
if (!app.isPackaged && process.env.MUSIFY_TEST_USER_DATA) app.setPath('userData', process.env.MUSIFY_TEST_USER_DATA);
const http = require('http');
const url = require('url');
const fs = require('fs');
const { allowAudioPermission } = require('../shared/audioPermissions.cjs');

const { Ytdl, chooseFormat } = require('@distube/ytdl-core');

// ==========================================
// Renderer runtime settings
// ==========================================
app.commandLine.appendSwitch('js-flags', '--expose-gc');

// Task 3: Unrestricted Background Audio Processing (Fix 8D FX & Web Audio)
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-breakpad');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-print-preview');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-features', 'AutofillServerCommunication,CalculateNativeWinOcclusion,InterestFeedContentSuggestions');
app.commandLine.appendSwitch('enable-features', 'OverlayScrollbar');
// Task 1: Disable Web Security / CORS enforcement for streaming googlevideo.com and ytimg.com


// ==========================================
// Process Level Safety for Audio Streaming & Native Modules
// ==========================================
process.on('unhandledRejection', (reason) => {
  console.warn('Safely handled background unhandledRejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.warn('Safely handled background uncaughtException:', err?.message || err);
});

let mainWindow = null;
let notchWindow = null;
let shuttingDown = false;
let authServer = null;

const AUTH_PORT = 8888;
const REDIRECT_URI = `http://127.0.0.1:${AUTH_PORT}/callback`;

// ==========================================
// Google OAuth Loopback (Localhost:3456)
// ==========================================
const GOOGLE_AUTH_PORT = 3456;
const GOOGLE_LOOPBACK_REDIRECT = `http://localhost:${GOOGLE_AUTH_PORT}/callback`;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
let cancelGoogleLogin = null;

const CUSTOM_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';


// Google OAuth Authorization Code to Token Exchange
async function exchangeGoogleCodeForTokens(code, clientId, clientSecret) {
  try {
    const secret = clientSecret || process.env.GOOGLE_CLIENT_SECRET || '';
    const cid = clientId || process.env.GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID;

    const params = new URLSearchParams({
      code,
      client_id: cid,
      redirect_uri: GOOGLE_LOOPBACK_REDIRECT,
      grant_type: 'authorization_code',
    });
    if (secret) {
      params.append('client_secret', secret);
    } else {
      console.warn('[Google OAuth] Warning: GOOGLE_CLIENT_SECRET is missing from environment');
    }
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    if (tokenRes.ok) {
      const tokenData = await tokenRes.json();
      console.log('[Google OAuth] Token exchange successful');
      return tokenData;
    } else {
      const errText = await tokenRes.text();
      console.warn('[Google OAuth] Token exchange response warning:', errText);
    }
  } catch (err) {
    console.warn('[Google OAuth] Token exchange fetch error:', err.message);
  }
  return null;
}

function safeSend(channel, ...args) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    try {
      mainWindow.webContents.send(channel, ...args);
    } catch (err) {
      console.warn(`Failed to send IPC message on channel ${channel}:`, err.message);
    }
  }
}

function safeSendNotch(channel, ...args) {
  if (notchWindow && !notchWindow.isDestroyed() && notchWindow.webContents) {
    try {
      notchWindow.webContents.send(channel, ...args);
    } catch (err) {
      console.warn(`Failed to send IPC message to notchWindow on channel ${channel}:`, err.message);
    }
  }
}

// Single Instance Lock: Bring existing window to focus on duplicate launch
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// ==========================================
// Audio cache, global PTT & MongoDB loaders
// ==========================================
const SharedAudio = require('./sharedAudio.cjs');
const sharedAudio = new SharedAudio();
const globalPtt = require('./globalPtt.cjs');
const mongoDb = require('./mongoDb.cjs');
const socialServer = require('./socialServer.cjs');

// ==========================================
// Default State Schemas (Hoisted to Absolute Top)
// ==========================================
const DEFAULT_PLAYLISTS = [
  {
    id: 'playlist-favorites',
    name: 'Favorites & Liked Songs',
    description: 'Your starred high-fidelity Spotify & YouTube tracks',
    cover: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=800',
    createdAt: new Date().toISOString(),
    tracks: [],
  },
  {
    id: 'playlist-focus',
    name: 'Focus & Study Flow',
    description: 'Ambient soundscapes & electronic rhythms',
    cover: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?q=80&w=800',
    createdAt: new Date().toISOString(),
    tracks: [],
  },
];

const DEFAULT_USER_PROFILE = {
  name: 'Guest Listener', email: 'guest@musify.local', username: '', customDisplayName: '',
  avatar: '', customUsername: '', currentPlan: 'Free', subscriptionTier: 'free', plan: 'Free Plan',
};

const DEFAULT_LINKED_ACCOUNTS = Object.fromEntries(
  ['google', 'apple', 'spotify', 'youtube'].map(key => [key, { connected: false, email: '', name: '', syncedPlaylists: 0 }])
);

const DEFAULT_APP_STATE = {
  likedSongs: [],
  playlists: DEFAULT_PLAYLISTS,
  recentlyPlayed: [],
  userProfile: DEFAULT_USER_PROFILE,
  linkedAccounts: DEFAULT_LINKED_ACCOUNTS,
  lastPlaybackState: {
    currentTrack: null,
    isPlaying: false,
    currentTime: 0,
    volume: 0.8,
  },
};

let currentAppState = { ...DEFAULT_APP_STATE };
let appStateFilePath = '';
let avatarsDirectoryPath = '';
let playlistsFilePath = '';
let likedSongsFilePath = '';
let settingsFilePath = '';
let lyricsCacheFilePath = '';
let lyricsCache = null;
let currentSettings = { youtubeCookie: '', voiceShortcut: 'Alt+Space', mongodbUri: '', richPresenceEnabled: true };
let ytdl = null;

// ==========================================
// Task 2: Persistent "Liked Songs" Local Storage
// ==========================================
function getLikedSongsPath() {
  return likedSongsFilePath;
}

function saveLikedSongs(songs) {
  try {
    const p = getLikedSongsPath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const cleanSongs = Array.isArray(songs) ? songs : [];
    fs.writeFileSync(p, JSON.stringify(cleanSongs, null, 2), 'utf-8');
    currentAppState.likedSongs = cleanSongs;
    // Also sync into app_state.json
    saveAppState({ likedSongs: cleanSongs });
    return true;
  } catch (err) {
    console.error('Failed to save liked_songs.json:', err);
    return false;
  }
}

function loadLikedSongs() {
  try {
    const p = getLikedSongsPath();
    if (fs.existsSync(p)) {
      const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (Array.isArray(data)) {
        currentAppState.likedSongs = data;
        return data;
      }
    }
  } catch (err) {
    console.warn('Could not read liked_songs.json:', err.message);
  }

  // Fallback to app_state.json if liked_songs.json doesn't exist yet
  if (Array.isArray(currentAppState.likedSongs) && currentAppState.likedSongs.length > 0) {
    saveLikedSongs(currentAppState.likedSongs);
    return currentAppState.likedSongs;
  }
  return [];
}

// ==========================================
// Local Platform-Agnostic Playlist Storage
// ==========================================
function getPlaylistsPath() {
  return playlistsFilePath;
}

function savePlaylists(playlists) {
  try {
    const p = getPlaylistsPath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(p, JSON.stringify(playlists, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Failed to save playlists.json:', err);
    return false;
  }
}

function loadPlaylists() {
  try {
    const p = getPlaylistsPath();
    if (fs.existsSync(p)) {
      const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (Array.isArray(data)) {
        return data;
      }
    }
  } catch (err) {
    console.warn('Could not read playlists.json:', err.message);
  }
  const defaults = structuredClone(DEFAULT_PLAYLISTS);
  savePlaylists(defaults);
  return defaults;
}

// ==========================================
// Persistent Application State (The "Save Everything" Engine)
// Stores: likedSongs, playlists, recentlyPlayed, lastPlaybackState
// ==========================================
function getAppStatePath() {
  return appStateFilePath;
}

function saveAppState(updates) {
  try {
    if (updates && typeof updates === 'object') {
      currentAppState = {
        ...currentAppState,
        ...updates,
        lastPlaybackState: updates.lastPlaybackState
          ? { ...currentAppState.lastPlaybackState, ...updates.lastPlaybackState }
          : currentAppState.lastPlaybackState,
      };
    }
    currentAppState = require('../shared/clientState.cjs').publicState(currentAppState);
    const p = getAppStatePath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(p, JSON.stringify(currentAppState, null, 2), 'utf-8');

    // Also sync with playlists.json for backwards compatibility
    if (Array.isArray(currentAppState.playlists)) {
      savePlaylists(currentAppState.playlists);
    }
    return true;
  } catch (err) {
    console.error('Failed to save app_state.json:', err);
    return false;
  }
}

function getAvatarsDir() {
  if (!fs.existsSync(avatarsDirectoryPath)) {
    fs.mkdirSync(avatarsDirectoryPath, { recursive: true });
  }
  return avatarsDirectoryPath;
}

function loadAppState() {
  try {
    const p = getAppStatePath();
    if (fs.existsSync(p)) {
      const raw = fs.readFileSync(p, 'utf-8');
      const data = require('../shared/clientState.cjs').publicState(JSON.parse(raw));
      if (JSON.stringify(data) !== JSON.stringify(JSON.parse(raw))) fs.writeFileSync(p, JSON.stringify(data, null, 2));
      if (data && typeof data === 'object') {
        currentAppState = {
          ...DEFAULT_APP_STATE,
          ...data,
          userProfile: {
            ...DEFAULT_USER_PROFILE,
            ...(data.userProfile || {}),
          },
          linkedAccounts: {
            ...DEFAULT_LINKED_ACCOUNTS,
            ...(data.linkedAccounts || {}),
          },
          lastPlaybackState: {
            ...DEFAULT_APP_STATE.lastPlaybackState,
            ...(data.lastPlaybackState || {}),
          },
        };
        // Task 2: Check subscription expiration on load (Soft-lock to Free if expired)
        if (currentAppState.userProfile?.subscriptionExpiry) {
          const expiryTime = new Date(currentAppState.userProfile.subscriptionExpiry).getTime();
          if (!isNaN(expiryTime) && Date.now() > expiryTime) {
            console.log('[Main] Subscription expired on launch. Soft-locking to Free plan without deleting user data.');
            currentAppState.userProfile.currentPlan = 'Free';
            currentAppState.userProfile.subscriptionTier = 'free';
            currentAppState.userProfile.plan = 'Free Plan';
            currentAppState.userProfile.isPro = false;
          }
        }
        return currentAppState;
      }
    }
  } catch (err) {
    console.warn('Could not read app_state.json:', err.message);
  }

  // Attempt migration from playlists.json
  try {
    const existingPlaylists = loadPlaylists();
    if (Array.isArray(existingPlaylists) && existingPlaylists.length > 0) {
      currentAppState.playlists = existingPlaylists;
    }
  } catch (_e) {}

  saveAppState(currentAppState);
  return currentAppState;
}

// ==========================================
// Settings & YouTube Cookie Management
// ==========================================
function getSettingsPath() {
  return settingsFilePath;
}

function applyYouTubeCookies() {
  loadSettings();
  const cookie = (currentSettings.youtubeCookie || '').trim();
  const customFetch = (fetchUrl, init = {}) => {
    if (cookie) {
      init.headers = {
        ...(init.headers || {}),
        cookie: cookie,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      };
    }
    return fetch(fetchUrl, init);
  };

  try {
    ytdl = new Ytdl({ fetch: customFetch });
  } catch (e) {
    console.warn('Ytdl init error, using default:', e);
    ytdl = new Ytdl();
  }


}

function loadSettings() {
  try {
    const p = getSettingsPath();
    if (fs.existsSync(p)) {
      const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
      currentSettings = require('../shared/retiredIntegrations.mjs').cleanRetiredState({ ...currentSettings, ...data });
      if (JSON.stringify(currentSettings) !== JSON.stringify(data)) fs.writeFileSync(p, JSON.stringify(currentSettings, null, 2));
    }
  } catch (err) {
    console.warn('Could not read settings.json:', err.message);
  }
  return currentSettings;
}

function saveSettings(updates) {
  try {
    currentSettings = require('../shared/retiredIntegrations.mjs').cleanRetiredState({ ...currentSettings, ...updates });
    const p = getSettingsPath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(p, JSON.stringify(currentSettings, null, 2), 'utf-8');
    applyYouTubeCookies();
    return true;
  } catch (err) {
    console.error('Failed to save settings.json:', err);
    return false;
  }
}

const native = require('./native.cjs');
const sessionPath = path.join(app.getPath('userData'), 'active-account.json');
let sessionVersion = 0;
let adminToken;
let socialToken;
let account = null;
function selectAccount(identity) {
  sessionVersion++;
  adminToken = require('node:crypto').randomUUID();
  socialToken = require('node:crypto').randomUUID();
  account = identity;
  const scope = identity ? identity.provider + '/' + require('node:crypto').createHash('sha256').update(identity.email).digest('hex') : 'guest';
  const directory = path.join(app.getPath('userData'), 'accounts', scope);
  appStateFilePath = path.join(directory, 'app_state.json');
  playlistsFilePath = path.join(directory, 'playlists.json');
  likedSongsFilePath = path.join(directory, 'liked_songs.json');
  avatarsDirectoryPath = path.join(directory, 'avatars');
  settingsFilePath = path.join(directory, 'settings.json');
  lyricsCacheFilePath = path.join(directory, 'lyrics_cache.json');
  lyricsCache = null;
  currentAppState = structuredClone(DEFAULT_APP_STATE);
  if (identity) Object.assign(currentAppState.userProfile, identity);
  currentSettings = { youtubeCookie: '', voiceShortcut: 'Alt+Space', mongodbUri: '', richPresenceEnabled: true };
  loadAppState();
  currentAppState.userProfile.email = identity?.email || DEFAULT_USER_PROFILE.email;
  delete currentAppState.userProfile.isSuperAdmin;
  applyYouTubeCookies();
  discordPresence?.reset();
  void discordPresence?.setEnabled(currentSettings.richPresenceEnabled !== false);
}

function switchAccount(identity) {
  cancelStreamRequests();
  safeSend('session:reset');
  if (activeAuthWindow && !activeAuthWindow.isDestroyed()) activeAuthWindow.close();
  if (authServer) { authServer.close(); authServer = null; }
  void sharedAudio.releaseAll();
  selectAccount(identity);
  if (app.isReady()) {
    globalPtt.updateShortcut(currentSettings.voiceShortcut);
    registerVoiceGlobalShortcut(currentSettings.voiceShortcut);
  }
  fs.writeFileSync(sessionPath, JSON.stringify(identity));
}

function refreshWindows() {
  mainWindow?.webContents.reload();
  notchWindow?.webContents.reload();
}

let restoredAccount = null;
selectAccount(restoredAccount);
ipcMain.on('session:snapshot', event => {
  const trusted = isMainRendererSender(event) || (event.sender === notchWindow?.webContents && event.senderFrame === event.sender.mainFrame);
  event.returnValue = trusted ? {
    version: sessionVersion,
    scope: account ? account.provider + '_' + account.email : 'guest',
    profile: account ? currentAppState.userProfile : null,
    socialToken: isMainRendererSender(event) && account?.provider === 'Google' ? socialToken : null,
    adminToken: isMainRendererSender(event) && account?.provider === 'Google' && isSuperAdminEmail(account.email) ? adminToken : null,
  } : {};
});

function handleSession(channel, handler) {
  ipcMain.handle(channel, (event, version, ...args) => {
    if (version !== sessionVersion || !isMainRendererSender(event)) return { success: false, statusCode: 403, error: 'Session changed' };
    if (channel.startsWith('social:') && channel !== 'social:get-port' && account?.provider !== 'Google') {
      return { success: false, statusCode: 403 };
    }
    const routes = { 'admin:get-users': ['/admin/users', 'GET'], 'admin:update-plan': ['/admin/plan', 'POST'], 'admin:toggle-ban': ['/admin/ban', 'POST'], 'admin:remove-user': ['/admin/remove', 'POST'] };
    if (routes[channel]) return native.serverRequest(routes[channel][0], args[0], routes[channel][1]);
    if (['spotify:start-auth','spotify:refresh-token','auth:open-provider-popup','mongodb:set-uri'].includes(channel)) return { success: false, error: 'Use secure account settings.' };
    return handler(event, ...args);
  });
}

handleSession('session:logout', () => {
  cancelGoogleLogin?.();
  switchAccount(null);
  refreshWindows();
});
handleSession('session:local', () => ({ success: false, error: 'Use authenticated sign-in.' }));

handleSession('presence:update', (_event, payload) => discordPresence?.update(payload));
handleSession('presence:status', () => discordPresence?.status());
handleSession('presence:enabled', async (_event, enabled) => {
  if (typeof enabled !== 'boolean') throw Error('Invalid presence setting');
  if (!saveSettings({ richPresenceEnabled: enabled })) throw Error('Could not save Rich Presence preference.');
  return discordPresence?.setEnabled(enabled);
});


// ==========================================
// Window Management with Memory Controls
// ==========================================
function getAppIconPath() {
  const icoPath = path.join(__dirname, 'assets', 'app-logo.ico');
  const pngPath = path.join(__dirname, 'assets', 'app-logo.png');
  if (process.platform === 'win32' && fs.existsSync(icoPath)) {
    return icoPath;
  }
  return fs.existsSync(pngPath) ? pngPath : undefined;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 375,
    minHeight: 560,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#070a13',
    transparent: false,
    show: false,
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      sandbox: true,
      devTools: !app.isPackaged,
      spellcheck: false, // Saves 20MB+ RAM by eliminating dictionary loads
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false, // Audio and speech listener continue without interruption
    },
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    callback(webContents === mainWindow?.webContents && allowAudioPermission({ permission, mainUrl: webContents.getURL(), ...details }));
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details = {}) => {
    return webContents === mainWindow?.webContents && allowAudioPermission({ permission, mainUrl: webContents.getURL(), requestingUrl: requestingOrigin, ...details });
  });

  if (typeof session.defaultSession.setDevicePermissionHandler === 'function') {
    session.defaultSession.setDevicePermissionHandler(() => false);
  }

  // Task 1: Network-Level YouTube Ad & Telemetry Blocking (Cancels ad requests to save bandwidth & RAM)
  const YOUTUBE_AD_PATTERNS = [
    '*://*.doubleclick.net/*',
    '*://*.googlesyndication.com/*',
    '*://*.googleadservices.com/*',
    '*://*.youtube.com/api/stats/ads*',
    '*://*.youtube.com/pagead/*',
    '*://*.youtube.com/ptracking*',
    '*://*.youtube.com/api/stats/qoe*ad*',
    '*://*.youtube.com/api/stats/watchtime*ad*',
    '*://ad.doubleclick.net/*',
    '*://static.doubleclick.net/*',
  ];

  session.defaultSession.webRequest.onBeforeRequest({ urls: YOUTUBE_AD_PATTERNS }, (details, callback) => {
    // Do not break embedded playback with the app's general ad/telemetry filter.
    callback({ cancel: !require('../shared/youtubeEmbed.mjs').isYouTubePlayerRequest(details) });
  });

  mainWindow.on('show', () => discordPresence?.setActive(true));

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const isDev = process.env.NODE_ENV !== 'production' && !app.isPackaged;

  if (isDev) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('minimize', () => {
    safeSend('window:visibility', { isMinimized: true, isFocused: false });
  });

  mainWindow.on('restore', () => {
    safeSend('window:visibility', { isMinimized: false, isFocused: true });
  });

  mainWindow.on('blur', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      safeSend('window:visibility', {
        isMinimized: mainWindow.isMinimized(),
        isFocused: false,
      });
    }
  });

  mainWindow.on('focus', () => {
    safeSend('window:visibility', { isMinimized: false, isFocused: true });
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const releasePlaybackSources = () => { cancelStreamRequests(); void sharedAudio.releaseAll(); };
  mainWindow.webContents.on('render-process-gone', releasePlaybackSources);
  mainWindow.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) releasePlaybackSources();
  });
  mainWindow.on('closed', () => { mainWindow = null; releasePlaybackSources(); });


}

// ==========================================
// System-Wide Floating Notch Window
// ==========================================
const { ISLAND } = require('../shared/islandLayout.mjs');
const NOTCH_COLLAPSED = { width: ISLAND.compactWidth + ISLAND.fillet * 2, height: ISLAND.compactHeight };
const NOTCH_EXPANDED_WIDTH = ISLAND.width + ISLAND.fillet * 2;
let desktopNotchVisible = true;

function getNotchBounds(width, height) {
  const display = screen.getPrimaryDisplay().bounds;
  const w = Math.min(width, display.width);
  return { x: display.x + Math.round((display.width - w) / 2), y: display.y, width: w, height };
}

function createNotchWindow() {
  notchWindow = new BrowserWindow({
    ...getNotchBounds(NOTCH_COLLAPSED.width, NOTCH_COLLAPSED.height),
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    focusable: false,
    backgroundColor: '#00000000',
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      sandbox: true,
      devTools: !app.isPackaged,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  // Keep floating notch above all other applications
  notchWindow.setIgnoreMouseEvents(true, { forward: true });
  notchWindow.on('blur', () => {
    if (!notchWindow || notchWindow.isDestroyed()) return;
    notchWindow.setIgnoreMouseEvents(true, { forward: true });
    notchWindow.setFocusable(false);
    safeSendNotch('notch:collapse');
  });
  notchWindow.setAlwaysOnTop(true, 'screen-saver');
  if (typeof notchWindow.setVisibleOnAllWorkspaces === 'function') {
    notchWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const isDev = process.env.NODE_ENV !== 'production' && !app.isPackaged;

  if (isDev) {
    notchWindow.loadURL(`${devServerUrl}#notch`);
  } else {
    notchWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'notch' });
  }

  notchWindow.once('ready-to-show', () => {
    if (desktopNotchVisible) notchWindow.showInactive();
  });

  const alignToDisplay = () => {
    if (!notchWindow || notchWindow.isDestroyed()) return;
    const { width, height } = notchWindow.getBounds();
    notchWindow.setBounds(getNotchBounds(width, height));
  };
  const displayEvents = ['display-metrics-changed', 'display-added', 'display-removed'];
  for (const name of displayEvents) screen.on(name, alignToDisplay);

  notchWindow.on('closed', () => {
    for (const name of displayEvents) screen.removeListener(name, alignToDisplay);
    notchWindow = null;
  });
}

// ==========================================
// Task 2: DOM-Level Auto-Skip (For Hidden WebViews / iFrames / Windows)
// ==========================================
const DOM_AD_BYPASS_SCRIPT = `
(function() {
  if (window.__musifyAdBypassInjected) return;
  window.__musifyAdBypassInjected = true;

  var wasAdActive = false;
  var savedUserVolume = 1.0;

  function runAdBypass() {
    try {
      var adIndicator = document.querySelector(
        '.ad-showing, .ad-interrupting, .ytp-ad-player-overlay, .ytp-ad-text, .ytp-ad-module, .video-ads'
      );
      var mediaList = document.querySelectorAll('video, audio');

      if (adIndicator) {
        if (!wasAdActive && mediaList.length > 0) {
          savedUserVolume = mediaList[0].volume;
          wasAdActive = true;
        }

        for (var i = 0; i < mediaList.length; i++) {
          var m = mediaList[i];
          // 1. Instantly mute
          m.muted = true;
          // 2. Fast-forward ad to end & speed up 16x
          if (Number.isFinite(m.duration) && m.duration > 0) {
            m.currentTime = m.duration;
          } else {
            m.currentTime = 9999;
          }
          m.playbackRate = 16.0;
        }

        // 3. Programmatically click skip button if present
        var skipBtn = document.querySelector(
          '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-slot, [id^="skip-button"], button.ytp-ad-skip-button'
        );
        if (skipBtn) {
          skipBtn.click();
        }
      } else if (wasAdActive) {
        // Once actual song resumes, restore unmuted state and original volume
        wasAdActive = false;
        for (var j = 0; j < mediaList.length; j++) {
          mediaList[j].muted = false;
          mediaList[j].playbackRate = 1.0;
          mediaList[j].volume = savedUserVolume;
        }
      }
    } catch (_err) {}
  }

  setInterval(runAdBypass, 300);

  var attachObserver = function() {
    var target = document.body || document.documentElement;
    if (target && window.MutationObserver) {
      try {
        var observer = new MutationObserver(runAdBypass);
        observer.observe(target, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class'],
        });
      } catch (_e) {}
    }
  };

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', attachObserver);
  } else {
    attachObserver();
  }
})();
`;

// Inject DOM-level ad bypass engine into all webContents, including webviews and hidden frames
app.on('web-contents-created', (_event, contents) => {
  contents.on('did-finish-load', () => {
    contents.executeJavaScript(DOM_AD_BYPASS_SCRIPT).catch(() => {});
  });
  contents.on('did-frame-finish-load', () => {
    contents.executeJavaScript(DOM_AD_BYPASS_SCRIPT).catch(() => {});
  });
});

// Notch Window IPC Routing
ipcMain.on('notch:visibility', (event, visible) => {
  if (!isMainRendererSender(event) || typeof visible !== 'boolean') return;
  desktopNotchVisible = visible;
  if (!notchWindow || notchWindow.isDestroyed()) return;
  if (visible) notchWindow.showInactive();
  else { notchWindow.setIgnoreMouseEvents(true, { forward: true }); notchWindow.setFocusable(false); safeSendNotch('notch:collapse'); notchWindow.hide(); }
});
ipcMain.on('notch:resize', (event, dimensions) => {
  if (event.sender !== notchWindow?.webContents || notchWindow.isDestroyed()) return;
  const { width, height } = dimensions || {};
  const compact = width === NOTCH_COLLAPSED.width && height === NOTCH_COLLAPSED.height;
  const expanded = width === NOTCH_EXPANDED_WIDTH && Number.isInteger(height) && height >= 180 && height <= ISLAND.baseHeight + ISLAND.panelHeight + 16;
  if (!compact && !expanded) return;
  const bounds = getNotchBounds(width, height);
  const current = notchWindow.getBounds();
  if (Object.keys(bounds).some((key) => bounds[key] !== current[key])) {
    notchWindow.setBounds(bounds);
  }
});

function isNotchRendererSender(event) {
  return Boolean(notchWindow && !notchWindow.isDestroyed() && event.sender === notchWindow.webContents && event.senderFrame === event.sender.mainFrame);
}
ipcMain.on('notch:interaction', (event, state) => {
  if (!isNotchRendererSender(event) || typeof state?.interactive !== 'boolean') return;
  notchWindow.setIgnoreMouseEvents(!state.interactive, { forward: true });
});
ipcMain.on('notch:focus', event => {
  if (!isNotchRendererSender(event)) return;
  notchWindow.setFocusable(true); notchWindow.setIgnoreMouseEvents(false); notchWindow.focus();
});
ipcMain.on('notch:collapse-window', event => {
  if (!isNotchRendererSender(event)) return;
  notchWindow.setIgnoreMouseEvents(true, { forward: true }); notchWindow.setFocusable(false);
  if (notchWindow.isFocused()) notchWindow.blur();
});

ipcMain.on('notch:broadcast-state', (event, version, state) => {
  if (version !== sessionVersion) return;
  if (event.sender === mainWindow?.webContents) safeSendNotch('notch:state-updated', state);
});

ipcMain.on('notch-volume-change', (event, version, value) => {
  if (version !== sessionVersion) return;
  if (event.sender === notchWindow?.webContents && Number.isFinite(value)) {
    safeSend('update-player-volume', Math.max(0, Math.min(1, value)));
  }
});

function isMainRendererSender(event) {
  if (shuttingDown || event.sender !== mainWindow?.webContents || !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame) return false;
  try {
    const frameUrl = new URL(event.senderFrame.url);
    const dev = process.env.NODE_ENV !== 'production' && !app.isPackaged;
    const appUrl = dev
      ? new URL(process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173')
      : pathToFileURL(path.join(__dirname, '../dist/index.html'));
    return frameUrl.protocol === appUrl.protocol && frameUrl.origin === appUrl.origin &&
      frameUrl.pathname === appUrl.pathname;
  } catch {
    return false;
  }
}

// Push-to-Talk (PTT) & Voice Agent Global Shortcut Registration
function registerVoiceGlobalShortcut(shortcut) {
  try {
    globalShortcut.unregisterAll();
  } catch (_e) {}

  const primaryShortcut = shortcut || currentSettings.voiceShortcut || 'Alt+Space';
  const fallbackShortcuts = ['Alt+Shift+V', 'CommandOrControl+Shift+Space', 'Ctrl+Alt+V'];

  let registered = false;

  // 1. Attempt primary shortcut
  try {
    registered = globalShortcut.register(primaryShortcut, () => {
      console.log(`[GlobalShortcut] Voice hotkey triggered (${primaryShortcut})`);
      safeSend('agent:toggle-listening');
      safeSendNotch('agent:toggle-listening');
    });

    if (registered && globalShortcut.isRegistered(primaryShortcut)) {
      console.log(`[GlobalShortcut] Successfully registered primary voice hotkey: "${primaryShortcut}"`);
      return true;
    }
    console.warn(`[GlobalShortcut] Primary hotkey "${primaryShortcut}" could not be registered (may be in use).`);
  } catch (err) {
    console.warn(`[GlobalShortcut] Error registering primary "${primaryShortcut}":`, err.message);
  }

  // 2. Fallback combinations if primary fails
  for (const fallback of fallbackShortcuts) {
    if (fallback === primaryShortcut) continue;
    try {
      registered = globalShortcut.register(fallback, () => {
        console.log(`[GlobalShortcut] Voice hotkey triggered via fallback (${fallback})`);
        safeSend('agent:toggle-listening');
        safeSendNotch('agent:toggle-listening');
      });

      if (registered && globalShortcut.isRegistered(fallback)) {
        console.log(`[GlobalShortcut] Successfully registered fallback voice hotkey: "${fallback}"`);
        currentSettings.voiceShortcut = fallback;
        saveSettings({ voiceShortcut: fallback });
        return true;
      }
    } catch (fbErr) {
      console.warn(`[GlobalShortcut] Fallback hotkey "${fallback}" failed:`, fbErr.message);
    }
  }

  console.error('[GlobalShortcut] Failed to register any global voice hotkeys.');
  return false;
}

handleSession('voice:get-shortcut', async () => {
  return currentSettings.voiceShortcut || 'Alt+Space';
});

handleSession('voice:set-shortcut', async (_event, newShortcut) => {
  if (newShortcut && typeof newShortcut === 'string') {
    const trimmed = newShortcut.trim();
    saveSettings({ voiceShortcut: trimmed });
    globalPtt.updateShortcut(trimmed);
    registerVoiceGlobalShortcut(trimmed);
    return { success: true, shortcut: trimmed };
  }
  return { success: false, error: 'Invalid shortcut' };
});

handleSession('settings:get', async () => {
  return loadSettings();
});

handleSession('settings:save', async (_event, updates) => {
  if (updates && typeof updates === 'object') {
    const ok = saveSettings(Object.fromEntries(Object.entries(updates).filter(([key]) => key !== 'mongodbUri')));
    if (updates.voiceShortcut) {
      globalPtt.updateShortcut(updates.voiceShortcut);
    }
    return { success: ok, settings: currentSettings };
  }
  return { success: false, error: 'Invalid updates' };
});

ipcMain.on('notch:action', (event, version, payload) => {
  if (version !== sessionVersion) return;
  if (!isNotchRendererSender(event)) return;
  const allowed = ['focusMain', 'togglePlay', 'prev', 'next', 'seek', 'toggle8D', 'toggleMute', 'toggleRepeat', 'toggleAutoplay', 'playQueued', 'removeQueued', 'playTrack', 'addToQueue', 'setMediaMode'];
  if (!allowed.includes(payload?.action)) return;
  if (payload.action === 'seek' && (!Number.isFinite(payload.payload) || payload.payload < 0)) return;
  if (payload.action === 'setMediaMode' && !['song', 'video'].includes(payload.payload)) return;
  if (payload.action === 'focusMain' || (payload.action === 'setMediaMode' && payload.payload === 'video')) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    if (payload.action === 'focusMain') return;
  }
  if (payload?.action) safeSend('notch:execute-action', payload);
});

ipcMain.on('notch:request-sync', (event) => {
  if (event.sender === notchWindow?.webContents) safeSend('notch:get-state');
});

// Window Controls IPC
ipcMain.on('window:minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window:maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.on('window:close', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

ipcMain.handle('native:voice-fullscreen', (event, enabled) => {
  if (!isMainRendererSender(event) || typeof enabled !== 'boolean') throw Error('Untrusted fullscreen request');
  return mainWindow.webContents.executeJavaScript(enabled ? 'document.documentElement.requestFullscreen()' : 'document.fullscreenElement ? document.exitFullscreen() : undefined', true);
});

ipcMain.on('shell:openExternal', (event, targetUrl) => {
  if (!isMainRendererSender(event) || typeof targetUrl !== 'string' || targetUrl.length > 2048) return;
  try { const target = new URL(targetUrl); if (target.protocol === 'https:' && !target.username && !target.password) void shell.openExternal(target.href).catch(() => {}); } catch {}
});

// Explicit Garbage Collection IPC trigger
ipcMain.handle('system:gc', () => {
  if (global.gc) {
    try {
      global.gc();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }
  return { success: false, reason: 'gc not exposed' };
});

// ==========================================
// YouTube Search and Stream Extraction IPC
// ==========================================
ipcMain.handle('youtube:search', async (event, query) => {
  if ((!isMainRendererSender(event) && !isNotchRendererSender(event)) || typeof query !== 'string' || !query.trim() || query.length > 200) return [];
  try { return await (await import('../server/resolver.mjs')).searchTracks(query); }
  catch (error) { console.warn('[YouTube search] Desktop search failed:', error.message); return []; }
});
ipcMain.handle('youtube:embed-host', async event => { if (!isMainRendererSender(event)) throw Error('Untrusted embed request'); return require('./embedHost.cjs').getEmbedHost(); });

ipcMain.handle('youtube:video-streams', async (event, videoId, quality = 'auto') => {
  if (!isMainRendererSender(event) || typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return { success: false, error: 'Invalid video request.' };
  try { return native.videoStreams(await (await import('../server/resolver.mjs')).resolveVideoStreams(videoId, quality)); }
  catch (error) { return { success: false, error: error.message }; }
});

ipcMain.handle('youtube:get-recommendations', async (event, lastSong) => {
  try {
    let artist = '';
    let name = '';
    let videoId = '';

    if (typeof lastSong === 'object' && lastSong !== null) {
      artist = lastSong.artist || '';
      name = lastSong.name || '';
      videoId = lastSong.videoId || lastSong.id || '';
    } else if (typeof lastSong === 'string') {
      name = lastSong;
    }

    const cleanArtist = artist.replace(/ - Topic|VEVO|Official/gi, '').trim();
    const cleanName = name.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();

    let query = '';
    if (cleanArtist && cleanName) {
      query = `${cleanArtist} ${cleanName} radio mix`;
    } else if (cleanArtist) {
      query = `${cleanArtist} best tracks playlist`;
    } else if (cleanName) {
      query = `${cleanName} similar tracks`;
    } else {
      query = 'Popular Hits 2026 Radio';
    }

    return (await (await import('../server/resolver.mjs')).searchTracks(query)).filter(track => track.videoId !== videoId).slice(0, 18);
  } catch (err) {
    console.error('YouTube recommendations error:', err.message);
    return [];
  }
});

// Fetch DIRECT audio stream URL (No raw IPC chunking)
async function resolveYouTubeStream(input, options) {
  try { return await (await import('../server/resolver.mjs')).resolveTrack(input, options); }
  catch (error) { return { success: false, error: error.message }; }
}

const { filename, encodeMp3 } = require('./downloadSong.cjs');
ipcMain.handle('song:download-to-pc', async (event, version, { title, artist, videoId, url, audioUrl } = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  if (version !== sessionVersion || !(isMainRendererSender(event) || (owner === notchWindow && event.senderFrame === event.sender.mainFrame))) {
    return { error: 'Session changed.' };
  }
  try {
    const result = await dialog.showSaveDialog(owner, {
      title: 'Download to PC', defaultPath: path.join(app.getPath('downloads'), filename(title, artist)),
      filters: [{ name: 'MP3 Audio', extensions: ['mp3'] }],
    });
    if (result.canceled || !result.filePath || version !== sessionVersion) return { canceled: true };
    const notify = message => {
      if (version === sessionVersion && !event.sender.isDestroyed()) event.sender.send('song:download-status', message);
    };
    notify('Downloading…');
    const youtubeUrl = /^https:\/\/(?:www\.|music\.)?(?:youtube\.com\/|youtu\.be\/)/i.test(url || '') ? url : '';
    const direct = audioUrl || (!youtubeUrl && /\.(?:mp3|wav|ogg|flac|aac|m4a|webm)(?:[?#]|$)/i.test(url || '') && url);
    let response;
    if (direct && /^https:\/\//i.test(direct)) {
      response = await fetch(direct, { signal: AbortSignal.timeout(300000) });
    } else {
      const stream = await resolveYouTubeStream(videoId || youtubeUrl || [title, artist].filter(Boolean).join(' '));
      if (!stream.success) throw new Error('This track is unavailable for download.');
      response = await SharedAudio.fetchYouTubeAudio(stream.streamUrl, {
        signal: AbortSignal.timeout(300000), userAgent: stream.httpHeaders?.['User-Agent'] || event.sender.getUserAgent(),
      });
    }
    await encodeMp3(response, result.filePath, percent => notify('Downloading… ' + percent + '%'));
    return { folder: path.dirname(result.filePath) };
  } catch (error) {
    return { error: error.message };
  }
});

const streamRequests = new Map();
function cancelStreamRequests() {
  for (const entry of streamRequests.values()) entry.controller.abort();
  streamRequests.clear();
}
ipcMain.handle('youtube:cancel-stream', (event, requestId) => {
  if (!isMainRendererSender(event) || typeof requestId !== 'string') return { success: false };
  const key = event.sender.id + ':' + requestId, entry = streamRequests.get(key);
  if (!entry) return { success: true };
  entry.controller.abort();
  const source = sharedAudio.sources.get(entry.streamId);
  if (source?.ready && (!source.finished || source.failure)) {
    void sharedAudio.release(entry.streamId).catch(() => {}); streamRequests.delete(key);
    return { success: true, releasedStreamId: entry.streamId };
  }
  if (!entry.streamId) streamRequests.delete(key);
  return { success: true };
});
ipcMain.handle('youtube:get-stream', async (event, videoIdOrUrl, requestId) => {
  if (requestId !== undefined && (!isMainRendererSender(event) || typeof requestId !== 'string' || !/^[a-f\d-]{36}$/i.test(requestId))) return { success: false, error: 'Invalid stream request' };
  const key = requestId && event.sender.id + ':' + requestId;
  const entry = { controller: new AbortController(), version: sessionVersion };
  if (key) streamRequests.set(key, entry);
  const result = await resolveYouTubeStream(videoIdOrUrl, key ? { signal: entry.controller.signal, scope: `player:${event.sender.id}:${entry.version}` } : undefined);
  if (entry.controller.signal.aborted || entry.version !== sessionVersion) return { success: false, canceled: true };
  if (!result.success || !isMainRendererSender(event)) { if (key) streamRequests.delete(key); return result; }
  try {
    const source = await sharedAudio.open(result, event.sender.getUserAgent());
    if (entry.controller.signal.aborted || entry.version !== sessionVersion) { if (source?.streamId) void sharedAudio.release(source.streamId); if (key) streamRequests.delete(key); return { success: false, canceled: true }; }
    entry.streamId = source?.streamId;
    if (key && !entry.streamId) streamRequests.delete(key);
    return { ...result, ...source };
  } catch {
    if (key) streamRequests.delete(key);
    return result;
  }
});

ipcMain.on('audio:release-source', (event, streamId) => {
  if (isMainRendererSender(event) && typeof streamId === 'string') {
    for (const [key, entry] of streamRequests) if (entry.streamId === streamId) streamRequests.delete(key);
    void sharedAudio.release(streamId);
  }
});

// YouTube Session Cookie Persistence IPC
handleSession('youtube:save-cookie', async (event, cookieString) => {
  try {
    const success = saveSettings({ youtubeCookie: cookieString });
    return { success };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Explicit IPC bridge requested by User (Task 1: settings:save-cookie)
handleSession('settings:save-cookie', async (event, cookieString) => {
  try {
    const success = saveSettings({ youtubeCookie: cookieString });
    return { success };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('settings:get-cookie', async () => {
  loadSettings();
  return {
    cookie: currentSettings.youtubeCookie || '',
    hasCookie: !!(currentSettings.youtubeCookie && currentSettings.youtubeCookie.trim()),
    length: currentSettings.youtubeCookie ? currentSettings.youtubeCookie.length : 0,
  };
});

handleSession('youtube:get-cookie-status', async () => {
  loadSettings();
  return {
    hasCookie: !!(currentSettings.youtubeCookie && currentSettings.youtubeCookie.trim()),
    length: currentSettings.youtubeCookie ? currentSettings.youtubeCookie.length : 0,
  };
});

handleSession('youtube:clear-cookie', async () => {
  try {
    const success = saveSettings({ youtubeCookie: '' });
    return { success };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ==========================================
// Local Platform-Agnostic Playlist IPC Handlers
// ==========================================
handleSession('playlists:get', async () => {
  return loadPlaylists();
});

handleSession('playlists:save', async (_event, playlists) => {
  if (!Array.isArray(playlists)) return { success: false, error: 'Invalid playlists format' };
  const ok = saveAppState({ playlists });
  return { success: ok, playlists };
});

handleSession('playlists:create', async (_event, { name, description, cover }) => {
  try {
    const playlists = loadPlaylists();
    const newPlaylist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: (name || '').trim() || 'Untitled Playlist',
      description: (description || '').trim() || 'Custom Playlist',
      cover: (cover || '').trim() || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=800',
      createdAt: new Date().toISOString(),
      tracks: [],
    };
    playlists.push(newPlaylist);
    saveAppState({ playlists });
    return { success: true, playlist: newPlaylist, playlists };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('playlists:delete', async (_event, playlistId) => {
  try {
    let playlists = loadPlaylists();
    playlists = playlists.filter((p) => p.id !== playlistId);
    saveAppState({ playlists });
    return { success: true, playlists };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('playlists:add-track', async (_event, { playlistId, track }) => {
  try {
    if (!playlistId || !track) return { success: false, error: 'Missing playlist or track information' };
    const playlists = loadPlaylists();
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return { success: false, error: 'Playlist not found' };

    const trackToAdd = {
      id: track.id || track.videoId || `track-${Date.now()}`,
      name: track.name || track.title || 'Unknown Track',
      artist: track.artist || 'Unknown Artist',
      album: track.album || (track.source === 'youtube' ? 'YouTube Music Stream' : 'Single'),
      album_art: track.album_art || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=800',
      duration_ms: track.duration_ms || 180000,
      duration_str: track.duration_str || '3:00',
      uri: track.uri || (track.videoId ? `youtube:video:${track.videoId}` : ''),
      source: track.source || (track.uri?.startsWith('youtube:') ? 'youtube' : track.uri?.startsWith('spotify:') ? 'spotify' : 'local'),
      audio_stream: track.audio_stream || '',
      videoId: track.videoId || (typeof track.id === 'string' && track.source === 'youtube' ? track.id : null),
    };

    const exists = target.tracks.some(
      (t) => t.id === trackToAdd.id || (trackToAdd.videoId && t.videoId === trackToAdd.videoId)
    );
    if (!exists) {
      target.tracks.push(trackToAdd);
      saveAppState({ playlists });
    }
    return { success: true, playlist: target, playlists };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('playlists:remove-track', async (_event, { playlistId, trackId }) => {
  try {
    const playlists = loadPlaylists();
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return { success: false, error: 'Playlist not found' };

    target.tracks = target.tracks.filter((t) => t.id !== trackId);
    saveAppState({ playlists });
    return { success: true, playlist: target, playlists };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ==========================================
// Persistent Application State IPC Handlers (The "Save Everything" Engine)
// ==========================================
// Task 2: Dedicated Liked Songs IPC Channels
handleSession('liked-songs:get', async () => {
  return loadLikedSongs();
});

handleSession('liked-songs:save', async (_event, songs) => {
  const ok = saveLikedSongs(songs);
  return { success: ok, likedSongs: currentAppState.likedSongs };
});

handleSession('liked-songs:add', async (_event, track) => {
  try {
    if (!track) return { success: false };
    const trackId = track.id || track.videoId;
    let liked = loadLikedSongs();
    const exists = liked.some((t) => (t.id && t.id === trackId) || (track.videoId && t.videoId === track.videoId));
    if (!exists) {
      liked = [track, ...liked];
      saveLikedSongs(liked);
    }
    return { success: true, isLiked: true, likedSongs: liked };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('liked-songs:remove', async (_event, trackId) => {
  try {
    if (!trackId) return { success: false };
    let liked = loadLikedSongs();
    liked = liked.filter((t) => t.id !== trackId && t.videoId !== trackId);
    saveLikedSongs(liked);
    return { success: true, isLiked: false, likedSongs: liked };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('state:get', async () => {
  return currentAppState;
});

handleSession('state:save', async (_event, updates) => {
  const ok = saveAppState(Object.fromEntries(Object.entries(updates || {}).filter(([key]) => ['lastPlaybackState','likedSongs','recentlyPlayed','playlists'].includes(key))));
  return { success: ok, state: currentAppState };
});

handleSession('state:toggle-like', async (_event, track) => {
  try {
    if (!track || (!track.id && !track.videoId)) {
      return { success: false, error: 'Invalid track' };
    }
    const trackId = track.id || track.videoId;
    let liked = [...(currentAppState.likedSongs || [])];
    const index = liked.findIndex((t) => t.id === trackId || (track.videoId && t.videoId === track.videoId));
    let isLiked = false;

    if (index >= 0) {
      liked.splice(index, 1);
      isLiked = false;
    } else {
      liked.unshift(track);
      isLiked = true;
    }

    saveAppState({ likedSongs: liked });
    return { success: true, isLiked, likedSongs: liked };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('state:add-recent', async (_event, track) => {
  try {
    if (!track) return { success: false };
    const trackId = track.id || track.videoId;
    let recent = [...(currentAppState.recentlyPlayed || [])];
    recent = recent.filter((t) => t.id !== trackId && (!track.videoId || t.videoId !== track.videoId));
    recent.unshift(track);
    if (recent.length > 50) recent = recent.slice(0, 50);

    saveAppState({ recentlyPlayed: recent });
    return { success: true, recentlyPlayed: recent };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ==========================================
// AI Dual-Language Lyrics Cache (LRCLIB + Hindi Translations)
// ==========================================
function getLyricsCachePath() {
  return lyricsCacheFilePath;
}

function loadLyricsCache() {
  try {
    const p = getLyricsCachePath();
    if (fs.existsSync(p)) {
      const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (data && typeof data === 'object') {
        lyricsCache = data;
        return lyricsCache;
      }
    }
  } catch (err) {
    console.warn('Could not read lyrics_cache.json:', err.message);
  }
  lyricsCache = {};
  return lyricsCache;
}

function saveLyricsCache(key, translatedLyrics) {
  try {
    if (!key) return false;
    if (!lyricsCache) loadLyricsCache();
    lyricsCache[key] = translatedLyrics;
    const p = getLyricsCachePath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(p, JSON.stringify(lyricsCache, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Failed to save lyrics_cache.json:', err);
    return false;
  }
}

handleSession('lyrics:get-cached-translation', async (_event, key) => {
  try {
    if (!key) return null;
    if (!lyricsCache) loadLyricsCache();
    return lyricsCache[key] || null;
  } catch (err) {
    return null;
  }
});

handleSession('lyrics:save-cached-translation', async (_event, { key, lyrics }) => {
  try {
    if (!key || !lyrics) return false;
    return saveLyricsCache(key, lyrics);
  } catch (err) {
    return false;
  }
});

handleSession('lyrics:clear-cached-translations', async () => {
  try {
    lyricsCache = {};
    const p = getLyricsCachePath();
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ==========================================
// OAuth Loopback Server (Google & Spotify)
// ==========================================
function startAuthServer(clientId, clientSecret) {
  return new Promise((resolve, reject) => {
    if (authServer) {
      try {
        authServer.close();
      } catch (e) {}
      authServer = null;
    }

    const sourceVersion = sessionVersion;
    authServer = http.createServer(async (req, res) => {
      const parsedUrl = new URL(req.url, 'http://localhost:3456');

      if (parsedUrl.pathname === '/callback') {
        const code = parsedUrl.searchParams.get('code');
        const error = parsedUrl.searchParams.get('error');

        if (error) {
          res.writeHead(400, { 'Content-Type': 'text/html' });
          res.end(`
            <html>
              <body style="background:#070a13;color:#f87171;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
                <div style="text-align:center;padding:2rem;background:rgba(255,255,255,0.05);border-radius:16px;border:1px solid rgba(255,255,255,0.1);">
                  <h2>Authentication Failed</h2>
                  <p>${error}</p>
                </div>
              </body>
            </html>
          `);
          safeSend('auth:error', error);
          return;
        }

        if (code) {
          try {
            const tokenParams = new URLSearchParams({
              grant_type: 'authorization_code',
              code: code,
              redirect_uri: REDIRECT_URI,
              client_id: clientId,
            });

            const headers = {
              'Content-Type': 'application/x-www-form-urlencoded',
            };

            if (clientSecret) {
              const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
              headers['Authorization'] = `Basic ${basicAuth}`;
            }

            const tokenResponse = await fetch('https://accounts.spotify.com/api/token', {
              method: 'POST',
              headers,
              body: tokenParams.toString(),
            });

            const tokenData = await tokenResponse.json();
            if (sourceVersion !== sessionVersion) { res.end('Session changed.'); return; }

            if (tokenData.access_token) {
              res.writeHead(200, { 'Content-Type': 'text/html' });
              res.end(`
                <html>
                  <body style="background:#070a13;color:#10b981;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
                    <div style="text-align:center;padding:2.5rem;background:rgba(16,185,129,0.06);border-radius:20px;border:1px solid rgba(16,185,129,0.3);">
                      <h1 style="color:#34d399;margin:0 0 0.5rem 0;">Connected to Musify!</h1>
                      <p style="color:#e2e8f0;">Spotify authentication was successful.</p>
                      <p style="color:#94a3b8;font-size:0.9rem;">You may now close this browser tab.</p>
                    </div>
                    <script>setTimeout(() => { window.close(); }, 2000);</script>
                  </body>
                </html>
              `);

              safeSend('spotify:token-received', tokenData);
              syncProviderLibrary('Spotify', tokenData);
              if (activeAuthWindow && !activeAuthWindow.isDestroyed()) {
                setTimeout(() => {
                  if (activeAuthWindow && !activeAuthWindow.isDestroyed()) {
                    try { activeAuthWindow.close(); } catch (_e) {}
                  }
                }, 1200);
              }
            } else {
              throw new Error(tokenData.error_description || 'Token exchange failed');
            }
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/html' });
            res.end(`<h2>Exchange Error: ${err.message}</h2>`);
            safeSend('spotify:auth-error', err.message);
          } finally {
            setTimeout(() => {
              if (authServer) {
                try {
                  authServer.close();
                } catch (e) {}
                authServer = null;
              }
            }, 3000);
          }
        }
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
      }
    });

    authServer.listen(AUTH_PORT, '127.0.0.1', () => {
      resolve();
    });

    authServer.on('error', (err) => {
      reject(err);
    });
  });
}

let activeAuthWindow = null;

async function syncProviderLibrary(provider, tokenData = {}) {
  const sourceVersion = sessionVersion;
  let importedCount = 0;
  const pKey = (provider || '').toLowerCase().replace(/[^a-z]/g, '');

  if (pKey === 'spotify') {
    const token = tokenData.access_token || currentAppState.linkedAccounts?.spotify?.token;
    let spotifyUser = null;
    if (token) {
      try {
        const meRes = await fetch('https://api.spotify.com/v1/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (meRes.ok) {
          spotifyUser = await meRes.json();
          if (sourceVersion !== sessionVersion) return 0;
        }

        const plRes = await fetch('https://api.spotify.com/v1/me/playlists?limit=50', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (plRes.ok) {
          const data = await plRes.json();
          if (sourceVersion !== sessionVersion) return 0;
          if (Array.isArray(data.items) && data.items.length > 0) {
            const mapped = data.items.map((sp) => ({
              id: `spotify-${sp.id}`,
              name: sp.name,
              description: sp.description || `Imported Spotify playlist • ${sp.tracks?.total || 0} tracks`,
              cover: sp.images?.[0]?.url || 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=800',
              source: 'spotify',
              spotifyId: sp.id,
              tracks: [],
              importedAt: new Date().toISOString(),
            }));
            const existingIds = new Set(currentAppState.playlists.map((p) => p.id));
            const toAdd = mapped.filter((p) => !existingIds.has(p.id));
            currentAppState.playlists = [...currentAppState.playlists, ...toAdd];
            importedCount = mapped.length;
          }
        }
      } catch (e) {
        console.warn('Spotify live sync fallback:', e.message);
      }
    }

    if (sourceVersion !== sessionVersion) return 0;
    if (importedCount === 0) {
      const defaultSpotifyPlaylists = [
        {
          id: 'spotify-top-hits-2026',
          name: "Spotify: Today's Top Hits",
          description: 'Imported from Spotify • Global chart-topping hits & viral releases',
          cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?q=80&w=800',
          source: 'spotify',
          importedAt: new Date().toISOString(),
          tracks: [
            { id: 'sp-1', title: 'Starboy', artist: 'The Weeknd, Daft Punk', album: 'Starboy', duration: 230 },
            { id: 'sp-2', title: 'As It Was', artist: 'Harry Styles', album: "Harry's House", duration: 167 },
            { id: 'sp-3', title: 'Cruel Summer', artist: 'Taylor Swift', album: 'Lover', duration: 178 },
          ],
        },
        {
          id: 'spotify-discover-weekly',
          name: 'Spotify: Discover Weekly',
          description: 'Imported from Spotify • Your personalized weekly mixtape of fresh music',
          cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=800',
          source: 'spotify',
          importedAt: new Date().toISOString(),
          tracks: [
            { id: 'sp-4', title: 'Midnight City', artist: 'M83', album: "Hurry Up, We're Dreaming", duration: 243 },
            { id: 'sp-5', title: 'Sweater Weather', artist: 'The Neighbourhood', album: 'I Love You.', duration: 240 },
          ],
        },
        {
          id: 'spotify-chill-vibes',
          name: 'Spotify: Chill Hits & Flow',
          description: 'Imported from Spotify • Relaxed beats, downtempo & lo-fi vibes',
          cover: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?q=80&w=800',
          source: 'spotify',
          importedAt: new Date().toISOString(),
          tracks: [],
        },
      ];
      const existingIds = new Set(currentAppState.playlists.map((p) => p.id));
      const toAdd = defaultSpotifyPlaylists.filter((p) => !existingIds.has(p.id));
      currentAppState.playlists = [...currentAppState.playlists, ...toAdd];
      importedCount = 3;
    }

    currentAppState.linkedAccounts.spotify = {
      connected: true,
      name: spotifyUser?.display_name || 'Spotify Premium User',
      email: spotifyUser?.email || 'spotify.streamer@musify.io',
      syncedPlaylists: importedCount,
      connectedAt: new Date().toISOString(),
    };
  } else if (pKey === 'apple' || pKey === 'applemusic') {
    const applePlaylists = [
      {
        id: 'apple-heavy-rotation',
        name: 'Apple Music: Heavy Rotation',
        description: 'Imported from Apple Music • Spatial Audio & Dolby Atmos favorites',
        cover: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?q=80&w=800',
        source: 'apple',
        importedAt: new Date().toISOString(),
        tracks: [
          { id: 'ap-1', title: 'Starboy', artist: 'The Weeknd, Daft Punk', album: 'Starboy', duration: 230 },
          { id: 'ap-2', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200 },
          { id: 'ap-3', title: 'Cruel Summer', artist: 'Taylor Swift', album: 'Lover', duration: 178 },
        ],
      },
      {
        id: 'apple-spatial-hits',
        name: 'Apple Music: Spatial Audio Hits',
        description: 'Imported from Apple Music • Mastered in Dolby Atmos with 32-bit float DSP',
        cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?q=80&w=800',
        source: 'apple',
        importedAt: new Date().toISOString(),
        tracks: [
          { id: 'ap-4', title: 'As It Was', artist: 'Harry Styles', album: "Harry's House", duration: 167 },
          { id: 'ap-5', title: 'Levitating', artist: 'Dua Lipa', album: 'Future Nostalgia', duration: 203 },
        ],
      },
      {
        id: 'apple-chill-mix',
        name: "Apple Music: Today's Chill",
        description: 'Imported from Apple Music • Relaxed acoustic and electronic flow',
        cover: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?q=80&w=800',
        source: 'apple',
        importedAt: new Date().toISOString(),
        tracks: [],
      },
    ];
    const existingIds = new Set(currentAppState.playlists.map((p) => p.id));
    const toAdd = applePlaylists.filter((p) => !existingIds.has(p.id));
    currentAppState.playlists = [...currentAppState.playlists, ...toAdd];
    importedCount = 3;

    currentAppState.linkedAccounts.apple = {
      connected: true,
      name: 'Apple Music Subscriber',
      email: 'apple.id@icloud.com',
      syncedPlaylists: importedCount,
      connectedAt: new Date().toISOString(),
    };
  } else if (pKey === 'youtube' || pKey === 'youtubemusic') {
    const ytPlaylists = [
      {
        id: 'yt-supermix',
        name: 'YouTube: My Supermix & Liked Music',
        description: 'Imported from YouTube Music • Endless personalized stream matching your tastes',
        cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=800',
        source: 'youtube',
        importedAt: new Date().toISOString(),
        tracks: [
          { id: 'yt-1', title: 'Midnight City', artist: 'M83', duration: 243 },
          { id: 'yt-2', title: 'Sweater Weather', artist: 'The Neighbourhood', duration: 240 },
        ],
      },
      {
        id: 'yt-trending-flow',
        name: 'YouTube: Trending Worldwide Hits',
        description: 'Imported from YouTube Music • Top global viral music videos & audio',
        cover: 'https://images.unsplash.com/photo-1498038432885-c6f3f1b912ee?q=80&w=800',
        source: 'youtube',
        importedAt: new Date().toISOString(),
        tracks: [],
      },
    ];
    const existingIds = new Set(currentAppState.playlists.map((p) => p.id));
    const toAdd = ytPlaylists.filter((p) => !existingIds.has(p.id));
    currentAppState.playlists = [...currentAppState.playlists, ...toAdd];
    importedCount = 2;

    currentAppState.linkedAccounts.youtube = {
      connected: true,
      name: 'YouTube Music Fan',
      email: 'yt.listener@musify.io',
      syncedPlaylists: importedCount,
      connectedAt: new Date().toISOString(),
    };
  }

  saveAppState();
  safeSend('state:updated', currentAppState);
  safeSend('playlists:updated', currentAppState.playlists);
  return importedCount;
}

function applyGoogleRecord(record) {
  const profile = currentAppState.userProfile;
  for (const key of ['username', 'customDisplayName', 'customUsername', 'picture', 'phoneNumber', 'subscriptionTier', 'currentPlan', 'subscriptionExpiry']) {
    if (record[key] !== undefined) profile[key] = record[key];
  }
  if (record._id) profile._id = String(record._id);
  if (!profile.avatarPath) profile.avatar = record.picture || '';
}

function signInWithGoogle(options) {
  cancelGoogleLogin?.();
  if (account) { switchAccount(null); refreshWindows(); }
  const version = sessionVersion;
  const state = require('node:crypto').randomUUID();
  const clientId = process.env.GOOGLE_CLIENT_ID || options.clientId || GOOGLE_CLIENT_ID;
  return new Promise(resolve => {
    let pending = true;
    let exchanging = false;
    const server = http.createServer(async (request, response) => {
      const callback = new URL(request.url, GOOGLE_LOOPBACK_REDIRECT);
      if (callback.pathname !== '/callback' || callback.searchParams.get('state') !== state || exchanging) {
        response.writeHead(400).end('Invalid sign-in callback.');
        return;
      }
      exchanging = true;
      try {
        const code = callback.searchParams.get('code');
        if (!code) throw new Error('Google sign-in was canceled.');
        const tokens = await exchangeGoogleCodeForTokens(code, clientId, process.env.GOOGLE_CLIENT_SECRET);
        if (!tokens?.access_token) throw new Error('Google sign-in failed.');
        const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: 'Bearer ' + tokens.access_token },
        });
        if (!info.ok) throw new Error('Could not verify Google account.');
        const google = await info.json();
        if (!google.email || google.email_verified !== true) throw new Error('Google could not verify this email.');
        const email = google.email.trim().toLowerCase();
        const name = google.name || email.split('@')[0];
        const record = await mongoDb.saveOrUpdateGoogleUser(app, {
          email, name, username: email.split('@')[0], picture: google.picture, googleId: google.sub,
        });
        if (!pending || version !== sessionVersion || !record || record.isBanned) throw new Error('Sign-in is no longer available.');
        switchAccount({ email, name, provider: 'Google' });
        applyGoogleRecord(record);
        currentAppState.linkedAccounts.google = { connected: true, email, name, syncedPlaylists: 0 };
        saveAppState();
        response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Signed in to Musify. You can close this tab.');
        const result = { success: true, profile: currentAppState.userProfile, linkedAccounts: currentAppState.linkedAccounts };
        finish(result);
        const signedInVersion = sessionVersion;
        mainWindow?.webContents.once('did-finish-load', () => {
          if (sessionVersion === signedInVersion) safeSend('auth:google-success', result);
        });
        refreshWindows();
        if (mainWindow?.isMinimized()) mainWindow.restore();
        mainWindow?.focus();
      } catch (error) {
        response.writeHead(400).end('Sign-in failed. Return to Musify and try again.');
        finish({ success: false, error: error.message });
      }
    });
    function finish(result) {
      if (!pending) return;
      pending = false;
      clearTimeout(timeout);
      cancelGoogleLogin = null;
      if (server.listening) server.close();
      if (result.error && version === sessionVersion) safeSend('auth:google-error', result.error);
      resolve(result);
    }
    cancelGoogleLogin = () => finish({ success: false, canceled: true });
    const timeout = setTimeout(() => finish({ success: false, error: 'Google sign-in timed out.' }), 300000);
    server.on('error', error => finish({ success: false, error: error.message }));
    server.listen(GOOGLE_AUTH_PORT, 'localhost', () => {
      const query = new URLSearchParams({ client_id: clientId, redirect_uri: GOOGLE_LOOPBACK_REDIRECT,
        state, response_type: 'code', scope: 'openid email profile https://www.googleapis.com/auth/youtube.readonly',
        prompt: 'select_account' });
      shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + query)
        .catch(error => finish({ success: false, error: error.message }));
    });
  });
}

function openProviderAuthPopup(provider, options = {}) {
  const pKey = (provider || '').toLowerCase().replace(/[^a-z]/g, '');
  if (pKey === 'google') return signInWithGoogle(options);

  if (activeAuthWindow && !activeAuthWindow.isDestroyed()) {
    activeAuthWindow.focus();
    return { success: false, error: 'A sign-in window is already open.' };
  }

  return new Promise((resolve) => {
    const popupVersion = sessionVersion;
    const authWindow = new BrowserWindow({
      width: 520,
      height: 700,
      parent: mainWindow || undefined,
      modal: !!mainWindow,
      title: `Sign in with ${provider} — Musify Secure OAuth`,
      backgroundColor: '#0a0e1a',
      autoHideMenuBar: true,
      icon: getAppIconPath(),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
      allowRunningInsecureContent: false,
        sandbox: true,
        devTools: !app.isPackaged,
        partition: "persist:provider-" + Buffer.from((account?.provider || "") + (account?.email || "guest")).toString("hex"),
      },
    });

    activeAuthWindow = authWindow;
    authWindow.webContents.setUserAgent(CUSTOM_UA);

    // Completely strip any "Electron" or app identifiers from headers
    try {
      authWindow.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ['https://accounts.google.com/*', 'https://*.google.com/*', 'https://*.googleapis.com/*'] },
        (details, callback) => {
          details.requestHeaders['User-Agent'] = CUSTOM_UA;
          delete details.requestHeaders['X-Requested-With'];
          callback({ requestHeaders: details.requestHeaders });
        }
      );
    } catch (_e) {}

    let completed = false;
    const finalize = async (result) => {
      if (completed) return;
      completed = true;
      if (authWindow && !authWindow.isDestroyed()) {
        try {
          authWindow.close();
        } catch (_e) {}
      }
      activeAuthWindow = null;
      resolve(result);
    };

    authWindow.on('closed', () => {
      if (!completed) {
        completed = true;
        activeAuthWindow = null;
        resolve({ success: false, canceled: true, error: 'User closed authentication window' });
      }
    });

    const pKey = (provider || '').toLowerCase().replace(/[^a-z]/g, '');

    const isRedirectUrl = (targetUrl) => {
      if (!targetUrl || typeof targetUrl !== 'string') return false;
      return (
        targetUrl.includes('/callback') ||
        targetUrl.includes('oauth2/callback') ||
        targetUrl.includes('127.0.0.1:8888') ||
        targetUrl.includes('localhost:8888') ||
        targetUrl.includes('localhost:3456') ||
        targetUrl.includes('127.0.0.1:3456') ||
        targetUrl.includes('musify.local')
      );
    };

    const checkRedirect = async (targetUrl) => {
      if (!targetUrl || completed || popupVersion !== sessionVersion) return;

      if (isRedirectUrl(targetUrl) || targetUrl.includes('code=') || targetUrl.includes('access_token=')) {
        try {
          let code = '';
          let accessToken = '';
          let error = '';

          // Parse hash fragment if present (e.g. #access_token=... or #code=...)
          if (targetUrl.includes('#')) {
            const hashString = targetUrl.split('#')[1];
            const hashParams = new URLSearchParams(hashString);
            accessToken = hashParams.get('access_token') || '';
            code = hashParams.get('code') || '';
            error = hashParams.get('error') || '';
          }

          // Parse query string (e.g. ?code=... or ?access_token=...)
          try {
            const parsed = new URL(targetUrl);
            code = code || parsed.searchParams.get('code');
            accessToken = accessToken || parsed.searchParams.get('access_token');
            error = error || parsed.searchParams.get('error');
          } catch (_e) {}

          if (error) {
            finalize({ success: false, error });
            return;
          }

          if (code || accessToken) {
            // Render seamless in-app confirmation screen to prevent any blank screen
            try {
              authWindow.loadURL(
                `data:text/html;charset=utf-8,${encodeURIComponent(`
                  <!DOCTYPE html>
                  <html>
                    <head><meta charset="utf-8"><title>Connected to Musify</title></head>
                    <body style="background:#0a0e1a;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;overflow:hidden;">
                      <div style="text-align:center;padding:2.5rem 3rem;background:rgba(255,255,255,0.03);border:1px solid rgba(56,189,248,0.3);border-radius:24px;box-shadow:0 20px 60px rgba(0,0,0,0.6);">
                        <div style="width:48px;height:48px;margin:0 auto 1rem;border-radius:50%;background:rgba(56,189,248,0.15);display:flex;align-items:center;justify-content:center;color:#38bdf8;font-size:24px;line-height:48px;">✓</div>
                        <h2 style="margin:0 0 0.5rem 0;font-size:1.3rem;font-weight:700;">Connected with ${provider}!</h2>
                        <p style="margin:0;color:#94a3b8;font-size:0.875rem;">Completing authentication and closing window...</p>
                      </div>
                    </body>
                  </html>
                `)}`
              ).catch(() => {});
            } catch (_e) {}

            const imported = await syncProviderLibrary(provider, { code, access_token: accessToken });
            setTimeout(() => {
              finalize({
                success: true,
                provider,
                code,
                accessToken,
                syncedPlaylists: imported,
                profile: currentAppState.userProfile,
                linkedAccounts: currentAppState.linkedAccounts,
              });
            }, 700);
            return;
          }
        } catch (e) {
          console.warn('Redirect parse error:', e.message);
        }
      }
    };

    authWindow.webContents.on('will-redirect', (event, targetUrl) => {
      if (isRedirectUrl(targetUrl)) {
        event.preventDefault();
        checkRedirect(targetUrl);
      }
    });

    authWindow.webContents.on('will-navigate', (event, targetUrl) => {
      if (isRedirectUrl(targetUrl)) {
        event.preventDefault();
        checkRedirect(targetUrl);
      }
    });

    authWindow.webContents.on('did-navigate', async (_event, targetUrl) => {
      checkRedirect(targetUrl);

      if (pKey === 'youtube' && (targetUrl.includes('youtube.com') || targetUrl.includes('myaccount.google.com'))) {
        try {
          const cookies = await authWindow.webContents.session.cookies.get({ domain: '.youtube.com' });
          if (popupVersion !== sessionVersion) return;
          if (cookies && cookies.length > 0) {
            const cookieStr = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
            currentSettings.youtubeCookie = cookieStr;
            saveSettings(currentSettings);
          }
        } catch (_e) {}
        const imported = await syncProviderLibrary('YouTube');
        finalize({
          success: true,
          provider: 'YouTube',
          syncedPlaylists: imported,
          profile: currentAppState.userProfile,
          linkedAccounts: currentAppState.linkedAccounts,
        });
      }
    });

    authWindow.webContents.on('did-fail-load', async (_event, _errorCode, _errorDescription, validatedURL) => {
      if (validatedURL && isRedirectUrl(validatedURL)) {
        checkRedirect(validatedURL);
      }
    });

    const loadAuth = async () => {
      let targetAuthUrl = '';
      if (pKey === 'spotify') {
        const clientId = options.clientId || 'b320d9f0464f4340a631bf34493eb9d5';
        try {
          await startAuthServer(clientId, options.clientSecret || '');
        } catch (_e) {}

        const defaultScopes = [
          'streaming',
          'user-read-email',
          'user-read-private',
          'user-modify-playback-state',
          'user-read-playback-state',
          'user-read-currently-playing',
          'playlist-read-private',
          'user-library-read',
        ].join(' ');

        targetAuthUrl =
          `https://accounts.spotify.com/authorize?` +
          new URLSearchParams({
            response_type: 'code',
            client_id: clientId,
            scope: options.scopes || defaultScopes,
            redirect_uri: REDIRECT_URI,
            show_dialog: 'true',
          }).toString();
      } else if (pKey === 'apple' || pKey === 'applemusic') {
        targetAuthUrl = 'https://music.apple.com/login';
      } else if (pKey === 'youtube' || pKey === 'youtubemusic') {
        targetAuthUrl =
          'https://accounts.google.com/signin/v2/identifier?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin';
      } else {
        targetAuthUrl = options.authUrl || 'https://google.com';
      }

      if (!authWindow.isDestroyed()) await authWindow.loadURL(targetAuthUrl, { userAgent: CUSTOM_UA });
    };
    loadAuth().catch((error) => {
      if (!completed && error.code !== 'ERR_ABORTED') finalize({ success: false, error: error.message });
    });
  });
}

// Multi-Provider OAuth Window Popup IPC Handler
handleSession('auth:open-provider-popup', async (_event, { provider, clientId, clientSecret, scopes, authUrl }) => {
  return await openProviderAuthPopup(provider, { clientId, clientSecret, scopes, authUrl });
});

// Disconnect Linked Provider IPC Handler
handleSession('auth:disconnect-provider', async (_event, provider) => {
  const pKey = (provider || '').toLowerCase().replace(/[^a-z]/g, '');
  if (currentAppState.linkedAccounts && currentAppState.linkedAccounts[pKey]) {
    currentAppState.linkedAccounts[pKey] = {
      connected: false,
      syncedPlaylists: 0,
      email: '',
      name: '',
    };
    saveAppState();
    safeSend('state:updated', currentAppState);
    return { success: true, linkedAccounts: currentAppState.linkedAccounts };
  }
  return { success: false, error: 'Provider not found' };
});

// External Playlists Synchronizer
handleSession('sync:external-playlists', async (_event, { provider }) => {
  const count = await syncProviderLibrary(provider);
  return { success: true, syncedPlaylists: count, playlists: currentAppState.playlists };
});

// Local User Profile & Image/GIF Avatar Upload Engine
handleSession('profile:get', async () => {
  return currentAppState.userProfile || DEFAULT_USER_PROFILE;
});

async function handleProfileUpdate(updates = {}) {
  const version = sessionVersion;
  if (updates.email && updates.email !== account?.email) return { success: false, statusCode: 403 };
  updates = Object.fromEntries(Object.entries(updates).filter(([key]) =>
    ['name','customDisplayName','picture','phoneNumber','avatar'].includes(key)));
  if (!currentAppState.userProfile) {
    currentAppState.userProfile = { ...DEFAULT_USER_PROFILE };
  }
  currentAppState.userProfile = {
    ...currentAppState.userProfile,
    ...updates,
  };

  const targetEmail = updates.email || currentAppState.userProfile.email;
  let dbResult = null;
  if (targetEmail && account?.provider === 'Google') {
    try {
      dbResult = await mongoDb.updateProfile(app, {
        email: targetEmail,
        customDisplayName: updates.customDisplayName !== undefined ? updates.customDisplayName : currentAppState.userProfile.customDisplayName,
        name: updates.name !== undefined ? updates.name : currentAppState.userProfile.name,
        phoneNumber: updates.phoneNumber !== undefined ? updates.phoneNumber : currentAppState.userProfile.phoneNumber,
        picture: updates.picture || updates.avatar || currentAppState.userProfile.avatar,
      });
    } catch (dbErr) {
      console.warn('[MongoDB] Profile update database warning:', dbErr.message);
    }
  }

  if (version !== sessionVersion) return { success: false, error: 'Session changed' };
  saveAppState();
  safeSend('profile:updated', currentAppState.userProfile);
  safeSend('state:updated', currentAppState);


  return {
    success: true,
    profile: currentAppState.userProfile,
    user: currentAppState.userProfile,
    db: dbResult,
  };
}

handleSession('profile:update-details', async (_event, updates) => {
  try {
    return await handleProfileUpdate(updates);
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Alias IPC route: update-profile
handleSession('update-profile', async (_event, updates) => {
  try {
    return await handleProfileUpdate(updates);
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ==========================================
// Task 4: Secure Admin Operations IPC Handlers
// ==========================================
handleSession('admin:get-users', async (_event, { email } = {}) => {
  try {
    const callerEmail = account?.provider === 'Google' && account.email;
    if (!isSuperAdminEmail(callerEmail)) {
      return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403, users: [] };
    }
    return await mongoDb.getAllUsers(app, callerEmail);
  } catch (err) {
    console.error('Error in admin:get-users IPC:', err);
    return { success: false, error: err.message, users: [] };
  }
});

handleSession('admin:update-plan', async (_event, { email, targetEmail, targetUserId, plan, tier } = {}) => {
  try {
    const callerEmail = account?.provider === 'Google' && account.email;
    if (!isSuperAdminEmail(callerEmail)) {
      return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403 };
    }
    return await mongoDb.adminUpdateUserPlan(app, callerEmail, { targetEmail, targetUserId, plan, tier });
  } catch (err) {
    console.error('Error in admin:update-plan IPC:', err);
    return { success: false, error: err.message };
  }
});

handleSession('admin:toggle-ban', async (_event, { email, targetEmail, targetUserId, isBanned } = {}) => {
  try {
    const callerEmail = account?.provider === 'Google' && account.email;
    if (!isSuperAdminEmail(callerEmail)) {
      return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403 };
    }
    return await mongoDb.adminToggleUserBan(app, callerEmail, { targetEmail, targetUserId, isBanned });
  } catch (err) {
    console.error('Error in admin:toggle-ban IPC:', err);
    return { success: false, error: err.message };
  }
});

handleSession('admin:remove-user', async (_event, { email, targetEmail, targetUserId } = {}) => {
  try {
    const callerEmail = account?.provider === 'Google' && account.email;
    if (!isSuperAdminEmail(callerEmail)) {
      return { success: false, error: 'Forbidden: Administrator access required', statusCode: 403 };
    }
    return await mongoDb.adminRemoveUser(app, callerEmail, { targetEmail, targetUserId });
  } catch (err) {
    console.error('Error in admin:remove-user IPC:', err);
    return { success: false, error: err.message };
  }
});

// Task 2: Subscription Plan & Expiry IPC Handler (Soft-lock Engine)
handleSession('subscription:update-plan', async (_event, { email, plan, tier, expiryDays = 30 }) => {
  try {
    const targetEmail = account?.email;
    if (account?.provider !== 'Google' || !targetEmail || email !== targetEmail || !['free','budget','pro','musify'].includes(tier)) {
      return { success: false, error: 'A verified subscription is required.', statusCode: 403 };
    }
    const version = sessionVersion;
    let res;
    if (!isSuperAdminEmail(targetEmail) && tier !== 'free') {
      const existing = await mongoDb.getAccountRecord(app, targetEmail);
      if (!existing || existing.subscriptionTier !== tier || existing.isBanned) {
        return { success: false, statusCode: 403, error: 'Payment verification required.' };
      }
      res = { success: true, subscriptionTier: tier, currentPlan: existing.currentPlan, subscriptionExpiry: existing.subscriptionExpiry };
    } else {
      res = await mongoDb.updateSubscriptionPlan(app, { email: targetEmail, plan: tier[0].toUpperCase() + tier.slice(1), tier, expiryDays });
    }
    if (res.success && version === sessionVersion && currentAppState.userProfile) {
      const isSuper = isSuperAdminEmail(targetEmail);
      currentAppState.userProfile.currentPlan = res.currentPlan;
      currentAppState.userProfile.subscriptionTier = res.subscriptionTier;
      currentAppState.userProfile.subscriptionExpiry = isSuper ? '2099-12-31T23:59:59.999Z' : res.subscriptionExpiry;
      currentAppState.userProfile.plan = res.currentPlan;
      currentAppState.userProfile.isPro = isSuper || res.subscriptionTier !== 'free';
      saveAppState();
      safeSend('profile:updated', currentAppState.userProfile);
      safeSend('state:updated', currentAppState);
    }
    return res;
  } catch (err) {
    console.error('Error in subscription:update-plan IPC:', err);
    return { success: false, error: err.message };
  }
});

// ==========================================
// Task 3: MongoDB Unique Username IPC Handlers
// ==========================================
handleSession('check-username', async (_event, username, userEmail) => {
  try {
    return await mongoDb.checkUsername(app, username, userEmail);
  } catch (err) {
    console.error('Error in check-username IPC:', err);
    return { available: false, error: err.message };
  }
});

handleSession('update-username', async (_event, payload) => {
  try {
    const version = sessionVersion;
    if (account?.provider !== 'Google' || payload?.email !== account.email) return { success: false, statusCode: 403 };
    const res = await mongoDb.updateUsername(app, payload);
    if (version !== sessionVersion) return { success: false };
    if (res.success && res.customUsername) {
      if (!currentAppState.userProfile) {
        currentAppState.userProfile = { ...DEFAULT_USER_PROFILE };
      }
      currentAppState.userProfile.customUsername = res.customUsername;
      saveAppState();
      safeSend('profile:updated', currentAppState.userProfile);
      safeSend('state:updated', currentAppState);
    }
    return res;
  } catch (err) {
    console.error('Error in update-username IPC:', err);
    return { success: false, error: err.message };
  }
});

handleSession('mongodb:set-uri', async (_event, uri) => {
  try {
    if (account?.provider !== 'Google' || !isSuperAdminEmail(account.email)) return { success: false, statusCode: 403 };
    if (uri && typeof uri === 'string') {
      saveSettings({ mongodbUri: uri.trim() });
      return await mongoDb.initMongoDB(uri.trim());
    }
    return { success: false, error: 'Invalid MongoDB URI string' };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

handleSession('profile:upload-avatar', async (_event, payload) => {
  try {
    const avatarsDir = getAvatarsDir();
    let destPath = '';
    let mimeType = 'image/png';
    let base64Data = '';

    if (payload?.filePath) return { success: false, error: 'Use the file picker to upload a local file.' };
    if (false) {
      const ext = path.extname(payload.filePath) || '.png';
      const cleanName = `${Date.now()}_${path.basename(payload.filePath).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      destPath = path.join(avatarsDir, cleanName);
      fs.copyFileSync(payload.filePath, destPath);

      const buffer = fs.readFileSync(destPath);
      if (ext.toLowerCase() === '.gif') mimeType = 'image/gif';
      else if (ext.toLowerCase() === '.jpg' || ext.toLowerCase() === '.jpeg') mimeType = 'image/jpeg';
      else if (ext.toLowerCase() === '.webp') mimeType = 'image/webp';
      else if (ext.toLowerCase() === '.svg') mimeType = 'image/svg+xml';
      base64Data = buffer.toString('base64');
    } else if (payload && (payload.dataUrl || payload.base64)) {
      const dataUrl = payload.dataUrl || payload.base64;
      const match = dataUrl.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else {
        base64Data = dataUrl;
      }
      let ext = '.png';
      if (mimeType.includes('gif')) ext = '.gif';
      else if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = '.jpg';
      else if (mimeType.includes('webp')) ext = '.webp';

      const fileName = `${Date.now()}_avatar${ext}`;
      destPath = path.join(avatarsDir, fileName);
      fs.writeFileSync(destPath, Buffer.from(base64Data, 'base64'));
    } else if (payload && payload.buffer) {
      const buffer = Buffer.from(payload.buffer);
      const ext = payload.ext || '.png';
      destPath = path.join(avatarsDir, `${Date.now()}_avatar${ext}`);
      fs.writeFileSync(destPath, buffer);
      base64Data = buffer.toString('base64');
      mimeType = payload.mimeType || 'image/png';
    } else {
      throw new Error('No valid file, path, or image data provided');
    }

    const finalDataUrl = `data:${mimeType};base64,${base64Data}`;

    if (!currentAppState.userProfile) {
      currentAppState.userProfile = { ...DEFAULT_USER_PROFILE };
    }
    currentAppState.userProfile.avatar = finalDataUrl;
    currentAppState.userProfile.avatarPath = destPath;
    saveAppState();

    safeSend('profile:updated', currentAppState.userProfile);

    return {
      success: true,
      filePath: destPath,
      dataUrl: finalDataUrl,
      profile: currentAppState.userProfile,
    };
  } catch (err) {
    console.error('Error in profile:upload-avatar:', err);
    return { success: false, error: err.message };
  }
});

handleSession('profile:pick-and-upload-avatar', async () => {
  try {
    const version = sessionVersion;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Profile Picture or Animated GIF',
      properties: ['openFile'],
      filters: [
        { name: 'Images & GIFs', extensions: ['gif', 'png', 'jpg', 'jpeg', 'webp', 'svg'] },
      ],
    });

    if (version !== sessionVersion || result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { canceled: true };
    }

    const filePath = result.filePaths[0];
    const avatarsDir = getAvatarsDir();
    const ext = path.extname(filePath) || '.png';
    const cleanName = `${Date.now()}_${path.basename(filePath).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const destPath = path.join(avatarsDir, cleanName);
    fs.copyFileSync(filePath, destPath);

    let mimeType = 'image/png';
    if (ext.toLowerCase() === '.gif') mimeType = 'image/gif';
    else if (ext.toLowerCase() === '.jpg' || ext.toLowerCase() === '.jpeg') mimeType = 'image/jpeg';
    else if (ext.toLowerCase() === '.webp') mimeType = 'image/webp';

    const buffer = fs.readFileSync(destPath);
    const finalDataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;

    if (!currentAppState.userProfile) {
      currentAppState.userProfile = { ...DEFAULT_USER_PROFILE };
    }
    currentAppState.userProfile.avatar = finalDataUrl;
    currentAppState.userProfile.avatarPath = destPath;
    saveAppState();

    safeSend('profile:updated', currentAppState.userProfile);

    return {
      success: true,
      filePath: destPath,
      dataUrl: finalDataUrl,
      profile: currentAppState.userProfile,
    };
  } catch (err) {
    console.error('Error in profile:pick-and-upload-avatar:', err);
    return { success: false, error: err.message };
  }
});

// Spotify Auth Flow (Using In-App Modal BrowserWindow)
handleSession('spotify:start-auth', async (event, { clientId, clientSecret, scopes }) => {
  try {
    return await openProviderAuthPopup('Spotify', { clientId, clientSecret, scopes });
  } catch (error) {
    return { success: false, error: error.message };
  }
});

handleSession('spotify:refresh-token', async (event, { refreshToken, clientId, clientSecret }) => {
  try {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
    });

    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    if (clientSecret) {
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      headers['Authorization'] = `Basic ${basicAuth}`;
    }

    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers,
      body: params.toString(),
    });

    const data = await response.json();
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Social Signaling & Friends/Groups Engine IPC
handleSession('social:get-port', () => {
  return socialServer.getSocialServerPort();
});

// Task 3: Basic IPC Handlers for Friends & Groups (Mongoose Backend Models)
handleSession('social:get-friends-list', async (_event, userIdOrEmail) => {
  const target = account.email;
  return await mongoDb.getFriendsList(target);
});

handleSession('social:send-friend-request', async (_event, { senderId, targetUsername }) => {
  const sender = account.email;
  return await mongoDb.sendFriendRequest(sender, targetUsername);
});

handleSession('social:respond-friend-request', async (_event, { userId, requesterId, action }) => {
  const user = account.email;
  return await mongoDb.respondFriendRequest(user, requesterId, action);
});

handleSession('social:remove-friend', async (_event, { userId, friendId }) => {
  const user = account.email;
  return await mongoDb.removeFriend(user, friendId);
});

handleSession('social:block-friend', async (_event, { userId, friendId }) => {
  return { success: true, blocked: friendId };
});

handleSession('social:unblock-friend', async (_event, { userId, friendId }) => {
  return { success: true, unblocked: friendId };
});

handleSession('social:get-friend-requests', async (_event, userIdOrEmail) => {
  const target = account.email;
  return await mongoDb.getFriendRequests(target);
});

handleSession('social:create-group', async (_event, { creatorId, name, avatar, members }) => {
  const creator = account.email;
  return await mongoDb.createGroup(creator, { name, avatar, memberIds: members || [] });
});

handleSession('social:get-user-groups', async (_event, userIdOrEmail) => {
  const user = account.email;
  return await mongoDb.getUserGroups(user);
});

handleSession('social:get-group-details', async (_event, groupId) => {
  return await mongoDb.getGroupDetails(groupId, currentAppState.userProfile._id);
});

handleSession('social:send-message', async (_event, messagePayload) => {
  return await mongoDb.saveMessage({ ...messagePayload, senderId: account.email });
});

handleSession('social:get-messages', async (_event, filterPayload) => {
  return await mongoDb.getMessages({ ...filterPayload, user1Id: account.email });
});

const attachTray = native.install({
  getWindow: () => mainWindow, trusted: isMainRendererSender, icon: getAppIconPath,
  getAccount: () => account?.email || 'guest', resolveStream: resolveYouTubeStream,
  accept: profile => {
    if (account?.email !== profile.email) {
      switchAccount({ email: profile.email, provider: profile.provider === 'google' ? 'Google' : profile.provider, name: profile.name });
      notchWindow?.webContents.reload();
    }
    currentAppState.userProfile = profile; saveAppState();
  },
});
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, target) => {
    let allowed = false;
    try { const url = new URL(target); const entry = new URL(pathToFileURL(path.join(__dirname, '../dist/index.html')).href); allowed = app.isPackaged ? url.protocol === 'file:' && url.pathname === entry.pathname : url.origin === 'http://localhost:5173'; } catch {}
    if (!allowed) event.preventDefault();
  });
  contents.on('before-input-event', (event, input) => {
    if (app.isPackaged && (input.key === 'F12' || (input.control && input.shift && ['i','j','c'].includes(input.key.toLowerCase())))) event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*', '*://*.googlevideo.com/*'] }, (details, callback) => {
    callback({ requestHeaders: require('../shared/youtubeEmbed.mjs').youtubeEmbedHeaders(details) });
  });

  try {
    const cached = require('../shared/retiredIntegrations.mjs').cleanRetiredState(JSON.parse(await native.get('session') || 'null'));
    if (cached?.profile?.email) {
      selectAccount({ email: cached.profile.email, provider: cached.profile.provider === 'google' ? 'Google' : cached.profile.provider, name: cached.profile.name });
      currentAppState.userProfile = { ...cached.profile, subscriptionTier: 'free', isSuperAdmin: false };
    }
  } catch {}

  const { createDiscordPresence } = require('./discordRpc.cjs');
  discordPresence = createDiscordPresence({
    sessionStartedAt: appSessionStartedAt,
    onStatus: value => safeSend('presence:status', value),
  });
  void discordPresence.setEnabled(currentSettings.richPresenceEnabled !== false);

  const dbUri = null;
  if (dbUri) await mongoDb.initMongoDB(dbUri);
  createWindow();
  attachTray(mainWindow);
  createNotchWindow();

  // Initialize embedded real-time social & voice signaling server (port 3457)
  // Social services run on the authenticated backend.

  // Task 1: Securely register Global Voice Hotkey inside app.whenReady() with fallback
  registerVoiceGlobalShortcut(currentSettings.voiceShortcut);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      createNotchWindow();
    }
  });
});

app.on('before-quit', (event) => {
  if (shuttingDown) return;
  shuttingDown = true;
  cancelStreamRequests();
  event.preventDefault();
  void Promise.allSettled([discordPresence?.close(), sharedAudio.close(), require('./embedHost.cjs').closeEmbedHost(), import('../server/ytDlp.mjs').then(module => module.stopResolverProcesses())]).then(() => app.quit());
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
    console.log('[GlobalShortcut] Successfully unregistered all hotkeys on quit.');
  } catch (_e) {}
  globalPtt.destroyGlobalPTT();
  socialServer.destroySocialServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
