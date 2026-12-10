import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const canonical = '/dashboard/pharmacy-hub';
const CONTEXT = '/api/v1/hub/context/';
const POSTS = '/api/v1/hub/posts/';
const POLLS = '/api/v1/hub/polls/';
const pharmacy = { id: 101, name: 'Fixture Harbour pharmacy', organization_id: null };
const organisation = { id: 301, name: 'Fixture Harbour organisation', can_manage_profile: false, is_org_admin: true };
const frame = {
  pharmacies: [], organizations: [], community_groups: [], organization_groups: [], chemisttasker_hubs: [],
};
const collection = results => ({ results, count: results.length, next: null, previous: null });

test.use({ viewport: { width: 390, height: 930 }, reducedMotion: 'reduce', timezoneId: 'UTC' });

for (const role of ['owner', 'organization', 'pharmacist', 'otherstaff']) {
  test(`${role} legacy Hub entry opens its eligible default read-only Hub`, async ({ page, baseURL }, testInfo) => {
    const origin = new URL(baseURL);
    if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Role Hub fixtures require loopback.');
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
      ? route.fallback() : route.abort('blockedbyclient'));
    await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));

    const org = role === 'organization';
    const scope = org ? { scope: 'organization', organization_id: '301' } : { scope: 'pharmacy', pharmacy_id: '101' };
    const title = org ? organisation.name : pharmacy.name;
    const context = org ? { ...frame, organizations: [organisation], default_organization_id: 301 }
      : { ...frame, pharmacies: [pharmacy], default_pharmacy_id: 101 };
    const postText = 'Fixture team handover update';
    const post = {
      id: 801, scope_type: scope.scope, scope_target_id: org ? 301 : 101,
      body: postText, visibility: org ? 'ORGANIZATION' : 'PHARMACY',
      allow_comments: false, comment_count: 0, reaction_summary: {}, created_at: '2027-01-10T06:00:00Z',
      author: { id: 991, role: 'PHARMACIST', user_details: { id: 992, first_name: 'Riley', last_name: 'Fixture' } },
    };
    const facts = { contexts: [], feed: [], directory: [], unexpectedHub: [], writes: [] };
    let contextAvailable = role !== 'owner';
    await installApiFixture(page, roleUsers[role], (route, { method, url, path }) => {
      if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
        facts.writes.push([method, path]);
        return json(route, {}, 405);
      }
      if (path === CONTEXT) {
        facts.contexts.push([method, url.search]);
        return contextAvailable ? json(route, context) : json(route, { detail: 'Synthetic Hub outage' }, 503);
      }
      if (path === POSTS || path === POLLS) {
        facts.feed.push([path, Object.fromEntries(url.searchParams)]);
        return json(route, collection(path === POSTS && role !== 'otherstaff' ? [post] : []));
      }
      // The mounted shell and Hub sidebar may read metadata. Keep both inert and empty.
      if (path === '/api/v1/rooms/') return json(route, collection([]));
      if (path === '/api/v1/hub/members/') {
        facts.directory.push(Object.fromEntries(url.searchParams));
        return json(route, collection([]));
      }
      if (path.startsWith('/api/v1/hub/') || /^\/api\/v1\/(?:calendar|rooms)\//.test(path)) {
        facts.unexpectedHub.push([method, path]);
        return json(route, {}, 400);
      }
      return undefined;
    });

    await page.goto(`/dashboard/${role}/pharmacy-hub`);
    await expect(page).toHaveURL(url => url.pathname === canonical && !url.search);
    if (role === 'owner') {
      const unavailable = page.getByRole('alert').filter({ hasText: 'Hubs couldn’t load' });
      await expect(unavailable.getByRole('heading', { name: 'Hubs couldn’t load', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'No posts yet', exact: true })).toHaveCount(0);
      await expect(page.getByText('Synthetic Hub outage', { exact: true })).toHaveCount(0);
      expect(facts.feed).toEqual([]);
      expect(facts.contexts).toEqual([['GET', '']]);
      const retry = unavailable.getByRole('button', { name: 'Retry loading hubs', exact: true });
      await retry.focus();
      await expect(retry).toBeFocused();
      contextAvailable = true;
      await page.keyboard.press('Enter');
    }
    const heading = page.getByRole('heading', { name: title, exact: true }).first();
    await expect(heading).toBeVisible();
    const panel = page.getByRole('tabpanel', { name: 'Discussion', exact: true });
    if (role === 'otherstaff') await expect(panel.getByRole('heading', { name: 'No posts yet', exact: true })).toBeVisible();
    else await expect(panel.getByText(postText, { exact: true })).toBeVisible();
    await expect.poll(() => facts.feed.map(([path]) => path).sort()).toEqual([POLLS, POSTS].sort());
    for (const [, requestScope] of facts.feed) expect(requestScope).toMatchObject(scope);
    for (const requestScope of facts.directory) expect(requestScope).toMatchObject(scope);
    expect(facts.contexts).toEqual(role === 'owner' ? [['GET', ''], ['GET', '']] : [['GET', '']]);
    expect(facts.unexpectedHub).toEqual([]);
    expect(facts.writes).toEqual([]);
    await heading.screenshot({ path: testInfo.outputPath('default-hub-heading.png'), animations: 'disabled' });
  });
}
