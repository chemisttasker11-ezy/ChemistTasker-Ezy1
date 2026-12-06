import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const origin = process.env.CT_VITE_SHARE_ORIGIN;
const noToken = '/shifts/link';
const shiftAlert = page => page.locator('.MuiCardContent-root').filter({
  has: page.getByRole('link', { name: /explore other shifts/i }),
});
const token = '4ea9a386-f087-452a-a120-d968f55ac431';
const shared = `${noToken}?token=${token}&referral_code=demo&referral_event_id=602`;
const shift = {
  id: 9701, role_label: 'Pharmacist', role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  rate_type: 'FIXED', fixed_rate: 65, visibility: 'PLATFORM', can_apply: true, is_public_share: true,
  pharmacy_detail: { id: 9741, name: 'Fictional Bayside Pharmacy', suburb: 'Redcliffe', state: 'QLD' },
  slots: [{ id: 9711, date: '2099-02-15', start_time: '09:00:00', end_time: '17:00:00', rate: 65 }],
};

test.skip(!origin, 'Run against a local production Vite preview');

async function open(page, responses = [], url = shared, user = null) {
  const reads = [], mutations = [];
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === new URL(origin).origin ? route.fallback() : route.abort());
  await installApiFixture(page, user, async (route, { path, method, url }) => {
    if (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/') || path === '/api/v1/auth/session') {
      return path.endsWith('/users/me/') && user
        ? json(route, user)
        : json(route, { detail: 'No active account' }, 401);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push({ method, path });
      await route.abort();
      return true;
    }
    if (path.endsWith('/view-shared-shift/')) {
      reads.push(url.searchParams.get('token'));
      const [status, data] = responses[reads.length - 1] ?? [200, shift];
      if (status === 'offline') {
        await route.abort('internetdisconnected');
        return true;
      }
      return json(route, data, status);
    }
  });
  await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
  return { reads, mutations };
}

