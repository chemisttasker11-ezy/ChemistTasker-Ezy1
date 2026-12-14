import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Worker attendance fixture needs loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.fallback() : route.abort('blockedbyclient'));
});

const STATUS = '/api/v1/attendance/worker/status/';
const IDLE = { has_active_session: false, session_id: null, pharmacy_id: null, pharmacy_name: null };
const ERROR = "We couldn't check whether you're clocked in";
const clockActions = (page) => page.getByRole('button', { name: /^(Scan pharmacy QR|Clock out|Start.*break|End break)$/i });

for (const [path, actor, failure] of [
  ['/dashboard/attendance', roleUsers.pharmacist, {}],
  ['/dashboard/pharmacist/attendance', roleUsers.pharmacist, { has_active_session: 'false' }],
  ['/dashboard/otherstaff/attendance', roleUsers.otherstaff, 503],
]) {
  test(`${path} keeps failed and pending status distinct from confirmed attendance`, async ({ page }, testInfo) => {
    let reads = 0;
    const writes = [];
    let releaseRetry;
    const retryGate = new Promise(resolve => { releaseRetry = resolve; });
    await installApiFixture(page, actor, async (route, { path: apiPath, method }) => {
      if (!apiPath.startsWith('/api/v1/attendance/')) return;
      if (method !== 'GET') {
        writes.push({ method, apiPath });
        return json(route, {}, 405);
      }
      if (apiPath !== STATUS) return;
      reads++;
      if (reads === 1) return typeof failure === 'number' ? json(route, {}, failure) : json(route, failure);
      await retryGate;
      return json(route, IDLE);
    });

    try {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'My attendance' })).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === path);
      await expect(page.getByRole('heading', { name: ERROR, exact: true })).toBeVisible();
      expect(reads).toBe(1);
      await expect(page.getByText('Not clocked in', { exact: true })).toHaveCount(0);
      await expect(clockActions(page)).toHaveCount(0);

      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      if (path === '/dashboard/attendance') {
        await page.setViewportSize({ width: 320, height: 780 });
        await page.evaluate(async () => {
          document.documentElement.style.zoom = '1.3';
          await document.fonts.ready;
        });
        const card = page.getByRole('alert').filter({ has: page.getByRole('heading', { name: ERROR, exact: true }) });
        const clipped = await card.evaluate(node => [...node.querySelectorAll('h3,p,button')].some(control => {
          const bounds = control.getBoundingClientRect();
          return bounds.left < -1 || bounds.right > window.innerWidth + 1 || control.scrollWidth > control.clientWidth + 1;
        }));
        expect(clipped).toBe(false);
        if (process.env.CT_AXE_SCRIPT) {
          await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
          const findings = await card.evaluate(async node => (await window.axe.run(node, {
            runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })));
          await testInfo.attach('attendance-status-axe', { body: JSON.stringify(findings), contentType: 'application/json' });
          expect(findings).toEqual([]);
        }
        if (process.env.CT_WAVE123_ATTENDANCE_ERROR_CAPTURE) {
          await card.screenshot({ path: process.env.CT_WAVE123_ATTENDANCE_ERROR_CAPTURE, animations: 'disabled' });
        }
      }
      await retry.focus();
      await expect(retry).toBeFocused();
      await retry.press('Enter');
      await expect.poll(() => reads).toBe(2);
      await expect(page.getByRole('status', { name: 'Checking your clock-in status…' })).toBeVisible();
      await expect(clockActions(page)).toHaveCount(0);
      await expect(page.getByText('Not clocked in', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
      releaseRetry();
      await expect(page.getByRole('heading', { name: 'Clock-in status', exact: true })).toBeVisible();
      await expect(page.getByText('Not clocked in', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Scan pharmacy QR' })).toBeEnabled();
      await expect(page).toHaveURL(url => url.pathname === path);
      expect(reads).toBe(2);
      expect(writes).toEqual([]);
    } finally {
      releaseRetry();
    }
  });
}

test('healthy published shifts keep the pharmacy-local overnight hours in a UTC browser', async ({ page }) => {
  const actor = roleUsers.otherstaff;
  await installApiFixture(page, actor, async (route, { path, method }) => {
    if (method === 'GET' && path.endsWith('/attendance/roster/worker/')) return json(route, {
      worker_id: actor.id, total_shifts: 1, shifts: [{
        assignment_id: 42, period_id: 8, pharmacy_id: 101, pharmacy_name: 'Overnight Pharmacy',
        role: 'OTHER_STAFF', is_acknowledged: false, can_acknowledge: false,
        slot_date: '2027-04-04', start_time: '23:45:00', end_time: '06:15:00',
      }],
    });
  });
  await page.goto('/dashboard/otherstaff/attendance');
  await expect(page.getByText('Not clocked in', { exact: true })).toBeVisible();
  const roster = page.getByRole('region', { name: 'Published shifts' });
  await expect(roster.getByRole('heading', { name: 'Overnight Pharmacy' })).toBeVisible();
  await expect(roster.getByText(/11:45 PM – 6:15 AM \(next day\)/)).toBeVisible();
  await expect(roster.getByText('Read-only roster', { exact: true })).toBeVisible();
  if (process.env.CT_WAVE123_ATTENDANCE_CAPTURE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: process.env.CT_WAVE123_ATTENDANCE_CAPTURE, animations: 'disabled' });
  }
});
