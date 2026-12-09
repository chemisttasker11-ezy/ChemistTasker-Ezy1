import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const missingPath = '/dashboard/phase4-missing-route?pharmacy_id=777&next=/dashboard/admin/777/overview';
const heading = 'This page isn’t here.';
const dashboardLabel = 'Back to my dashboard';

async function prepare(page, user, extra) {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.fallback() : route.abort());
  await installApiFixture(page, user, async (route, request) => {
    const handled = await extra?.(route, request);
    if (handled !== undefined) return handled;
    if (!user && /\/users\/(me|token\/refresh)\/$/.test(request.path)) {
      return json(route, { detail: 'Authentication required' }, 401);
    }
  });
}

test('signed-out missing route has a branded heading and usable public recovery at compact large text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await prepare(page, null);
  await page.goto(missingPath);
  const state = page.getByRole('main', { name: heading });
  await expect(state.getByRole('heading', { name: heading, level: 1 })).toBeFocused();
  await expect(page).toHaveTitle('Page not found | ChemistTasker');
  await expect(state.getByRole('link', { name: dashboardLabel })).toHaveCount(0);
  await expect(state.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  const home = state.getByRole('link', { name: 'Back to home' });
  const shifts = state.getByRole('link', { name: 'Find shifts' });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const contained = await state.evaluate(main => {
    const container = main.getBoundingClientRect();
    return [...main.querySelectorAll('h1,p,.MuiChip-label,a')].every(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].every(rect => rect.left >= container.left - 1 && rect.right <= container.right + 1);
    });
  });
  expect(contained).toBe(true);
  await expect(shifts).toHaveAttribute('href', '/shifts/public-board');
  expect((await home.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab');
  await expect(home).toBeFocused();
  await expect(home).toHaveCSS('outline-style', 'solid');
  await expect(home).toHaveCSS('outline-width', '2px');
  await page.keyboard.press('Tab');
  await expect(shifts).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/shifts\/public-board$/);
  await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
});

for (const [name, user, destination] of [
  ['owner', roleUsers.owner, '/dashboard/owner/overview'],
  ['organisation administrator', roleUsers.organization, '/dashboard/organization/overview'],
  ['pharmacist', roleUsers.pharmacist, '/dashboard/pharmacist/overview'],
  ['other staff', roleUsers.otherstaff, '/dashboard/otherstaff/overview'],
  ['Explorer', roleUsers.explorer, '/dashboard/explorer/overview'],
]) {
  test(`missing route returns the signed-in ${name} to their own workspace`, async ({ page }) => {
    await prepare(page, user);
    await page.goto(missingPath);
    const action = page.getByRole('main', { name: heading }).getByRole('link', { name: dashboardLabel });
    await expect(action).toHaveAttribute('href', destination);
    await action.click();
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
  });
}

test('missing route uses current delegated assignment, not a stale pharmacy in the URL', async ({ page }) => {
  await prepare(page, roleUsers.admin);
  // Let the actual delegated dashboard prove the identity and select its scope.
  await page.goto('/dashboard/admin/101/overview');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ct-active-persona:2'))).toBe('ADMIN:201');
  await page.goto(missingPath);
  const action = page.getByRole('link', { name: dashboardLabel });
  await expect(action).toHaveAttribute('href', '/dashboard/admin/101/overview');
  await action.click();
  await expect(page).toHaveURL(/\/dashboard\/admin\/101\/overview/);
  await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
});

test('first-load account check does not guess a private return while still pending', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await prepare(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith('/users/me/')) {
      await held;
      return json(route, roleUsers.owner);
    }
  });
  try {
    await page.goto(missingPath, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Checking your session…').first()).toBeVisible();
    await expect(page.getByRole('link', { name: dashboardLabel })).toHaveCount(0);
    release();
    await expect(page.getByRole('link', { name: dashboardLabel })).toHaveAttribute('href', '/dashboard/owner/overview');
  } finally { release(); }
});

test('verified destination is not offered before required mobile verification', async ({ page }) => {
  await prepare(page, { ...roleUsers.explorer, is_mobile_verified: false });
  await page.goto(missingPath);
  await expect(page.getByRole('link', { name: dashboardLabel })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Verify my mobile number' })).toHaveAttribute('href', '/mobile-verify');
});

test('manager without an active assignment can open the existing invitations page', async ({ page }) => {
  await prepare(page, { ...roleUsers.admin, role: 'PHARMACY_MANAGER', admin_assignments: [] });
  await page.goto(missingPath);
  await expect(page.getByRole('link', { name: 'View my invitations' })).toHaveAttribute('href', '/dashboard/admin-invitations');
  await expect(page.getByRole('link', { name: dashboardLabel })).toHaveCount(0);
});

test('an old stored admin persona cannot build a destination after the assignment is gone', async ({ page }) => {
  const user = { ...roleUsers.admin, admin_assignments: [] };
  await prepare(page, user);
  await page.goto('/dashboard/pharmacist/overview');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ct-active-persona:2'))).toBe('ROLE:PHARMACIST');
  await page.evaluate(() => localStorage.setItem('ct-active-persona:2', 'ADMIN:201'));
  await page.goto(missingPath);
  await expect(page.getByRole('link', { name: dashboardLabel })).toHaveAttribute('href', '/dashboard/pharmacist/overview');
  await expect(page.locator('a[href*="/dashboard/admin/"]')).toHaveCount(0);
});

test('embedded public organisation recovery remains public even for a signed-in owner', async ({ page }) => {
  await prepare(page, roleUsers.owner, async (route, { path }) => {
    if (path.endsWith('/organizations/public/missing-test-organisation/')) return json(route, { detail: 'Missing' }, 404);
  });
  await page.goto('/organization/missing-test-organisation');
  await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
  await expect(page.getByRole('link', { name: dashboardLabel })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Find shifts' })).toHaveAttribute('href', '/shifts/public-board');
});
