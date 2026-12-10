import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const baseline = process.env.CT_W58_BASELINE === '1';
const communityPath = '/api/v1/community-shifts/';
const publicPath = '/api/v1/public-shifts/';
const staffRoute = (area = 'community', site = 101, role = 'pharmacist') =>
  area === 'community' ? `/dashboard/${role}/shifts/community?workspace=internal&pharmacy_id=${site}`
    : `/dashboard/${role}/shifts/public?workspace=platform`;
const pageShape = rows => ({ results: rows, count: rows.length, next: null, previous: null });
const betaMembership = { ...roleUsers.pharmacist.memberships[0], id: 712, pharmacy_id: 144, pharmacy_name: 'Bayside Health Centre' };
const row = (id, name) => ({
  id, role_needed: 'PHARMACIST', eligibility: { eligible: true }, visibility: 'LOCUM_CASUAL', employment_type: 'LOCUM',
  pharmacy_detail: { id, name, timezone: 'Australia/Brisbane' },
  slots: [{ id: 9000 + id, date: '2026-12-16', start_time: '09:00:00', end_time: '15:00:00', rate: '75.00' }],
});
const denyCopy = 'Synthetic private community denial';
const denied = page => page.getByRole('heading', { name: 'Community shifts aren’t available here', exact: true });
const outage = page => page.getByRole('heading', { name: 'Shifts did not load', exact: true });
const empty = page => page.getByRole('heading', { name: 'No open shifts right now', exact: true });
const toPublic = page => page.getByRole('button', { name: 'Open Public shifts', exact: true });
const retry = page => page.getByRole('button', { name: 'Try again', exact: true });
const defer = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; };
const getRequests = (state, path) => state.reads.filter(item => item.path === path);

async function install(page, info, options = {}) {
  const { width = 390, theme = 'light', user = roleUsers.pharmacist, verified = true, community,
    interestsDenied = false, rejectionsDenied = false } = options;
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  const origin = new URL(info.project.use.baseURL).origin;
  const reads = [], writes = [], external = [], errors = [];
  page.on('pageerror', cause => errors.push(cause.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return request.fallback();
    external.push(url.origin);
    return request.abort();
  });
  const fallback = reviewApi();
  await installApiFixture(page, user, async (route, context) => {
    const { path, method, url } = context;
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      writes.push({ path, method });
      return json(route, {}, 405);
    }
    if (method === 'GET' && /\/(pharmacist|otherstaff)\/onboarding\/me\/$/.test(path)) {
      return json(route, { verified, ahpra_verified: verified, role: user.role, role_type: 'TECHNICIAN' });
    }
    if ([communityPath, publicPath, '/api/v1/shift-interests/', '/api/v1/shift-rejections/'].includes(path)) {
      reads.push({ path, method, query: Object.fromEntries(url.searchParams) });
    }
    if (path === communityPath) return community ? community(route, url, getRequests({ reads }, path).length) : json(route, pageShape([]));
    if (path === publicPath) return json(route, pageShape([row(825, 'Public fixture relief pharmacy')]));
    if (path.endsWith('/shift-interests/') && interestsDenied) return json(route, { detail: 'Synthetic personal-interest denial' }, 403);
    if (path.endsWith('/shift-rejections/') && rejectionsDenied) return json(route, { detail: 'Synthetic rejection-list denial' }, 403);
    return fallback(route, context);
  });
  return { reads, writes, external, errors };
}

async function capture(page, info, name, target, state) {
  if (process.env.CT_W58_CAPTURE !== '1') return;
  if (target) await target.evaluate(el => window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - 175), behavior: 'instant' }));
  await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
  await info.attach(name + '-requests', { body: JSON.stringify(state), contentType: 'application/json' });
}
async function noWrites(state) {
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
  expect(state.external.filter(origin => origin !== 'https://maps.googleapis.com')).toEqual([]);
}

