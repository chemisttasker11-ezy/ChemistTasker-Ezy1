import { expect, test } from '@playwright/test';
import { json } from './support/apiFixture.mjs';

const path = '/talent/public-board';
const feed = '/api/v1/explorer-posts/public-feed/';
const filter = 'Cedar Reach';
const ref = 'SYN-REF-ONE';
const hidden = 'Synthetic private identity marker';
const card = (page, id) => page.getByRole('article', { name: 'Pharmacist talent profile' })
  .getByText(`Cedar Reach profile ${id}`, { exact: true });
const search = page => page.getByRole('textbox', { name: 'Search talent' });

function published(id) {
  return {
    id, role_title: 'Pharmacist', role_category: 'PHARMACIST',
    headline: `Cedar Reach profile ${id}`, body: 'Synthetic community pharmacy experience.',
    post_kind: 'FULL_TIME_APPLICATION', work_types: ['FULL_TIME'], location_state: 'QLD',
    location_suburb: 'Brisbane City', reference_code: id === 1 ? ref : 'SYN-' + id,
    skills: [], first_name: hidden, last_name: hidden, full_name: hidden, email: 'hidden@example.test',
  };
}
async function fixture(page, baseURL, { failPageTwo = null } = {}) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Vite Talent evidence requires loopback.');
  const reads = [], blockedWrites = [], privateReads = [];
  let haveFailed = false;
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const method = request.method();
    if (url.pathname.endsWith('/users/token/refresh/')) {
      return json(route, { detail: 'Anonymous test visitor.' }, 401);
    }
    if (url.pathname.endsWith('/users/me/')) return json(route, { detail: 'Anonymous test visitor.' }, 401);
    if (!['GET', 'HEAD'].includes(method)) {
      blockedWrites.push({ method, path: url.pathname });
      return json(route, {}, 405);
    }
    if (url.pathname !== feed) {
      if (url.pathname.includes('/explorer-posts/') || url.pathname.includes('/ratings/')
        || url.pathname.includes('/availability/')) privateReads.push(url.pathname);
      return json(route, {}, 401);
    }
    const pageNumber = Number(url.searchParams.get('page'));
    const term = url.searchParams.get('search'), reference = url.searchParams.get('reference_code');
    const shouldFail = !haveFailed && (pageNumber === 2 && term === filter && failPageTwo);
    if (shouldFail) haveFailed = true;
    const status = shouldFail ? failPageTwo : 200;
    reads.push({ page: pageNumber, term, reference, status, auth: request.headers().authorization ?? null });
    if (status === 'network') return route.abort('failed');
    if (status !== 200) return json(route, { detail: 'Synthetic internal diagnostic, never public copy.' }, status);
    const ids = reference ? (reference === ref ? [1] : []) : pageNumber === 2 ? [11, 12] : Array.from({ length: 10 }, (_, i) => i + 1);
    return json(route, { count: reference ? ids.length : 12, results: ids.map(published),
      facets: { roles: ['Pharmacist'], states: ['QLD'], role_skills: [], software: [] } });
  });
  return { reads, privateReads, blockedWrites };
}
function noPrivateReadsOrWrites(audit) {
  expect(audit.privateReads).toEqual([]);
  expect(audit.blockedWrites).toEqual([]);
  expect(audit.reads.every(({ auth }) => auth === null)).toBe(true);
}

test('shared Talent Card keeps its reference through the real sign-in entry, without exposing private identity', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const audit = await fixture(page, baseURL);
  const shared = path + '?reference_code=' + ref;
  await page.goto(shared);
  await expect(card(page, 1)).toBeVisible();
  await expect(page.getByText(hidden)).toHaveCount(0);
  await expect(page.getByText('hidden@example.test')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Propose Shift' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save card privately' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log in to save talent' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('link', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === shared);
  expect(audit.reads).toEqual([{ page: 1, term: null, reference: ref, status: 200, auth: null }]);
  noPrivateReadsOrWrites(audit);
});

for (const failure of [503, 429, 'network']) test(`visitor can retry a filtered second page after ${failure} without showing earlier cards`, async ({ page, baseURL }) => {
  const audit = await fixture(page, baseURL, { failPageTwo: failure });
  await page.goto(path);
  await expect(card(page, 1)).toBeVisible();
  await search(page).fill(filter);
  await expect.poll(() => audit.reads.at(-1)?.term).toBe(filter);
  await expect(card(page, 1)).toBeVisible();
  await page.getByRole('button', { name: 'Go to page 2', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  await expect(search(page)).toHaveValue(filter);
  await expect(card(page, 1)).toHaveCount(0);
  expect(audit.reads.map(({ page, term, status }) => [page, term, status])).toEqual([[1, null, 200], [1, filter, 200], [2, filter, failure]]);
  await retry.press('Enter');
  await expect(card(page, 11)).toBeVisible();
  await expect(card(page, 1)).toHaveCount(0);
  expect(audit.reads.map(({ page, term, status }) => [page, term, status])).toEqual([[1, null, 200], [1, filter, 200], [2, filter, failure], [2, filter, 200]]);
  noPrivateReadsOrWrites(audit);
});

test('missing shared Talent reference offers a working return to published profiles', async ({ page, baseURL }) => {
  const audit = await fixture(page, baseURL);
  await page.goto(path + '?reference_code=SYN-UNAVAILABLE');
  await expect(page.getByRole('heading', { name: 'This talent profile is unavailable' })).toBeVisible();
  await expect(card(page, 1)).toHaveCount(0);
  await page.getByRole('button', { name: 'Browse public talent', exact: true }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === path && url.search === '');
  await expect(card(page, 1)).toBeVisible();
  expect(audit.reads.map(({ reference }) => reference)).toEqual(['SYN-UNAVAILABLE', null]);
  noPrivateReadsOrWrites(audit);
});


test('a denied public page keeps the existing fallback rather than retrying a permanent denial', async ({ page, baseURL }) => {
  const audit = await fixture(page, baseURL, { failPageTwo: 403 });
  await page.goto(path);
  await expect(card(page, 1)).toBeVisible();
  await search(page).fill(filter);
  await expect.poll(() => audit.reads.at(-1)?.term).toBe(filter);
  await expect(card(page, 1)).toBeVisible();
  await page.getByRole('button', { name: 'Go to page 2', exact: true }).click();
  await expect.poll(() => audit.reads.map(({ page, term, status }) => [page, term, status])).toEqual([
    [1, null, 200], [1, filter, 200], [2, filter, 403], [1, filter, 200],
  ]);
  await expect(card(page, 1)).toBeVisible();
  await expect(card(page, 11)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  noPrivateReadsOrWrites(audit);
});
