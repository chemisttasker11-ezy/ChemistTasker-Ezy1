import { test, expect } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_SHIFT_RECOVERY !== '1', 'Run against the local Next public site');

const empty = { count: 0, results: [] };
const board = '/shifts/public-board';
const fixtureShift = {
  id: 701,
  role_needed: 'PHARMACIST',
  employment_type: 'LOCUM',
  rate_type: 'FIXED',
  fixed_rate: 65,
  visibility: 'PLATFORM',
  can_apply: true,
  pharmacy_detail: { id: 710, name: 'Fictional Moreton Bay Pharmacy', suburb: 'Redcliffe', state: 'QLD' },
  slots: [{ id: 711, date: '2099-02-15', start_time: '09:00:00', end_time: '17:00:00', rate: 65 }],
};
const populated = { count: 1, results: [fixtureShift] };

async function openBoard(page, respond, location = board) {
  const origin = new URL(process.env.CT_PUBLIC_SHIFT_RECOVERY_ORIGIN).origin;
  const reads = [];
  const mutations = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, null, async (route, { path, method, url }) => {
    // A signed-out browser only attempts its existing session bootstrap.
    if (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/') || path === '/api/v1/auth/session') {
      return json(route, { detail: 'No active account' }, 401);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push({ path, method });
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (path.endsWith('/public-job-board/')) {
      reads.push(url.searchParams.toString());
      return respond(route, url.searchParams);
    }
  });
  await page.goto(location);
  return { reads, mutations };
}

const search = page => page.getByRole('textbox', { name: 'Search shifts' });
const listHeading = page => page.getByRole('heading', { name: 'Browse shifts', exact: true });
const emptyBoard = page => page.getByRole('heading', { name: 'No public shifts right now', exact: true });

