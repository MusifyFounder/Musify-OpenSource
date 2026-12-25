import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolver as makeResolver, normalizeVideos, videoFormatGroups, evaluatePlayerScript } from '../server/resolver.mjs';

const createResolver = options => makeResolver({ ytDlpFirst: false, fetcher: async () => new Response('', {status:503}), ...options });
const id = 'fHI8X4OXluQ';
const stream = 'https://rr1---sn-test.googlevideo.com/videoplayback?signature=private';
const audioInfo = url => ({ playability_status: { status: 'OK' }, basic_info: { duration: 240 }, chooseFormat(options) {
  assert.deepEqual(options, { type: 'audio', quality: 'best' });
  return { mime_type: 'audio/webm', signature_cipher: 'test-cipher', decipher: async player => { assert.equal(player, 'player'); return url; } };
} });
const quiet = { warn() {} };
const probe = async (url, options) => {
  assert.equal(url, stream); assert.equal(options.headers.Range, 'bytes=0-0');
  return new Response('x', { status: 206 });
};
test('a sign-in restriction stops extraction, never reads browser cookies, and is briefly cached', async () => {
  let calls = 0;
  const resolver = makeResolver({ logger:quiet, runYtDlp:async (_path,args) => { calls++; assert(!args.includes('--cookies-from-browser')); throw Error('Sign in to confirm you are not a bot'); }, createClient:async()=>assert.fail('Do not cycle clients through a sign-in restriction') });
  assert.equal((await resolver.resolveTrack(id)).fallbackToIframe,true);
  assert.equal((await resolver.resolveTrack(id)).success,false);
  assert.equal(calls,1);
});

test('search skips non-videos and safely maps absent/alternate metadata', async () => {
  const input = [null, {}, { id: 'a-channel-id' }, { id: 'not-a-video-id', title: 'Playlist' },
    { id, title: undefined, author: undefined, duration: undefined }, { id, title: 'Duplicate' },
    { video_id: 'aaaaaaaaaaa', title: { runs: [{ text: 'Song' }, {}, { text: ' title' }] }, artist: { name: 'Artist' }, duration: { text: '3:45' }, thumbnail: { url: 'https://image.test/art.jpg' } },
    { videoId: 'bbbbbbbbbbb', title: { toString: () => 'Other song' }, author: { name: { toString: () => 'Topic' } }, duration: { seconds: 120 }, thumbnails: [{ url: 'https://image.test/other.jpg' }] },
    { id: 'ccccccccccc', is_playable: false }, { id: 'ddddddddddd', is_upcoming: true }];
  const tracks = normalizeVideos(input);
  assert.equal(tracks.length, 3);
  assert.equal(tracks[0].name, 'Untitled track'); assert.equal(tracks[0].artist, ''); assert.equal(tracks[0].duration_ms, 0);
  assert.equal(tracks[1].name, 'Song title'); assert.equal(tracks[1].artist, 'Artist'); assert.equal(tracks[1].duration_ms, 225000);
  assert.equal(tracks[2].artist, 'Topic'); assert.equal(tracks[2].duration_ms, 120000);
  const resolver = createResolver({ createClient: async () => ({ search: async () => ({ videos: input }) }) });
  assert.equal((await resolver.searchTracks('song')).length, 3); // Unknown duration is not a Short.
  assert.deepEqual(normalizeVideos(undefined), []);
});

test('client fallback order, configured authorization and bounded stream probe are honored', async () => {
  const clients = [], logs = [];
  const resolver = createResolver({ env: { YOUTUBE_COOKIE: 'secret-cookie' }, logger: { warn: (...args) => logs.push(args) }, fetcher: probe,
    createClient: async options => {
      assert.equal(options.cookie, 'secret-cookie'); assert.equal(options.retrieve_player, true);
      return { session: { player: 'player' }, getBasicInfo: async (videoId, { client }) => {
        assert.equal(videoId, id); clients.push(client);
        if (client === 'IOS') return { ...audioInfo(stream), chooseFormat: () => ({ decipher: () => assert.fail('Empty source must not be deciphered') }) };
        if (client === 'MWEB') throw Object.assign(Error('Unsupported client'), { info: { status: 'UNPLAYABLE', reason: 'Client unsupported' } });
        return audioInfo(stream);
      } };
    }, runYtDlp: async () => assert.fail('Innertube should succeed') });
  const result = await resolver.resolveTrack(id);
  assert.equal(result.success, true); assert.equal(result.duration_ms, 240000);
  assert.deepEqual(clients, ['IOS', 'MWEB', 'WEB_EMBEDDED']);
  assert.equal(logs[1][1].status, 'UNPLAYABLE');
  assert(!JSON.stringify(logs).includes('secret-cookie'));
});

