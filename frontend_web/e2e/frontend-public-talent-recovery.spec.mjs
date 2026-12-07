import { expect, test } from '@playwright/test';

const origin = process.env.CT_PUBLIC_TALENT_ORIGIN;
const board = '/talent/public-board';
const query = 'Harbourview';
const reference = 'fixture-absent';
const profile = id => ({
  id, role_title: 'Pharmacist', role_category: 'PHARMACIST',
  headline: 'Harbourview profile ' + id, body: 'Synthetic pharmacy experience.',
  post_kind: 'FULL_TIME_APPLICATION', work_types: ['FULL_TIME'], location_state: 'QLD',
  location_suburb: 'Brisbane City', skills: [],
});

test.skip(process.env.CT_RUN_PUBLIC_TALENT !== '1', 'Requires the exact local standalone Next build.');

async function fixture(page, firstPageTwoResponse = 200, holdFailure = false) {
  await page.setViewportSize({ width: 390, height: 900 });
  const reads = [], writes = [], external = [];
  let pageTwoAttempts = 0;
  let releaseFailure;
  const pendingFailure = new Promise(resolve => { releaseFailure = resolve; });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) {
      external.push(url.hostname);
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (request.method() !== 'GET') {
      writes.push([request.method(), url.pathname]);
      return route.abort();
    }
    if (url.pathname !== '/api/platform/explorer-posts/public-feed/') {
      return route.fulfill({ status: 401, json: { detail: 'Synthetic anonymous account' } });
    }
    const p = Number(url.searchParams.get('page'));
    const search = url.searchParams.get('search');
    const ref = url.searchParams.get('reference_code');
    const firstSecond = p === 2 && search === query && ++pageTwoAttempts === 1;
    const status = firstSecond ? firstPageTwoResponse : 200;
    reads.push({ p, search, ref, status });
    if (firstSecond && holdFailure) await pendingFailure;
    if (status === 'network') return route.abort('failed');
    if (status !== 200) return route.fulfill({ status, json: { detail: 'Synthetic unavailable read' } });
    const ids = p === 2 ? [11, 12] : Array.from({ length: 10 }, (_, i) => i + 1);
    return route.fulfill({ json: { count: ref ? 0 : 12, results: ref ? [] : ids.map(profile),
      facets: { roles: ['Pharmacist'], states: ['QLD'], role_skills: [], software: [] } } });
  });
  return { reads, writes, external, releaseFailure };
}

async function openFilteredSecond(page) {
  await page.goto(origin + board);
  await expect(page.getByText('Harbourview profile 1', { exact: true })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search talent' });
  await Promise.all([
    page.waitForResponse(r => new URL(r.url()).searchParams.get('search') === query),
    search.fill(query),
  ]);
  await page.getByRole('button', { name: 'Go to page 2', exact: true }).click();
  return search;
}

for (const failure of [503, 429, 'network']) {
  test(`temporary ${failure} preserves the exact filtered page for a keyboard retry`, async ({ page }) => {
    const audit = await fixture(page, failure);
    const search = await openFilteredSecond(page);
    const retry = page.getByRole('button', { name: 'Try again', exact: true });
    await expect(retry).toBeInViewport();
    await expect(retry).toBeFocused();
    await expect(search).toHaveValue(query);
    await expect(page.getByText('Harbourview profile 1', { exact: true })).toHaveCount(0);
    expect(audit.reads).toEqual([
      { p: 1, search: null, ref: null, status: 200 },
      { p: 1, search: query, ref: null, status: 200 },
      { p: 2, search: query, ref: null, status: failure },
    ]);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Harbourview profile 11', { exact: true })).toBeVisible();
    expect(audit.reads.at(-1)).toEqual({ p: 2, search: query, ref: null, status: 200 });
    expect(audit.reads).toHaveLength(4);
    await expect(search).toHaveValue(query);
    expect(audit.writes).toEqual([]);
    expect(audit.external).toEqual([]);
  });
}

test('retry does not steal focus when a visitor moves to Search during the outstanding read', async ({ page }) => {
  const audit = await fixture(page, 503, true);
  const search = await openFilteredSecond(page);
  try {
    await expect.poll(() => audit.reads.at(-1)?.p).toBe(2);
    await search.focus();
    await expect(search).toBeFocused();
  } finally {
    audit.releaseFailure();
  }
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
  await expect(search).toBeFocused();
  expect(audit.reads.map(item => item.p)).toEqual([1, 1, 2]);
  expect(audit.writes).toEqual([]);
  expect(audit.external).toEqual([]);
});

test('403 keeps the existing public fallback instead of treating denial as transient', async ({ page }) => {
  const audit = await fixture(page, 403);
  await openFilteredSecond(page);
  await expect.poll(() => audit.reads.map(read => [read.p, read.status])).toEqual([
    [1, 200], [1, 200], [2, 403], [1, 200],
  ]);
  await expect(page.getByText('Harbourview profile 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Harbourview profile 11', { exact: true })).toHaveCount(0);
  expect(audit.writes).toEqual([]);
  expect(audit.external).toEqual([]);
});

test('unavailable shared profile returns to the same public board only on the existing action', async ({ page }) => {
  const audit = await fixture(page);
  await page.goto(origin + board + '?reference_code=' + reference);
  await expect(page.getByRole('heading', { name: 'This talent profile is unavailable' })).toBeVisible();
  expect(audit.reads).toEqual([{ p: 1, search: null, ref: reference, status: 200 }]);
  await page.getByRole('link', { name: 'Browse public talent', exact: true }).click();
  await expect(page).toHaveURL(origin + board);
  await expect(page.getByText('Harbourview profile 1', { exact: true })).toBeVisible();
  expect(audit.reads.at(-1)).toEqual({ p: 1, search: null, ref: null, status: 200 });
  expect(audit.writes).toEqual([]);
  expect(audit.external).toEqual([]);
});
