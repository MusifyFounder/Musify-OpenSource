import test from 'node:test';
import assert from 'node:assert/strict';
import { createYouTubeCatalog } from '../server/youtubeCatalog.mjs';
import { rankCatalog } from '../src/platform/catalogRanking.mjs';

test('official search filters playable recordings, keeps durations and shares cache by query', async () => {
  const ids = ['abcdefghijk', 'bcdefghijkl', 'cdefghijklm'];
  const urls = [];
  const fetcher = async (url, request) => {
    const endpoint = new URL(url); urls.push(endpoint);
    assert.equal(request.headers['x-goog-api-key'], 'fixture-secret');
    assert.equal(endpoint.searchParams.has('key'), false);
    return Response.json(endpoint.pathname.endsWith('/search') ? {
      items: ids.map(videoId => ({ id: { videoId } })), nextPageToken: 'NextPage',
    } : { items: ids.map((id, index) => ({
      id, snippet: { title: 'Real title', channelTitle: 'Author', liveBroadcastContent: 'none' },
      status: { embeddable: index !== 2, privacyStatus: 'public' },
      contentDetails: { duration: 'PT1M36S', ...(index === 1 && { regionRestriction: { blocked: ['IN'] } }) },
    })) });
  };
  const search = createYouTubeCatalog('fixture-secret', { fetcher, searchBudget: 2 });
  const input = { q: 'Title', region: 'IN' };
  const [result, second] = await Promise.all([search(input), search(input)]);
  assert.deepEqual(result, second);
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].duration_ms, 96000);
  assert.equal(result.nextPage, 'NextPage');
  assert.equal(urls[0].searchParams.get('videoEmbeddable'), 'true');
  assert.equal(urls[0].searchParams.get('videoSyndicated'), 'true');
  assert.equal(urls.length, 2);
  await search({ ...input, page: result.nextPage });
  assert.equal(urls[2].searchParams.get('pageToken'), 'NextPage');
  assert.equal((await search({ ...input, q: 'Another title' })).status, 'quota');
  assert.equal((await createYouTubeCatalog(undefined)(input)).status, 'unconfigured');
});

test('explicit version searches keep qualifiers and ordinary searches rank exact titles first', () => {
  const recordings = [
    { id: 'one', name: 'Montagem Alquimia (Slowed)', artist: 'Artist' },
    { id: 'two', name: 'Montagem Alquimia (Super Slowed)', artist: 'Artist' },
    { id: 'three', name: 'Montagem Alquimia', artist: 'Artist' },
    { id: 'four', name: 'Montagem Alquimia (Sped Up)', artist: 'Artist' },
  ];
  assert.deepEqual(rankCatalog(recordings, 'Montagem Alquimia Super Slowed').map(t => t.id), ['two']);
  assert.deepEqual(rankCatalog(recordings, 'Montagem Alquimia Slowed').map(t => t.id), ['one']);
  assert.equal(rankCatalog(recordings, 'Montagem Alquimia')[0].id, 'three');
  assert.equal(rankCatalog(recordings, 'Unrelated artist').length, 0);
});
