import { expect, test } from '@playwright/test';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Requires a local production Next build with synthetic accounts');

const baseline = process.env.CT_DASHBOARD_BASELINE === '1';
const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN || 'http://127.0.0.1:43998').origin;
const accountPath = '/api/platform/users/me/';
const owner = { id: 20, first_name: 'Fixture', role: 'OWNER', email: 'owner@example.invalid' };
const manager = { ...owner, role: 'PHARMACY_MANAGER', admin_assignments: [
  { id: 1, pharmacy_id: 100, admin_level: 'OWNER' },
  { id: 18, pharmacy_id: 160, admin_level: 'ADMIN' },
  { id: 8, pharmacy_id: 140, admin_level: 'ADMIN' },
] };

async function local(page, account) {
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Dashboard gate suite requires loopback');
  const result = { reads: 0, forwards: [], blocked: [] };
  await page.route('**/*', async route => {
    const request = route.request();
    const { origin: target, pathname } = new URL(request.url());
    if (target !== origin) return route.abort();
    if (request.method() === 'GET' && pathname === accountPath) {
      result.reads += 1;
      return account(route, result.reads);
    }
    if (pathname.startsWith('/api/')) {
      result.blocked.push(`${request.method()} ${pathname}`);
      return route.fulfill({ status: 401, json: { detail: 'Synthetic signed-out response' } });
    }
    if (pathname.startsWith('/dashboard/') && request.isNavigationRequest()) {
      result.forwards.push(pathname);
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Vite destination fixture</h1>' });
    }
    if (request.method() !== 'GET') {
      result.blocked.push(`${request.method()} ${pathname}`);
      return route.abort();
    }
    return route.continue();
  });
  return result;
}

async function capture(page, main, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  const fit = await main.evaluate(node => Array.from(node.querySelectorAll('h1,p,a,button')).every(item => {
    const rect = item.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= innerWidth + 1 && item.scrollWidth <= item.clientWidth + 1;
  }));
  if (!baseline) expect(fit).toBe(true);
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const violations = await main.evaluate(node => window.axe.run(node, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    }).then(result => result.violations.map(({ id }) => id)));
    await testInfo.attach(`${name}-axe`, { body: JSON.stringify(violations), contentType: 'application/json' });
    if (!baseline) expect(violations).toEqual([]);
  }
  if (process.env.CT_DASHBOARD_EVIDENCE_DIR) {
    await page.screenshot({ path: `${process.env.CT_DASHBOARD_EVIDENCE_DIR}/${name}.png`, animations: 'disabled' });
  }
}

