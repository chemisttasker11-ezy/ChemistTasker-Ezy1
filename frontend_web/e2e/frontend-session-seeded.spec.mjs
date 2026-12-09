import { test, expect } from '@playwright/test';

test('owner signs out from the dashboard profile menu in both open tabs', async ({ page, context }) => {
  test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable seeded backend and live Next/Vite servers.');
  test.setTimeout(120_000);

  const publicOrigin = process.env.CT_SEEDED_NEXT_ORIGIN;
  const dashboardOrigin = process.env.CT_SEEDED_VITE_ORIGIN;
  const destination = '/dashboard/alerts/settings';
  const login = url => [publicOrigin, dashboardOrigin].includes(url.origin) && url.pathname === '/login';
  const protectedHeading = tab => tab.getByRole('heading', { name: 'Alert settings', exact: true });
  const atDestination = url => url.origin === dashboardOrigin && url.pathname === destination;
  const hasRefreshCookie = async () => (await context.cookies()).some(cookie => cookie.name === 'ct_refresh');

  await page.goto(dashboardOrigin + destination);
  await page.waitForURL(login);
  expect(new URL(page.url()).searchParams.get('next')).toBe(destination);
  await expect(protectedHeading(page)).toHaveCount(0);

  if (new URL(page.url()).origin !== publicOrigin) {
    await page.goto(publicOrigin + '/login?next=' + encodeURIComponent(destination));
  }
  await page.getByLabel('Email', { exact: true }).fill(process.env.CT_SEEDED_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
  const signedIn = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === publicOrigin && url.pathname === '/api/platform/users/login/'
      && response.request().method() === 'POST';
  });
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await page.waitForURL(atDestination);
  await expect(protectedHeading(page)).toBeVisible();
  expect((await context.cookies()).find(cookie => cookie.name === 'ct_refresh')?.httpOnly).toBe(true);

  const second = await context.newPage();
  await second.goto(dashboardOrigin + destination);
  await expect(protectedHeading(second)).toBeVisible();

  await page.getByRole('button', { name: 'profile menu', exact: true }).click();
  const loggedOut = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === dashboardOrigin && url.pathname === '/api/v1/users/logout/'
      && response.request().method() === 'POST';
  }, { timeout: 12_000 });
  await page.getByRole('menuitem', { name: 'Logout', exact: true }).click();
  expect((await loggedOut).status()).toBe(200);
  await expect.poll(hasRefreshCookie).toBe(false);
  await page.waitForURL(login);
  await second.waitForURL(login);
  await expect(protectedHeading(page)).toHaveCount(0);
  await expect(protectedHeading(second)).toHaveCount(0);
  const next = new URL(second.url()).searchParams.get('next');
  expect(next).not.toBeNull();
  expect(new URL(next, dashboardOrigin).pathname).toBe(destination);

  await second.goto(dashboardOrigin + destination);
  await second.waitForURL(login);
  await expect(protectedHeading(second)).toHaveCount(0);
});
