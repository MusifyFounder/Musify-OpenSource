import {_electron as electron,expect}from'@playwright/test';import{mkdtemp}from'node:fs/promises';import{tmpdir}from'node:os';import{join}from'node:path';
const binary=process.argv.includes('--binary'),asar=binary||process.argv.includes('--asar'),production=asar||process.argv.includes('--production');
const userData=await mkdtemp(join(tmpdir(),'musify-live-embed-'));
const app=await electron.launch({...(binary&&{executablePath:join(process.cwd(),'release/win-unpacked/Musify.exe')}),args:binary?[`--user-data-dir=${userData}`]:[asar?'release/win-unpacked/resources/app.asar':'.'],env:{...process.env,...(production&&{NODE_ENV:'production'}),MUSIFY_TEST_USER_DATA:userData}});
try{
 expect((await app.evaluate(({app})=>app.getPath('userData'))).toLowerCase()).toBe(userData.toLowerCase());
 await expect.poll(()=>app.windows().some(p=>p.url().includes(production?'index.html':':5173')&&!p.url().includes('#notch')),{timeout:30000}).toBe(true);
 if(production)await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('youtube:get-stream');ipcMain.handle('youtube:get-stream',()=>new Promise((resolve,reject)=>setTimeout(()=>reject(Error('Direct stream intentionally disabled for embed test')),15000)));ipcMain.removeHandler('youtube:search');ipcMain.handle('youtube:search',()=>[]);ipcMain.removeHandler('youtube:get-recommendations');ipcMain.handle('youtube:get-recommendations',()=>[]);ipcMain.removeHandler('youtube:video-streams');ipcMain.handle('youtube:video-streams',()=>new Promise(()=>{}))});
 const page=app.windows().find(p=>p.url().includes(production?'index.html':':5173')&&!p.url().includes('#notch'));
 await page.route('**/music/search**',r=>r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'[]'}));
 page.on('response',async response=>{if(response.url().includes('/youtubei/v1/player')){try{const data=await response.json();console.log('PLAYABILITY',JSON.stringify({status:data.playabilityStatus?.status,reason:data.playabilityStatus?.reason}))}catch{}}});
 page.on('console',message=>{if(['error','warning'].includes(message.type()))console.log('BROWSER',message.text().replace(/https?:\/\/[^\s]+/g,'[url]').slice(0,500))});
 page.on('requestfailed',request=>{if(request.url().includes('youtube.com'))console.log('YT_REQUEST_FAILED',new URL(request.url()).pathname,request.failure()?.errorText)});
 const guest=page.getByRole('button',{name:'Skip for now, continue as Guest'});if(await guest.isVisible())await guest.click();
 await page.waitForFunction(()=>typeof window.__musifyPlayTrack==='function');
 if(await guest.isVisible())await guest.click();
 await page.evaluate(async production=>{
  const platformBridge=production?{}:(await import('/src/platform/platformBridge.js')).platformBridge;platformBridge.getYouTubeStream=()=>new Promise((resolve,reject)=>setTimeout(()=>reject(Error('Direct stream intentionally disabled for embed test')),15000));platformBridge.getVideoStreams=()=>new Promise(()=>{});
  const button=document.createElement('button');button.textContent='Live YouTube check';button.style.cssText='position:fixed;top:90px;left:150px;z-index:99999;background:#141417;color:white;padding:20px';
  button.onclick=()=>{const start=performance.now();window.__musifyPlayTrack({id:'M7lc1UVf-VE',videoId:'M7lc1UVf-VE',name:'YouTube API demonstration',source:'youtube',duration_ms:120000}).then(result=>window.embedResult={ok:!!result,elapsed:Math.round(performance.now()-start)})};document.body.append(button);
 },production);
 await page.getByRole('button',{name:'Live YouTube check',exact:true}).click();
 await new Promise(resolve=>setTimeout(resolve,4000));console.log('PLAYER_DIAGNOSTIC',await page.evaluate(()=>({api:typeof window.YT?.Player,frames:[...document.querySelectorAll('.youtube-player-host iframe')].map(f=>{const u=new URL(f.src);return{host:u.host,path:u.pathname,origin:u.searchParams.get('origin')}})})));
 await page.waitForFunction(()=>window.embedResult,{},{timeout:30000});const result=await page.evaluate(()=>window.embedResult);
 console.log('LIVE_EMBED',JSON.stringify(result));
 if(!result.ok){process.exitCode=1;console.log('PLAYBACK_MESSAGE',await page.locator('.sync-message').textContent().catch(()=>''));for(const frame of page.frames().filter(f=>f.url().includes('/embed/')))console.log('FRAME_STATUS',await frame.evaluate(()=>{const p=window.ytInitialPlayerResponse||window.ytplayer?.config?.args?.raw_player_response;return{status:p?.playabilityStatus?.status,reason:p?.playabilityStatus?.reason,text:document.body.innerText.slice(0,300)}}).catch(()=>({})));}
 if(result.ok){await page.evaluate(()=>window.dispatchEvent(new CustomEvent('musify:navigate',{detail:{tab:'nowPlaying'}})));await page.getByRole('button',{name:'Video',exact:true}).click();await expect(page.locator('.youtube-player-visible')).toBeVisible();console.log('LIVE_VIDEO_REVEALED');await page.evaluate(()=>{delete window.embedResult});await page.getByRole('button',{name:'Live YouTube check',exact:true}).click();await page.waitForFunction(()=>window.embedResult,{},{timeout:30000});console.log('WARM_EMBED',JSON.stringify(await page.evaluate(()=>window.embedResult)));await expect(page.locator('.youtube-player-visible')).toBeVisible();await page.screenshot({path:'build/live-embed.png'});}
}catch(error){console.error(error.message);process.exitCode=1}finally{await app.close()}