for (const [width, theme] of [[390, 'light'], [1440, 'dark']]) {
  test(`an exact Community 403 offers the current authorized keyboard destination at ${width} ${theme}`, async ({ page }, info) => {
    const state = await install(page, info, { width, theme, community: req => json(req, { detail: denyCopy }, 403) });
    await page.goto(staffRoute());
    if (baseline) {
      await expect(outage(page)).toBeVisible();
      await expect(retry(page)).toBeVisible();
      await capture(page, info, 'baseline-denied', outage(page), state);
      await noWrites(state);
      return;
    }
    await expect(denied(page)).toBeVisible();
    await expect(toPublic(page)).toBeVisible();
    expect(getRequests(state, communityPath)).toHaveLength(1);
    await expect(retry(page)).toHaveCount(0);
    await expect(empty(page)).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: 'Set availability', exact: true })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: 'Notification settings', exact: true })).toHaveCount(0);
    await expect(page.getByText(denyCopy)).toHaveCount(0);
    await expect(page.getByRole('tablist', { name: 'Shift lists' })).toHaveCount(0);
    await capture(page, info, 'denied', denied(page), state);
    const axe = process.env.CT_W58_AXE_JS;
    if (axe) {
      await page.addScriptTag({ path: axe });
      const issues = await denied(page).evaluate(async heading => (await window.axe.run(heading.closest('[data-ct-state="error"]'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      })).violations.map(({ id }) => id));
      expect(issues).toEqual([]);
      await info.attach('scoped-axe', { body: JSON.stringify(issues), contentType: 'application/json' });
    }
    await toPublic(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(toPublic(page)).toBeFocused();
    await expect(toPublic(page)).toHaveCSS('outline-width', '2px');
    await capture(page, info, 'keyboard', denied(page), state);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(staffRoute('public'));
    await expect(page.getByText('Public fixture relief pharmacy', { exact: true })).toBeVisible();
    expect(getRequests(state, communityPath)).toHaveLength(1);
    expect(getRequests(state, communityPath)[0].query.pharmacy).toBe('101');
    expect(getRequests(state, publicPath)).toHaveLength(1);
    expect(getRequests(state, publicPath)[0].query.pharmacy).toBeUndefined();
    await capture(page, info, 'landed', page.getByText('Public fixture relief pharmacy', { exact: true }), state);
    await noWrites(state);
  });
}

for (const [width, theme] of [[390, 'light'], [1440, 'dark']]) {
  test(`confirmed healthy Community is unchanged at ${width} ${theme}`, async ({ page }, info) => {
    const state = await install(page, info, { width, theme });
    await page.goto(staffRoute());
    await expect(empty(page)).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Set availability', exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Notification settings', exact: true })).toBeVisible();
    await capture(page, info, 'healthy-matched', empty(page), state);
    expect(getRequests(state, communityPath).map(r => r.query.pharmacy)).toEqual(['101']);
    await noWrites(state);
  });
}

