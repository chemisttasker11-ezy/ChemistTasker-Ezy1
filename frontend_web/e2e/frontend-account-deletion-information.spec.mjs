import { expect, test } from '@playwright/test';
import { json } from './support/apiFixture.mjs';

const baseline = process.env.CT_ACCOUNT_INFO_BASELINE === '1';

test.use({ viewport: { width: 320, height: 900 }, reducedMotion: 'reduce' });

test('signed-out account deletion information is accessible without making an account request', async ({ page, baseURL }, info) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('This information-only fixture requires loopback.');
  const unexpected = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => new URL(request.request().url()).origin === origin.origin
    ? request.fallback() : request.abort('blockedbyclient'));
  await page.route('**/api/**', request => {
    const { pathname } = new URL(request.request().url());
    if (!/\/users\/(?:me|csrf|token\/refresh)\/$/.test(pathname)) unexpected.push([request.request().method(), pathname]);
    return json(request, {}, 401);
  });

  await page.goto('/account-deletion');
  const heading = page.getByRole('heading', { name: 'Pause or delete your account', exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const information = heading.locator('..');
  const level = baseline ? 5 : 2;
  await expect(information.getByRole('heading', { name: 'Pause first, or request deletion', exact: true, level })).toBeVisible();
  await expect(information.getByRole('heading', { name: 'The 30-day waiting period', exact: true, level })).toBeVisible();
  await expect(information.getByRole('heading', { name: 'Records that remain', exact: true, level })).toBeVisible();
  await expect(information.getByRole('heading', { name: 'If you cannot access your account', exact: true, level })).toBeVisible();
  if (process.env.CT_ACCOUNT_INFO_CAPTURE === '1') {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('account-information.png'), fullPage: true, animations: 'disabled' });
  }
  const support = information.getByRole('link', { name: 'info@chemisttasker.com', exact: true });
  await expect(support).toHaveAttribute('href', 'mailto:info@chemisttasker.com?subject=Account%20Deletion');
  await support.focus();
  await expect(support).toBeFocused();
  await expect(information.getByRole('button')).toHaveCount(0);
  await expect(information.getByText('Your deletion request is saved.', { exact: false })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if (process.env.CT_AXE_PATH) {
    await page.addScriptTag({ path: process.env.CT_AXE_PATH });
    const violations = await information.evaluate(node => window.axe.run(node)
      .then(result => result.violations.map(issue => issue.id)));
    expect(violations).toEqual(baseline ? ['heading-order'] : []);
  }
  expect(unexpected).toEqual([]);
});
