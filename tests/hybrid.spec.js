import {test,expect} from '@playwright/test';

import { mockAPI } from './support/youtubeFixture.mjs';

test('one iframe survives video toggles, scrubbing, pause and direct DSP handoff',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(mockAPI);await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {createHybridPlayer}=await import('/src/services/hybridPlayer.mjs');
  const audio=new Audio();document.body.append(audio);const controller=createHybridPlayer(audio);window.hybridAudio=audio;
  await controller.warm();await controller.useEmbedded('fHI8X4OXluQ',3);
  const frame=controller.host.querySelector('iframe'), player=window.ytInstances.at(-1);
  const stage=document.createElement('div');stage.style.cssText='position:fixed;left:20px;top:20px;width:480px;height:270px';document.body.append(stage);
  const detach=controller.attachStage(stage);audio.currentTime=31;audio.volume=.35;audio.pause();const paused=audio.paused;
  await audio.play();detach();const detachAgain=controller.attachStage(stage);detachAgain();
  const result={same:frame===controller.host.querySelector('iframe'),loads:player.loads,time:audio.currentTime,volume:player.volume,paused,playing:!audio.paused};
  controller.useDirect();result.direct=!controller.embedded;controller.destroy();result.removed=!frame.isConnected;return result;
 });
 expect(result).toEqual({same:true,loads:1,time:31,volume:35,paused:true,playing:true,direct:true,removed:true});expect(errors).toEqual([]);
});

test('superseded iframe loads cannot replace a newer track and muted video keeps direct audio',async({page})=>{
 await page.addInitScript(mockAPI);await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {createHybridPlayer}=await import('/src/services/hybridPlayer.mjs');const audio=new Audio(),c=createHybridPlayer(audio);
  const old=c.useEmbedded('aaaaaaaaaaa').catch(e=>e.name);c.useDirect();const next=c.useEmbedded('bbbbbbbbbbb');await next;
  const oldResult=await old;const player=window.ytInstances.at(-1);c.useDirect();await c.useVideoOnly('ccccccccccc');
  const result={oldResult,id:player.videoId,embedded:c.embedded,videoOnly:c.videoOnly,muted:player.muted};c.destroy();return result;
 });
 expect(result).toEqual({oldResult:'AbortError',id:'ccccccccccc',embedded:false,videoOnly:true,muted:true});
});


test('a cached direct URL that stalls cannot hold playback indefinitely',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const{createHybridPlayer}=await import('/src/services/hybridPlayer.mjs');const audio=new Audio(),controller=createHybridPlayer(audio);const start=performance.now();
  let message;try{await controller.playDirect(40)}catch(error){message=error.message}
  controller.destroy();return{message,elapsed:performance.now()-start};
 });
 expect(result.message).toContain('Direct audio did not start in time');expect(result.elapsed).toBeLessThan(1500);
});

test('audio ownership waits for iframe mute and sets the target volume before native play', async ({page}) => {
 await page.addInitScript(mockAPI); await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {createHybridPlayer}=await import('/src/services/hybridPlayer.mjs');
  const audio=new Audio(); audio.volume=.37; const plays=[];
  audio.play=()=>{plays.push({volume:audio.volume,muted:audio.muted,iframeMuted:window.ytInstances.at(-1).muted});return Promise.resolve()};
  const c=createHybridPlayer(audio); await c.useEmbedded('aaaaaaaaaaa'); const p=window.ytInstances.at(-1);
  const original=p.mute.bind(p);p.mute=()=>setTimeout(original,60);
  const began=performance.now();c.useDirect();await c.playDirect();
  const data={plays,delay:performance.now()-began};
  await c.useVideoOnly('aaaaaaaaaaa');data.followerMuted=p.muted;data.followerVolume=p.volume;
  c.destroy();return data;
 });
 expect(result.plays).toEqual([{volume:.37,muted:false,iframeMuted:true}]);expect(result.delay).toBeGreaterThanOrEqual(45);expect(result.followerMuted).toBe(true);expect(result.followerVolume).toBe(0);
});

test('cold iframe warming never blocks native playback on an unready audio-owner command', async ({page}) => {
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {createHybridPlayer}=await import('/src/services/hybridPlayer.mjs');let finish, commands=0;
  const audio=new Audio(),c=createHybridPlayer(audio,{loadAPI:async()=>({Player:class{
   constructor(_mount,options){finish=()=>options.events.onReady({target:this});}
   mute(){}setVolume(){}pauseVideo(){}destroy(){}setAudioEnabled(){commands++;throw Error('Unready iframe must receive no ownership commands');}
  }})});
  const warming=c.warm();await new Promise(resolve=>setTimeout(resolve,0));
  const began=performance.now();await c.useDirect();const elapsed=performance.now()-began;
  finish();await warming;c.destroy();return{commands,elapsed};
 });
 expect(result.commands).toBe(0);expect(result.elapsed).toBeLessThan(500);
});
