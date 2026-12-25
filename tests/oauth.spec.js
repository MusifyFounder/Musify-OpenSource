import { test, expect } from '@playwright/test';

for (const callbackError of [true, false]) {
  test(`Google ${callbackError ? 'authorization' : 'token exchange'} error appears in login`, async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem('oauth', JSON.stringify({ state: 'test-state', verifier: 'test-verifier', expires: Date.now() + 600000 })));
    await page.route('**/auth/complete', route => route.fulfill({ status: 400, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ provider: 'google', stage: 'token_exchange', provider_status: 401, error: 'invalid_client', error_description: 'The OAuth client was not found.' }) }));
    const query = callbackError ? 'error=access_denied&error_description=Requested+scope+denied' : 'code=test-code';
    await page.goto(`/?state=test-state&${query}`);
    await expect(page.getByText(callbackError ? 'access_denied: Requested scope denied' : 'invalid_client: The OAuth client was not found.', { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    expect(await page.evaluate(() => sessionStorage.getItem('oauth'))).toBeNull();
  });
}
