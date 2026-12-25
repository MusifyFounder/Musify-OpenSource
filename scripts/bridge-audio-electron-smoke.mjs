import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { mockAPI } from '../tests/support/youtubeFixture.mjs';
const userData = await mkdtemp(join(tmpdir(), 'musify-audio-owner-')), binary = process.argv.includes('--binary');
const videos = {};
for (const height of [1080,1440]) {
 const target=join(userData,`fixture-${height}.mp4`);
 execFileSync(ffmpeg,['-y','-hide_banner','-loglevel','error','-f','lavfi','-i',`color=c=0x1c1c21:s=${height*16/9}x${height}:r=5`,'-t','30','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','-an',target],{windowsHide:true,timeout:20000}); videos[height]=await readFile(target);
}
const bytes = Buffer.alloc(44 + 32000 * 30); bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8,4); bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40);
const app = await electron.launch({ ...(binary && { executablePath: join(process.cwd(),'release/win-unpacked/Musify.exe') }), args: binary ? [`--user-data-dir=${userData}`, '--mute-audio'] : ['.','--mute-audio'], env: { ...process.env, MUSIFY_TEST_USER_DATA: userData } });
try {
 assert.equal((await app.evaluate(({app})=>app.getPath('userData'))).toLowerCase(),userData.toLowerCase());
 const findMain=()=>app.windows().find(p=>p.url().includes(binary?'index.html':':5173')&&!p.url().includes('#notch'));
 await expect.poll(()=>!!findMain(),{timeout:30000}).toBe(true);const page=findMain(), context=page.context(), errors=[],messages=[];page.on('pageerror',e=>errors.push(e.stack));page.on('console',m=>{if(m.type()==='error')messages.push(m.text().slice(0,300))});
 await context.route('https://www.youtube.com/iframe_api',route=>route.fulfill({contentType:'application/javascript',body:mockAPI.replace('queueMicrotask(()=>options.events.onReady({target:this}));','this.mute=undefined;this.setVolume=undefined;setTimeout(()=>{delete this.mute;delete this.setVolume;options.events.onReady({target:this})},450);')+'\nwindow.onYouTubeIframeAPIReady?.();'}));
 await context.route('https://www.youtube.com/embed/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'}));
 await context.route('**/__owner_audio.wav',route=>{const range=route.request().headers().range?.match(/bytes=(\d+)-(\d*)/),start=range?Number(range[1]):0,end=range?.[2]?Math.min(Number(range[2]),bytes.length-1):bytes.length-1;return route.fulfill({status:range?206:200,headers:{'Content-Type':'audio/wav','Accept-Ranges':'bytes',...(range&&{'Content-Range':`bytes ${start}-${end}/${bytes.length}`})},body:bytes.subarray(start,end+1)});});
 await context.route('**/__owner_video_*.mp4',route=>{const body=videos[route.request().url().match(/video_(\d+)\.mp4/)[1]],range=route.request().headers().range?.match(/bytes=(\d+)-(\d*)/),start=range?Number(range[1]):0,end=range?.[2]?Math.min(Number(range[2]),body.length-1):body.length-1;return route.fulfill({status:range?206:200,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes',...(range&&{'Content-Range':`bytes ${start}-${end}/${body.length}`})},body:body.subarray(start,end+1)});});
 await app.evaluate(({ipcMain})=>{
  for(const channel of ['youtube:search','youtube:get-recommendations']){ipcMain.removeHandler(channel);ipcMain.handle(channel,()=>[]);}
  ipcMain.removeHandler('youtube:get-stream');ipcMain.handle('youtube:get-stream',()=>new Promise(()=>{}));
  ipcMain.removeHandler('youtube:video-streams');ipcMain.handle('youtube:video-streams',()=>({success:false,error:'Direct video fixture unavailable'}));
 });
 await page.addInitScript(()=>{window.ownerFilters=[];window.ownerSourceCounts=new WeakMap();const filter=AudioContext.prototype.createBiquadFilter;AudioContext.prototype.createBiquadFilter=function(...args){const node=filter.apply(this,args);window.ownerFilters.push(node);return node};const create=AudioContext.prototype.createMediaElementSource;AudioContext.prototype.createMediaElementSource=function(audio){window.ownerAudio=audio;window.ownerSourceCounts.set(audio,(window.ownerSourceCounts.get(audio)||0)+1);return create.call(this,audio)};const play=HTMLMediaElement.prototype.play;window.ownerPlays=[];HTMLMediaElement.prototype.play=function(){if(this.tagName==='AUDIO')window.ownerPlays.push({volume:this.volume,muted:this.muted,bass:window.ownerFilters.find(node=>node.type==='lowshelf')?.gain.value});return play.call(this)};});
 await page.reload();await page.getByRole('button',{name:'Skip for now, continue as Guest'}).click();
 await page.evaluate(()=>{window.ownerResult=window.__musifyPlayTrack({id:'fHI8X4OXluQ',videoId:'fHI8X4OXluQ',name:'Ownership fixture',source:'youtube',duration_ms:30000});return true;});
 await expect.poll(()=>page.evaluate(()=>window.ownerAudio?.hybrid?.embedded),{timeout:15000}).toBe(true).catch(async error=>{console.log('BRIDGE_DIAGNOSTIC',JSON.stringify({errors,messages,frames:await Promise.all(page.frames().map(async f=>({url:f.url(),text:await f.locator('body').innerText().catch(()=>''),mock:await f.evaluate(()=>({api:typeof window.YT?.Player,players:window.ytInstances?.length})).catch(()=>null)})))}));throw error});
 await page.evaluate(()=>window.ownerResult);const bridge=page.frames().find(frame=>frame.url().includes('#channel='));assert(bridge,'Real loopback bridge must be used');
 const state=()=>bridge.evaluate(()=>{const p=window.ytInstances.at(-1);return{muted:p.muted,volume:p.volume,state:p.state,time:p.time}});
 await expect.poll(state).toMatchObject({muted:false,state:1});assert(await page.evaluate(()=>window.ownerAudio.muted&&HTMLMediaElement.prototype.__lookupGetter__('paused').call(window.ownerAudio)));
 await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('youtube:get-stream');ipcMain.handle('youtube:get-stream',()=>({success:true,streamUrl:'http://127.0.0.1:5173/__owner_audio.wav'}));});
 await page.evaluate(()=>window.__musifyToggle8D());
 await expect.poll(()=>page.evaluate(()=>!window.ownerAudio.hybrid.embedded&&!window.ownerAudio.paused&&!window.ownerAudio.muted),{timeout:12000}).toBe(true);
 await expect.poll(state).toMatchObject({muted:true,volume:0,state:2});
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('musify:navigate',{detail:{tab:'nowPlaying'}})));
 await page.getByRole('button',{name:'Video',exact:true}).click();await expect(page.locator('.youtube-player-visible')).toBeVisible();
 await expect.poll(state).toMatchObject({muted:true,volume:0,state:1});
 await app.evaluate(({ipcMain})=>{globalThis.ownerQualityRequests=[];ipcMain.removeHandler('youtube:video-streams');ipcMain.handle('youtube:video-streams',(_e,id,quality)=>{globalThis.ownerQualityRequests.push(quality);return{success:true,videoId:id,qualities:{[`${quality}p`]:[{quality:`${quality}p`,height:Number(quality),mimeType:'video/mp4; codecs="avc1.640028"',streamUrl:`http://127.0.0.1:5173/__owner_video_${quality}.mp4`}]}}});});
 for(const quality of ['1080','1440']){
  const time=await page.evaluate(()=>window.ownerAudio.currentTime);
  await page.getByLabel('Video quality',{exact:true}).selectOption(quality+'p');
  await expect.poll(()=>page.locator('.video-stage video').evaluate(video=>video.videoHeight),{timeout:10000}).toBe(Number(quality));
  await expect(page.locator('.video-stage video')).toHaveJSProperty('muted',true);await expect(page.locator('.video-stage video')).toHaveJSProperty('volume',0);
  await expect.poll(()=>page.evaluate(()=>window.ownerAudio.currentTime)).toBeGreaterThan(time);
 }
 assert.deepEqual(await app.evaluate(()=>globalThis.ownerQualityRequests),['1080','1440']);
 await page.getByRole('button',{name:'Fullscreen video',exact:true}).click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===document.documentElement)).toBe(true);await page.getByRole('button',{name:'Exit fullscreen',exact:true}).click();
 const before=await page.evaluate(()=>window.ownerAudio.currentTime);await page.getByRole('button',{name:'Song',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.ownerAudio.currentTime)).toBeGreaterThan(before);
 assert.deepEqual(errors,[]);assert((await page.evaluate(()=>window.ownerPlays)).every(p=>p.volume===.8&&!p.muted));
 const iframeLoads=await bridge.evaluate(()=>window.ytInstances.at(-1).loads);
 await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('youtube:get-stream');ipcMain.handle('youtube:get-stream',()=>new Promise(resolve=>setTimeout(()=>resolve({success:true,streamUrl:'http://127.0.0.1:5173/__owner_audio.wav'}),1000)));});
 await page.evaluate(()=>{window.__musifyApplyPreset({name:'Startup bass fixture',bass:6,preamp:1,reverbWet:0,playbackRate:1,filterType:'allpass'});window.nextFilteredTrack=window.__musifyPlayTrack({id:'dQw4w9WgXcQ',videoId:'dQw4w9WgXcQ',name:'Filtered from first frame',source:'youtube',duration_ms:30000});return true;});
 await page.evaluate(()=>window.nextFilteredTrack);
 assert.equal(await bridge.evaluate(()=>window.ytInstances.at(-1).loads),iframeLoads,'Active filters must never start the next track through unfiltered YouTube audio');
 assert.equal(await page.evaluate(()=>window.ownerSourceCounts.get(window.ownerAudio)),1,'One media source per persistent audio element');
 assert.equal(await page.evaluate(()=>window.ownerPlays.at(-1).bass),6,'Preset must already be applied when native play starts');
 assert.equal(await page.evaluate(()=>window.ownerPlays.at(-1).volume),.8);
 assert.equal(await page.evaluate(()=>window.ownerAudio.hybrid.embedded),false);
 console.log(JSON.stringify({realLoopbackProtocol:true,confirmedMuteHandoff:true,permanentlyMutedVideoFollower:true,genuineVideoHeights:[1080,1440],qualityIPCPreserved:true,fullscreen:true,songVideoKeptMasterClock:true,volumeBeforePlay:.8,filtersAppliedBeforeFirstFrame:true,filteredTrackSkippedIframe:true,singlePersistentMediaSource:true,rendererErrors:0}));
} finally { await app.close(); }