async function capture(page, state) {
  if (!process.env.CT_VITE_SHARE_SCREENSHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  const { width } = page.viewportSize();
  await page.screenshot({
    path: `${process.env.CT_VITE_SHARE_SCREENSHOTS}/${state}-${width}.png`,
    animations: 'disabled',
    fullPage: true,
  });
}

for (const width of [390, 1440]) {
  test(`healthy shared shift at ${width} preserves the exact sign-in and registration return`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const audit = await open(page);
    await expect(page.getByText('Fictional Bayside Pharmacy', { exact: true })).toBeVisible();
    await capture(page, 'healthy');
    await page.getByRole('button', { name: 'Apply Now', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Log in to apply' });
    await expect(dialog.getByRole('link', { name: 'Log in', exact: true }))
      .toHaveAttribute('href', '/login?next=' + encodeURIComponent(shared));
    const signUp = new URL(await dialog.getByRole('link', { name: 'Create account' }).getAttribute('href'), origin);
    expect(signUp.searchParams.get('next')).toBe(shared);
    expect(signUp.searchParams.get('referral_code')).toBe('demo');
    expect(signUp.searchParams.get('referral_event_id')).toBe('602');
    expect(signUp.searchParams.get('referral_shift_id')).toBe(String(shift.id));
    expect(audit.reads).toEqual([token]);
    expect(audit.mutations).toEqual([]);
  });
}

test('a restricted anonymous link asks for sign-in, preserves its return, and offers no futile retry', async ({ page }) => {
  const audit = await open(page, [[403, {
    code: 'shared_shift_login_required',
    detail: 'Sign in to check whether this shift is available to your account.',
  }]]);
  const alert = shiftAlert(page);
  await expect(alert).toBeVisible();
  await capture(page, 'sign-in-needed');
  const signIn = alert.getByRole('link', { name: 'Sign in', exact: true });
  await expect(signIn).toBeVisible();
  expect((await signIn.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(alert).toContainText('We’ll check whether your account can open this shift.');
  await expect(signIn).toHaveAttribute('href', '/login?next=' + encodeURIComponent(shared));
  await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.locator('script[type="application/ld+json"]').filter({ hasText: 'JobPosting' })).toHaveCount(0);
  await expect(page.getByText('Fictional Bayside Pharmacy')).toHaveCount(0);
  expect(audit.reads).toEqual([token]);
  expect(audit.mutations).toEqual([]);
});

for (const [name, status, body] of [
  ['missing or expired', 404, { detail: 'This share link is invalid or has expired.' }],
  ['invalid', 400, { error: 'Invalid share token.' }],
  ['denied without a sign-in instruction', 403, { detail: 'This share link is unavailable to your account.' }],
  ['payload-less failure', 404, {}],
]) {
  test(`${name}: the response offers the public board instead of an impossible retry`, async ({ page }) => {
    const audit = await open(page, [[status, body]]);
    const alert = shiftAlert(page);
    await expect(alert.getByRole('link', { name: /explore other shifts/i })).toHaveAttribute('href', '/shifts/public-board');
    await capture(page, name.replaceAll(' ', '-'));
    await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(alert).not.toContainText(/share token|Request failed with status/);
    await expect(alert.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
    await expect(page.locator('script[type="application/ld+json"]').filter({ hasText: 'JobPosting' })).toHaveCount(0);
    expect(audit.reads).toEqual([token]);
    expect(audit.mutations).toEqual([]);
  });
}

test('a missing token gives a route to other shifts without making a request', async ({ page }) => {
  const audit = await open(page, [], noToken);
  const alert = shiftAlert(page);
  await expect(alert.getByRole('link', { name: /explore other shifts/i })).toHaveAttribute('href', '/shifts/public-board');
  await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(alert).toContainText('This link is incomplete.');
  expect(audit.reads).toEqual([]);
  expect(audit.mutations).toEqual([]);
});

for (const status of [503, 429, 'offline']) {
  test(`a temporary ${status} read retries the same link without a write`, async ({ page }) => {
    const audit = await open(page, [[status, { detail: 'Synthetic server diagnostic' }], [200, shift]]);
    const alert = shiftAlert(page);
    const retry = alert.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible();
    await capture(page, 'temporary-' + status);
    await expect(alert).toContainText('We couldn’t load this shared shift');
    await expect(alert).not.toContainText(/503|429|Failed to fetch|Synthetic server diagnostic/);
    await expect(alert.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
    await retry.press('Enter');
    await expect(page.getByText('Fictional Bayside Pharmacy', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(origin + shared);
    expect(audit.reads).toEqual([token, token]);
    expect(audit.mutations).toEqual([]);
  });
}


test('an existing session does not get a sign-in offer on a restricted response', async ({ page }) => {
  const audit = await open(page, [[403, {
    code: 'shared_shift_login_required',
    detail: 'Synthetic denied',
  }]], shared, roleUsers.pharmacist);
  const alert = shiftAlert(page);
  await expect(alert).toContainText('This shared shift is unavailable');
  await expect(alert.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
  await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  expect(audit.reads).toEqual([token]);
  expect(audit.mutations).toEqual([]);
});

for (const width of [320, 390, 1440]) {
  test(`shared-link error controls fit and remain accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, [[503, { detail: 'Synthetic server diagnostic' }]]);
    const alert = shiftAlert(page);
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(alert.getByRole('heading', { name: 'We couldn’t load this shared shift' })).toBeVisible();
    const retry = alert.getByRole('button', { name: 'Try again' });
    const browse = alert.getByRole('link', { name: 'Explore other shifts' });
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect((await browse.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await retry.focus();
    await expect(retry).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.CT_VITE_SHARE_AXE) {
      await page.addScriptTag({ path: process.env.CT_VITE_SHARE_AXE });
      const violations = await alert.evaluate(async node => (await window.axe.run(node, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
      })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })));
      expect(violations).toEqual([]);
    }
  });
}
