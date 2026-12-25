import test from 'node:test';
import assert from 'node:assert/strict';
import {createResolver} from '../server/resolver.mjs';
const id='fHI8X4OXluQ', url='https://rr1.googlevideo.com/audio?clen=3000000';
const audio={id,url,vcodec:'none',acodec:'aac',ext:'m4a',http_headers:{'User-Agent':'Provider agent','Authorization':'must not forward'}};
const quiet={warn(){}};

test('primary audio deduplicates concurrent requests, caches 30m, retries expiry, and never resolves video',async()=>{
 let calls=0, clock=100000;
 const r=createResolver({logger:quiet,now:()=>clock,createClient:async()=>assert.fail('No Innertube waterfall'),fetcher:async()=>assert.fail('No speculative probe'),runYtDlp:async(_path,args,opts)=>{
  calls++;assert.equal(opts.timeout,20000);assert(args.includes('--force-ipv4'));assert(!args.includes('--no-check-certificates'));assert(args.includes('bestaudio/best'));assert(!args.includes('bestvideo[height<=1440]/best[height<=1440]/best'));await new Promise(r=>setTimeout(r,10));return{stdout:JSON.stringify(audio)};
 }});
 const results=await Promise.all(Array.from({length:5},()=>r.resolveTrack(id))); assert.equal(calls,1);
 assert.deepEqual(results[0].httpHeaders,{'User-Agent':'Provider agent'});
 results[0].streamUrl='changed'; assert.equal((await r.resolveTrack(id)).streamUrl,url);assert.equal(calls,1);
 clock+=30*60000+1;await r.resolveTrack(id);assert.equal(calls,2);
});

test('video stays separate and on demand, with shared extraction and cached quality groups',async()=>{
 let calls=[];
 const r=createResolver({logger:quiet,createClient:async()=>assert.fail('Unexpected Innertube'),runYtDlp:async(_p,args)=>{
  const video=args.includes('bestvideo[height<=1440]/best[height<=1440]/best');calls.push(video?'video':'audio');
  return{stdout:JSON.stringify(video?{id,http_headers:{'User-Agent':'Video agent'},formats:[{url:url.replace('audio','video'),vcodec:'avc1.640028',acodec:'none',ext:'mp4',height:1080}]}:audio)};
 }});
 await r.resolveTrack(id);assert.deepEqual(calls,['audio']);
 const [a,b]=await Promise.all([r.resolveVideoStreams(id),r.resolveVideoStreams(id)]);
 assert.equal(a.qualities['1080p'][0].httpHeaders['User-Agent'],'Video agent');assert.deepEqual(a,b);
 await r.resolveVideoStreams(id);assert.deepEqual(calls,['audio','video']);
});

test('provider expiry caps cache and rejected requests do not poison retries',async()=>{
 let calls=0,clock=100000;
 const r=createResolver({logger:quiet,now:()=>clock,createClient:async()=>{throw Error('unavailable')},runYtDlp:async()=>{
  calls++;if(calls===1)throw Error('temporary failure');return{stdout:JSON.stringify({...audio,url:url+'&expire=300'})};
 }});
 await assert.rejects(Promise.all([r.resolveTrack(id),r.resolveTrack(id)]));assert.equal(calls,1);
 await r.resolveTrack(id);assert.equal(calls,2);clock=240001;await r.resolveTrack(id);assert.equal(calls,3);
});

test('failed primary extraction falls back to Innertube without spawning another yt-dlp',async()=>{
 let calls=0,clients=[];
 const r=createResolver({logger:quiet,runYtDlp:async()=>{calls++;throw Error('missing')},fetcher:async()=>new Response('x'),createClient:async()=>({getBasicInfo:async(_id,{client})=>{clients.push(client);return{chooseFormat:()=>({url,mime_type:'audio/mp4'})}}})});
 assert.equal((await r.resolveTrack(id)).success,true);assert.equal(calls,1);assert.deepEqual(clients,['IOS']);
});

test('manual video qualities resolve on demand, deduplicate and cache independently from audio and other qualities', async () => {
 const calls = [], r = createResolver({ logger:quiet, createClient:async()=>assert.fail('Unexpected client fallback'), runYtDlp:async(_p,args)=>{
  const format=args[args.indexOf('--format')+1]; calls.push(format);
  return { stdout:JSON.stringify({ id, formats:[360,720,1080,1440].map(height=>({height,width:height*16/9,url:url.replace('audio',`video${height}`),vcodec:'avc1.640028',acodec:'none',ext:'mp4'})) }) };
 }});
 const [a,b]=await Promise.all([r.resolveVideoStreams(id,'1080'),r.resolveVideoStreams(id,'1080p')]);
 assert.deepEqual(a,b); assert.equal(calls.length,1); assert(calls[0].includes('height<=1080]/best[height<=1080]')); assert.equal(a.qualities['1440p'].length,0);
 await r.resolveVideoStreams(id,'720'); await r.resolveVideoStreams(id,'1080'); assert.equal(calls.length,2);
 const low=await r.resolveVideoStreams(id,'360'); assert.equal(low.qualities['360p'][0].height,360); await assert.rejects(r.resolveVideoStreams(id,'999'),/Unsupported/);
});
