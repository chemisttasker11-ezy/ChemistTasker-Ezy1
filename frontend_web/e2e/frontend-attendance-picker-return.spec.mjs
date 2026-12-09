import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const harbour = { id: 101, name: 'Harbour Night Pharmacy', state: 'NSW', organization: 301, resolved_timezone: 'Australia/Sydney' };
const river = { id: 102, name: 'River Day Pharmacy', state: 'QLD', organization: 301, resolved_timezone: 'Australia/Brisbane' };
const row = {
  provisional_id: 72, session_id: 82, worker_id: 18, worker_name: 'Harbour Cover Worker',
  worker_email: 'cover@example.test', source_pharmacy_name: null,
  started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T14:30:00Z',
  cover_type: 'UNROSTERED_LOCAL', status: 'PENDING',
};
const routeFor = role => `/dashboard/${role}/manage-pharmacies/attendance-reviews`;
const roleFor = role => {
  const user = roleUsers[role];
  return { ...user, pharmacies: [harbour, river], memberships: user.memberships.map(membership => ({
    ...membership, capabilities: ['manage_roster', 'manage_staff'], pharmacies: [harbour, river],
  })) };
};
const picker = page => page.getByRole('combobox', { name: 'Pharmacy', exact: true });
const timesheetLink = page => page.getByRole('link', { name: 'Open rostered timesheets', exact: true });
const choosePharmacy = async (page, name) => {
  await picker(page).press('Enter');
  await page.getByRole('option', { name, exact: true }).press('Enter');
};
async function fixture(page, baseURL, role, available = () => [harbour, river]) {
  const queueReads = [], periodReads = [], writes = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.continue() : route.abort());
  await installApiFixture(page, roleFor(role), (route, { method, path, url }) => {
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (method !== 'GET' && /\/(attendance|workforce)\//.test(path)) {
      writes.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, available());
    if (path.endsWith('/attendance/manager/pending/')) {
      const pharmacy = url.searchParams.get('pharmacy_id');
      queueReads.push(pharmacy);
      if (pharmacy === '101') return json(route, [row]);
      if (pharmacy === '102') return json(route, []);
      return json(route, { detail: 'Unexpected scope' }, 422);
    }
    if (path.endsWith('/workforce/timesheet-periods/')) {
      periodReads.push(url.searchParams.get('pharmacy_id'));
      return json(route, []);
    }
  });
  return { queueReads, periodReads, writes };
}
async function walkToTimesheets(page, path, onSelected) {
  await page.goto(path);
  await expect(page.getByRole('article', { name: row.worker_name })).toBeVisible();
  await choosePharmacy(page, river.name);
  await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toBeVisible();
  await expect(timesheetLink(page)).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=102');
  await onSelected?.();
  await timesheetLink(page).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/workforce\/timesheets\?pharmacy_id=102$/);
  await expect(page.getByRole('heading', { name: 'Timesheets', level: 1 })).toBeVisible();
}
test.use({ timezoneId: 'Australia/Brisbane', locale: 'en-AU', reducedMotion: 'reduce' });

for (const [width, scheme] of [[390, 'light'], [1440, 'dark']]) {
  const role = 'organization';
  test(`${role} returns from the selected pharmacy's rostered timesheets to its same queue at ${width}px`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 950 });
    await page.emulateMedia({ colorScheme: scheme });
    const path = routeFor(role);
    const { queueReads, periodReads, writes } = await fixture(page, baseURL, role);
    await walkToTimesheets(page, path, async () => {
      if (process.env.CT_ATTENDANCE_RETURN_SHOTS) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: info.outputPath(`${role}-selected-before-${width}.png`), animations: 'disabled' });
      }
    });
    await expect.poll(() => periodReads).toEqual(['102']);
    await page.goBack();
    await expect(page).toHaveURL(`${baseURL}${path}?workspace=internal`);
    await expect(picker(page)).toContainText(river.name);
    await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toBeVisible();
    await expect(page.getByRole('article', { name: row.worker_name })).toHaveCount(0);
    await expect(timesheetLink(page)).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=102');
    expect(queueReads).toEqual(['101', '102', '102']);
    expect(writes).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    if (process.env.CT_ATTENDANCE_RETURN_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath(`${role}-selected-${width}.png`), animations: 'disabled' });
    }
    // Returning to the same site doesn't turn a user's picker selection into a deep link.
    await choosePharmacy(page, harbour.name);
    await expect(page.getByRole('article', { name: row.worker_name })).toBeVisible();
    expect(queueReads).toEqual(['101', '102', '102', '101']);
    expect(writes).toEqual([]);
  });
}

test('a returned selection removed from the workspace does not open another queue automatically', async ({ page, baseURL }) => {
  let available = [harbour, river];
  const { queueReads, writes } = await fixture(page, baseURL, 'organization', () => available);
  await walkToTimesheets(page, routeFor('organization'));
  available = [harbour];
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Attendance access is unavailable' })).toBeVisible();
  await expect(page.getByRole('article', { name: row.worker_name })).toHaveCount(0);
  await expect(timesheetLink(page)).toHaveCount(0);
  expect(queueReads).toEqual(['101', '102']);
  await choosePharmacy(page, harbour.name);
  await expect(page.getByRole('article', { name: row.worker_name })).toBeVisible();
  expect(queueReads).toEqual(['101', '102', '101']);
  expect(writes).toEqual([]);
});

test('owner preserves the explicit pharmacy selection from the shell through Timesheets and Back', async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 390, height: 950 });
  const path = routeFor('owner');
  const { queueReads, periodReads, writes } = await fixture(page, baseURL, 'owner');
  await page.goto(`${path}?workspace=internal&pharmacy_id=101`);
  await expect(page.getByRole('article', { name: row.worker_name })).toBeVisible();
  await page.getByRole('button', { name: /Select pharmacy workspace.*Harbour Night Pharmacy/ }).click();
  await page.getByRole('menuitem', { name: /River Day Pharmacy/ }).click();
  const selectedPath = `${path}?workspace=internal&pharmacy_id=102`;
  await expect(page).toHaveURL(`${baseURL}${selectedPath}`);
  await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toBeVisible();
  await expect(picker(page)).toHaveCount(0);
  await timesheetLink(page).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/workforce\/timesheets\?pharmacy_id=102$/);
  await expect.poll(() => periodReads).toEqual(['102']);
  await page.goBack();
  await expect(page).toHaveURL(`${baseURL}${selectedPath}`);
  await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toBeVisible();
  await expect(picker(page)).toHaveCount(0);
  expect(queueReads).toEqual(['101', '102', '102']);
  expect(writes).toEqual([]);
  if (process.env.CT_ATTENDANCE_RETURN_SHOTS) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('owner-pinned-return-390.png'), animations: 'disabled' });
  }
});
