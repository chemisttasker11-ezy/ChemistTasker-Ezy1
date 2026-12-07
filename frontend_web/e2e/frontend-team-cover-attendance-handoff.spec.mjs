import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const baseline = process.env.CT_WAVE_A_BASELINE === '1';
const capture = async (page, testInfo, scene, width) => {
  if (!process.env.CT_WAVE_A_SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: testInfo.outputPath(`${scene}-${width}.png`), animations: 'disabled' });
};
test.use({ timezoneId: 'Australia/Brisbane', viewport: { width: 390, height: 920 } });
test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});
const checkCoverAccessibility = async (page) => {
  if (!process.env.CT_WAVE_A_AXE || baseline) return;
  await page.addScriptTag({ path: process.env.CT_WAVE_A_AXE });
  const issues = await page.evaluate(async () => (await window.axe.run('[aria-label="Team cover requests"]', {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
  })).violations.map(({ id, nodes }) => ({ id, elements: nodes.map(({ target }) => target) })));
  expect(issues).toEqual([]);
};
const teamCoverPath = '/attendance/roster/team-cover/';
const requester = {
  id: 72, assignment_id: 28, requester_name: 'Sofia Nightingale', own: false, kind: 'COVER',
  date: '2026-12-04', start_time: '22:00:00', end_time: '05:00:00', role: 'PHARMACIST', timezone: 'Australia/Sydney',
  status: 'PENDING', team_visible: false, can_invite: false, can_respond: true, note: null, candidates: [], invitations: [],
};
const teamBoard = (requests = [requester]) => ({
  pharmacy_id: 101, pharmacy_name: 'Sydney Night Pharmacy', can_manage: false, worker_publication_enabled: false, requests,
});
const preview = {
  request_id: requester.id, version: 'review-v1', response: null,
  snapshot: {
    pharmacy_id: 101, pharmacy_name: 'Sydney Night Pharmacy', date: requester.date,
    start_time: requester.start_time, end_time: requester.end_time, timezone: requester.timezone, role: requester.role,
    terms: { employment_type: 'PART_TIME', payroll_enabled: true, rates: { weekday: '52.00' } },
  },
};
const teamCoverLink = '/dashboard/team-cover?pharmacy_id=101';
const reviewButton = (page) => page.getByRole('button', { name: 'Review my cover terms', exact: true });

