const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn } = require('node:child_process');

function filename(title, artist) {
  const clean = [title, artist].filter(Boolean).join(' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .slice(0, 160).replace(/[. ]+$/, '') || 'Track';
  return (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? '_' : '') + clean + '.mp3';
}

async function encodeMp3(response, filePath, onProgress = () => {}) {
  if (!response.ok || !response.body) throw new Error('The audio source is unavailable.');
  const temp = path.join(path.dirname(filePath), '.musify-' + randomUUID() + '.mp3');
  const binary = require('ffmpeg-static').replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  const child = spawn(binary, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'pipe', '-i', 'pipe:0',
    '-map', '0:a:0', '-vn', '-codec:a', 'libmp3lame', '-q:a', '2', '-f', 'mp3', temp],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error('Audio conversion failed.')));
  });
  try {
    const length = Number(response.headers.get('content-length'));
    let bytes = 0;
    let lastUpdate = 0;
    const stream = Readable.fromWeb(response.body);
    stream.on('data', chunk => {
      bytes += chunk.length;
      if (length > 0 && Date.now() - lastUpdate > 500) {
        lastUpdate = Date.now();
        onProgress(Math.min(99, Math.floor(100 * bytes / length)));
      }
    });
    await Promise.all([closed, pipeline(stream, child.stdin)]);
    await fs.rename(temp, filePath);
  } finally {
    child.kill();
    await closed.catch(() => {});
    await fs.rm(temp, { force: true });
  }
}
module.exports = { filename, encodeMp3 };
