import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const NOTICE = '/api/v1/attendance/kiosk/notice-code/';
const PAIRING = '/kiosk-link?authorization_id=901337';
const PLACEHOLDER = 'SYNTHETIC-NOT-A-CODE';
const outcome = (page) => page.getByRole('status');
const retry = (page) => page.getByRole('button', { name: 'Try again' });
const payload = (expiresIn) => ({
  code: PLACEHOLDER,
  pharmacy_id: 101,
  expires_at: new Date(Date.now() + expiresIn).toISOString(),
});

test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Notice fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.fallback() : route.abort('blockedbyclient'));
});

async function fixture(page, actor, response) {
  const reads = [], writes = [];
  await installApiFixture(page, actor, (route, { path, method, url }) => {
    if (path.startsWith('/api/v1/attendance/') && method !== 'GET') {
      writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (method === 'GET' && path === '/api/v1/owner/onboarding/me/') return json(route, { id: 44, completed: true });
    if (method === 'GET' && path === '/api/v1/pharmacies/' && url.searchParams.has('page')) {
      return json(route, { count: 0, results: [], next: null, previous: null });
    }
    if (path !== NOTICE) return;
    reads.push([method, url.searchParams.get('kind'), url.searchParams.get('authorization_id')]);
    return response(route, reads.length);
  });
  return { reads, writes };
}

test('pairing retry reads the same notice once after a temporary error', async ({ page }, testInfo) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { reads, writes } = await fixture(page, roleUsers.owner, async (route, count) => {
    if (count === 1) return json(route, {}, 503);
    await gate;
    return json(route, payload(120_000));
  });
  try {
    await page.goto(PAIRING);
    await expect(outcome(page)).toHaveText('We couldn’t check your code right now.');
    await expect(page.getByText(PLACEHOLDER)).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 780 });
    await page.evaluate(async () => { document.documentElement.style.zoom = '1.3'; await document.fonts.ready; });
    const main = page.getByRole('main').filter({ has: outcome(page) });
    const fits = await main.evaluate(el => [...el.querySelectorAll('h1,p,button,a')].every(node => {
      const rect = node.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= window.innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
    }));
    expect(fits).toBe(true);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await main.evaluate(async node => (await window.axe.run(node, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      })).violations.map(row => row.id));
      await testInfo.attach('kiosk-notice-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
      expect(violations).toEqual([]);
    }
    if (process.env.CT_WAVE125_NOTICE_ERROR_CAPTURE) {
      await main.screenshot({ path: process.env.CT_WAVE125_NOTICE_ERROR_CAPTURE, animations: 'disabled' });
    }
    await retry(page).focus();
    await expect(retry(page)).toBeFocused();
    await retry(page).press('Enter');
    await expect(outcome(page)).toHaveText('Loading code…');
    await expect(retry(page)).toHaveCount(0);
    await expect.poll(() => reads.length).toBe(2);
    release();
    await expect(page.getByText(PLACEHOLDER, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname + url.search === PAIRING);
    expect(reads).toEqual([['GET','pairing','901337'], ['GET','pairing','901337']]);
    expect(writes).toEqual([]);
  } finally {
    release();
  }
});

test('missing pairing notice goes to the existing My Pharmacies without an invalid API request', async ({ page }) => {
  const { reads, writes } = await fixture(page, roleUsers.owner, route => json(route, {}, 400));
  await page.goto('/kiosk-link');
  await expect(outcome(page)).toHaveText('This code is unavailable or has expired.');
  await expect(retry(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Open My Pharmacies' }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/manage-pharmacies/my-pharmacies');
  await expect(page.getByRole('heading', { name: 'My Pharmacies', exact: true })).toBeVisible();
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

test('expired PIN notice never shows the placeholder and returns to actual My attendance', async ({ page }) => {
  const { reads, writes } = await fixture(page, roleUsers.pharmacist, route => json(route, payload(-5_000)));
  await page.goto('/attendance-pin');
  await expect(outcome(page)).toHaveText('This code has expired.');
  await expect(page.getByText(PLACEHOLDER)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Open My attendance' }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/attendance');
  await expect(page.getByRole('heading', { name: 'My attendance' })).toBeVisible();
  expect(reads).toEqual([['GET','pin',null]]);
  expect(writes).toEqual([]);
});

test('authoritatively missing PIN notice offers attendance rather than retrying a 404', async ({ page }) => {
  const { reads, writes } = await fixture(page, roleUsers.otherstaff, route => json(route, {}, 404));
  await page.goto('/attendance-pin');
  await expect(outcome(page)).toHaveText('This code is unavailable or has expired.');
  await expect(page.getByRole('link', { name: 'Open My attendance' })).toHaveAttribute('href', '/dashboard/attendance');
  await expect(retry(page)).toHaveCount(0);
  expect(reads).toEqual([['GET','pin',null]]);
  expect(writes).toEqual([]);
});

test('healthy notice keeps its simple title and displayed synthetic value', async ({ page }) => {
  const { reads, writes } = await fixture(page, roleUsers.owner, route => json(route, payload(120_000)));
  await page.goto(PAIRING);
  await expect(page.getByRole('heading', { name: 'Kiosk pairing code' })).toBeVisible();
  await expect(page.getByText(PLACEHOLDER, { exact: true })).toBeVisible();
  if (process.env.CT_WAVE125_NOTICE_CAPTURE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: process.env.CT_WAVE125_NOTICE_CAPTURE, animations: 'disabled' });
  }
  expect(reads).toEqual([['GET','pairing','901337']]);
  expect(writes).toEqual([]);
});
