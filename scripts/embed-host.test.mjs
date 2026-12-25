import{get}from'node:http';import test from'node:test';import assert from'node:assert/strict';import{createRequire}from'node:module';
const{getEmbedHost,closeEmbedHost}=createRequire(import.meta.url)('../electron/embedHost.cjs');
test('production embed host is token-gated, loopback-only, and closes all connections',async t=>{
 t.after(closeEmbedHost);const[a,b]=await Promise.all([getEmbedHost(),getEmbedHost()]);assert.deepEqual(a,b);assert.match(a.url,/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{64}\/$/);
 const doc=await fetch(a.url);assert.equal(doc.status,200);assert.match(await doc.text(),/player.js/);assert.match(doc.headers.get('content-security-policy'),/default-src 'none'/);
 const js=await fetch(a.url+'player.js');assert.equal(js.status,200);assert.match(await js.text(),/event.source !== parent/);
 assert.equal((await fetch(a.origin+'/player.js')).status,404);assert.equal((await fetch(a.url+'../.env')).status,404);
 const spoofed=await new Promise((resolve,reject)=>get(a.url,{headers:{Host:'evil.test'}},response=>{response.resume();resolve(response.statusCode)}).on('error',reject));assert.equal(spoofed,404);
 await closeEmbedHost();await assert.rejects(fetch(a.url,{signal:AbortSignal.timeout(1000)}));
});
