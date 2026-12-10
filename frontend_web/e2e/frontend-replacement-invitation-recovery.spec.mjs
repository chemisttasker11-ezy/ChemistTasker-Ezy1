import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const pagePath = '/dashboard/booking-cancellation-referral';
const casesPath = '/dashboard/booking-cancellations';
const endpoint = '/api/v1/booking-cancellation-referral/';
const fixtureToken = 'fixture.payload:abC012:Synthetic-Signature';
const fixtureRead = { method: 'GET', path: endpoint, exactSyntheticToken: true };
const referral = { shift_id: 501, application_url: 'https://unused.synthetic.test/path', applied: true, already_suggested: false, can_consent: true };
const board = { bookings: [], cases: [], reliability: { qualifying_incidents: 0, warning_active: false, pending_reviews: 0 } };
const pharmacy = 'Harbour Point Community Pharmacy';
const detail = { id: 501, pharmacy_detail: { ...pharmacyRecord, name: pharmacy, timezone: 'Australia/Brisbane' },
  role_needed: 'PHARMACIST', rate_type: 'FIXED', fixed_rate: '84.00', owner_adjusted_rate: '84.00',
  slots: [{ id: 651, date: '2026-12-10', start_time: '09:00:00', end_time: '17:00:00' }],
  workload_tags: [], support_on_shift: [], published_rates_visible: true,
};
const pathFor = token => pagePath + '?token=' + encodeURIComponent(token);
const region = page => page.getByRole('region', { name: 'Replacement invitation' });
const retry = p => region(p).getByRole('button', { name: 'Retry invitation check', exact: true });
const refresh = p => region(p).getByRole('button', { name: 'Refresh invitation', exact: true });
const application = p => region(p).getByRole('link', { name: 'Review shift and apply', exact: true });
const appLink = p => region(p).getByRole('link', { name: 'Open this invitation in the app', exact: true });
const exit = p => region(p).getByRole('link', { name: 'My bookings and cases', exact: true });
const consent = p => region(p).getByRole('button', { name: 'Confirm replacement consent', exact: true });
const controlsGone = async p => {
  await expect(application(p)).toHaveCount(0);
  await expect(appLink(p)).toHaveCount(0);
  await expect(consent(p)).toHaveCount(0);
};