for (const width of [320, 390, 1440]) {
  test(`public shift browse starts with the real search and one fresh-read affordance at ${width}px`, async ({ page }) => {
    const height = width < 1000 ? 844 : 1000;
    await page.setViewportSize({ width, height });
    const result = await openBoard(page, route => json(route, empty));
    await expect(emptyBoard(page)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Locum shifts and pharmacy jobs');
    await expect(search(page)).toBeInViewport({ ratio: 1 });
    const check = page.getByRole('button', { name: 'Check for new shifts', exact: true });
    await expect(check).toBeInViewport({ ratio: 1 });
    expect((await check.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByText('0 opportunities available')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Clear filters', exact: true })).toHaveCount(0);
    await check.press('Enter');
    await expect(listHeading(page)).toBeFocused();
    await expect(emptyBoard(page)).toBeVisible();
    expect(result.reads).toEqual(['search=&page=1&page_size=10', 'search=&page=1&page_size=10']);
    expect(result.mutations).toEqual([]);

    if (process.env.CT_PUBLIC_SHIFT_AXE) {
      await page.addScriptTag({ path: process.env.CT_PUBLIC_SHIFT_AXE });
      const violations = await page.evaluate(async () => (await window.axe.run('#public-content', {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
      })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
      expect(violations).toEqual([]);
    }
  });
}

test('a failed public shift request has one direct recovery; keyboard retry retains query and scope', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let searchingFails = true;
  const result = await openBoard(page, (route, params) => searchingFails && params.get('search') === 'Brisbane'
    ? json(route, { detail: 'Synthetic outage internal detail' }, 503)
    : json(route, empty), board + '?organization=301');
  await expect(emptyBoard(page)).toBeVisible();
  await search(page).fill('Brisbane');
  const failed = page.getByRole('heading', { name: 'We couldn’t load shifts', exact: true });
  await expect(failed).toBeVisible();
  await expect(search(page)).toBeFocused();
  await expect(page.getByText('Synthetic outage internal detail')).toHaveCount(0);
  await expect(page.getByText('0 opportunities available')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset filters', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clear filters', exact: true })).toHaveCount(0);
  await expect(emptyBoard(page)).toHaveCount(0);
  await expect(page.locator('#public-content').getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.MuiSnackbar-root').getByRole('alert')).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Reload shifts', exact: true });
  await expect(retry).toHaveCount(1);
  searchingFails = false;
  const original = result.reads.at(-1);
  await retry.press('Enter');
  await expect(listHeading(page)).toBeFocused();
  expect(await listHeading(page).evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
  await expect(listHeading(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('heading', { name: 'No shifts match your search', exact: true })).toBeVisible();
  await expect(search(page)).toHaveValue('Brisbane');
  expect(result.reads.at(-1)).toBe(original);
  expect(new URLSearchParams(original).get('organization')).toBe('301');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).press('Enter');
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveValue('');
  await expect(emptyBoard(page)).toBeVisible();
  expect(new URLSearchParams(result.reads.at(-1)).get('organization')).toBe('301');
  // The public site header can show its own generic Log in; the contextual action must retain the org.
  await expect(page.locator('#public-content').getByRole('link', { name: 'Log in', exact: true }))
    .toHaveAttribute('href', '/login?next=' + encodeURIComponent(board + '?organization=301'));
  expect(result.mutations).toEqual([]);
});

test('anonymous recovered results preserve dates and route Apply through sign-in without writing', async ({ page }) => {
  let fail = true;
  const result = await openBoard(page, route => fail ? json(route, { detail: 'Unavailable' }, 503) : json(route, populated));
  await expect(page.getByRole('heading', { name: 'We couldn’t load shifts' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Reload shifts' }).click();
  await expect(page.getByRole('heading', { name: fixtureShift.pharmacy_detail.name })).toBeVisible();
  await expect(page.getByText(/15 Feb/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Apply Now', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Log in to apply');
  await expect(dialog.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login?next=%2Fshifts%2Fpublic-board');
  expect(result.mutations).toEqual([]);
});

test('pending search never labels or exposes older listings as its own results', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const response = await openBoard(page, async (route, params) => {
    if (!params.get('search')) return json(route, populated);
    await pending;
    return json(route, { detail: 'Synthetic outage' }, 503);
  });
  const previous = page.getByRole('heading', { name: fixtureShift.pharmacy_detail.name });
  await expect(previous).toBeVisible();
  await search(page).fill('Caboolture');
  try {
    await expect(page.getByRole('heading', { name: 'Checking current listings…', exact: true })).toBeVisible();
    await expect(previous).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Apply Now' })).toHaveCount(0);
    await expect(emptyBoard(page)).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'We couldn’t load shifts' })).toBeVisible();
  await expect(previous).toHaveCount(0);
  expect(response.mutations).toEqual([]);
});

test('invalid organisation board link offers the authorised public board, not a retry loop', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const result = await openBoard(page, async (route, params) => {
    if (!params.has('organization')) return json(route, empty);
    await pending;
    return json(route, { organization: ['Organisation identifier invalid'] }, 400);
  }, board + '?organization=stale-link');
  try {
    await search(page).focus();
    await expect(search(page)).toBeFocused();
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'This organisation link doesn’t work' })).toBeVisible();
  await expect(listHeading(page)).toBeFocused();
  await expect(page.getByRole('button', { name: 'Reload shifts' })).toHaveCount(0);
  await expect(page.locator('#public-content').getByRole('link', { name: 'Log in' })).toHaveCount(0);
  await expect(search(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Filters/ })).toHaveCount(0);
  expect(result.reads).toHaveLength(1);
  const freshBoard = page.getByRole('link', { name: 'Browse all public shifts', exact: true });
  await expect(freshBoard).toHaveAttribute('href', board);
  await freshBoard.press('Enter');
  await expect(page).toHaveURL(/\/shifts\/public-board$/);
  await expect(emptyBoard(page)).toBeVisible();
  expect(result.reads.map(query => new URLSearchParams(query).get('organization'))).toEqual(['stale-link', null]);
  expect(result.mutations).toEqual([]);
});
