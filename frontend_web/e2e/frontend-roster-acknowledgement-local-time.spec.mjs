import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const roster = '/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101';
const reportPath = '/api/v1/attendance/roster/acknowledgements/502/';
const instants = [
  ['Before the NSW clock goes back', '2027-04-03T15:30:00Z'],
  ['After the NSW clock goes back', '2027-04-03T16:30:00Z'],
  ['Before the NSW clock goes forward', '2027-10-02T15:59:00Z'],
  ['After the NSW clock goes forward', '2027-10-02T16:01:00Z'],
  ['Near pharmacy midnight', '2027-12-10T13:15:00Z'],
];
const zonedCases = [
  ['Australia/Sydney', [
    'Sun, 4 Apr 2027, 2:30 am AEDT',
    'Sun, 4 Apr 2027, 2:30 am AEST',
    'Sun, 3 Oct 2027, 1:59 am AEST',
    'Sun, 3 Oct 2027, 3:01 am AEDT',
    'Sat, 11 Dec 2027, 12:15 am AEDT',
  ]],
  ['Australia/Brisbane', [
    'Sun, 4 Apr 2027, 1:30 am AEST',
    'Sun, 4 Apr 2027, 2:30 am AEST',
    'Sun, 3 Oct 2027, 1:59 am AEST',
    'Sun, 3 Oct 2027, 2:01 am AEST',
    'Fri, 10 Dec 2027, 11:15 pm AEST',
  ]],
];
const unavailable = 'Pharmacy-local time unavailable';

async function openReport(page, baseURL, zone) {
  const reportReads = [], rosterWrites = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
  await page.clock.setFixedTime(new Date('2027-12-10T14:00:00Z'));
  await installApiFixture(page, roleUsers.owner, (route, { path, method }) => {
    if (method !== 'GET' && /\/attendance\/roster\//.test(path)) {
      rosterWrites.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/attendance/roster/period/')) return json(route, {
      period_id: 502, pharmacy_id: 101, week_start: '2027-12-06', week_end: '2027-12-12', draft_revision: 3,
      published_revision: 3, status: 'PUBLISHED', published_at: '2027-12-03T22:00:00Z',
      published_by: 'Synthetic roster manager', total_assignments: 8,
      assignments: [], vacant_slots: [], staff_view: [], stacked_view: [],
    });
    if (path !== reportPath) return undefined;
    reportReads.push(path);
    return json(route, {
      period_id: 502, week_start: '2027-12-06', status: 'PUBLISHED',
      ...(zone === undefined ? {} : { pharmacy_timezone: zone }),
      total_workers: 8, acknowledged_count: 7, pending_count: 1,
      workers: [
        ...instants.map(([name, acknowledged_at], index) => ({
          id: index + 100, name, role: 'PHARMACIST', shift_count: 1, is_acknowledged: true, acknowledged_at,
          notes: index === 0 ? 'Synthetic note kept intact' : '',
        })),
        { id: 201, name: 'Missing timestamp', role: 'PHARMACIST', shift_count: 1, is_acknowledged: true, acknowledged_at: null, notes: '' },
        { id: 202, name: 'Offset-less timestamp', role: 'PHARMACIST', shift_count: 1, is_acknowledged: true, acknowledged_at: '2027-12-10T13:15:00', notes: '' },
        { id: 203, name: 'Awaiting confirmation', role: 'PHARMACIST', shift_count: 1, is_acknowledged: false, acknowledged_at: null, notes: '' },
      ],
    });
  });
  await page.goto(roster);
  const staffStatus = page.getByRole('region', { name: 'Weekly roster planning' }).getByRole('button', { name: 'Staff Status' });
  await expect(staffStatus).toBeEnabled();
  await staffStatus.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Staff Shift Acknowledgements')).toBeVisible();
  await expect(dialog.getByText('Rostered Staff', { exact: true }).locator('..')).toContainText('8');
  await expect(dialog.getByText('Confirmed', { exact: true }).locator('..')).toContainText('7');
  await expect(dialog.getByText('Pending', { exact: true }).locator('..')).toContainText('1');
  await expect(dialog.getByText('Pending Confirmation', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Synthetic note kept intact/)).toBeVisible();
  expect(reportReads).toEqual([reportPath]);
  expect(rosterWrites).toEqual([]);
  return dialog;
}

function row(dialog, name) {
  return dialog.getByRole('listitem').filter({ hasText: name });
}

test.use({ timezoneId: 'America/Los_Angeles', viewport: { width: 390, height: 960 } });

