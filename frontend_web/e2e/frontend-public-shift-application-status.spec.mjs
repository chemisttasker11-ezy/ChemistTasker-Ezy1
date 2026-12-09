import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_SHIFT_APPLICATION_STATUS !== '1', 'Run against the local production Next public site');

const origin = process.env.CT_PUBLIC_SHIFT_RECOVERY_ORIGIN;
const visualDir = process.env.CT_PUBLIC_SHIFT_APPLICATION_VISUAL;
const board = '/shifts/public-board?organization=301';
const listed = {
  id: 701, role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  rate_type: 'FIXED', fixed_rate: 65, visibility: 'PLATFORM', can_apply: true,
  flexible_timing: true, single_user_only: true,
  pharmacy_detail: { id: 710, name: 'Fictional Moreton Bay Pharmacy', suburb: 'Redcliffe', state: 'QLD' },
  slots: [{ id: 711, date: '2099-02-15', start_time: '09:00:00', end_time: '17:00:00', rate: 65 }],
};
const user = { ...roleUsers.pharmacist, memberships: [], verified: true };

async function openBoard(page, interestResponse) {
  const reads = [];
  const interests = [];
  const mutations = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, user, async (route, { path, method, url }) => {
    // Public uses the existing cookie-session bootstrap. Mock that separately
    // from business actions, which the audit intentionally rejects.
    if (path.endsWith('/users/token/refresh/')) return json(route, { access: 'fixture-access' });
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push({ path, method });
      await route.abort();
      return true;
    }
    if (path.endsWith('/public-job-board/')) {
      reads.push(url.searchParams.toString());
      return json(route, { count: 1, results: [listed] });
    }
    if (path.endsWith('/shift-interests/')) {
      interests.push(url.searchParams.toString());
      return interestResponse(route);
    }
  });
  await page.goto(board);
  return { reads, interests, mutations };
}

const listingHeading = page => page.getByRole('heading', { name: listed.pharmacy_detail.name });
const recovery = page => page.getByRole('button', { name: 'Check application status again' });
const apply = page => page.getByRole('button', { name: 'Apply Now', exact: true });

for (const width of [320, 1440]) {
  test(`signed-in public listings remain readable during an application status outage at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 844 : 1000 });
    let state = 'unavailable';
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const audit = await openBoard(page, async route => {
      if (state === 'unavailable') return json(route, { detail: 'Synthetic unavailable application status' }, 503);
      await pending;
      return json(route, { results: [{ id: 1001, shift: listed.id, user: user.id }], count: 1, next: null });
    });
    await expect(listingHeading(page)).toBeVisible();
    await expect(apply(page)).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Counter Offer' })).toHaveCount(0);
    await expect(page.getByText('Synthetic unavailable application status')).toHaveCount(0);
    await expect(recovery(page)).toBeVisible();
    expect((await recovery(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    if (visualDir) await page.screenshot({ path: `${visualDir}/unavailable-${width}.png`, animations: 'disabled' });
    const search = page.getByRole('textbox', { name: 'Search shifts' });
    await search.fill('Redcliffe');
    await expect.poll(() => audit.interests.length).toBe(2);
    await expect(listingHeading(page)).toBeVisible();
    await expect(apply(page)).toBeDisabled();
    await expect(recovery(page)).toBeEnabled();

    state = 'available';
    await recovery(page).press('Enter');
    try {
      await expect(page.getByRole('group', { name: 'Shift listings' })).toBeFocused();
      await expect.poll(() => audit.interests.length).toBe(3);
      await expect(apply(page).and(page.locator(':enabled'))).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Counter Offer' })).toHaveCount(0);
    } finally {
      release();
    }

    await expect(listingHeading(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Applied', exact: true })).toBeDisabled();
    await expect(recovery(page)).toHaveCount(0);
    await expect(search).toHaveValue('Redcliffe');
    expect(audit.reads).toEqual([
      'organization=301&search=&page=1&page_size=10',
      'organization=301&search=Redcliffe&page=1&page_size=10',
      'organization=301&search=Redcliffe&page=1&page_size=10',
    ]);
    expect(audit.interests.every(criteria => new URLSearchParams(criteria).get('user') === String(user.id))).toBe(true);
    expect(audit.mutations).toEqual([]);
  });
}

for (const width of [320, 1440]) {
  test(`known-empty application history keeps signed-in Apply available at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 844 : 1000 });
    const audit = await openBoard(page, route => json(route, { results: [], count: 0, next: null }));
    await expect(listingHeading(page)).toBeVisible();
    await expect(apply(page)).toBeEnabled();
    await expect(recovery(page)).toHaveCount(0);
    if (visualDir) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${visualDir}/healthy-${width}.png`, animations: 'disabled' });
    }
    expect(audit.mutations).toEqual([]);
  });
}

test('sign-out clears the previous account’s application label on the same public board', async ({ page }) => {
  const audit = await openBoard(page, route => json(route, { results: [{ id: 1001, shift: listed.id, user: user.id }], count: 1, next: null }));
  const applied = page.getByRole('button', { name: 'Applied', exact: true });
  await expect(applied).toBeDisabled();
  // Exercise the mounted board's existing browser-session-cleared notification
  // without contacting a live account or changing the shared Auth provider.
  await page.evaluate(() => window.dispatchEvent(new Event('auth:tokens-cleared')));
  await expect(applied).toHaveCount(0);
  await expect(apply(page)).toBeEnabled();
  await apply(page).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Log in' }))
    .toHaveAttribute('href', '/login?next=' + encodeURIComponent(board));
  expect(audit.interests).toHaveLength(1);
  expect(audit.mutations).toEqual([]);
});