test('a deciphered HTTP 403 stream is rejected and falls back to yt-dlp', async () => {
  const calls = [];
  const resolver = createResolver({ env: { YT_DLP_PATH: 'C:/tools/yt-dlp.exe' }, logger: quiet,
    createClient: async () => ({ session: { player: 'player' }, getBasicInfo: async () => audioInfo('https://rr1.googlevideo.com/blocked') }),
    fetcher: async url => new Response('x', { status: url === stream ? 206 : 403 }),
    runYtDlp: async (path, args, options) => {
      calls.push(args); assert.equal(path, 'C:/tools/yt-dlp.exe'); assert.equal(options.shell, false); assert.equal(options.windowsHide, true);
      assert.equal(args.at(-1), `https://www.youtube.com/watch?v=${id}`);
      assert(args.includes('--no-cache-dir')); assert(args.includes('--skip-download')); assert(args.includes('--ignore-config'));
      return { stdout: JSON.stringify({ id, url: stream, acodec: 'opus', vcodec: 'none', ext: 'webm', duration: 240 }) };
    } });
  assert.equal((await resolver.resolveTrack(id)).streamUrl, stream);
  assert.equal(calls.length, 1);
});

test('session initialization failure still reaches yt-dlp and a rejected session can retry', async () => {
  let attempt = 0;
  const resolver = createResolver({ env: {}, logger: quiet, fetcher: probe,
    createClient: async () => { if (!attempt++) throw Error('Session unavailable'); return { search: async () => ({}) }; },
    runYtDlp: async () => ({ stdout: JSON.stringify({ id, url: stream, acodec: 'opus', vcodec: 'none', duration: 240 }) }) });
  assert.equal((await resolver.resolveTrack(id)).success, true);
  assert.deepEqual(await resolver.searchTracks('next search'), []);
  assert.equal(attempt, 2);
});

test('unsafe stream origins never get fetched and a missing fallback fails clearly', async () => {
  const logs = [];
  const resolver = createResolver({ env: {}, logger: { warn: (...args) => logs.push(args) },
    createClient: async () => ({ session: { player: 'player' }, getBasicInfo: async () => audioInfo('http://127.0.0.1/private') }),
    fetcher: async () => assert.fail('Unsafe URL must not be fetched'),
    runYtDlp: async () => { throw Object.assign(Error('missing'), { code: 'ENOENT' }); } });
  await assert.rejects(resolver.resolveTrack(id), /yt-dlp is unavailable/);
  assert.equal(logs.length, 8);
  assert(!JSON.stringify(logs).includes('127.0.0.1'));
});

test('adaptive video resolution groups compatible video-only formats and leaves audio resolution lazy', async () => {
  const format = (height, codec = 'h264', extra = {}) => ({ itag: height, width: height * 16 / 9, height, has_video: true, has_audio: false, mime_type: codec === 'h264' ? 'video/mp4; codecs="avc1.640028"' : 'video/webm; codecs="vp9"', bitrate: 1000000, url: stream, decipher: async () => stream, ...extra });
  const formats = [format(1440, 'vp9'), format(1080), format(720), format(480), format(1080, 'vp9'),
    format(1080, 'h264', { has_audio: true }), format(2160), format(720, 'h264', { mime_type: 'video/mp4; codecs="av01.0.08M.08"' }), format(720, 'h264', { drm_families: ['widevine'] })];
  const groups = videoFormatGroups(formats);
  assert.equal(groups['1080p'].length, 2); assert.equal(groups['1080p'][0].mime_type, 'video/mp4; codecs="avc1.640028"');
  assert.equal(groups['720p'].length, 1); assert.equal(groups['2160p'], undefined);
  let requests = 0, videoRequests = 0;
  const resolver = createResolver({ env: {}, logger: quiet, fetcher: probe, createClient: async () => ({ session: { player: 'player' }, getBasicInfo: async () => {
    requests++;
    return { ...audioInfo(stream), get streaming_data() { videoRequests++; return { adaptive_formats: formats }; } };
  } }) });
  await resolver.resolveTrack(id);
  assert.equal(videoRequests, 0);
  const result = await resolver.resolveVideoStreams(id);
  assert.equal(requests, 2); assert.equal(videoRequests, 1);
  assert.deepEqual(Object.keys(result.qualities), ['1440p', '1080p', '720p', '480p', '360p']);
  assert.equal(result.qualities['1440p'][0].codec, 'vp9'); assert.equal(result.qualities['1080p'][0].codec, 'h264');
  await assert.rejects(resolver.resolveVideoStreams('bad-id'), /Invalid YouTube/);
});


