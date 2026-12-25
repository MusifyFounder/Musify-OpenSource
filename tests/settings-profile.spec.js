import { test, expect } from '@playwright/test';

test('Settings categories work in desktop and mobile layouts without runtime errors', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('musify_user_guest:remixer-preferences',JSON.stringify({presetName:'Nightcore',isEnabled:true,playbackRate:1.25,preservesPitch:false})));
  await page.route('http://127.0.0.1:8787/**', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '{}' }));
  await page.goto('/'); await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await expect(page.getByRole('navigation', { name: 'Settings categories' })).toBeVisible();
  await page.getByRole('button', { name: 'Video & Lyrics' }).click();
  await expect(page.getByLabel('Default video quality')).toBeVisible();
  await page.getByRole('button', { name: 'Audio & Playback' }).click();
  await expect(page.getByRole('button', { name: 'Clear Audio Cache' })).toBeVisible();
  await page.getByRole('button', { name: 'About & Diagnostics' }).click();
  await page.getByRole('button', { name: 'Reset Settings to Default' }).click();
  await expect(page.getByRole('dialog', { name: 'Reset settings?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Reset Settings to Default' }).click();
  await page.getByRole('dialog', {name:'Reset settings?'}).getByRole('button',{name:'Reset',exact:true}).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('musify_user_guest:remixer-preferences')).presetName)).toBe('Flat / Studio');
  await page.getByRole('button', { name: 'Account & Security' }).click();
  await expect(page.getByText('Local session')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Settings categories' })).toBeVisible();
  expect(errors).toEqual([]);
});
