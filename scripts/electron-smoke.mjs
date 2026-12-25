import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const userData = await mkdtemp(join(tmpdir(), 'musify-smoke-'));
const binary = process.argv.includes('--binary'), packagedAssets = binary || process.argv.includes('--asar');
const app = await electron.launch({ ...(binary && { executablePath: join(process.cwd(), 'release/win-unpacked/Musify.exe') }), args: binary ? [`--user-data-dir=${userData}`] : [packagedAssets ? 'release/win-unpacked/resources/app.asar' : '.'], env: { ...process.env, ...(packagedAssets && { NODE_ENV: 'production' }), MUSIFY_TEST_USER_DATA: userData }, timeout: 30000 });
try {
  assert.equal((await app.evaluate(({app}) => app.getPath('userData'))).toLowerCase(), userData.toLowerCase(), 'Test must use an isolated profile');
  // The always-on-top notch can become ready before the main window.
  const mainPage = () => app.windows().find(page => page.url().includes(packagedAssets ? 'index.html' : ':5173') && !page.url().includes('#notch'));
  await expect.poll(() => !!mainPage(), { timeout: 30000 }).toBe(true);
  const page = mainPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const exposed = await page.evaluate(() => Object.keys(window.electronAPI));
  assert(!exposed.some(name => /discord(?:Connect|UserId|Broadcast)|windowsBroadcast|onBroadcastStop/i.test(name)), 'Removed API still exposed');
  assert(exposed.includes('setVoiceFullscreen'), 'Voice fullscreen must remain available');
  const channels = await app.evaluate(({ ipcMain }) => [...ipcMain.eventNames(), ...ipcMain._invokeHandlers.keys()].map(String));
  assert(!channels.some(name => /discord(?:connect|voice|broadcast)|windows-route|native:broadcast-stop|update-rpc/i.test(name)), 'Removed IPC still registered');
  await page.waitForSelector('h2', { timeout: 30000 });
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(window => ({ title: window.getTitle(), ...window.webContents.getLastWebPreferences() })));
  for (const window of windows) { assert.equal(window.contextIsolation, true); assert.equal(window.nodeIntegration, false); assert.equal(window.sandbox, true); assert.equal(window.webSecurity, true); assert.equal(window.allowRunningInsecureContent, false, 'insecure content'); }
  if (binary) {
    const opened = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(window => { window.webContents.openDevTools(); return window.webContents.isDevToolsOpened(); }));
    assert(opened.every(value => value === false), 'Production DevTools must stay disabled');
  }
  assert.equal(windows.length, 2);
  await expect(page.getByRole('button', { name: 'Login with Spotify', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await page.locator('.app-sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByText('Launch Musify on Windows startup').waitFor();
  await expect(page.getByText(/Connect to Discord|Discord Broadcast|VB-Cable|Virtual Output Device|DM & VC/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in with Spotify', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import Spotify Playlist', exact: true })).toBeVisible();
  const rpcSwitch = page.getByRole('switch', { name: 'Discord Rich Presence', exact: true });
  await expect(rpcSwitch).toHaveAttribute('aria-checked', 'true');
  assert.deepEqual(await page.evaluate(() => Object.keys(window.musify).sort()), ['getDiscordRpcStatus', 'onDiscordRpcStatus', 'setDiscordRpcEnabled', 'updateDiscordPresence'].sort());
  if (process.env.MUSIFY_TEST_LIVE_RPC === '1') {
    await app.evaluate(async ({app}) => {
      const { createRequire } = process.getBuiltinModule('module');
      const { ClientUser, Client } = createRequire(app.getAppPath() + '/electron/discordRpc.cjs')('@xhayper/discord-rpc');
      const send = ClientUser.prototype.setActivity;
      globalThis.__rpcAcknowledged = [];
      globalThis.__rpcFailures = [];
      const login = Client.prototype.login;
      Client.prototype.login = async function(...args) { try { return await login.apply(this, args); } catch (error) { globalThis.__rpcFailures.push({ stage: 'login', code: error.code, message: error.message }); throw error; } };

      ClientUser.prototype.setActivity = async function(activity, ...args) {
        let result; try { result = await send.call(this, activity, ...args); } catch (error) { globalThis.__rpcFailures.push({ stage: 'activity', code: error.code, message: error.message }); throw error; }
        globalThis.__rpcAcknowledged.push({ type: activity.type, details: activity.details, start: activity.startTimestamp, end: activity.endTimestamp, cover: activity.largeImageKey });
        return result;
      };
    });
  }
  const valid = await page.evaluate(() => window.musify.updateDiscordPresence({ title: 'RPC smoke', artist: 'Fixture', cover: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', currentTime: 45, duration: 240, playing: true }));
  assert.equal(valid.enabled, true);
  if (process.env.MUSIFY_TEST_LIVE_RPC === '1') {
    try { await expect.poll(() => app.evaluate(() => globalThis.__rpcAcknowledged.find(activity => activity.details === 'RPC smoke')), { timeout: 15000 }).toBeTruthy(); } catch (error) { console.log(JSON.stringify({ status: await page.evaluate(() => window.musify.getDiscordRpcStatus()), diagnostics: await app.evaluate(() => ({ acknowledged: globalThis.__rpcAcknowledged, failures: globalThis.__rpcFailures })) })); throw error; }
    const acknowledged = await app.evaluate(() => globalThis.__rpcAcknowledged.find(activity => activity.details === 'RPC smoke'));
    assert.equal(acknowledged.type, 0); assert.equal(acknowledged.end, undefined); assert(acknowledged.start > 0 && acknowledged.start <= Date.now());
    await expect(page.getByText('Connected to Discord', { exact: true })).toBeVisible();
    console.log('Packaged local Discord RPC acknowledged Playing activity, HTTPS artwork and app-session elapsed time.');
  }

  await rpcSwitch.click(); await expect(rpcSwitch).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await page.locator('.app-sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(rpcSwitch).toHaveAttribute('aria-checked', 'false');
  await rpcSwitch.click(); await expect(rpcSwitch).toHaveAttribute('aria-checked', 'true');

  const invalid = await page.evaluate(async () => { try { await window.musify.updateDiscordPresence({ title: 'Forged', playing: true, currentTime: -1, duration: 2 }); return false; } catch { return true; } });
  assert(invalid, 'Malformed presence clock must be rejected by main');
  const notch = app.windows().find(window => window.url().includes('#notch'));
  if (notch) assert.equal((await notch.evaluate(() => window.musify.updateDiscordPresence({ title: 'Forged', artist: '', cover: '', playing: true, currentTime: 0, duration: 240 }))).statusCode, 403);
  await page.screenshot({ path: 'test-results/electron-settings.png' });
  if (!packagedAssets) {
  const email = `smoke-${Date.now()}@example.test`;
  await page.evaluate(async email => {
    const { platformBridge } = await import('/src/platform/platformBridge.js');
    await platformBridge.loginWithPassword({ email, name: 'Smoke listener', password: 'test-only strong passphrase' }, true);
  }, email);
  await page.waitForFunction(email => window.electronAPI.accountSession.profile?.email === email, email);
  assert.deepEqual(await page.evaluate(() => window.electronAPI.listOffline()), []);
  }
  assert.deepEqual(errors, []);
  console.log('Electron sandbox, main window, notch, native startup settings and renderer passed.');
} finally { await app.close(); }
