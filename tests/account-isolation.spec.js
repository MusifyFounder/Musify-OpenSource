import {test,expect} from '@playwright/test';

test('switching Spotify A to Google B clears state and never retargets queued writes',async({page})=>{
 const a={accessToken:'jwt-A',refreshToken:'refresh-A',profile:{_id:'id-A',email:'a@example.test',name:'Account A',provider:'spotify',subscriptionTier:'pro'}};
 const b={accessToken:'jwt-B',refreshToken:'refresh-B',profile:{_id:'id-B',email:'b@example.test',name:'Account B',provider:'google',subscriptionTier:'free'}};
 await page.addInitScript(a=>{
   if(!sessionStorage.getItem('session'))sessionStorage.setItem('session',JSON.stringify(a));
   localStorage.setItem('musify_user_id-B:musify_app_state',JSON.stringify({playlists:[{id:'private-A',name:'Private A playlist',tracks:[]}],likedSongs:[{id:'private-A-song',name:'Private A song'}]}));
 },a);
 const writes=[];let held;
 await page.route('http://127.0.0.1:8787/**',async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, authorization','Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const auth=request.headers().authorization,session=auth==='Bearer jwt-B'?b:a;
   let body={success:true};
   if(path==='/auth/refresh')body=request.postDataJSON().refreshToken==='refresh-B'?b:a;
   if(path==='/auth/login')body=b;
   if(path==='/me')body=session.profile;
   if(path==='/music/search')body=[];
   if(path==='/spotify/status')body={connected:false};
   if(path==='/library'){
     if(request.method()==='PUT'){
       writes.push({auth,body:request.postDataJSON()});
       await new Promise(resolve=>{held=resolve});
       body={revision:2};
     }else body={revision:1,value:session===a?{playlists:[{id:'private-A',name:'Private A playlist',tracks:[]}],likedSongs:[{id:'private-A-song',name:'Private A song'}]}:{}};
   }
   await route.fulfill({headers,contentType:'application/json',body:JSON.stringify(body)}).catch(()=>{});
 });
 await page.goto('/');await expect(page.locator('.app-sidebar')).toBeVisible();
 await page.evaluate(async()=>{
   const {platformBridge}=await import('/src/platform/platformBridge.js');
   window.addEventListener('musify:account-reset',()=>{
     sessionStorage.setItem('observed-reset',JSON.stringify({profile:platformBridge.accountSession.profile,scope:platformBridge.accountSession.scope}));
   });
   await platformBridge.savePlaylists([{id:'queued-A',name:'Queued A',tracks:[]}]);
   await platformBridge.saveLikedSongs([{id:'queued-like-A',name:'Queued like A'}]);
 });
 await expect.poll(()=>writes.length).toBe(1);
 await Promise.all([
   page.waitForEvent('domcontentloaded'),
   page.evaluate(async()=>{const{platformBridge}=await import('/src/platform/platformBridge.js');void platformBridge.loginWithPassword({email:'b@example.test',password:'test password'})}),
 ]);
 await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('session'))?.profile?._id==='id-B');
 await expect.poll(()=>page.evaluate(async()=>(await import('/src/platform/platformBridge.js')).platformBridge.accountSession.profile?._id)).toBe('id-B');
 const result=await page.evaluate(async()=>({state:await(await import('/src/platform/platformBridge.js')).platformBridge.getAppState(),reset:JSON.parse(sessionStorage.getItem('observed-reset'))}));
 expect(result.reset).toEqual({profile:null,scope:'guest'});
 expect(result.state.playlists).toEqual([]);expect(result.state.likedSongs).toEqual([]);expect(result.state.recentlyPlayed).toEqual([]);
 expect(writes).toHaveLength(1);expect(writes[0].auth).toBe('Bearer jwt-A');
 held?.();
});