test('a worker without current Platform authority goes back to their existing dashboard instead', async ({ page }, info) => {
  test.skip(baseline);
  const state = await install(page, info, { verified: false, community: req => json(req, { detail: denyCopy }, 403) });
  await page.goto(staffRoute());
  await expect(denied(page)).toBeVisible();
  await expect(toPublic(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to dashboard', exact: true }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/pharmacist/overview' && !url.searchParams.has('pharmacy_id'));
  expect(getRequests(state, communityPath)).toHaveLength(1);
  expect(getRequests(state, publicPath)).toHaveLength(0);
  await noWrites(state);
});

test('a revoked pharmacy never mounts Community; the existing verified alternate site is the only site choice', async ({ page }, info) => {
  test.skip(baseline);
  const user = { ...roleUsers.pharmacist, memberships: [
    { ...roleUsers.pharmacist.memberships[0], status: 'REVOKED', is_active: false }, betaMembership,
  ] };
  const state = await install(page, info, { user });
  await page.goto(staffRoute());
  await expect(page.getByRole('heading', { name: 'Choose a pharmacy to see Community shifts', exact: true })).toBeVisible();
  expect(getRequests(state, communityPath)).toEqual([]);
  await expect(toPublic(page)).toHaveCount(0);
  await page.getByRole('button', { name: /Select pharmacy workspace/ }).press('Enter');
  await expect(page.getByRole('menuitem', { name: /Smoke Pharmacy/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: /Bayside Health Centre/ }).press('Enter');
  await expect(page).toHaveURL(staffRoute('community', 144));
  await expect(empty(page)).toBeVisible();
  expect(getRequests(state, communityPath).map(r => r.query.pharmacy)).toEqual(['144']);
  await noWrites(state);
});

test('temporary collection outage keeps its exact-site recovery and healthy actions', async ({ page }, info) => {
  const state = await install(page, info, { community: (req, _, n) => n === 1 ? json(req, { detail: 'Fixture unavailable' }, 503) : json(req, pageShape([])) });
  await page.goto(staffRoute());
  await expect(outage(page)).toBeVisible();
  await expect(toPublic(page)).toHaveCount(0);
  await retry(page).press('Enter');
  await expect(empty(page)).toBeVisible();
  await expect(page).toHaveURL(staffRoute());
  await expect(page.getByRole('main').getByRole('button', { name: 'Set availability', exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Notification settings', exact: true })).toBeVisible();
  expect(getRequests(state, communityPath).map(r => r.query.pharmacy)).toEqual(['101', '101']);
  await capture(page, info, 'healthy-control', empty(page), state);
  await noWrites(state);
});

for (const options of [{ interestsDenied: true }, { rejectionsDenied: true }]) {
  test(`a sibling ${options.interestsDenied ? 'interest' : 'rejection'} 403 does not deny the Community collection`, async ({ page }, info) => {
    test.skip(baseline);
    const state = await install(page, info, options);
    await page.goto(staffRoute());
    await expect(outage(page)).toBeVisible();
    await expect(retry(page)).toBeVisible();
    await expect(denied(page)).toHaveCount(0);
    await expect(toPublic(page)).toHaveCount(0);
    expect(getRequests(state, communityPath)).toHaveLength(1);
    await noWrites(state);
  });
}

test('a visibly populated site does not keep old rows when the exact collection denies the changed search', async ({ page }, info) => {
  test.skip(baseline);
  const state = await install(page, info, {
    community: (req, url) => url.searchParams.get('search') ? json(req, { detail: denyCopy }, 403)
      : json(req, pageShape([row(101, 'Prior Community fixture site')])),
  });
  await page.goto(staffRoute());
  await expect(page.getByText('Prior Community fixture site', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open shift filters' }).click();
  const drawer = page.getByRole('dialog', { name: 'Shift filters' });
  await drawer.getByRole('textbox', { name: 'Search shifts' }).fill('Local fixture search');
  await expect(denied(page)).toBeVisible();
  await expect(page.getByText('Prior Community fixture site', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Shift filters' })).toHaveCount(0);
  await expect(toPublic(page)).toBeVisible();
  expect(getRequests(state, communityPath).map(r => r.query.pharmacy)).toEqual(['101','101']);
  await noWrites(state);
});

test('old site denial arriving after an actual scope switch cannot replace the current scope', async ({ page }, info) => {
  test.skip(baseline);
  const first = defer();
  const user = { ...roleUsers.pharmacist, memberships: [...roleUsers.pharmacist.memberships, betaMembership] };
  const state = await install(page, info, {
    user,
    community: async (req, url) => {
      if (url.searchParams.get('pharmacy') === '101') { await first.promise; return json(req, { detail: denyCopy }, 403); }
      return json(req, pageShape([row(144, 'Current Bayside fixture site')]));
    },
  });
  await page.goto(staffRoute());
  const oldResponse = page.waitForResponse(r => r.status() === 403 && new URL(r.url()).pathname === communityPath
    && new URL(r.url()).searchParams.get('pharmacy') === '101');
  try {
    await expect.poll(() => getRequests(state, communityPath).length).toBe(1);
    await page.getByRole('button', { name: /Select pharmacy workspace/ }).press('Enter');
    await page.getByRole('menuitem', { name: /Bayside Health Centre/ }).press('Enter');
    await expect(page).toHaveURL(staffRoute('community', 144));
    await expect(page.getByText('Current Bayside fixture site', { exact: true })).toBeVisible();
  } finally { first.resolve(); }
  await (await oldResponse).json();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText('Current Bayside fixture site', { exact: true })).toBeVisible();
  await expect(denied(page)).toHaveCount(0);
  expect(getRequests(state, communityPath).map(r => r.query.pharmacy)).toEqual(['101', '144']);
  await noWrites(state);
});
