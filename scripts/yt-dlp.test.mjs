import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createYtDlpManager } from '../server/ytDlp.mjs';

const binary = Buffer.from('MZtest official executable');
const digest = createHash('sha256').update(binary).digest('hex');
const url = 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.10.26/yt-dlp.exe';
const metadata = checksum => ({ tag_name: '2026.10.26', assets: [{ name: 'yt-dlp.exe', size: binary.length, digest: `sha256:${checksum}`, browser_download_url: url }] });
async function directory(t) { const path = await mkdtemp(join(tmpdir(), 'musify-ytdlp-')); t.after(() => rm(path, { recursive: true, force: true })); return path; }
const quiet = { info() {} };
const missing = () => { throw Object.assign(Error('missing'), { code: 'ENOENT' }); };

test('Windows auto-download is verified, atomic, shared by concurrent callers and reused on restart', async t => {
  const userData = await directory(t), executable = join(userData, 'bin', 'yt-dlp.exe');
  let downloads = 0, execution;
  const settings = { env: { PATH: '', JWT_SECRET: 'must-not-be-inherited' }, platform: 'win32', getContext: async () => ({ userData }), logger: quiet,
    exec: async (path, args, options) => {
      if (path !== executable) return missing();
      assert.deepEqual(await readFile(path), binary);
      if (args[0] === '--version') return { stdout: '2026.10.26\n' };
      execution = { args, options }; return { stdout: '{}' };
    }, fetcher: async path => {
      if (path.includes('api.github.com')) return Response.json(metadata(digest));
      assert.equal(path, url); downloads++; return new Response(binary);
    } };
  const manager = createYtDlpManager(settings);
  assert.deepEqual(await Promise.all([manager.getPath(), manager.getPath(), manager.getPath()]), [executable, executable, executable]);
  assert.equal(downloads, 1);
  assert.equal((await readdir(join(userData, 'bin'))).some(name => name.endsWith('.part')), false);
  const restarted = createYtDlpManager({ ...settings, fetcher: async () => assert.fail('Verified cache should not download again') });
  assert.equal(await restarted.getPath(), executable);
  await restarted.run(['--dump-single-json', 'test-id'], { timeout: 25000 });
  assert.equal(execution.options.shell, false); assert.equal(execution.options.windowsHide, true);
  assert.equal(execution.options.env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(execution.options.env.JWT_SECRET, undefined);
  assert.deepEqual(execution.args, ['--dump-single-json', 'test-id']);
  assert(!execution.args.includes('--js-runtimes'));
  assert(!execution.args.includes('--no-js-runtimes'));
  // A corrupt cache must be replaced on the next app launch.
  await writeFile(executable, 'MZcorrupt');
  assert.equal(await createYtDlpManager(settings).getPath(), executable); assert.equal(downloads, 2);
});

test('a checksum mismatch is never executed or left behind', async t => {
  const userData = await directory(t);
  const manager = createYtDlpManager({ env: {}, platform: 'win32', getContext: async () => ({ userData }), logger: quiet, exec: missing,
    fetcher: async path => path.includes('api.github.com') ? Response.json(metadata('0'.repeat(64))) : new Response(binary) });
  await assert.rejects(manager.getPath(), /SHA-256/);
  assert.deepEqual(await readdir(join(userData, 'bin')), []);
});

test('working configured/PATH executables take priority without any download', async () => {
  let calls = 0;
  const manager = createYtDlpManager({ env: { YT_DLP_PATH: 'configured.exe' }, platform: 'win32', exec: async path => { calls++; assert.equal(path, 'configured.exe'); return { stdout: '2026.10.26' }; }, fetcher: async () => assert.fail('No download expected') });
  assert.equal(await manager.getPath(), 'configured.exe'); assert.equal(calls, 1);
});

test('download redirects cannot escape official GitHub hosts', async t => {
  const userData = await directory(t);
  const manager = createYtDlpManager({ env: {}, platform: 'win32', getContext: async () => ({ userData }), logger: quiet, exec: missing,
    fetcher: async path => path.includes('api.github.com') ? Response.json(metadata(digest)) : new Response(null, { status: 302, headers: { Location: 'https://attacker.test/yt-dlp.exe' } }) });
  await assert.rejects(manager.getPath(), /non-official/);
  assert.deepEqual(await readdir(join(userData, 'bin')), []);
});

test('Node/Android resolver hosts never attempt the Windows-only auto-download', async () => {
  const manager = createYtDlpManager({ env: {}, platform: 'linux', exec: missing, fetcher: async () => assert.fail('No Windows download on server') });
  await assert.rejects(manager.getPath(), /unavailable on this resolver host/);
});

test('only a real standalone Node discovered on PATH is passed to yt-dlp', async () => {
  const nodePath = join(tmpdir(), 'node.exe'); let probes=0, args;
  const manager=createYtDlpManager({env:{YT_DLP_PATH:'configured.exe'},exec:async(path,argv,opts)=>{
    if(argv[0]==='--version')return{stdout:'2026.10.26'};
    if(path==='node'){probes++;assert.equal(opts.env.ELECTRON_RUN_AS_NODE,undefined);return{stdout:JSON.stringify({path:nodePath,electron:false})};}
    args=argv;return{stdout:'{}'};
  }});
  await manager.run(['--dump-single-json']);await manager.run(['--dump-single-json']);
  assert.equal(probes,1);assert.deepEqual(args,['--js-runtimes',`node:${nodePath}`,'--dump-single-json']);
  assert(!args.includes('--no-js-runtimes'));
});

test('a node alias pointing at Electron is never advertised as a JS runtime', async () => {
  let args;
  const manager=createYtDlpManager({env:{YT_DLP_PATH:'configured.exe',ELECTRON_RUN_AS_NODE:'1'},exec:async(path,argv,opts)=>{
    assert.equal(opts.env.ELECTRON_RUN_AS_NODE,undefined);
    if(argv[0]==='--version')return{stdout:'2026.10.26'};
    if(path==='node')return{stdout:JSON.stringify({path:join(tmpdir(),'electron.exe'),electron:true})};
    args=argv;return{stdout:'{}'};
  }});
  await manager.run(['--dump-single-json']);assert.deepEqual(args,['--dump-single-json']);
});