const widths = [{ width: 320, height: 780, zoom: 1.6 }, { width: 390, height: 844 }, { width: 1440, height: 960 }];
for (const { width, height, zoom } of widths) {
  test(`dashboard check failure and retry at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const audit = await local(page, async (route, attempt) => {
      if (attempt === 1) return route.fulfill({ status: 503, json: { detail: 'Unpublished fixture failure' } });
      await hold;
      return route.fulfill({ status: 200, json: owner });
    });
    await page.goto(origin + '/dashboard');
    if (zoom) await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading')).toHaveText(baseline ? 'Your account is temporarily unavailable.' : 'We couldn’t open your dashboard');
    await expect(main).not.toContainText('Unpublished fixture failure');
    await expect(main.getByRole('link', { name: /Request access|Contact support/ })).toHaveCount(0);
    await expect(page).toHaveURL(origin + '/dashboard');
    await capture(page, main, testInfo, `outage-${width}`);
    const retry = main.getByRole('button', { name: baseline ? 'Try again' : 'Retry dashboard' });
    if (!baseline) expect(await retry.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThan(height);
    await retry.press('Enter');
    await expect.poll(() => audit.reads).toBe(2);
    await page.keyboard.press('Enter');
    if (baseline) {
      await expect.poll(() => audit.reads).toBe(3);
    } else {
      await expect(retry).toBeFocused();
      await expect(retry).toHaveAttribute('aria-disabled', 'true');
      await expect(main.getByRole('status')).toHaveText('Checking your dashboard…');
      expect(audit.reads).toBe(2);
      if (width === 320) await capture(page, main, testInfo, 'pending-320');
    }
    release();
    await expect(page).toHaveURL(origin + '/dashboard/owner/overview');
    await expect(page.getByRole('heading', { name: 'Vite destination fixture' })).toBeVisible();
    expect(audit.forwards).toEqual(['/dashboard/owner/overview']);
    expect(audit.blocked).toEqual([]);
  });

  test(`authenticated account without an assigned workspace gets the canonical access action at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const audit = await local(page, route => route.fulfill({ status: 200, json: { ...owner, role: 'UNASSIGNED' } }));
    await page.goto(origin + '/dashboard');
    if (zoom) await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: baseline ? 'Access unavailable' : 'No dashboard has been assigned' })).toBeVisible();
    const request = main.getByRole('link', { name: baseline ? 'Request access' : 'Contact support' });
    await expect(request).toHaveAttribute('href', '/contact?request=access&path=%2Fdashboard');
    await expect(main.getByRole('button', { name: /retry|try again/i })).toHaveCount(0);
    await capture(page, main, testInfo, `unassigned-${width}`);
    if (!baseline) expect(await request.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThan(height);
    await request.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/contact' && url.searchParams.get('request') === 'access' && url.searchParams.get('path') === '/dashboard');
    expect(audit.forwards).toEqual([]);
    expect(audit.blocked).toEqual([]);
  });
}

test('signed-out Dashboard goes to canonical sign-in rather than a permission or outage screen', async ({ page }) => {
  const audit = await local(page, route => route.fulfill({ status: 401, json: { detail: 'Synthetic signed-out account' } }));
  await page.goto(origin + '/dashboard');
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/dashboard');
  expect(audit.forwards).toEqual([]);
  expect(audit.blocked.every(call => /\/api\/v1\/(?:users\/)?(?:csrf|token\/refresh)/.test(call))).toBeTruthy();
});

for (const [name, user, destination] of [
  ['assigned manager', manager, '/dashboard/admin/140/overview'],
  ['unassigned manager', { ...manager, admin_assignments: [] }, '/dashboard/admin-invitations'],
  ['verified pharmacist', { ...owner, role: 'PHARMACIST' }, '/dashboard/pharmacist/overview'],
]) {
  test(`dashboard keeps the existing destination for a synthetic ${name}`, async ({ page }) => {
    const audit = await local(page, route => route.fulfill({ status: 200, json: user }));
    await page.goto(origin + '/dashboard');
    await expect(page).toHaveURL(origin + destination);
    await expect(page.getByRole('heading', { name: 'Vite destination fixture' })).toBeVisible();
    expect(audit.forwards).toEqual([destination]);
    expect(audit.blocked).toEqual([]);
  });
}


test('persistent outage leaves recovery enabled and a working route back to ChemistTasker', async ({ page }, testInfo) => {
  test.skip(baseline, 'Final recovery-state regression');
  await page.setViewportSize({ width: 320, height: 780 });
  const audit = await local(page, route => route.fulfill({ status: 503, json: { detail: 'Unpublished fixture failure' } }));
  await page.goto(origin + '/dashboard');
  await page.evaluate(() => { document.documentElement.style.zoom = 1.6; });
  const main = page.getByRole('main');
  const retry = main.getByRole('button', { name: 'Retry dashboard' });
  await retry.press('Enter');
  await expect(main.getByRole('status')).toHaveText('The dashboard still can’t open.');
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  expect(audit.reads).toBe(2);
  await capture(page, main, testInfo, 'persistent-320');
  await page.keyboard.press('Tab');
  const home = main.getByRole('link', { name: 'Back to ChemistTasker' });
  await expect(home).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(origin + '/');
  expect(audit.forwards).toEqual([]);
  expect(audit.blocked).toEqual([]);
});
