import { test, expect } from '@playwright/test';
for (const [width, height] of [[375, 812], [844, 390], [800, 1000], [1440, 900]]) {
  test(`responsive navigation and account controls at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.setViewportSize({ width, height });
    // Layout checks use a fixed guest feed and do not depend on Atlas/provider availability.
    await page.route('**/auth/providers', route => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET' }, contentType: 'application/json', body: JSON.stringify({ spotify: { available: false } }) }));
    await page.route('**/music/search**', route => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET' }, body: route.request().method() === 'OPTIONS' ? undefined : '[]' }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Skip for now, continue as Guest' }).click();
    await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
    if (width < 768) {
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
      await expect(page.locator('.app-sidebar')).toBeHidden();
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Settings' }).click();
    } else {
      await expect(page.locator('.app-sidebar')).toBeVisible();
      await page.locator('.app-sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Account & Security', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Accounts & sync' })).toBeVisible();
    await page.getByRole('button', { name: 'Audio & Playback', exact: true }).click();
    await page.getByLabel('Sleep timer', { exact: true }).selectOption('15');
    await expect(page.getByText('15 min remaining')).toBeVisible();
    await expect(page.getByLabel('Equalizer preset')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({ path: `test-results/settings-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