async function mount(page, baseURL, { width, theme, role = 'pharmacist' }, handler) {
  const facts = { reads: [], writes: [], external: [], pageErrors: [], destinations: [] };
  const app = new URL(baseURL).origin;
  const review = reviewApi();
  await page.setViewportSize({ width, height: width === 390 ? 960 : 900 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  page.on('pageerror', error => facts.pageErrors.push(error.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === app || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    facts.external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers[role], (route, req) => {
    if (req.method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(req.path)) {
      facts.writes.push(req.path);
      return json(route, { detail: 'Fixture permits only reads.' }, 405);
    }
    if (req.path === endpoint) {
      facts.reads.push({ method: req.method, path: req.path, exactSyntheticToken: req.url.searchParams.get('token') === fixtureToken });
      return handler(route, facts.reads.length);
    }
    if (req.path === '/api/v1/booking-cancellations/') {
      facts.destinations.push(req.path);
      return json(route, board);
    }
    if (req.path === '/api/v1/shifts/501/') {
      facts.destinations.push(req.path);
      return json(route, detail);
    }
    return review(route, req);
  });
  return facts;
}

async function capture(page, info, name, facts, scan = false) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(facts.writes).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.pageErrors).toEqual([]);
  if (!process.env.CT_REFERRAL_CAPTURE) return;
  if (scan && process.env.CT_REFERRAL_AXE) {
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_REFERRAL_AXE });
    const results = await page.evaluate(async () => (await window.axe.run('[aria-label="Replacement invitation"]', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
    expect(results).toEqual([]);
    await info.attach(name + '-axe', { body: JSON.stringify(results), contentType: 'application/json' });
  }
  // Never serialize the invitation query or the href to an app handoff.
  await info.attach(name + '-receipt', { body: JSON.stringify({ ...facts, pathname: new URL(page.url()).pathname }), contentType: 'application/json' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}

async function assertNoFocusRead(page) {
  const unexpected = page.waitForRequest(req => new URL(req.url()).pathname === endpoint, { timeout: 350 })
    .catch(error => { if (error.name !== 'TimeoutError') throw error; return null; });
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  expect(await unexpected).toBeNull();
}

for (const [width, theme] of [[390, 'light'], [1280, 'dark']]) {
  test(`temporary invitation read retries once by keyboard at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    let finish;
    const gate = new Promise(resolve => { finish = resolve; });
    const facts = await mount(page, baseURL, { width, theme }, async (route, attempt) => {
      if (attempt === 1) return json(route, { detail: 'Synthetic internal outage detail.' }, 503);
      await gate;
      return json(route, referral);
    });
    try {
      await page.goto(pathFor(fixtureToken));
      await expect(region(page).getByRole('heading', { name: 'Couldn’t check this invitation' })).toBeVisible();
      await controlsGone(page);
      await expect(refresh(page)).toHaveCount(0);
      await expect(region(page).getByText('Synthetic internal outage detail.')).toHaveCount(0);
      await assertNoFocusRead(page);
      expect(facts.reads).toEqual([fixtureRead]);
      await capture(page, info, 'temporary', facts, true);
      await retry(page).focus();
      await page.keyboard.press('Tab');
      await expect(exit(page)).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(retry(page)).toBeFocused();
      await expect(retry(page)).toHaveCSS('outline-width', '2px');
      await expect(retry(page).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
      await capture(page, info, 'retry-focus', facts, true);
      await page.keyboard.press('Enter');
      await expect(region(page)).toBeFocused();
      await expect(region(page).getByRole('status')).toContainText('Loading the current invitation');
      await controlsGone(page);
      finish();
      await expect(application(page)).toHaveAttribute('href', '/dashboard/pharmacist/shifts/501');
      await expect(consent(page)).toBeDisabled();
      expect(facts.reads).toEqual([fixtureRead, fixtureRead]);
      await capture(page, info, 'ready-after-retry', facts, true);
    } finally { finish(); }
  });

  test(`expired invitation only offers the authorized cases route at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { width, theme }, route => json(route, { detail: 'Synthetic private case detail.' }, 404));
    await page.goto(pathFor(fixtureToken));
    await expect(region(page).getByRole('alert')).toContainText('This replacement invitation has expired or isn’t available to your account.');
    await controlsGone(page);
    await expect(retry(page)).toHaveCount(0);
    await expect(refresh(page)).toHaveCount(0);
    await expect(region(page).getByText('Synthetic private case detail.')).toHaveCount(0);
    await assertNoFocusRead(page);
    expect(facts.reads).toEqual([fixtureRead]);
    await capture(page, info, 'expired', facts, true);
    await expect(exit(page)).toHaveAttribute('href', casesPath);
    await exit(page).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === casesPath && !url.search);
    await expect(page.getByRole('heading', { name: 'Cancellations and incidents' })).toBeVisible();
    await expect.poll(() => facts.destinations).toEqual(['/api/v1/booking-cancellations/']);
    expect(facts.writes).toEqual([]);
  });

  test(`healthy established invitation remains unchanged and keeps consent off at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, { width, theme }, route => json(route, referral));
    await page.goto(pathFor(fixtureToken));
    await expect(application(page)).toHaveAttribute('href', '/dashboard/pharmacist/shifts/501');
    await expect(consent(page)).toBeDisabled();
    const handoff = new URL(await appLink(page).getAttribute('href'), baseURL);
    expect(handoff.pathname).toBe('/mobile-checkout-return');
    expect(handoff.searchParams.get('token') === fixtureToken).toBe(true);
    await capture(page, info, 'healthy', facts);
    await application(page).click();
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/pharmacist/shifts/501' && !url.search);
    await expect.poll(() => facts.destinations).toEqual(['/api/v1/shifts/501/']);
    expect(facts.writes).toEqual([]);
  });
}

test('revocation after an authorized read removes the invitation and does not recheck on focus', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, { width: 390, theme: 'light' }, (route, attempt) => attempt === 1
    ? json(route, { ...referral, already_suggested: true })
    : json(route, { detail: 'Synthetic revoked detail' }, 403));
  await page.goto(pathFor(fixtureToken));
  await expect(region(page).getByText('The pharmacy already has your replacement suggestion.')).toBeVisible();
  await expect(application(page)).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(region(page).getByRole('alert')).toContainText('This replacement invitation has expired or isn’t available to your account.');
  await controlsGone(page);
  await expect(region(page).getByText(/pharmacy already has/)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
  await expect(refresh(page)).toHaveCount(0);
  await assertNoFocusRead(page);
  expect(facts.reads).toEqual([fixtureRead, fixtureRead]);
  await capture(page, info, 'revoked', facts, true);
});

test('an invalid invitation never reaches the API and has a local exit', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, { width: 390, theme: 'light' }, route => json(route, {}, 400));
  await page.goto(pathFor('invalid'));
  await expect(region(page).getByRole('alert')).toContainText('This replacement invitation is invalid or incomplete.');
  await controlsGone(page);
  await expect(retry(page)).toHaveCount(0);
  await expect(exit(page)).toHaveAttribute('href', casesPath);
  await assertNoFocusRead(page);
  expect(facts.reads).toEqual([]);
  await capture(page, info, 'invalid', facts, true);
});