test('manual playlist import forwards the actual URL and applies server-owned results',async({page})=>{
 const session={accessToken:'jwt',refreshToken:'refresh',profile:{_id:'id',email:'user@example.test',provider:'email',name:'User',subscriptionTier:'free'}};
 await page.addInitScript(session=>sessionStorage.setItem('session',JSON.stringify(session)),session);
 let posted;
 await page.route('http://127.0.0.1:8787/**',route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let body={success:true};
   if(path==='/auth/refresh')body=session;if(path==='/me')body=session.profile;
   if(path==='/library')body={revision:0,value:{}};
   if(path==='/music/search')body=[];
   if(path==='/spotify/status')body={connected:false};
   if(path==='/spotify/import'){posted=request.postDataJSON();body={success:true,playlists:[{id:'imported',name:'Imported',tracks:[]}],likedSongs:[],library:{revision:1,value:{playlists:[{id:'imported',name:'Imported',tracks:[]}],likedSongs:[],recentlyPlayed:[]}}};}
   return route.fulfill({headers,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('/');
 const state=await page.evaluate(async()=>{const{platformBridge}=await import('/src/platform/platformBridge.js');await platformBridge.syncExternalPlaylists('spotify','https://open.spotify.com/playlist/1234567890123456789012');return platformBridge.getAppState()});
 expect(posted).toEqual({url:'https://open.spotify.com/playlist/1234567890123456789012'});expect(state.playlists[0].id).toBe('imported');
});

test('only a tagged Spotify session expiry refreshes and retries OAuth',async({page})=>{
 const profile={_id:'owner',email:'owner@example.test',name:'Owner',provider:'google',subscriptionTier:'free'};
 await page.addInitScript(profile=>sessionStorage.setItem('session',JSON.stringify({accessToken:'jwt-old',refreshToken:'refresh',profile})),profile);
 let starts=0,refreshes=0;
 await page.route('http://127.0.0.1:8787/**',route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let body={},status=200;
   if(path==='/auth/refresh'){refreshes++;body={accessToken:refreshes>1?'jwt-fresh':'jwt-old',refreshToken:'refresh',profile};}
   if(path==='/me')body=profile;
   if(path==='/library')body={value:{},revision:0};
   if(path==='/music/search')body=[];
   if(path==='/spotify/status')body={connected:false};
   if(path==='/auth/start'){
     starts++;
     if(starts===1){status=401;body={error:'Session expired',code:'SPOTIFY_SESSION_EXPIRED'};}
     else {expect(request.headers().authorization).toBe('Bearer jwt-fresh');body={state:'valid-state',url:'https://accounts.spotify.com/authorize'};}
   }
   return route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('/');
 const result=await page.evaluate(async()=>{const{api}=await import('/src/platform/platformBridge.js');return api('/auth/start',{provider:'spotify',challenge:'challenge',redirect:'http://localhost:5173/'})});
 expect(result.state).toBe('valid-state');expect(starts).toBe(2);expect(refreshes).toBe(2);
});

test('Profile offers keyless import, allows legacy unlink and never offers Spotify OAuth',async({page})=>{
 const profile={_id:'profile-owner',email:'owner@example.test',name:'Owner',provider:'google',subscriptionTier:'pro',currentPlan:'Pro'};
 await page.addInitScript(profile=>sessionStorage.setItem('session',JSON.stringify({accessToken:'jwt',refreshToken:'refresh',profile})),profile);
 let connected=true,unlinked=false;
 await page.route('http://127.0.0.1:8787/**',route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let body={success:true};
   if(path==='/auth/refresh')body={accessToken:'jwt',refreshToken:'refresh',profile};
   if(path==='/me')body=profile;
   if(path==='/library')body={revision:0,value:{}};
   if(path==='/music/search')body=[];
   if(path==='/spotify/status')body={connected,status:connected?'synced':'disconnected',syncedPlaylists:0,profile:{email:'spotify@example.test',name:'Spotify owner'}};
   if(path==='/spotify/disconnect'){connected=false;unlinked=true;body={success:true,connected:false};}
   return route.fulfill({headers,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('/');await expect(page.locator('.app-sidebar')).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('musify:navigate',{detail:{tab:'profile'}})));
  await expect(page.getByRole('button',{name:'Import Spotify Playlist',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Disconnect legacy Spotify link',exact:true}).click();
  await expect(page.getByRole('button',{name:'Connect Spotify',exact:true})).toHaveCount(0);
 expect(unlinked).toBe(true);
  await page.getByRole('button',{name:'Import Spotify Playlist',exact:true}).click();
  await expect(page.getByLabel('Public Spotify URL')).toBeVisible();
});