test('direct audio/video URLs bypass deciphering when no signature cipher exists', async () => {
  const resolver = createResolver({ env: {}, logger: quiet, fetcher: probe, createClient: async () => ({ session: {}, getBasicInfo: async (_id, { client }) => {
    assert.equal(client, 'ANDROID_VR');
    return { playability_status: { status: 'OK' }, basic_info: { duration: 240 }, chooseFormat: () => ({ url: stream, mime_type: 'audio/webm', decipher: () => assert.fail('Direct URL should not need decipher') }),
      streaming_data: { adaptive_formats: [1440,1080,720,480].map(height => ({ url: stream, height, has_video: true, has_audio: false, mime_type: 'video/mp4; codecs="avc1.640028"', decipher: () => assert.fail('Direct video should not need decipher') })) } };
  } }) });
  assert.equal((await resolver.resolveTrack(id)).success, true);
  assert.equal((await resolver.resolveVideoStreams(id)).qualities['1080p'].length, 1);
});

test('resolution avoids speculative tail requests that can reject valid streams', async () => {
  const clients = [], logs = [], ranges = [];
  const partial = 'https://rr1.googlevideo.com/preview?clen=3000000';
  const complete = 'https://rr1.googlevideo.com/complete?clen=3000000';
  const resolver = createResolver({ env: {}, logger: { warn: (...args) => logs.push(args) },
    createClient: async () => ({ session: {}, getBasicInfo: async (_id, { client }) => {
      clients.push(client);
      return { chooseFormat: () => ({ url: client === 'IOS' ? partial : complete, mime_type: 'audio/webm' }) };
    } }), fetcher: async (url, { headers }) => {
      ranges.push(headers.Range);
      return new Response('x', { status: url === partial && headers.Range !== 'bytes=0-0' ? 403 : 206 });
    } });
  assert.equal((await resolver.resolveTrack(id)).streamUrl, partial);
  assert.deepEqual(clients, ['IOS']);
  assert.deepEqual(ranges, ['bytes=0-0']);
  assert.equal(logs.length, 0);
});

test('bounded player interpreter supports explicit shim arguments and has no host APIs', async () => {
  assert.deepEqual(await evaluatePlayerScript({ output: 'return { sig: sig.split("").reverse().join(""), n: n + sp };' }, { sig: 'abc', n: 'throttle', sp: '-ok' }), { sig: 'cba', n: 'throttle-ok' });
  assert.deepEqual(await evaluatePlayerScript({ output: 'return [typeof process, typeof require, typeof fetch];' }), ['undefined', 'undefined', 'undefined']);
  await assert.rejects(evaluatePlayerScript({ output: 'throw Error("test decipher failure");' }), /test decipher failure/);
});

test('video can use the managed yt-dlp fallback after Innertube clients fail', async () => {
 const resolver = createResolver({ env: {}, logger: quiet, fetcher: probe, createClient: async () => ({ getBasicInfo: async () => ({ playability_status: { status: 'UNPLAYABLE', reason: 'Client unsupported' } }) }),
   runYtDlp: async (_path, args) => { assert(args.includes('bestvideo[height<=1440]/best[height<=1440]/best')); return { stdout: JSON.stringify({ id, duration: 240, formats: [{ url: stream, vcodec: 'vp9', acodec: 'none', height: 1440, width: 2560, ext: 'webm' }, { url: stream, vcodec: 'avc1.640028', acodec: 'mp4a', height: 1080, ext: 'mp4' }] }) }; } });
 const result = await resolver.resolveVideoStreams(id);
 assert.equal(result.qualities['1440p'][0].codec, 'vp9'); assert.equal(result.qualities['1080p'].length, 0);
});
