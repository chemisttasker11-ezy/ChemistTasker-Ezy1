import { expect, test } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

const origin = process.env.CT_PUBLIC_SHARE_ORIGIN;
const axeScript = process.env.CT_PUBLIC_SHARE_AXE;
const noToken = '/shifts/link';
const shiftAlert = page => page.getByRole('alert').filter({
  has: page.getByRole('link', { name: 'Explore other shifts' }),
});
const token = '4ea9a386-f087-452a-a120-d968f55ac431';
const shared = `${noToken}?token=${token}&referral_code=demo&referral_event_id=602`;
const shift = {
  id: 9701, role_label: 'Pharmacist', role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  rate_type: 'FIXED', fixed_rate: 65, visibility: 'PLATFORM', can_apply: true, is_public_share: true,
  pharmacy_detail: { id: 9741, name: 'Fictional Bayside Pharmacy', suburb: 'Redcliffe', state: 'QLD' },
  slots: [{ id: 9711, date: '2099-02-15', start_time: '09:00:00', end_time: '17:00:00', rate: 65 }],
};

test.skip(!origin, 'Run against the exact local Next standalone build');

async function open(page, responses = [], url = shared) {
  const reads = [], boardReads = [], mutations = [];
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === new URL(origin).origin ? route.fallback() : route.abort());
  await installApiFixture(page, null, async (route, { path, method, url }) => {
    if (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/') || path === '/api/v1/auth/session') {
      return json(route, { detail: 'No active account' }, 401);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push({ method, path });
      await route.abort();
      return true;
    }
    if (path.endsWith('/public-job-board/')) {
      boardReads.push({ method, query: Object.fromEntries(url.searchParams) });
      return json(route, { count: 0, results: [] });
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
  return { reads, boardReads, mutations };
}

async function capture(page, state) {
  if (!process.env.CT_PUBLIC_SHARE_SCREENSHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  const { width } = page.viewportSize();
  await page.screenshot({
    path: `${process.env.CT_PUBLIC_SHARE_SCREENSHOTS}/${state}-${width}.png`,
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
  const signIn = alert.getByRole('link', { name: 'Sign in', exact: true });
  await expect(signIn).toBeVisible();
  await expect(alert).toContainText('We’ll check whether your account can open this shift.');
  await capture(page, 'sign-in-needed');
  await expect(signIn).toHaveAttribute('href', '/login?next=' + encodeURIComponent(shared));
  await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.locator('script[data-seo-id="shared-shift"]')).toHaveCount(0);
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
    await expect(alert.getByRole('link', { name: 'Explore other shifts' })).toHaveAttribute('href', '/shifts/public-board');
    await capture(page, name.replaceAll(' ', '-'));
    await expect(alert.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(alert).not.toContainText(/share token|Request failed with status/);
    await expect(alert.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
    await expect(page.locator('script[data-seo-id="shared-shift"]')).toHaveCount(0);
    expect(audit.reads).toEqual([token]);
    expect(audit.mutations).toEqual([]);
  });
}

test('a missing token gives a route to other shifts without making a request', async ({ page }) => {
  const audit = await open(page, [], noToken);
  const alert = shiftAlert(page);
  await expect(alert.getByRole('link', { name: 'Explore other shifts' })).toHaveAttribute('href', '/shifts/public-board');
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


for (const width of [320, 1440]) {
  test(`closed shared shift gives a working keyboard exit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    if (width === 320) {
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = '135%';
        }, { once: true });
      });
    }
    const closed = {
      ...shift, can_apply: false, is_closed: true,
      closed_reason: 'This shift has already been filled.',
    };
    const audit = await open(page, [[200, closed]]);
    const notice = page.getByRole('alert').filter({
      hasText: 'This opportunity is no longer accepting candidates.',
    });
    await expect(notice).toContainText(closed.closed_reason);
    await expect(page.getByText(shift.pharmacy_detail.name, { exact: true })).toBeVisible();
    await capture(page, 'closed');
    const other = notice.getByRole('link', { name: 'Explore other shifts', exact: true });
    await expect(other).toHaveAttribute('href', '/shifts/public-board');
    expect(await other.evaluate(node => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (axeScript) {
      await page.addScriptTag({ path: axeScript });
      const violations = await notice.evaluate(node => window.axe.run(node).then(result => result.violations.map(item => item.id)));
      expect(violations).toEqual([]);
    }
    await other.focus();
    await expect(other).toBeFocused();
    await other.press('Enter');
    await expect(page).toHaveURL(origin + '/shifts/public-board');
    await expect(page.getByRole('heading', { name: 'No public shifts right now' })).toBeVisible();
    await expect.poll(() => audit.boardReads.length).toBeGreaterThan(0);
    expect(audit.boardReads.every(({ method, query }) =>
      method === 'GET' && !['token','referral_code','referral_event_id','organization'].some(key => key in query))).toBeTruthy();
    expect(audit.reads).toEqual([token]);
    expect(audit.mutations).toEqual([]);
  });
}
