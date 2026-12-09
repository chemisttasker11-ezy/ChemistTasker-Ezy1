import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const endpoint = '/api/v1/public-shifts/';
const site = 'Selected Fixture Pharmacy';
const listed = 'Fixture Public Posting Pharmacy';
const selectedPharmacy = { ...pharmacyRecord, id: 202, name: site, organization: 301 };
const scope = '?workspace=internal&pharmacy_id=202';
const collection = results => ({ results, count: results.length, next: null, previous: null });
const workspace = page => page.getByRole('button', { name: /^Select pharmacy workspace\. Selected Fixture Pharmacy\./i });
const currentTab = (page, list, name) => page.getByRole('tablist', { name: list }).getByRole('tab', { name, exact: true });
const empty = page => page.getByRole('heading', { name: 'No open shifts right now', exact: true });
const loading = page => page.getByRole('status', { name: 'Loading available shifts', exact: true });
const error = page => page.getByRole('heading', { name: 'Shifts did not load', exact: true });
const retry = page => page.getByRole('button', { name: 'Try again', exact: true });
const shift = {
  id: 851, role_needed: 'PHARMACIST', visibility: 'PLATFORM', employment_type: 'LOCUM',
  eligibility: { eligible: true },
  pharmacy_detail: { ...pharmacyRecord, id: 951, name: listed, timezone: 'Australia/Brisbane' },
  slots: [{ id: 861, date: '2026-12-30', start_time: '09:00:00', end_time: '17:00:00', rate: '65.00' }],
};

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const local = new URL(baseURL);
  if (local.hostname !== '127.0.0.1' || local.protocol !== 'http:') {
    throw Error('Poster Public fixtures require loopback.');
  }
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === local.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
});

async function fixture(page, role, respond) {
  const trace = { reads: [], writes: [], communityReads: [] };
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
      trace.reads.push(Object.fromEntries(url.searchParams));
      return respond(route, trace.reads.length);
    }
    if (path === '/api/v1/community-shifts/') {
      trace.communityReads.push(path);
      return json(route, collection([]));
    }
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    if (path === '/api/v1/pharmacies/') return json(route, collection([{ ...pharmacyRecord, organization: 301 }, selectedPharmacy]));
    return fallback(route, request);
  });
  return trace;
}

async function assertBrowse(page) {
  await expect(page.getByRole('heading', { name: 'Shift Centre', level: 1, exact: true })).toBeVisible();
  await expect(currentTab(page, 'Shift Centre sections', 'Public')).toHaveAttribute('aria-selected', 'true');
  await expect(currentTab(page, 'Shift lists', 'Browse')).toHaveAttribute('aria-selected', 'true');
}

