import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const talentPath = workspace => '/dashboard/' + workspace + '/interests';
const searchInput = page => page.getByRole('textbox', { name: 'Search talent' });
const privateFeed = '/api/v1/explorer-posts/feed/';
const heading = page => page.getByRole('heading', { name: 'Find talent', exact: true });
const seedName = 'River Bend synthetic candidate';
const alternateName = 'River Bend exact page two candidate';
const identityMarker = 'Fixture private identity is not a public name';
const query = 'River Bend';
const absentQuery = 'Synthetic filters with no results';

function candidate(id, name, saved) {
  return {
    id, headline: name, reference_code: 'SYN-' + id, role_title: 'Pharmacist', role_category: 'PHARMACIST',
    body: 'Pharmacy relief and regular work.', full_name: identityMarker, first_name: identityMarker,
    post_kind: 'FULL_TIME_APPLICATION', work_types: ['FULL_TIME'], location_state: 'QLD',
    location_suburb: 'Brisbane City', skills: [], is_liked_by_me: saved,
  };
}

async function fixture(page, baseURL, user, { temporaryPageTwo = false } = {}) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Talent Board suite requires synthetic loopback.');
  const events = { feed: [], auth: [], writes: [], publicFeed: [] };
  let failedSecondPage = false;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  await installApiFixture(page, user, async (route, { method, path, url }) => {
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (path.endsWith('/users/token/refresh/')) return json(route, { access: 'ct-talent-' + user.id });
    if (path.endsWith('/users/me/')) {
      events.auth.push(user.id);
      return json(route, user);
    }
    if (!['GET', 'HEAD'].includes(method)) {
      events.writes.push([method, path]);
      return json(route, { detail: 'Fixture does not write.' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, user.pharmacies ?? []);
    if (path.includes('/explorer-posts/public-feed/')) {
      events.publicFeed.push(path);
      return json(route, { detail: 'Expected the authenticated board only.' }, 403);
    }
    if (path !== privateFeed) return;
    const pageNo = Number(url.searchParams.get('page'));
    const term = url.searchParams.get('search');
    const auth = route.request().headers().authorization;
    const failure = temporaryPageTwo && pageNo === 2 && term === query && !failedSecondPage;
    if (failure) failedSecondPage = true;
    events.feed.push({ page: pageNo, search: term, status: failure ? 503 : 200, auth });
    if (failure) return json(route, { detail: 'Private fixture service outage.' }, 503);
    const results = term === absentQuery ? [] : pageNo === 2
      ? [candidate(11, alternateName, false)] : [candidate(1, seedName, user.id === roleUsers.pharmacist.id)];
    return json(route, { count: term === absentQuery ? 0 : (temporaryPageTwo ? 11 : 1), results,
      facets: { roles: ['PHARMACIST'], states: ['QLD'], role_skills: [], software: [] } });
  });
  return events;
}

function noSideEffects(events) {
  expect(events.writes).toEqual([]);
  expect(events.publicFeed).toEqual([]);
}

test('pharmacist interests shows only the signed-in worker’s saved state and never exposes booking controls', async ({ page, baseURL }) => {
  const events = await fixture(page, baseURL, roleUsers.pharmacist);
  await page.goto(talentPath('pharmacist'));
  await expect(heading(page)).toBeVisible();
  const card = page.getByRole('article', { name: 'Pharmacist talent profile' });
  await expect(card.getByText(seedName, { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Remove saved card' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('button', { name: 'Propose Shift' })).toHaveCount(0);
  await expect(page.getByText(identityMarker)).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/interests$/);
  expect(events.auth).toContain(roleUsers.pharmacist.id);
  expect(events.feed.map(({ page, search }) => [page, search])).toEqual([[1, null]]);
  noSideEffects(events);
});

test('owner’s transient second-page error preserves the exact conditions for an explicit retry', async ({ page, baseURL }) => {
  const events = await fixture(page, baseURL, roleUsers.owner, { temporaryPageTwo: true });
  await page.goto(talentPath('owner'));
  await expect(heading(page)).toBeVisible();
  const card = page.getByRole('article', { name: 'Pharmacist talent profile' });
  await expect(card.getByText(seedName, { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Propose Shift' })).toBeVisible();
  const workspaceBefore = new URL(page.url()).search;
  const search = searchInput(page);
  await search.fill(query);
  await expect.poll(() => events.feed.at(-1)?.search).toBe(query);
  await expect(card.getByText(seedName, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go to page 2', exact: true }).click();
  await expect.poll(() => events.feed.some(read => read.page === 2 && read.search === query && read.status === 503)).toBe(true);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  await expect(search).toHaveValue(query);
  await expect(page.getByText(seedName, { exact: true })).toHaveCount(0);
  expect(events.feed.map(({ page, search, status }) => [page, search, status])).toEqual(
    [[1, null, 200], [1, query, 200], [2, query, 503]]);
  await retry.press('Enter');
  await expect(card.getByText(alternateName, { exact: true })).toBeVisible();
  await expect(page.getByText(seedName, { exact: true })).toHaveCount(0);
  await expect(page.getByText(identityMarker)).toHaveCount(0);
  expect(events.feed.map(({ page, search, status }) => [page, search, status])).toEqual(
    [[1, null, 200], [1, query, 200], [2, query, 503], [2, query, 200]]);
  await expect(page).toHaveURL(url => url.pathname === talentPath('owner') && url.search === workspaceBefore);
  expect(events.auth).toContain(roleUsers.owner.id);
  noSideEffects(events);
});

test('accepted organisation member can reset an actual empty filter result inside their workspace', async ({ page, baseURL }) => {
  const events = await fixture(page, baseURL, roleUsers.organization);
  await page.goto(talentPath('organization'));
  await expect(heading(page)).toBeVisible();
  const card = page.getByRole('article', { name: 'Pharmacist talent profile' });
  await expect(card.getByText(seedName, { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save card privately' })).toHaveAttribute('aria-pressed', 'false');
  await expect(card.getByRole('button', { name: 'Propose Shift' })).toBeVisible();
  const workspaceBefore = new URL(page.url()).search;
  const search = searchInput(page);
  await search.fill(absentQuery);
  await expect(page.getByRole('heading', { name: 'No candidates match your filters' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset filters', exact: true }).press('Enter');
  await expect(search).toHaveValue('');
  await expect(card.getByText(seedName, { exact: true })).toBeVisible();
  await expect(page.getByText(identityMarker)).toHaveCount(0);
  expect(events.feed.map(({ page, search, status }) => [page, search, status])).toEqual(
    [[1, null, 200], [1, absentQuery, 200], [1, null, 200]]);
  await expect(page).toHaveURL(url => url.pathname === talentPath('organization') &&
    url.searchParams.get('workspace') === 'internal' && url.search === workspaceBefore);
  expect(events.auth).toContain(roleUsers.organization.id);
  noSideEffects(events);
});

test('wrong-role organisation deep link shows a working dashboard exit before any talent data is read', async ({ page, baseURL }) => {
  const events = await fixture(page, baseURL, roleUsers.pharmacist);
  await page.goto(talentPath('organization'));
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Return to my dashboard' })).toHaveAttribute('href', '/dashboard/pharmacist/overview');
  await page.getByRole('link', { name: 'Return to my dashboard' }).press('Enter');
  await expect(page).toHaveURL(url => /^\/dashboard\/pharmacist(?:\/overview)?$/.test(url.pathname));
  expect(events.feed).toEqual([]);
  expect(events.auth).toContain(roleUsers.pharmacist.id);
  noSideEffects(events);
});
