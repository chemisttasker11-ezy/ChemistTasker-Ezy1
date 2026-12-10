import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

function luminance(rgb) {
  const linear = rgb.slice(0, 3).map(byte => {
    const value = byte / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

async function textContrast(locator) {
  const { foreground, background } = await locator.evaluate(node => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const rgba = value => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b, alpha / 255];
    };
    const layers = [];
    for (let element = node; element; element = element.parentElement) {
      const colour = rgba(getComputedStyle(element).backgroundColor);
      layers.push(colour);
      if (colour[3] === 1) break;
    }
    return {
      foreground: rgba(getComputedStyle(node).color),
      background: layers.reduceRight((base, [r, g, b, alpha]) =>
        [r, g, b].map((channel, i) => alpha * channel + (1 - alpha) * base[i]), [255, 255, 255]),
    };
  });
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));
  return (light + 0.05) / (dark + 0.05);
}

for (const mode of ['light', 'dark']) test(`owner can read and operate roster planning in ${mode} on narrow and desktop layouts`, async ({ page }, testInfo) => {
  const periodReads = [];
  const commands = [];
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), mode);
  await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
    if (method !== 'GET' && /\/(attendance\/roster|workforce\/roster)\//.test(path)) commands.push(path);
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, roleUsers.owner.pharmacies);
    if (method === 'GET' && path.endsWith('/attendance/roster/period/')) {
      const week = url.searchParams.get('week_start');
      periodReads.push({ week, pharmacy: url.searchParams.get('pharmacy_id') });
      const isPublished = week === '2026-12-07';
      const shift = {
        slot_id: 13, assignment_id: 31, date: week, start_time: '09:00', end_time: '17:00',
        hours: 8, role: 'PHARMACIST', editable: !isPublished,
      };
      const worker = { worker_id: 71, worker_name: 'Roster fixture worker' };
      return json(route, {
        period_id: isPublished ? 502 : 501, draft_revision: 3, published_revision: isPublished ? 3 : 0,
        status: isPublished ? 'PUBLISHED' : 'DRAFT', total_assignments: isPublished ? 1 : 0,
        published_at: isPublished ? '2026-12-01T08:00:00+10:00' : null, published_by: isPublished ? 'Roster manager' : null,
        staff_view: isPublished ? [{
          ...worker, role: 'PHARMACIST', total_shifts: 1, total_hours: 8, shifts: [shift],
        }] : [],
        stacked_view: isPublished ? [{
          date: week, total_shifts: 1, vacant_count: 0, shifts: [{ ...shift, ...worker, type: 'ASSIGNED' }],
        }] : [],
        vacant_slots: [],
      });
    }
  });

  await page.setViewportSize({ width: 390, height: 960 });
  await page.goto('/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101');
  await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
  const masthead = page.locator('[data-ct-dashboard-masthead]');
  await expect(masthead).toBeVisible();
  const channel = await masthead.evaluate(node => Number(getComputedStyle(node).backgroundColor.match(/\d+/)?.[0]));
  if (mode === 'dark') {
    expect(channel).toBeLessThan(80);
    // Owner 2026-12-10: the dark masthead shows the light-on-dark logo, not the navy logo on a white plate.
    await expect(masthead.getByRole('link', { name: 'ChemistTasker home' }).getByRole('img', { name: 'ChemistTasker' })).toHaveAttribute('src', /chemisttasker-logo-on-dark/);
  } else {
    expect(channel).toBeGreaterThan(220);
  }
  const title = page.getByRole('heading', { name: 'Workforce roster', level: 1 });
  const summary = page.getByRole('region', { name: 'Weekly roster snapshot' });
  const toolbar = page.getByRole('region', { name: 'Weekly roster planning' });
  const titleDate = toolbar.getByRole('heading', { name: /Nov 30.*Dec 6/ });
  const tabs = toolbar.getByRole('group', { name: 'Roster view' });
  const selectedLocation = page.getByRole('tab', { name: 'Smoke Pharmacy' });
  const draft = toolbar.getByText('DRAFT (HIDDEN)', { exact: true });
  await expect(toolbar.getByText('0 shifts scheduled')).toBeVisible();
  await expect(summary.getByText(/Nothing scheduled in this week/)).toBeVisible();
  await expect(selectedLocation).toHaveAttribute('aria-selected', 'true');

  for (const width of [320, 390, 680, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    for (const control of [toolbar.getByRole('button', { name: 'Next roster week' }), ...await tabs.getByRole('button').all()]) {
      const box = await control.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    for (const label of [title, selectedLocation, titleDate, draft, tabs.getByRole('button', { pressed: true })]) {
      expect(await textContrast(label)).toBeGreaterThanOrEqual(4.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 1440) {
      const staffTable = page.getByRole('table', { name: 'Weekly staff schedule' });
      for (const label of [staffTable.getByRole('columnheader', { name: 'Team Member' }),
        staffTable.getByText('MON', { exact: true }), staffTable.getByText('THU', { exact: true })]) {
        expect(await textContrast(label)).toBeGreaterThanOrEqual(4.5);
      }
      await expect(staffTable.getByText('No team members to show for this week.')).toBeVisible();
      const scroller = page.getByRole('region', { name: 'Scrollable weekly staff schedule' });
      await scroller.press('ArrowRight');
      await expect.poll(() => scroller.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    }
    if (width === 390 || width === 1440) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`roster-${mode}-${width}.png`), animations: 'disabled' });
      await toolbar.screenshot({ path: testInfo.outputPath(`roster-controls-${mode}-${width}.png`), animations: 'disabled' });
    }
  }

  const dayByDay = tabs.getByRole('button', { name: 'Day by day' });
  await dayByDay.press('Enter');
  await expect(dayByDay).toHaveAttribute('aria-pressed', 'true');
  await expect(tabs.getByRole('button', { pressed: true })).toHaveCount(1);
  await expect(dayByDay).toHaveCSS('outline-width', '2px');
  const daily = page.getByRole('region', { name: 'Day-by-day roster planner' });
  const dailyHeading = daily.getByRole('heading', { name: 'Monday 30 Nov' });
  await expect(dailyHeading).toBeVisible();
  expect(await textContrast(dailyHeading)).toBeGreaterThanOrEqual(4.5);
  await tabs.getByRole('button', { name: 'Calendar', exact: true }).press('Enter');
  const layout = page.getByRole('group', { name: 'Calendar layout' });
  await expect(layout.getByRole('button', { name: 'Horizontal grid' })).toHaveAttribute('aria-pressed', 'true');
  const horizontal = page.getByRole('region', { name: 'Horizontal roster calendar' });
  const timeline = horizontal.getByRole('region', { name: 'Scrollable roster timeline' });
  await page.setViewportSize({ width: 390, height: 960 });
  const calendarHeader = timeline.getByText('Day / Date', { exact: true });
  expect(await textContrast(calendarHeader)).toBeGreaterThanOrEqual(4.5);
  expect(await textContrast(timeline.getByText('Today', { exact: true }))).toBeGreaterThanOrEqual(4.5);
  expect(await textContrast(horizontal.getByText('Pharmacist', { exact: true }))).toBeGreaterThanOrEqual(4.5);
  const range = horizontal.getByRole('group', { name: 'Calendar time range' });
  await range.getByRole('button', { name: 'Full 24 hours' }).press('Enter');
  await expect(range.getByRole('button', { name: 'Full 24 hours' })).toHaveAttribute('aria-pressed', 'true');
  await expect(range.getByRole('button', { pressed: true })).toHaveCount(1);
  await timeline.press('ArrowRight');
  await expect.poll(() => timeline.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await horizontal.screenshot({ path: testInfo.outputPath(`roster-timeline-${mode}-390.png`), animations: 'disabled' });
  await page.setViewportSize({ width: 1440, height: 960 });
  await horizontal.screenshot({ path: testInfo.outputPath(`roster-timeline-${mode}-1440.png`), animations: 'disabled' });
  await layout.getByRole('button', { name: 'Classic view' }).press('Enter');
  await expect(layout.getByRole('button', { name: 'Classic view' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('combobox', { name: 'Filter by Role' })).toBeVisible();
  await toolbar.getByRole('button', { name: 'Next roster week' }).press('Enter');
  const published = toolbar.getByText('PUBLISHED', { exact: true });
  await expect(published).toBeVisible();
  expect(await textContrast(published)).toBeGreaterThanOrEqual(4.5);
  await expect(toolbar.getByText('1 shift scheduled')).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Unpublish whole week' })).toBeEnabled();
  await dayByDay.press('Enter');
  const assignedWorker = daily.getByText('Roster fixture worker', { exact: true });
  await expect(assignedWorker).toBeVisible();
  expect(await textContrast(assignedWorker)).toBeGreaterThanOrEqual(4.5);
  await expect(daily.getByRole('button', { name: 'Add draft shift for Monday 7 Dec' })).toBeDisabled();
  await tabs.getByRole('button', { name: 'Week by staff' }).press('Enter');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    const search = page.getByRole('textbox', { name: 'Search team members' });
    await search.fill('Not in this roster');
    const clear = page.getByRole('button', { name: 'Clear filters' });
    await expect(clear).toBeVisible();
    await clear.press('Enter');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(clear).toBeHidden();
    await expect(page.getByText('Roster fixture worker', { exact: true }).filter({ visible: true })).toBeVisible();
  }
  await toolbar.getByRole('button', { name: 'This week' }).press('Enter');
  await expect(draft).toBeVisible();
  expect(periodReads).toEqual(expect.arrayContaining([
    { week: '2026-11-30', pharmacy: '101' }, { week: '2026-12-07', pharmacy: '101' },
  ]));
  expect(commands).toEqual([]);
});

test('weekly overview never reads as empty after a failed roster read', async ({ page }) => {
  let unavailable = true;
  const reads = [];
  const mutations = [];
  await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, roleUsers.owner.pharmacies);
    if (path.endsWith('/roster-owner/')) {
      if (method !== 'GET') mutations.push(method);
      else reads.push(url.searchParams.get('pharmacy'));
      return unavailable ? json(route, { detail: 'Temporary test failure' }, 503) : json(route, { results: [], next: null, count: 0 });
    }
  });
  await page.setViewportSize({ width: 390, height: 960 });
  await page.goto('/dashboard/owner/manage-pharmacies/roster?workspace=internal&pharmacy=101&pharmacy_id=101');
  const overview = page.getByRole('region', { name: 'Weekly roster snapshot' });
  const reload = page.getByRole('button', { name: 'Reload roster', exact: true });
  await expect(reload).toBeVisible();
  await expect(overview).toHaveCount(0);
  unavailable = false;
  await reload.press('Enter');
  await expect(overview.getByText('Nothing scheduled in this week.', { exact: true })).toBeVisible();
  expect(reads.length).toBeGreaterThanOrEqual(2);
  expect(reads.every(id => id === '101')).toBe(true);
  expect(mutations).toEqual([]);
});