for (const [zone, expected] of zonedCases) {
  test(`staff acknowledgements use ${zone}, not the browser, across clock changes and midnight`, async ({ page, baseURL }) => {
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('America/Los_Angeles');
    const dialog = await openReport(page, baseURL, zone);
    for (const [[name], value] of instants.map((instant, index) => [instant, expected[index]])) {
      await expect(row(dialog, name).getByText(value, { exact: true })).toBeVisible();
    }
    await expect(row(dialog, 'Missing timestamp').getByText(unavailable, { exact: true })).toBeVisible();
    await expect(row(dialog, 'Offset-less timestamp').getByText(unavailable, { exact: true })).toBeVisible();
    await expect(row(dialog, 'Awaiting confirmation').getByText(unavailable, { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(dialog).toHaveCount(0);
  });
}

for (const [label, zone] of [['older response', undefined], ['null zone', null], ['invalid zone', 'Australia/Unknown']]) {
  test(`staff acknowledgements retain confirmation without inventing a time for ${label}`, async ({ page, baseURL }) => {
    const dialog = await openReport(page, baseURL, zone);
    await expect(dialog.getByText(unavailable, { exact: true })).toHaveCount(7);
    await expect(dialog.getByText('Acknowledged', { exact: true })).toHaveCount(7);
    await expect(row(dialog, 'Awaiting confirmation').getByText(unavailable, { exact: true })).toHaveCount(0);
  });
}

test('a held report and a wrong-period response cannot appear after selecting another pharmacy', async ({ page, baseURL }) => {
  const secondSite = { id: 102, name: 'Second synthetic pharmacy' };
  const owner = {
    ...roleUsers.owner,
    pharmacies: [...roleUsers.owner.pharmacies, secondSite],
    memberships: [...roleUsers.owner.memberships,
      { id: 1021, pharmacy_id: 102, pharmacy_name: secondSite.name, role: 'OWNER', status: 'ACCEPTED', is_active: true }],
  };
  const week = '2027-12-06';
  const reads = [], writes = [];
  let releaseOldReport;
  const heldOldReport = new Promise(resolve => { releaseOldReport = resolve; });
  const secondReportPath = '/api/v1/attendance/roster/acknowledgements/503/';
  const response = (periodId, zone, name) => ({
    period_id: periodId, week_start: week, status: 'PUBLISHED', pharmacy_timezone: zone,
    total_workers: 1, acknowledged_count: 1, pending_count: 0,
    workers: [{ id: periodId, name, role: 'PHARMACIST', shift_count: 1, is_acknowledged: true,
      acknowledged_at: '2027-12-10T13:15:00Z', notes: '' }],
  });

  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
  await page.clock.setFixedTime(new Date('2027-12-10T14:00:00Z'));
  await installApiFixture(page, owner, async (route, { path, method, url }) => {
    if (method !== 'GET' && /\/attendance\/roster\//.test(path)) {
      writes.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, owner.pharmacies);
    if (path.endsWith('/attendance/roster/period/')) return json(route, {
      period_id: url.searchParams.get('pharmacy_id') === '102' ? 503 : 502,
      pharmacy_id: Number(url.searchParams.get('pharmacy_id')),
      week_start: url.searchParams.get('week_start'), week_end: '2027-12-12',
      draft_revision: 3, published_revision: 3, status: 'PUBLISHED',
      published_at: '2027-12-03T22:00:00Z', total_assignments: 1,
      assignments: [], vacant_slots: [], staff_view: [], stacked_view: [],
    });
    if (path === reportPath) {
      reads.push(path);
      await heldOldReport;
      return json(route, response(502, 'Australia/Sydney', 'Retired first pharmacy worker'));
    }
    if (path === secondReportPath) {
      reads.push(path);
      return json(route, reads.filter(read => read === path).length === 1
        ? response(502, 'Australia/Sydney', 'Wrong-period worker')
        : response(503, 'Australia/Brisbane', 'Current second pharmacy worker'));
    }
    return undefined;
  });

  await page.goto(roster);
  const status = page.getByRole('region', { name: 'Weekly roster planning' }).getByRole('button', { name: 'Staff Status' });
  await expect(status).toBeEnabled();
  await status.press('Enter');
  await expect.poll(() => reads).toEqual([reportPath]);

  const nextPharmacy = page.getByRole('tab', { name: secondSite.name });
  await nextPharmacy.click();
  await expect(nextPharmacy).toHaveAttribute('aria-selected', 'true');
  await expect(status).toBeEnabled();
  await status.press('Enter');
  await expect(page.getByText('Couldn’t verify this roster report. Open Staff Status to try again.')).toBeVisible();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCount(0);

  await status.press('Enter');
  await expect(dialog.getByText('Current second pharmacy worker')).toBeVisible();
  await expect(dialog.getByText('Fri, 10 Dec 2027, 11:15 pm AEST', { exact: true })).toBeVisible();
  const lateResponse = page.waitForResponse(res => new URL(res.url()).pathname === reportPath);
  releaseOldReport();
  await lateResponse;
  await expect(dialog.getByText('Current second pharmacy worker')).toBeVisible();
  await expect(dialog.getByText('Retired first pharmacy worker')).toHaveCount(0);
  await expect(dialog.getByText('Wrong-period worker')).toHaveCount(0);
  await expect(dialog.getByText(/AEDT/)).toHaveCount(0);
  expect(reads).toEqual([reportPath, secondReportPath, secondReportPath]);
  expect(writes).toEqual([]);
});

test('a weekly period returned for another pharmacy does not authorize a staff report read', async ({ page, baseURL }) => {
  const reads = [], writes = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
  await page.clock.setFixedTime(new Date('2027-12-10T14:00:00Z'));
  await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
    if (method !== 'GET' && /\/attendance\/roster\//.test(path)) {
      writes.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/attendance/roster/period/')) return json(route, {
      period_id: 502, pharmacy_id: 102, week_start: url.searchParams.get('week_start'), week_end: '2027-12-12',
      draft_revision: 3, published_revision: 3, status: 'PUBLISHED',
      published_at: '2027-12-03T22:00:00Z', total_assignments: 1,
      assignments: [], vacant_slots: [], staff_view: [], stacked_view: [],
    });
    if (path === reportPath) {
      reads.push(path);
      return json(route, { detail: 'Wrong pharmacy period' }, 403);
    }
    return undefined;
  });
  const periodRead = page.waitForResponse(res => {
    const url = new URL(res.url());
    return url.pathname.endsWith('/attendance/roster/period/') && url.searchParams.get('pharmacy_id') === '101';
  });
  await page.goto(roster);
  await periodRead;
  const status = page.getByRole('region', { name: 'Weekly roster planning' }).getByRole('button', { name: 'Staff Status' });
  await expect(status).toBeDisabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});
