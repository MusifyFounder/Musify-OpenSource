const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
process.env.MUSIFY_ADMIN_EMAIL = '';
const { isSuperAdminEmail } = require('../electron/accountAccess.mjs');
const db = require('../electron/mongoDb.cjs');
const { filename, encodeMp3 } = require('../electron/downloadSong.cjs');

test('account plan access stays isolated and unavailable MongoDB never creates a local user database', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'musify-accounts-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const app = { getPath: () => dir };
  await assert.rejects(db.saveOrUpdateGoogleUser(app, { email: 'other@example.test', name: 'Listener' }), /MongoDB/);
  assert.deepEqual(await fs.readdir(dir), []);
  assert.equal(isSuperAdminEmail(''), false);
});

test('MP3 export preserves the selected file if the next stream fails', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'musify-download-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const name = filename('Side A/B', 'Artist');
  assert.equal(name, 'Side A_B - Artist.mp3');
  const destination = path.join(dir, name);
  const wav = Buffer.alloc(44 + 16000); // One second of silent PCM at 8 kHz.
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  const progress = [];
  await encodeMp3(new Response(wav, { headers: { 'content-length': String(wav.length) } }),
    destination, value => progress.push(value));
  const mp3 = await fs.readFile(destination);
  assert.equal(mp3.toString('ascii', 0, 3), 'ID3');
  assert.ok(progress.length);
  await assert.rejects(encodeMp3(new Response('invalid audio'), destination));
  assert.deepEqual(await fs.readFile(destination), mp3);
  assert.deepEqual(await fs.readdir(dir), [name]);
});
