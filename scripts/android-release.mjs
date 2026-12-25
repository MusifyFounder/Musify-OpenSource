import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { androidEndpoint } from '../src/platform/androidEndpoints.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const windows = process.platform === 'win32';
const env = { ...process.env };
const config = loadEnv('android', root, 'VITE_');
for (const [key, shared] of [['VITE_ANDROID_API_URL', 'VITE_API_URL'], ['VITE_ANDROID_SOCIAL_URL', 'VITE_SOCIAL_URL']]) {
  const explicit = env[key] || config[key];
  const url = androidEndpoint(explicit || env[shared] || config[shared]);
  if (explicit && !url) throw Error(key + ' must be a public HTTPS URL.');
  env[key] = url;
  env[shared] = url;
}
env.MUSIFY_ANDROID_WEB_DIR = 'build/android-web';
const androidRoot = join(root, 'android');
env.ANDROID_HOME ||= env.ANDROID_SDK_ROOT || (windows && join(env.LOCALAPPDATA, 'Android', 'Sdk')) || '';
if (!existsSync(join(env.ANDROID_HOME, 'platforms', 'android-36'))) throw Error('Android SDK platform 36 is required.');
const signingVars = ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEY_ALIAS'];
const explicitSigning = signingVars.every(key => env[key]);
if (!explicitSigning) throw Error('Supply all four Android signing variables.');
env.ANDROID_KEYSTORE_PATH = resolve(env.ANDROID_KEYSTORE_PATH);

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(command + ' exited with status ' + result.status);
}
run(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'android', '--outDir', 'build/android-web']);
run(process.execPath, [join(root, 'node_modules/@capacitor/cli/bin/capacitor'), 'sync', 'android']);
if (windows) run('cmd.exe', ['/d', '/c', 'gradlew.bat', ':app:assembleRelease'], androidRoot);
else run('./gradlew', [':app:assembleRelease'], androidRoot);

const artifact = join(androidRoot, 'app/build/outputs/apk/release/app-release.apk');
const tools = (await readdir(join(env.ANDROID_HOME, 'build-tools'))).sort().reverse();
const apksigner = tools.map(version => join(env.ANDROID_HOME, 'build-tools', version, 'lib', 'apksigner.jar')).find(existsSync);
if (!apksigner) throw Error('Android SDK apksigner is required.');
const java = env.JAVA_HOME ? join(env.JAVA_HOME, 'bin', windows ? 'java.exe' : 'java') : 'java';
run(java, ['-jar', apksigner, 'verify', '--verbose', '--print-certs', artifact]);
const output = join(root, 'releases/android/Musify.apk');
await mkdir(dirname(output), { recursive: true });
await copyFile(artifact, output);
console.log(output);
console.log('SHA-256 ' + createHash('sha256').update(await readFile(output)).digest('hex'));
if (!env.VITE_API_URL) console.log('Cloud account and library services are unconfigured in this APK.');
console.log('YouTube title search requires a configured account service.');
