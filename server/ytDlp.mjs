import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, rename, rm, stat, open } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const children = new Set(), shutdown = new AbortController();
async function killChild(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') await new Promise(resolve => execFile(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }, () => resolve()));
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
}
export async function stopResolverProcesses() { shutdown.abort(); await Promise.allSettled([...children].map(killChild)); }
const execute = promisify(execFile);
const RELEASE_API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const MAX_BINARY = 200 * 1024 * 1024;
const hosts = new Set(['api.github.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const childKeys = new Set(['path', 'pathext', 'systemroot', 'systemdrive', 'windir', 'comspec', 'temp', 'tmp', 'tmpdir', 'userprofile', 'appdata', 'localappdata', 'homedrive', 'homepath', 'home', 'lang', 'lc_all', 'tz', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'ssl_cert_file', 'ssl_cert_dir', 'requests_ca_bundle', 'curl_ca_bundle']);
async function electronContext() {
  if (!process.versions.electron || process.platform !== 'win32') return null;
  const { app } = await import('electron');
  return { userData: app.getPath('userData'), resourcesPath: process.resourcesPath };
}
async function hashFile(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function createYtDlpManager({ env = process.env, platform = process.platform, arch = process.arch, fetcher = fetch, exec = execute, getContext = electronContext, logger = console } = {}) {
  let ready, context, nodeRuntime;
  const runChild = async (path, args, options) => {
    shutdown.signal.throwIfAborted();
    // Kill the tree before the parent disappears, so its JS-runtime children cannot orphan.
    const task = exec(path, args, { ...options, detached: process.platform !== 'win32', timeout: 0 }), child = task.child;
    let expired = false, termination;
    const timer = child && options?.timeout ? setTimeout(() => { expired = true; termination = killChild(child); }, options.timeout) : null;
    if (child) children.add(child);
    try { return await task; }
    catch (error) { if (expired) { await termination; error.killed = true; error.code = 'ETIMEDOUT'; } throw error; }
    finally { clearTimeout(timer); if (child) children.delete(child); }
  };

  const childEnv = { ...Object.fromEntries(Object.entries(env).filter(([key]) => childKeys.has(key.toLowerCase()))), PYTHONIOENCODING: 'utf-8' };
  const nativeContext = () => context ||= Promise.resolve().then(getContext);
  const validExecutable = async path => {
    try {
      // First launch unpacks the official one-file binary and can trigger an AV scan.
      const { stdout } = await runChild(path, ['--version'], { windowsHide: true, shell: false, timeout: 20000, maxBuffer: 4096, env: childEnv });
      return /^\d{4}\.\d{2}\.\d{2}[\w.+-]*$/.test(stdout.trim());
    } catch { return false; }
  };
  const official = async (value, timeout = 15000) => {
    let url = new URL(value);
    const signal = AbortSignal.any([AbortSignal.timeout(timeout), shutdown.signal]);
    for (let i = 0; i < 5; i++) {
      if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.username || url.password || (url.port && url.port !== '443')) throw Error('Rejected non-official yt-dlp download origin.');
      const response = await fetcher(url.href, { redirect: 'manual', signal, headers: { 'User-Agent': 'Musify-Resolver', Accept: url.hostname === 'api.github.com' ? 'application/vnd.github+json' : 'application/octet-stream' } });
      if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
        await response.body?.cancel(); url = new URL(response.headers.get('location'), url); continue;
      }
      if (!response.ok) { await response.body?.cancel(); throw Error(`Official yt-dlp download returned HTTP ${response.status}.`); }
      return response;
    }
    throw Error('Too many yt-dlp download redirects.');
  };
  async function install(native) {
    if (!isAbsolute(native.userData || '')) throw Error('Windows application data directory is unavailable.');
    const directory = join(native.userData, 'bin'), destination = join(directory, 'yt-dlp.exe'), manifestPath = join(directory, 'yt-dlp.json');
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      const info = await stat(destination);
      if (info.isFile() && info.size <= MAX_BINARY && /^[a-f0-9]{64}$/.test(manifest.sha256) && await hashFile(destination) === manifest.sha256 && await validExecutable(destination)) return destination;
    } catch { /* Missing/incomplete cache is replaced only after a verified download. */ }
    logger.info?.('[yt-dlp] Preparing the Windows fallback automatically.');
    const release = await (await official(RELEASE_API)).json();
    const assetName = arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
    const asset = release.assets?.find(asset => asset.name === assetName);
    const binaryURL = asset && new URL(asset.browser_download_url);
    if (!binaryURL || binaryURL.origin !== 'https://github.com' || !binaryURL.pathname.startsWith('/yt-dlp/yt-dlp/releases/download/') || !binaryURL.pathname.endsWith('/' + assetName) || !Number.isSafeInteger(asset.size) || asset.size < 2 || asset.size > MAX_BINARY) throw Error('Official release is missing a valid Windows yt-dlp asset.');
    let digest = /^sha256:([a-f0-9]{64})$/i.exec(asset.digest || '')?.[1]?.toLowerCase();
    if (!digest) {
      const checksum = release.assets?.find(asset => asset.name === 'SHA2-256SUMS');
      if (!checksum) throw Error('Official yt-dlp SHA-256 checksum is unavailable.');
      const sums = await (await official(checksum.browser_download_url)).text();
      digest = sums.split(/\r?\n/).map(line => line.trim().split(/\s+/)).find(([, file]) => file?.replace(/^\*/, '') === assetName)?.[0]?.toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(digest || '')) throw Error('Official yt-dlp SHA-256 checksum is invalid.');
    }
    await mkdir(directory, { recursive: true });
    const partial = destination + '.' + randomUUID() + '.part', manifestPartial = manifestPath + '.' + randomUUID() + '.part';
    try {
      const response = await official(binaryURL.href, 120000);
      let bytes = 0; const hash = createHash('sha256');
      const guard = new Transform({ transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > asset.size || bytes > MAX_BINARY) return callback(Error('yt-dlp download exceeded its expected size.'));
        hash.update(chunk); callback(null, chunk);
      } });
      await pipeline(Readable.fromWeb(response.body), guard, createWriteStream(partial, { flags: 'wx' }));
      if (bytes !== asset.size || hash.digest('hex') !== digest) throw Error('yt-dlp download failed SHA-256/size verification.');
      const file = await open(partial, 'r');
      try { const header = Buffer.alloc(2); await file.read(header, 0, 2, 0); if (header.toString() !== 'MZ') throw Error('yt-dlp asset is not a Windows executable.'); } finally { await file.close(); }
      await writeFile(manifestPartial, JSON.stringify({ version: release.tag_name, sha256: digest, asset: assetName }), { flag: 'wx' });
      await rename(partial, destination); await rename(manifestPartial, manifestPath);
      if (!await validExecutable(destination)) throw Error('Downloaded yt-dlp could not start.');
      logger.info?.('[yt-dlp] Verified Windows fallback is ready.');
      return destination;
    } finally { await rm(partial, { force: true }); await rm(manifestPartial, { force: true }); }
  }
  async function locate() {
    const candidates = [...new Set([env.YT_DLP_PATH, platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'].filter(Boolean))];
    for (const path of candidates) if (await validExecutable(path)) return path;
    const native = platform === 'win32' ? await nativeContext() : null;
    if (!native) throw Error('yt-dlp is unavailable on this resolver host. Windows Electron prepares it automatically.');
    if (native.resourcesPath) { const bundled = join(native.resourcesPath, 'bin', 'yt-dlp.exe'); if (await validExecutable(bundled)) return bundled; }
    return install(native);
  }
  const getPath = () => ready ||= locate().catch(error => { ready = null; throw error; });
  const findNode = () => nodeRuntime ||= (async () => {
    try {
      const { stdout } = await runChild('node', ['-p', 'JSON.stringify({path:process.execPath,electron:!!process.versions.electron})'], { shell: false, windowsHide: true, timeout: 2000, maxBuffer: 4096, env: childEnv });
      const runtime = JSON.parse(stdout);
      if (!runtime.electron && isAbsolute(runtime.path) && /[\\/]node(?:\.exe)?$/i.test(runtime.path)) return ['--js-runtimes', `node:${runtime.path}`];
    } catch { /* No real Node on PATH: retain yt-dlp's default runtime discovery. */ }
    return [];
  })();
  async function run(args, options = {}) {
    const path = await getPath();
    // Use only a standalone Node verified on PATH; otherwise retain yt-dlp defaults.
    return runChild(path, [...await findNode(), ...args], { ...options, shell: false, windowsHide: true, env: childEnv });
  }
  return { getPath, run };
}
