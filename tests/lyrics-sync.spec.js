import { test, expect } from '@playwright/test';
import { mockAPI } from './support/youtubeFixture.mjs';
const responseHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization' };
async function prepare(page, resolver) {
  await page.addInitScript(mockAPI);
  const data = Buffer.alloc(44 + 16000 * 2 * 20);data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(data.length-44,40);
  await page.addInitScript(() => {
    localStorage.setItem('musify_user_guest:musify_show_lyrics_translation','false');
    localStorage.setItem('musify_user_guest:musify_app_state',JSON.stringify({lastPlaybackState:{volume:.37}}));
    const play=HTMLMediaElement.prototype.play;window.volumesAtPlay=[];
    HTMLMediaElement.prototype.play=function(){if(this.tagName==='AUDIO'){window.volumesAtPlay.push(this.volume);window.lyricAudio=this;}return play.call(this)};
  });
  await page.route('**/lyrics-fixture.wav',route=>{
    const range=route.request().headers().range?.match(/bytes=(\d+)-(\d*)/),start=range?Number(range[1]):0,end=range?.[2]?Math.min(Number(range[2]),data.length-1):data.length-1;
    return route.fulfill({status:range?206:200,headers:{'Content-Type':'audio/wav','Accept-Ranges':'bytes',...(range&&{'Content-Range':`bytes ${start}-${end}/${data.length}`})},body:data.subarray(start,end+1)});
  });
  await page.route('http://127.0.0.1:8787/**',route=>route.fulfill({headers:responseHeaders,contentType:'application/json',body:JSON.stringify(new URL(route.request().url()).pathname==='/lyrics'?resolver(new URL(route.request().url()).searchParams):[])}));
  await page.goto('/');await page.getByRole('button',{name:'Skip for now, continue as Guest'}).click();
  await page.evaluate(async()=>{await window.__musifyPlayTrack({id:'lyric-fixture',name:'Singer - Song (Official Video)',artist:'Label - Topic',source:'offline',duration_ms:20000,audio_stream:'/lyrics-fixture.wav'});window.dispatchEvent(new CustomEvent('musify:navigate',{detail:{tab:'nowPlaying'}}));});
  await page.getByRole('button',{name:'Show Lyrics',exact:true}).click();
}
test('backend synced lyrics highlight the master clock and click-to-seek; startup volume is steady',async({page})=>{
  const external=[];page.on('request',r=>{if(/lrclib|lyrics\.ovh/.test(r.url()))external.push(r.url())});
  await prepare(page,()=>({syncedLyrics:'[00:00.00]First line\n[00:01.50]Second line\n[00:08.00]Third line'}));
  const lyrics=page.getByRole('region',{name:'Synced lyrics',exact:true});await expect(lyrics).toBeVisible();
  await lyrics.getByRole('button',{name:'First line',exact:true}).click();
  await expect(lyrics.getByRole('button',{name:'First line',exact:true})).toHaveAttribute('aria-current','true');
  await expect(lyrics.getByRole('button',{name:'Second line',exact:true})).toHaveAttribute('aria-current','true');
  await lyrics.getByRole('button',{name:'Third line',exact:true}).click();
  await expect(lyrics.getByRole('button',{name:'Third line',exact:true})).toHaveAttribute('aria-current','true').catch(async error=>{console.log('LYRICS_CLOCK',await page.evaluate(()=>({time:window.lyricAudio.currentTime,duration:window.lyricAudio.duration,paused:window.lyricAudio.paused,seekable:window.lyricAudio.seekable.length,progress:document.querySelector('[aria-label="Seek track"]')?.value})));throw error});
  expect(await page.evaluate(()=>window.volumesAtPlay.every(v=>v===.37))).toBe(true);
  await page.waitForTimeout(1200);await expect(page.getByLabel('Volume',{exact:true}).last()).toHaveValue('0.37');expect(external).toEqual([]);
});
test('plain lyrics retain line breaks and no-lyrics/instrumental states allow a manual title',async({page})=>{
  let plain=true;
  await prepare(page,params=>plain?{plainLyrics:'Plain first\n\nPlain second'}:params.get('title')==='Exact Song'?{syncedLyrics:'[00:00]Manual match'}:{instrumental:true});
  await expect(page.getByRole('region',{name:'Unsynced lyrics'})).toContainText('Plain second');
  plain=false;await page.getByRole('button',{name:'Hide Lyrics',exact:true}).click();await page.getByRole('button',{name:'Show Lyrics',exact:true}).click();
  await expect(page.getByText('Instrumental track',{exact:true})).toBeVisible();await page.getByLabel('Search Lyrics Manually').fill('Exact Song');
  await page.getByRole('button',{name:'Search',exact:true}).click();await expect(page.getByRole('button',{name:'Manual match',exact:true})).toBeVisible();
});
