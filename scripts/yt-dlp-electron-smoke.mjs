// Opt-in live check: an isolated Windows Electron app with no yt-dlp/Node on PATH.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';

const directory = await mkdtemp(join(tmpdir(), 'musify-tool-smoke-'));
const moduleURL = pathToFileURL(resolve('server/ytDlp.mjs')).href;
const audioHelper = resolve('shared/youtubeAudio.cjs');
const script = join(directory, 'app.cjs');
await writeFile(script, `
const { app } = require('electron');
app.setPath('userData', ${JSON.stringify(directory)});
app.whenReady().then(async () => {
  try {
    const { createYtDlpManager } = await import(${JSON.stringify(moduleURL)});
    const manager = createYtDlpManager();
    const paths = await Promise.all([manager.getPath(), manager.getPath()]);
    if (paths[0] !== paths[1] || !paths[0].startsWith(app.getPath('userData'))) throw Error('Auto-download did not use application data');
    const version = await manager.run(['--version'], { timeout: 10000, maxBuffer: 4096 });
    console.log('MANAGED_EXECUTABLE_READY', version.stdout.trim());
    const cache = createYtDlpManager();
    if (await cache.getPath() !== paths[0]) throw Error('Verified cache was not reused');
    const result = await cache.run(['--ignore-config','--no-cache-dir','--no-playlist','--skip-download','--dump-single-json','--socket-timeout','8','--retries','0','--extractor-retries','0','--format','bestaudio','--','https://www.youtube.com/watch?v=fHI8X4OXluQ'], { timeout: 40000, maxBuffer: 8*1024*1024 });
    const track = JSON.parse(result.stdout);
    const { fetchYouTubeAudio } = require(${JSON.stringify(audioHelper)});
    const response = await fetchYouTubeAudio(track.url, { signal: AbortSignal.timeout(60000) });
    let bytes = 0; for await (const part of response.body) bytes += part.length;
    const expected = Number(track.filesize) || Number(new URL(track.url).searchParams.get('clen'));
    if (!response.ok || !bytes || (expected && bytes !== expected)) throw Error('Managed fallback returned blocked or incomplete media');
    console.log('MANAGED_FALLBACK_AUDIO_PASSED', JSON.stringify({ videoId: track.id, status: response.status, bytes }));
  } catch (error) { console.error('MANAGED_FALLBACK_FAILED', String(error.stderr || error.message).replace(/https?:\\/\\/[^\\s]+/g, '[url]')); process.exitCode = 1; }
  finally { app.quit(); }
});
`);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path' && key !== 'YT_DLP_PATH' && key !== 'ELECTRON_RUN_AS_NODE'));
const result = await promisify(execFile)(electron, [script], { env: { ...env, PATH: '', YT_DLP_PATH: '' }, windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024 });
process.stdout.write(result.stdout); process.stderr.write(result.stderr);
