import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const endpoint = '/api/v1/shifts/active/';
const site = 'Selected Fixture Pharmacy';
const pharmacy = { ...pharmacyRecord, id: 202, name: site, organization: 301, timezone: 'Australia/Brisbane' };
const scope = '?workspace=internal&pharmacy_id=202';
const collection = results => ({ results, count: results.length, next: null, previous: null });
const workspace = page => page.getByRole('button', { name: /^Select pharmacy workspace\. Selected Fixture Pharmacy\./i });
const empty = page => page.getByRole('heading', { name: 'No active shifts', exact: true });
const loading = page => page.getByRole('status', { name: 'Loading active shifts', exact: true });
const retry = page => page.getByRole('button', { name: 'Try again', exact: true });
const posting = {
  id: 251, pharmacy: pharmacy.id, pharmacy_detail: pharmacy, visibility: 'PLATFORM',
  allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  slots: [{ id: 261, date: '2026-12-30', start_time: '09:00:00', end_time: '17:00:00', rate: '65.00' }],
};

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const fixtureURL = new URL(baseURL);
  if (fixtureURL.hostname !== '127.0.0.1' || fixtureURL.protocol !== 'http:') {
    throw Error('Poster Active fixtures require loopback.');
  }
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === fixtureURL.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
});

async function fixture(page, role, respond) {
  const trace = { reads: [], writes: [] };
  const source = roleUsers[role];
  const actor = role === 'owner' ? {
    ...source,
    memberships: [...source.memberships, { ...source.memberships[0], id: 2021, pharmacy_id: 202, pharmacy_name: site }],
    pharmacies: [...source.pharmacies, { id: 202, name: site }],
  } : {
    ...source,
    memberships: source.memberships.map(row => ({ ...row, pharmacies: [...row.pharmacies, { id: 202, name: site }] })),
  };
  const fallback = reviewApi();
  await installApiFixture(page, actor, (route, request) => {
    const { path, method, url } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      trace.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === endpoint) {
      trace.reads.push([method, url.search]);
      return respond(route, trace.reads.length);
    }
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    if (path === '/api/v1/pharmacies/') return json(route, collection([{ ...pharmacyRecord, organization: 301 }, pharmacy]));
    if (path === '/api/v1/shifts/counter-offers-batch/') return json(route, {});
    return fallback(route, request);
  });
  return trace;
}

for (const role of ['owner', 'organization']) {
  const path = '/dashboard/' + role + '/shifts/active';

  test(role + ' direct Active entry keeps its workspace through a recoverable read failure', async ({ page }, testInfo) => {
    let releaseFirst, releaseRetry;
    const first = new Promise(resolve => { releaseFirst = resolve; });
    const second = new Promise(resolve => { releaseRetry = resolve; });
    const trace = await fixture(page, role, async (route, attempt) => {
      if (attempt === 1) {
        await first;
        return json(route, { detail: 'Synthetic transport diagnostic' }, 503);
      }
      await second;
      return json(route, collection([posting]));
    });
    await page.setViewportSize({ width: 320, height: 850 });
    try {
      await page.goto(path + scope);
      await expect(workspace(page)).toBeVisible();
      await expect(loading(page)).toBeVisible();
      await expect(empty(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toHaveCount(0);
      releaseFirst();
      const message = page.getByRole('heading', { name: 'Active shifts did not load', exact: true });
      await expect(message).toBeVisible();
      await expect(page.getByText('Synthetic transport diagnostic')).toHaveCount(0);
      await expect(empty(page)).toHaveCount(0);
      await page.evaluate(async () => {
        document.documentElement.style.zoom = '1.3';
        await document.fonts.ready;
      });
      expect(await retry(page).evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth + 1 && rect.width >= 44 && rect.height >= 44;
      })).toBe(true);
      if (process.env.CT_P4_AXE_JS) {
        await page.addScriptTag({ path: process.env.CT_P4_AXE_JS });
        const violations = await page.locator('main').evaluate(async node =>
          (await window.axe.run(node, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }))
            .violations.map(violation => violation.id));
        await testInfo.attach('active-poster-recovery-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
        expect(violations).toEqual([]);
      }
      await retry(page).focus();
      await expect(retry(page)).toBeFocused();
      await retry(page).press('Enter');
      await expect(loading(page)).toBeVisible();
      await expect(empty(page)).toHaveCount(0);
      await expect.poll(() => trace.reads.length).toBe(2);
      releaseRetry();
      const card = page.locator('#active-shift-card-251');
      await expect(card.getByText(site, { exact: true })).toBeVisible();
      await expect(message).toHaveCount(0);
      await expect(workspace(page)).toBeVisible();
      const current = new URL(page.url());
      expect(current.pathname + current.search).toBe(path + scope);
      // The existing server-managed list is intentionally unchanged. This checks the
      // same read and retained workspace URL, not a new server-side site filter.
      expect(trace.reads).toEqual([['GET', ''], ['GET', '']]);
      expect(trace.writes).toEqual([]);
    } finally {
      releaseFirst();
      releaseRetry();
    }
  });

  test(role + ' direct Active entry distinguishes a confirmed empty result', async ({ page }) => {
    const trace = await fixture(page, role, route => json(route, collection([])));
    await page.goto(path + scope);
    await expect(workspace(page)).toBeVisible();
    await expect(empty(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toBeVisible();
    await expect(retry(page)).toHaveCount(0);
    expect(trace.reads).toEqual([['GET', '']]);
    expect(trace.writes).toEqual([]);
  });
}