for (const role of ['owner', 'organization']) {
  const base = '/dashboard/' + role + '/shifts';
  const target = base + '/public';

  test(role + ' explicit and default Public entries show genuine empty results', async ({ page }) => {
    const trace = await fixture(page, role, route => json(route, collection([])));
    for (const path of [target, base]) {
      await page.goto(path);
      await assertBrowse(page);
      await expect(empty(page)).toBeVisible();
      await expect(error(page)).toHaveCount(0);
      await expect(retry(page)).toHaveCount(0);
      await expect(page).toHaveURL(url => url.pathname === path);
    }
    expect(trace.reads).toHaveLength(2);
    expect(trace.reads[0]).toEqual(trace.reads[1]);
    expect(trace.reads[0]).toMatchObject({ page: '1', page_size: '10' });
    expect(trace.communityReads).toEqual([]);
    expect(trace.writes).toEqual([]);
  });

  test(role + ' exact Public entry retries the same existing read and keeps the selected workspace', async ({ page }, testInfo) => {
    let failFirst, completeRetry;
    const first = new Promise(resolve => { failFirst = resolve; });
    const next = new Promise(resolve => { completeRetry = resolve; });
    const trace = await fixture(page, role, async (route, attempt) => {
      if (attempt === 1) {
        await first;
        return json(route, { detail: 'Synthetic Public transport diagnostic' }, 503);
      }
      await next;
      return json(route, collection([shift]));
    });
    await page.setViewportSize({ width: 320, height: 870 });
    try {
      await page.goto(target + scope);
      await assertBrowse(page);
      await expect(workspace(page)).toBeVisible();
      await expect(loading(page)).toBeVisible();
      await expect(empty(page)).toHaveCount(0);
      failFirst();
      await expect(error(page)).toBeVisible();
      await expect(empty(page)).toHaveCount(0);
      await expect(page.getByText('Synthetic Public transport diagnostic')).toHaveCount(0);
      await page.evaluate(async () => {
        document.documentElement.style.zoom = '1.3';
        await document.fonts.ready;
      });
      expect(await retry(page).evaluate(node => {
        const bounds = node.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth + 1 && bounds.width >= 44 && bounds.height >= 44;
      })).toBe(true);
      if (process.env.CT_P4_AXE_JS) {
        await page.addScriptTag({ path: process.env.CT_P4_AXE_JS });
        const scoped = page.getByRole('tabpanel', { name: 'Browse', exact: true });
        const violations = await scoped.evaluate(async node =>
          (await window.axe.run(node, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }))
            .violations.map(violation => violation.id));
        await testInfo.attach('public-board-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
        expect(violations).toEqual([]);
      }
      await retry(page).focus();
      await expect(retry(page)).toBeFocused();
      await retry(page).press('Enter');
      await expect(loading(page)).toBeVisible();
      await expect(empty(page)).toHaveCount(0);
      await expect.poll(() => trace.reads.length).toBe(2);
      completeRetry();
      await expect(page.getByText(listed, { exact: true })).toBeVisible();
      await expect(error(page)).toHaveCount(0);
      await expect(workspace(page)).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname + url.search === target + scope);
      // The workspace indicator is preserved; public-list visibility keeps its existing server rules.
      expect(trace.reads[1]).toEqual(trace.reads[0]);
      expect(trace.reads[0]).toMatchObject({ page: '1', page_size: '10' });
      expect(trace.communityReads).toEqual([]);
      expect(trace.writes).toEqual([]);
    } finally {
      failFirst();
      completeRetry();
    }
  });
}

for (const role of ['owner', 'organization']) {
  test(role + ' bare Shifts keeps the selected workspace while browsing filtered Public results', async ({ page }) => {
    const entry = '/dashboard/' + role + '/shifts' + scope;
    const filterTerm = 'fixture training';
    const filteredName = 'Fixture filtered Public pharmacy';
    const filteredShift = { ...shift, id: 852, pharmacy_detail: { ...shift.pharmacy_detail, name: filteredName } };
    const trace = await fixture(page, role, (route, attempt) =>
      json(route, collection([attempt === 1 ? shift : filteredShift])));
    await page.setViewportSize({ width: 390, height: 870 });
    await page.goto(entry);
    await assertBrowse(page);
    await expect(workspace(page)).toBeVisible();
    await expect(page.getByText(listed, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open shift filters' }).click();
    const drawer = page.getByRole('dialog', { name: 'Shift filters' });
    await drawer.getByRole('textbox', { name: 'Search shifts' }).fill(filterTerm);
    await drawer.getByRole('button', { name: 'Close shift filters' }).click();
    await expect(page.getByText(filteredName, { exact: true })).toBeVisible();
    await expect(page.getByText(listed, { exact: true })).toHaveCount(0);
    await expect(workspace(page)).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname + url.search === entry);
    expect(trace.reads).toHaveLength(2);
    expect(trace.reads[0]).toMatchObject({ page: '1', page_size: '10', search: '' });
    expect(trace.reads[1]).toEqual({ ...trace.reads[0], search: filterTerm });
    expect(trace.communityReads).toEqual([]);
    expect(trace.writes).toEqual([]);
  });
}
