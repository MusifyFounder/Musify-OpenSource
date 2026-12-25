import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import * as asar from '@electron/asar';
import { parse } from 'dotenv';

const root = process.cwd(), digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory() ? files(join(directory, entry.name)) : join(directory, entry.name)))).flat();
}
const archive = join(root, 'release/win-unpacked/resources/app.asar');
const entries = asar.listPackage(archive).map(file => file.replaceAll('\\', '/'));
assert(!entries.some(file => /(?:^|\/)\.env(?:\.|$)|\.map$|\/server\/data\//.test(file)), 'Environment/source-map/server-data file in archive');
assert(entries.includes('/electron/main.cjs'), 'Electron entry missing');
assert(entries.some(file => /^\/dist\/assets\/voiceRecorder\.worklet-[^/]+\.js$/.test(file)), 'Standalone microphone worklet missing');
let assets = 0;
const dist = join(root, 'dist');
const environment = { ...parse(await readFile(join(root, '.env')).catch(e => { if (e.code !== 'ENOENT') throw e; return ''; })), ...process.env };
const secrets = Object.entries(environment).filter(([name, value]) => /SECRET|MONGODB_URI|TOKEN_ENCRYPTION_KEY|API_KEY|MUSIFY_ADMIN_EMAIL|KEYSTORE_PASSWORD|ANDROID_KEY_PASSWORD|.*BOT_TOKEN|YOUTUBE_COOKIE/.test(name) && value.length >= 8);
for (const file of await files(dist)) {
  const name = relative(dist, file).replaceAll('\\', '/'), bytes = await readFile(file);
  assert(!name.endsWith('.map'), 'Source map in client assets');
  assert.equal(digest(asar.extractFile(archive, join('dist', name))), digest(bytes), `Stale packaged asset: ${name}`);
  for (const [key, value] of secrets) assert(!bytes.includes(Buffer.from(value)), `Server secret in client asset (${key})`);
  assets++;
}
for (const name of ['preload.cjs', 'main.cjs', 'discordRpc.cjs', 'runtime-config.json', 'voiceSignaling.cjs', 'socialServer.cjs']) assert.equal(digest(asar.extractFile(archive, join('electron', name))), digest(await readFile(join(root, 'electron', name))), `Stale Electron module: ${name}`);
for (const name of ['iframeBridge.js', 'lyrics.mjs']) assert.equal(digest(asar.extractFile(archive, join('shared', name))), digest(await readFile(join(root, 'shared', name))), `Stale shared module: ${name}`);
assert(!entries.some(file => /discordBot|discordVoice|@discordjs\/voice|windowsAudioRouter|audio-device\.ps1|AudioPolicy\.cs/i.test(file)), 'Removed integration in archive');
if (process.argv.includes('--dir')) {
  console.log({ archive, clientAssets: assets });
} else {
  const version = JSON.parse(await readFile('package.json')).version;
  const installer = join(root, 'release/Musify Setup ' + version + '.exe');
  console.log({ bytes: (await stat(installer)).size, sha256: digest(await readFile(installer)), clientAssets: assets });
}