for (const [mode, width] of [['outage', 320], ['denied', 390], ['wrong pharmacy', 1440]]) {
  test(`team cover separates ${mode} from a verified empty list at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 940 });
    if (mode === 'wrong pharmacy') await page.emulateMedia({ colorScheme: 'dark' });
    const listReads = [], writes = [];
    await installApiFixture(page, roleUsers.pharmacist, (route, { path, method, url }) => {
      if (!path.includes(teamCoverPath)) return;
      if (method !== 'GET') { writes.push(path); return json(route, {}, 409); }
      listReads.push(url.searchParams.get('pharmacy_id'));
      if (listReads.length > 1) return json(route, teamBoard([]));
      if (mode === 'outage') return json(route, { detail: 'Synthetic upstream detail' }, 503);
      if (mode === 'denied') return json(route, { detail: 'Synthetic scope detail' }, 403);
      return json(route, { ...teamBoard(), pharmacy_id: 102, pharmacy_name: 'Unrelated pharmacy' });
    });
    await page.goto(teamCoverLink);
    const headline = mode === 'outage' ? 'We couldn’t load team cover for this pharmacy.'
      : mode === 'denied' ? 'Team cover isn’t available to you for this pharmacy.' : 'We couldn’t confirm the cover list for this pharmacy.';
    const before = mode === 'outage' ? 'Request failed with status 503' : mode === 'denied'
      ? 'Synthetic scope detail' : 'The pharmacy scope could not be verified.';
    await expect(page.getByRole('alert').filter({ hasText: baseline ? before : headline })).toBeVisible();
    await expect(page.getByText('No pending team cover requests.')).toHaveCount(0);
    await expect(page.getByText('Unrelated pharmacy')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await capture(page, testInfo, mode.replaceAll(' ', '-'), width);
    if (baseline) return;
    if (mode !== 'denied') await checkCoverAccessibility(page);
    await expect(page.getByText(/Synthetic (upstream|scope) detail/)).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Reload team cover' });
    if (mode === 'denied') {
      await expect(retry).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Open dashboard', exact: true })).toHaveAttribute('href', '/dashboard/pharmacist/overview');
      expect(listReads).toEqual(['101']);
    } else {
      expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await retry.press('Enter');
      await expect(page.getByText('No pending team cover requests.')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Cover requests', level: 2 })).toBeFocused();
      expect(listReads).toEqual(['101', '101']);
    }
    expect(writes).toEqual([]);
  });
}

test('an uncertain cover response does not offer a second write before checking the same board', async ({ page }, testInfo) => {
  const listReads = [], previewReads = [], writes = [];
  let accepted = false;
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method, url }) => {
    if (path.endsWith(teamCoverPath) && method === 'GET') {
      listReads.push(url.searchParams.get('pharmacy_id'));
      return json(route, teamBoard(accepted ? [{ ...requester, can_respond: false }] : [requester]));
    }
    if (!path.endsWith(`${teamCoverPath}72/`)) return;
    if (method === 'GET') { previewReads.push(path); return json(route, preview); }
    writes.push(route.request().postDataJSON());
    accepted = true;
    return json(route, { detail: 'Synthetic interrupted outcome' }, 503);
  });
  await page.goto(teamCoverLink);
  await reviewButton(page).press('Enter');
  const sheet = page.getByText('Review your cover commitment', { exact: true });
  await expect(sheet).toBeVisible();
  if (!baseline) await expect(sheet).toBeFocused();
  await expect(page.getByText('Weekday: $52.00/hour', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Accept cover and my terms' }).press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: baseline ? 'Request failed with status 503' : 'We couldn’t confirm this cover decision.' })).toBeVisible();
  expect(writes).toEqual([{ action: 'ACCEPTED', expected_version: 'review-v1' }]);
  expect(previewReads).toHaveLength(1);
  expect(listReads).toEqual(['101']);
  await capture(page, testInfo, 'uncertain-response', 390);
  if (baseline) {
    await expect(reviewButton(page)).toBeEnabled();
    return;
  }
  await expect(reviewButton(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Decline cover' })).toHaveCount(0);
  await expect(page.getByText('Cover accepted. Waiting for manager approval.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reload team cover' }).press('Enter');
  await expect(page.getByRole('article', { name: `Cover request from ${requester.requester_name}` })).toBeVisible();
  await expect(reviewButton(page)).toHaveCount(0);
  expect(listReads).toEqual(['101', '101']);
  expect(writes).toHaveLength(1);
});

test('worker receives a confirmed acknowledgement only after accepting the reviewed terms', async ({ page }) => {
  test.skip(baseline, 'Focused positive control on the patched candidate.');
  const reads = [], writes = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method, url }) => {
    if (path.endsWith(teamCoverPath)) {
      reads.push(url.searchParams.get('pharmacy_id'));
      return json(route, teamBoard(writes.length === 0 ? [requester] : [{ ...requester, can_respond: false }]));
    }
    if (!path.endsWith(`${teamCoverPath}72/`)) return;
    if (method === 'GET') return json(route, preview);
    writes.push(route.request().postDataJSON());
    return json(route, { request_id: 72, invitation_id: 31, status: 'ACCEPTED' });
  });
  await page.goto(teamCoverLink);
  await reviewButton(page).press('Enter');
  await page.getByRole('button', { name: 'Accept cover and my terms' }).press('Enter');
  await expect(page.getByText('Cover accepted. Waiting for manager approval.')).toBeVisible();
  await expect(reviewButton(page)).toHaveCount(0);
  expect(reads).toEqual(['101', '101']);
  expect(writes).toEqual([{ action: 'ACCEPTED', expected_version: 'review-v1' }]);
});

test('owner can review the exact team board inside the current roster', async ({ page }) => {
  test.skip(baseline, 'Focused positive control on the patched candidate.');
  const scopes = [], writes = [];
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/') && method === 'GET') return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/workforce/roster/workspace/') && method === 'GET') return json(route, {
      period_id: 501, status: 'DRAFT', draft_revision: 3, published_revision: 0,
      validation: { errors: [], warnings: [] }, summary: { coverage_shortfalls: 0 }, coverage_view: [],
    });
    if (!path.includes(teamCoverPath)) return;
    if (method !== 'GET') { writes.push(path); return json(route, {}, 409); }
    scopes.push(url.searchParams.get('pharmacy_id'));
    return json(route, { ...teamBoard([{ ...requester, can_respond: false, can_invite: true }]), can_manage: true });
  });
  await page.goto('/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101');
  const cover = page.getByRole('region', { name: 'Team cover requests' });
  await expect(cover.getByText('No eligible colleagues to invite right now.')).toBeVisible();
  await expect(cover.getByRole('button', { name: 'Share with team' })).toBeEnabled();
  await expect(cover.getByRole('button', { name: 'Send invitation' })).toHaveCount(0);
  await expect(cover.getByRole('button', { name: 'Review my cover terms' })).toHaveCount(0);
  expect(scopes.every(id => id === '101')).toBe(true);
  expect(scopes.length).toBeGreaterThan(0);
  expect(writes).toEqual([]);
});

const site101 = { id: 101, name: 'Sydney Night Pharmacy', state: 'NSW', resolved_timezone: 'Australia/Sydney' };
const site102 = { id: 102, name: 'Brisbane Day Pharmacy', state: 'QLD', resolved_timezone: 'Australia/Brisbane' };
const manager = { ...roleUsers.admin, admin_assignments: [101, 102].map((id, index) => ({
  ...roleUsers.admin.admin_assignments[0], id: 201 + index, pharmacy_id: id, pharmacy_name: id === 101 ? site101.name : site102.name,
  admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
})) };
const overnight = {
  provisional_id: 72, session_id: 82, worker_id: 18, worker_name: 'Overnight Cover Worker', worker_email: 'closed@example.test',
  started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T18:00:00Z', cover_type: 'UNBOOKED_LOCUM_COVER', status: 'PENDING',
};
const inverted = { ...overnight, worker_name: 'Clock Times Need Checking', provisional_id: 73, session_id: 83, ended_at: '2026-12-03T10:00:00Z' };
const pendingPath = '/attendance/manager/pending/';

test('delegated attendance opens the linked site even when a different managed site is returned first', async ({ page }, testInfo) => {
  const reads = [], writes = [];
  await installApiFixture(page, manager, (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/')) return json(route, [site102, site101]);
    if (path.endsWith(pendingPath)) {
      reads.push(url.searchParams.get('pharmacy_id'));
      return json(route, url.searchParams.get('pharmacy_id') === '101' ? [overnight, inverted] : [{ ...overnight, worker_name: 'Different site worker' }]);
    }
    if (path.includes('/attendance/') && method !== 'GET') { writes.push(path); return json(route, {}, 409); }
  });
  await page.goto('/dashboard/admin/101/attendance-reviews');
  if (baseline) {
    await expect(page.getByRole('article', { name: 'Different site worker' })).toBeVisible();
    await capture(page, testInfo, 'attendance-pinned-pharmacy', 390);
    expect(reads).toEqual(['102']);
    return;
  }
  const valid = page.getByRole('article', { name: overnight.worker_name });
  const invalid = page.getByRole('article', { name: inverted.worker_name });
  await expect(valid).toContainText(/3 Dec 2026.*10:00 pm AEDT.*4 Dec 2026.*5:00 am AEDT/i);
  await expect(valid.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
  await expect(invalid).toContainText('Check clock times');
  await expect(invalid).toContainText('Time unavailable');
  await expect(invalid).not.toContainText('needs to clock out');
  await expect(invalid.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  await expect(invalid.getByRole('button', { name: 'Clock times', exact: true })).toBeEnabled();
  await expect(page.getByText('Different site worker')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open rostered timesheets' })).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=101');
  expect(reads).toEqual(['101']);
  expect(writes).toEqual([]);
  await capture(page, testInfo, 'attendance-pinned-pharmacy', 390);
});

for (const [mode, target] of [
  ['malformed', '/dashboard/owner/attendance-reviews?pharmacy_id=1e2'],
  ['duplicate', '/dashboard/owner/attendance-reviews?pharmacy_id=101&pharmacy_id=102'],
  ['not-current', '/dashboard/admin/101/attendance-reviews'],
]) {
  test(`attendance does not fall back to another pharmacy for a ${mode} scoped link`, async ({ page }) => {
    test.skip(baseline, 'Focused regression on the patched candidate.');
    const reads = [], writes = [];
    await installApiFixture(page, mode === 'not-current' ? manager : roleUsers.owner, (route, { path, method }) => {
      if (path.endsWith('/pharmacies/')) return json(route, [site102]);
      if (path.endsWith(pendingPath)) { reads.push(path); return json(route, []); }
      if (path.includes('/attendance/') && method !== 'GET') { writes.push(path); return json(route, {}, 409); }
    });
    await page.goto(target);
    await expect(page.getByRole('heading', { name: mode === 'not-current' ? 'Attendance access is unavailable' : 'Attendance link is unavailable' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open dashboard', exact: true })).toBeEnabled();
    await expect(page.getByRole('link', { name: 'Open rostered timesheets' })).toHaveCount(0);
    expect(reads).toEqual([]);
    expect(writes).toEqual([]);
  });
}

test('owner attendance deep link reads the requested managed pharmacy, not the first managed pharmacy', async ({ page }) => {
  test.skip(baseline, 'Focused positive owner-scope control on the patched candidate.');
  const reads = [], writes = [];
  const owner = { ...roleUsers.owner, pharmacies: [site102, site101] };
  await installApiFixture(page, owner, (route, { path, method, url }) => {
    if (path.endsWith('/pharmacies/')) return json(route, [site102, site101]);
    if (path.endsWith(pendingPath)) {
      reads.push(url.searchParams.get('pharmacy_id'));
      return json(route, [overnight]);
    }
    if (path.includes('/attendance/') && method !== 'GET') { writes.push(path); return json(route, {}, 409); }
  });
  await page.goto('/dashboard/owner/attendance-reviews?pharmacy_id=101');
  await expect(page.getByRole('article', { name: overnight.worker_name })).toContainText('10:00 pm AEDT');
  await expect(page.getByRole('link', { name: 'Open rostered timesheets' })).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=101');
  expect(reads).toEqual(['101']);
  expect(writes).toEqual([]);
});
