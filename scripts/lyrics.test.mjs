import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { cleanLyricsMetadata, parseLrc, lyricsView } from '../shared/lyrics.mjs';
import { createLyricsResolver, rankLyrics, installLyrics } from '../server/lyrics.mjs';
test('lyrics metadata strips video decorations, features and topic labels while preserving Hindi names', () => {
  assert.deepEqual(cleanLyricsMetadata('Singer - तुम ही हो (Official Music Video) [4K] | Album', 'Label - Topic'), { title: 'तुम ही हो', artist: 'Singer' });
  assert.deepEqual(cleanLyricsMetadata('Song (Slowed + Reverb) feat. Guest [Lyrics]', 'Singer - Topic'), { title: 'Song', artist: 'Singer' });
  assert.deepEqual(cleanLyricsMetadata('Singer ft. Guest - Song (feat. Other) [HD]', 'Label'), { title: 'Song', artist: 'Singer' });
});
test('LRC handles fractions, multiple timestamps, offsets and unsynced text without inventing timing', () => {
  const result = parseLrc('[offset:-200]\n[00:01.20][00:03.123]First\n[00:02]Second\n[ar:Metadata]\n[00:99]Invalid');
  assert.deepEqual(result.map(row => row.time), [1, 1.8, 2.923]);
  assert.equal(lyricsView({ plainLyrics: 'One\n\nTwo' }).lyrics[2].time, Infinity);
});
test('lyrics exact lookup is deduplicated and cached; instrumental and plain responses remain distinct', async () => {
  let calls = 0;
  const resolve = createLyricsResolver({ fetcher: async url => { calls++; assert(url.includes('duration=200')); await new Promise(r => setTimeout(r, 5)); return Response.json({ instrumental: true }); } });
  const input = { title: 'Song (Official Audio)', artist: 'Singer - Topic', duration: 200 };
  assert((await Promise.all([resolve(input), resolve(input)]))[0].instrumental); await resolve(input); assert.equal(calls, 1);
});
test('lyrics search ranks title, artist and duration before choosing synced text; secondary provider supplies plain lyrics', async () => {
  const rows = [{ trackName: 'Wrong', artistName: 'Singer', duration: 200, syncedLyrics: 'wrong' }, { trackName: 'Song', artistName: 'Singer', duration: 400, syncedLyrics: 'long' }, { trackName: 'Song', artistName: 'Singer', duration: 201, plainLyrics: 'closest' }];
  assert.equal(rankLyrics(rows, { title: 'Song', artist: 'Singer', duration: 200 })[0].plainLyrics, 'closest');
  const calls = [], resolve = createLyricsResolver({ fetcher: async url => { calls.push(url); if (url.includes('/api/get')) return Response.json({}, { status: 404 }); if (url.includes('/api/search')) return Response.json([]); return Response.json({ lyrics: 'Plain fallback\nNext line' }); } });
  const result = await resolve({ title: 'Song', artist: 'Singer' }); assert.equal(result.source, 'lyrics.ovh'); assert.equal(lyricsView(result).type, 'plain'); assert.equal(calls.length, 3);
});
test('backend lyrics endpoint accepts bounded metadata and keeps upstream requests off the renderer', async t => {
  const app = express(); installLyrics(app, { fetcher: async () => Response.json({ syncedLyrics: '[00:00.00]First\n[00:02]Second' }) });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => { server.closeAllConnections(); server.close(); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/lyrics?title=Song&artist=Singer&duration=200`);
  assert.equal(response.status, 200); assert.equal(lyricsView(await response.json()).lyrics[1].time, 2);
});
