import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { authorizationRequest, exchangeCode, spotifyCallbackTarget } from '../server/oauth.mjs';
import { playlistId, spotifyTrack, SPOTIFY_SCOPES } from '../server/spotify.mjs';
import { safeEqual, rejectMongoOperators, hash, encryption } from '../server/security.mjs';
import { createServer } from '../server/index.mjs';
import jwt from 'jsonwebtoken';
const require = createRequire(import.meta.url);

test('Spotify PKCE pins the backend callback and keeps the confidential secret server-side', async () => {
  const env={SPOTIFY_CLIENT_ID:'public-id',SPOTIFY_CLIENT_SECRET:'server-secret'};
  const request=authorizationRequest(env,{provider:'spotify',redirect:'musify://callback',challenge:'challenge'},'state');
  const url=new URL(request.url);
  assert.equal(url.searchParams.get('scope'),SPOTIFY_SCOPES);
  assert.equal(url.searchParams.get('redirect_uri'),'http://127.0.0.1:8787/api/auth/spotify/callback');
  assert(!request.url.includes('server-secret'));
  await exchangeCode(env,{provider:'spotify',providerRedirect:request.providerRedirect},{code:'code',verifier:'verifier'},async(url,options)=>{
    assert.equal(options.body.get('redirect_uri'),request.providerRedirect);
    assert.equal(options.body.get('code_verifier'),'verifier');
    assert.equal(options.headers.Authorization,`Basic ${Buffer.from('public-id:server-secret').toString('base64')}`);
    return Response.json({access_token:'server-grant'});
  });
  const error=new URL(spotifyCallbackTarget({redirect:'musify://callback',state:'state'},{error:'access_denied',error_description:'User is not on the development allowlist'}));
  assert.equal(error.searchParams.get('error_description'),'User is not on the development allowlist');
});
test('manual Spotify import rejects arbitrary hosts and mapping tolerates unavailable tracks',()=>{
  assert.equal(playlistId('https://open.spotify.com/playlist/1234567890123456789012?si=abc'),'1234567890123456789012');
  assert.throws(()=>playlistId('https://attacker.test/playlist/1234567890123456789012'));
  assert.equal(spotifyTrack({track:null}),null);assert.equal(spotifyTrack({is_local:true,id:'x',name:'Local'}),null);
  assert.equal(spotifyTrack({item:{id:'x',name:'Track',type:'track'}}).artist,'Unknown artist');
});
test('Mongo operators and unsafe nesting are rejected; app state strips legacy credentials',()=>{
  assert(safeEqual('state','state'));assert(!safeEqual('state','other'));assert(!safeEqual('short','long-state'));
  for(const value of [{$ne:null},{nested:{'a.b':1}},JSON.parse('{"__proto__":{}}')])assert.throws(()=>rejectMongoOperators(value));
  const {publicState}=require('../shared/clientState.cjs');
  assert.deepEqual(publicState({playlists:[{name:'Kept'}],linkedAccounts:{spotify:{connected:true,token:'private'}},accessToken:'private'}),{playlists:[{name:'Kept'}],linkedAccounts:{spotify:{connected:true}}});
});

