import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharmacy = { id: 101, name: 'Sydney Night Pharmacy', state: 'NSW', resolved_timezone: 'Australia/Sydney' };
const row = {
  provisional_id: 72, session_id: 82, worker_id: 18, worker_name: 'Overnight Cover Worker',
  worker_email: 'closed@example.test', started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T18:00:00Z',
  cover_type: 'UNBOOKED_LOCUM_COVER', status: 'PENDING',
};
const event = {
  event_id: 31, event_type: 'CLOCK_IN', original_timestamp: row.started_at, effective_timestamp: '2026-12-03T11:04:00Z',
  is_corrected: true, correction_id: 12, correction_reason: 'Synthetic late scan confirmed',
};
const timeline = {
  session_id: 82, pharmacy_id: 101, pharmacy_name: pharmacy.name, pharmacy_timezone: 'Australia/Sydney',
  worker_id: 18, worker_name: row.worker_name, is_provisional: true,
  timeline: [event,
    { ...event, event_id: 32, event_type: 'BREAK_START', break_kind: 'PAID', original_timestamp: '2026-12-03T14:30:00Z', effective_timestamp: '2026-12-03T14:30:00Z', is_corrected: false, correction_id: null, correction_reason: null },
    { ...event, event_id: 33, event_type: 'CLOCK_OUT', original_timestamp: row.ended_at, effective_timestamp: row.ended_at, is_corrected: false, correction_id: null, correction_reason: null },
  ],
};
const manager = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(assignment => ({
  ...assignment, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
})) };
const fixtures = [
  { width: 320, font: '175%', route: '/dashboard/attendance/reviews?pharmacy_id=101', theme: 'light' },
  { width: 390, font: '100%', route: '/dashboard/attendance/reviews?pharmacy_id=101', theme: 'dark' },
  { width: 1440, font: '100%', route: '/dashboard/admin/101/attendance-reviews', theme: 'light' },
];

