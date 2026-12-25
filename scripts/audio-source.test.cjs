const test = require('node:test');
const assert = require('node:assert/strict');
const SharedAudio = require('../electron/sharedAudio.cjs');

test('provider audio requests use a bounded range and expose the complete response', async t => {
  t.mock.method(global, 'fetch', async (_url, options) => {
    assert.equal(options.headers.Range, 'bytes=0-99');
    return new Response(Buffer.alloc(100), { status: 206, headers: { 'content-range': 'bytes 0-99/100' } });
  });
  const response = await SharedAudio.fetchYouTubeAudio('https://rr1.googlevideo.com/videoplayback?clen=100', {});
  assert.equal(response.status, 200);
  assert.equal((await response.arrayBuffer()).byteLength, 100);
});

test('large audio is assembled from contiguous bounded ranges without truncating downloads', async t => {
  const bytes = Buffer.alloc(1024 * 1024 + 37, 17), requests = [];
  t.mock.method(global, 'fetch', async (_url, options) => {
    requests.push(options.headers.Range);
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(options.headers.Range);
    return new Response(bytes.subarray(Number(from), Number(to) + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${bytes.length}`, 'content-type': 'audio/mp4' } });
  });
  const response = await SharedAudio.fetchYouTubeAudio(`https://rr1.googlevideo.com/videoplayback?clen=${bytes.length}`, {});
  assert.equal(response.headers.get('content-length'), String(bytes.length));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.deepEqual(requests, ['bytes=0-1048575', 'bytes=1048576-1048612']);
});

test('a provider returning the wrong second range cannot corrupt the cached audio', async t => {
  let requests = 0;
  t.mock.method(global, 'fetch', async () => {
    requests++;
    return new Response(Buffer.alloc(1024 * 1024), { status: 206, headers: { 'content-range': 'bytes 0-1048575/1048613' } });
  });
  const response = await SharedAudio.fetchYouTubeAudio('https://rr1.googlevideo.com/videoplayback?clen=1048613', {});
  await assert.rejects(response.arrayBuffer(), /Invalid YouTube audio range response/);
  assert.equal(requests, 2);
});

test('desktop cache accepts complete 206 audio and rejects an incomplete prefix', async t => {
  const bytes = Buffer.from('test audio response bytes');
  const audio = new SharedAudio(async () => new Response(bytes, { status: 206, headers: { 'content-length': String(bytes.length), 'content-range': `bytes 0-${bytes.length - 1}/${bytes.length}`, 'content-type': 'audio/webm' } }));
  t.after(() => audio.close());
  const lease = await audio.open({ videoId: 'fHI8X4OXluQ', streamUrl: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/webm' });
  const result = await fetch(lease.localStreamUrl);
  assert.equal(result.status, 200); assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
  const partial = new SharedAudio(async () => new Response(bytes, { status: 206, headers: { 'content-length': String(bytes.length), 'content-range': `bytes 0-${bytes.length - 1}/999999`, 'content-type': 'audio/webm' } }));
  t.after(() => partial.close());
  const short = await partial.open({ videoId: 'fHI8X4OXluQ', streamUrl: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/webm' });
  const rejected = await fetch(short.localStreamUrl);
  assert.equal(rejected.status, 502);
});

test('desktop audio cache preserves the resolver User-Agent instead of replacing it',async t=>{
 const bytes=Buffer.from('audio');
 const audio=new SharedAudio(async(_url,options)=>{
  assert.equal(options.userAgent,'Provider client');
  return new Response(bytes,{headers:{'content-length':String(bytes.length)}});
 });
 t.after(()=>audio.close());
 const source=await audio.open({videoId:'fHI8X4OXluQ',streamUrl:'https://rr1.googlevideo.com/audio',httpHeaders:{'User-Agent':'Provider client'}},'Electron client');
 assert.deepEqual(Buffer.from(await (await fetch(source.localStreamUrl)).arrayBuffer()),bytes);
});