test('Atlas Spotify login auto-import, refresh, ownership, URL import and logout isolation', {skip:!process.env.MUSIFY_TEST_MONGODB_URI},async t=>{
  const realFetch=globalThis.fetch, key=randomBytes(32).toString('base64'),cipher=encryption(key), secret=randomBytes(48).toString('hex');
  let refreshes=0,deny=false;
  const item={id:'track1',name:'Private song',type:'track',artists:[{name:'Artist'}],duration_ms:10000,album:{images:[]}};
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const url=new URL(input);
    if(url.hostname==='accounts.spotify.com'){
      const refreshing=options.body.get('grant_type')==='refresh_token'; if(refreshing)refreshes++;
      return Response.json({access_token:refreshing?'rotated-grant':'spotify-private-grant',...(!refreshing&&{refresh_token:'spotify-private-refresh'}),expires_in:3600});
    }
    if(url.hostname==='api.spotify.com'){
      if(deny)return Response.json({error:{message:'Development Mode user is not allowed'}},{status:403});
      if(url.pathname==='/v1/me')return Response.json({id:'spotify-person',email:'spotify@example.test',display_name:'Spotify person'});
      if(url.pathname==='/v1/me/tracks')return Response.json({items:[{track:item}],next:null});
      if(url.pathname==='/v1/me/playlists')return Response.json({items:[{id:'1234567890123456789012',name:'Private playlist'}],next:null});
      if(url.pathname.endsWith('/items'))return Response.json({items:[{item}],next:null});
      return Response.json({id:'1234567890123456789012',name:'Manual playlist'});
    }
    if(url.hostname==='open.spotify.com')return new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{state:{data:{entity:{type:'playlist',id:'1234567890123456789012',title:'Manual playlist',trackList:[{uri:'spotify:track:1234567890123456789013',title:'Public song',subtitle:'Artist',duration:10000}]}}}}}})}</script>`);
    return realFetch(input,options);
  });
  const state=await createServer({MONGODB_URI:process.env.MUSIFY_TEST_MONGODB_URI,MONGODB_DATABASE:`musify_test_${randomBytes(10).toString('hex')}`,JWT_SECRET:secret,TOKEN_ENCRYPTION_KEY:key,SPOTIFY_CLIENT_ID:'public-id',SPOTIFY_CLIENT_SECRET:'server-secret'});
  t.after(async()=>{await state.closeSpotify();await state.db.dropDatabase();await state.close()});
  const listener=state.app.listen(0,'127.0.0.1');await new Promise(r=>listener.once('listening',r));t.after(()=>{listener.closeAllConnections();listener.close()});
  const call=async(path,body,token,method)=>{const r=await fetch(`http://127.0.0.1:${listener.address().port}${path}`,{method:method||(body?'POST':'GET'),headers:{'Content-Type':'application/json',...(token&&{Authorization:`Bearer ${token}`})},...(body&&{body:JSON.stringify(body)})});return{status:r.status,data:await r.json()}};
  const verifier=randomBytes(48).toString('base64url');
  const start=await call('/api/auth/spotify',{challenge:hash(verifier),redirect:'http://localhost:5173/'});
  assert.equal(start.status,200);
  const callback=await realFetch(`http://127.0.0.1:${listener.address().port}/api/auth/spotify/callback?state=${start.data.state}&code=code`,{redirect:'manual'});
  assert.equal(callback.status,302);assert.equal(new URL(callback.headers.get('location')).origin,'http://localhost:5173');
  const a=await call('/auth/complete',{state:start.data.state,code:'code',verifier});assert.equal(a.status,200);
  assert(!JSON.stringify(a.data).includes('spotify-private'));assert(!JSON.stringify(a.data).includes('server-secret'));
  const token=a.data.accessToken;
  const expired=jwt.sign({...jwt.decode(token),exp:Math.floor(Date.now()/1000)-1},secret);
  const stale=await call('/auth/start',{provider:'spotify',challenge:hash(verifier),redirect:'http://localhost:5173/'},expired);
  assert.equal(stale.status,401);assert.equal(stale.data.code,'SPOTIFY_SESSION_EXPIRED');
  for(let i=0;i<100;i++){if((await call('/spotify/status',null,token)).data.status==='synced')break;await new Promise(r=>setTimeout(r,20))}
  const library=await call('/library',null,token);assert.equal(library.data.value.playlists[0].tracks[0].source,'spotify-import');assert.equal(library.data.value.likedSongs.length,1);assert.equal(library.data.value.playlists[0].ownerId,a.data.profile._id);
  const b=(await call('/auth/register',{email:'b@example.test',name:'B',password:'strong test password 123'})).data;
  assert.deepEqual((await call('/library?email=spotify@example.test',null,b.accessToken)).data.value,{});
  assert.equal((await call('/spotify/import',{},b.accessToken)).status,409);
  assert.equal((await call('/api/admin/users',null,b.accessToken)).status,403);
  const privateResponse=await realFetch(`http://127.0.0.1:${listener.address().port}/library`,{headers:{Authorization:`Bearer ${b.accessToken}`}});
  assert.equal(privateResponse.headers.get('cache-control'),'no-store');assert.equal(privateResponse.headers.get('x-content-type-options'),'nosniff');
  assert.equal((await realFetch(`http://127.0.0.1:${listener.address().port}/library`,{headers:{Authorization:`Bearer ${b.accessToken}`,Origin:'https://attacker.test'}})).status,403);
  assert.equal((await call('/library',{revision:0,value:{playlists:[]},email:'spotify@example.test'},b.accessToken,'PUT')).status,200);
  assert.equal((await call('/library',null,token)).data.value.playlists.length,1);
  const providers=state.db.collection('api_providers');const user=await state.db.collection('api_users').findOne({email:'spotify@example.test'});
  const row=await providers.findOne({ownerId:user._id});assert(!row.value.includes('spotify-private'));
  await providers.updateOne({_id:row._id},{$set:{value:cipher.seal({...cipher.open(row.value),expires:0})}});
  assert.equal((await call('/spotify/import',{},token)).status,200);
  const url='https://open.spotify.com/playlist/1234567890123456789012';
  const imported=await Promise.all([call('/spotify/import',{url},token),call('/spotify/import',{url},token)]);
  assert(imported.every(r=>r.status===200));assert.equal(refreshes,1);
  assert.equal(cipher.open((await providers.findOne({_id:row._id})).value).refresh_token,'spotify-private-refresh');
  assert.equal((await call('/spotify/import',{url:'https://attacker.test/'},token)).status,400);
  assert.equal((await call('/spotify/import',{ownerId:b.profile._id},token)).status,400);
  const link=(await call('/auth/start',{provider:'spotify',challenge:hash(verifier),redirect:'http://localhost:5173/'},token)).data;
  assert.equal((await call('/auth/complete',{state:link.state,code:'code',verifier},expired)).data.code,'SPOTIFY_SESSION_EXPIRED');
  assert.equal((await call('/auth/complete',{state:link.state,code:'code',verifier},b.accessToken)).status,403);
  deny=true;const denied=await call('/spotify/import',{},token);assert.equal(denied.data.error_description,'Development Mode user is not allowed');
  await call('/spotify/disconnect',{},b.accessToken);assert.equal((await call('/spotify/status',null,token)).data.connected,true);
  await call('/spotify/disconnect',{},token);assert.equal((await call('/spotify/status',null,token)).data.connected,false);
  assert.equal((await call('/library',null,token)).data.value.playlists.length,1);
  assert.equal((await call('/auth/login',{email:{$ne:null},password:'x'})).status,400);
  const rotated=(await call('/auth/refresh',{refreshToken:a.data.refreshToken})).data;
  await call('/auth/logout',{refreshToken:a.data.refreshToken},token);assert.equal((await call('/me',null,rotated.accessToken)).status,401);assert.equal((await call('/me',null,token)).status,401);assert.equal((await call('/me',null,b.accessToken)).status,200);
});