for (const [i, { width, font, route, theme }] of fixtures.entries()) {
  test(`clock evidence at ${width}px ${theme} keeps recorded/effective times and corrections in view`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 940 });
    await page.emulateMedia({ colorScheme: theme });
    // Only the local app/assets and intercepted synthetic API may receive this test's traffic.
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(testInfo.project.use.baseURL).origin ? r.continue() : r.abort());
    const reads = [], writes = [];
    await installApiFixture(page, manager, async (request, { method, path, url }) => {
      if (path.endsWith('/pharmacies/')) return json(request, [pharmacy]);
      if (path.includes('/attendance/') && method !== 'GET') {
        writes.push([method, path]);
        return json(request, { detail: 'Unexpected mutation' }, 400);
      }
      if (path.endsWith('/attendance/manager/pending/')) {
        reads.push(['pending', url.searchParams.get('pharmacy_id')]);
        return json(request, [row]);
      }
      if (path.endsWith('/attendance/manager/timeline/82/')) {
        reads.push(['timeline', path]);
        return json(request, timeline);
      }
    });
    await page.goto(route);
    await page.addStyleTag({ content: `html { font-size: ${font} !important; }` });
    const opener = page.getByRole('article', { name: row.worker_name }).getByRole('button', { name: 'Clock times' });
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Clock times' });
    const region = dialog.getByRole('region', { name: 'Recorded and corrected clock times' });
    await expect(region.getByRole('table')).toBeVisible();
    await expect(region.getByRole('columnheader', { name: 'Recorded' })).toHaveCount(1);
    await expect(region.getByRole('columnheader', { name: 'Counts as' })).toHaveCount(1);
    await expect(region.getByText('Corrected', { exact: true })).toBeVisible();
    await expect(region.getByText('Paid', { exact: true })).toBeVisible();
    const corrected = region.getByRole('row').filter({ has: page.getByRole('button', { name: 'Correct clock in time' }) });
    await expect(corrected).toContainText('10:00:00');
    await expect(corrected).toContainText('10:04:00');
    const correct = region.getByRole('button', { name: 'Correct clock in time' });
    const geometry = await region.evaluate(el => {
      const region = el.getBoundingClientRect();
      const action = el.querySelector('button').getBoundingClientRect();
      return { viewport: innerWidth, page: document.documentElement.scrollWidth, container: el.clientWidth, scrollWidth: el.scrollWidth, end: region.right, actionEnd: action.right, actionHeight: action.height, actionWidth: action.width };
    });
    const measuredTheme = await dialog.evaluate(el => getComputedStyle(el).backgroundColor);
    const [red, green, blue] = measuredTheme.match(/\d+/g).map(Number);
    expect(Math.max(red, green, blue) < 127 ? 'dark' : 'light').toBe(theme);
    console.log(JSON.stringify({ width, font, theme, measuredTheme, geometry }));
    if (process.env.CT_ATTENDANCE_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => dialog.evaluate(el => Number(getComputedStyle(el.parentElement).opacity))).toBe(1);
      await page.screenshot({ path: testInfo.outputPath(`times-${i}-${width}-${theme}.png`), animations: 'disabled' });
    }
    expect(geometry.page).toBeLessThanOrEqual(width + 1);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.container + 1);
    expect(geometry.actionEnd).toBeLessThanOrEqual(geometry.end + 1);
    expect(geometry.actionHeight).toBeGreaterThanOrEqual(44);
    expect(geometry.actionWidth).toBeGreaterThanOrEqual(44);
    if (width < 600) {
      const ratios = await corrected.evaluate(el => {
        const [, recorded, countsAs] = el.querySelectorAll('td');
        const pill = [...countsAs.querySelectorAll('span')].find(node => node.textContent === 'Corrected');
        const [effective] = countsAs.querySelectorAll('div > span');
        const dialog = el.closest('[role="dialog"]');
        const paid = [...el.closest('tbody').querySelectorAll('p')].find(node => node.textContent === 'Paid');
        const luminance = value => {
          const components = value.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(x => Number(x) / 255);
          const [r, g, b] = components.map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
          return r * 0.2126 + g * 0.7152 + b * 0.0722;
        };
        const ratio = (text, surface) => {
          const fg = luminance(getComputedStyle(text).color);
          const bg = luminance(getComputedStyle(surface).backgroundColor);
          return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        };
        return {
          recorded: ratio(recorded, recorded),
          label: ratio(recorded.querySelector('span'), recorded),
          effective: ratio(effective, countsAs),
          corrected: ratio(pill, pill),
          paid: ratio(paid, dialog),
          tileMode: luminance(getComputedStyle(recorded).backgroundColor) < 0.25 ? 'dark' : 'light',
          stacked: countsAs.getBoundingClientRect().top >= recorded.getBoundingClientRect().bottom,
        };
      });
      console.log(JSON.stringify({ width, contrast: ratios }));
      for (const key of ['recorded', 'label', 'effective', 'corrected', 'paid']) expect(ratios[key]).toBeGreaterThanOrEqual(4.5);
      expect(ratios.tileMode).toBe(theme);
      expect(ratios.stacked).toBe(width === 320);
    }
    if (process.env.CT_AXE_PATH) {
      await page.addScriptTag({ path: process.env.CT_AXE_PATH });
      const violations = await page.evaluate(() => window.axe.run('div[role="region"][aria-label="Recorded and corrected clock times"]')
        .then(report => report.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.target) }))));
      expect(violations).toEqual([]);
    }
    await correct.press('Enter');
    await expect(dialog.getByRole('textbox', { name: 'Reason' })).toBeVisible();
    await expect(dialog.getByLabel('Correct date and time')).toHaveValue('2026-12-03T22:04');
    await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(dialog.getByRole('button', { name: 'Save correction' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(opener).toBeFocused();
    expect(reads).toEqual([['pending', '101'], ['timeline', '/api/v1/attendance/manager/timeline/82/']]);
    expect(writes).toEqual([]);
  });
}
