import { test, expect } from '@playwright/test';
import { mockAPI } from './support/youtubeFixture.mjs';
const profile = { _id:'design-test-owner', email:'admin@example.test', provider:'google', name:'Design review', isSuperAdmin:true, subscriptionTier:'musify', currentPlan:'Musify', createdAt:'2026-01-01T00:00:00Z' };
const session = {accessToken:'fixture-token',refreshToken:'fixture-refresh',profile};
test('all existing views render at laptop, desktop and phone sizes without page overflow', async ({ page }) => {
  test.setTimeout(120000);
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(mockAPI);
  await page.addInitScript(value=>sessionStorage.setItem('session',JSON.stringify(value)),session);
  await page.route('http://127.0.0.1:8787/**',route=>{
    const path=new URL(route.request().url()).pathname;
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type,authorization','Access-Control-Allow-Methods':'GET,POST,PATCH,PUT,OPTIONS'};
    let body={};
    if(path==='/auth/refresh')body=session;
    if(path==='/me')body=profile;
    if(path==='/library')body={value:{playlists:[],likedSongs:[],recentlyPlayed:[]},revision:0};
    if(path==='/admin/users')body={users:[profile],total:1};
    if(path==='/music/search')body={tracks:[]};
    return route.fulfill({status:route.request().method()==='OPTIONS'?204:200,headers,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto('/');
  for(const [width,height] of [[1280,720],[1366,768],[1920,1080],[2560,1440],[390,844]]){
    await page.setViewportSize({width,height});
    for(const tab of ['home','search','library','nowPlaying','remixer','voiceAgent','settings','profile','admin','social','premium']){
      if(await page.getByRole('button',{name:'Close Now Playing',exact:true}).isVisible()) await page.getByRole('button',{name:'Close Now Playing',exact:true}).click();
      await page.evaluate(tab=>window.dispatchEvent(new CustomEvent('musify:navigate',{detail:{tab}})),tab);
      if(width<768 && tab==='nowPlaying'){ await expect(page.locator('.now-playing-sheet')).toBeVisible(); continue; }
      await expect(page.locator(`[data-view="${tab}"]`)).toBeVisible();
      await expect(page.getByText('This view could not open',{exact:true})).toHaveCount(0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
      const overflow = await page.locator(`[data-view="${tab}"]`).evaluate(el=>el.firstElementChild.scrollWidth-el.firstElementChild.clientWidth);
      expect(overflow,`${tab} at ${width}`).toBeLessThanOrEqual(1);
      if(tab==='profile'){
        const tools=page.getByRole('region',{name:'Administrator plan tools'});
        expect(await tools.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
        expect(await tools.evaluate(el=>el.clientHeight)).toBeGreaterThan(100);
        await expect(page.getByText(/â€¢/)).toHaveCount(0);
      }
      if(width===1280 || tab==='home' || width===390 && ['remixer','settings','profile'].includes(tab)) await page.screenshot({path:`test-results/redesign-${tab}-${width}.png`});
      // Phone Now Playing uses its full-screen sheet instead of changing the tab.
    }
  }
  expect(errors).toEqual([]);
});

test('playlist creation retains description and HTTPS artwork in the authenticated library write', async ({ page }) => {
  let saved;
  await page.addInitScript(mockAPI);
  await page.addInitScript(value => sessionStorage.setItem('session', JSON.stringify(value)), session);
  await page.route('http://127.0.0.1:8787/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const headers = { 'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'content-type,authorization', 'Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS' };
    let body = {};
    if(path === '/auth/refresh') body = session;
    if(path === '/me') body = profile;
    if(path === '/library') {
      if(request.method() === 'PUT') { expect(request.headers().authorization).toBe('Bearer fixture-token'); saved = request.postDataJSON(); body = { revision:1 }; }
      else body = { value:{playlists:[],likedSongs:[],recentlyPlayed:[]}, revision:0 };
    }
    return route.fulfill({status:request.method()==='OPTIONS'?204:200,headers,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto('/');
  await page.locator('.app-sidebar').getByRole('button',{name:'Library',exact:true}).click();
  await page.getByRole('button',{name:'Create Playlist',exact:true}).click();
  await page.getByPlaceholder('Playlist name',{exact:true}).fill('Evening recordings');
  await page.getByPlaceholder('Description (optional)',{exact:true}).fill('A personal collection');
  await page.getByPlaceholder('Cover Image URL (optional)',{exact:true}).fill('https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg');
  await page.getByRole('button',{name:'Save Playlist',exact:true}).click();
  await expect.poll(() => saved?.value?.playlists?.[0]?.name).toBe('Evening recordings');
  expect(saved.value.playlists[0]).toMatchObject({description:'A personal collection',cover:'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg'});
});
