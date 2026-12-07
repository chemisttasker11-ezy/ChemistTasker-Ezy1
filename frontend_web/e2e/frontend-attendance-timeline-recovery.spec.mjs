import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharmacy = { id: 101, name: 'Sydney Night Pharmacy', state: 'NSW', resolved_timezone: 'Australia/Sydney' };
const row = {
  provisional_id: 72, session_id: 82, worker_id: 18, worker_name: 'Overnight Cover Worker',
  worker_email: 'closed@example.test', started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T18:00:00Z',
  cover_type: 'UNBOOKED_LOCUM_COVER', status: 'PENDING',
};
const event = {
  event_id: 31, event_type: 'CLOCK_IN', original_timestamp: row.started_at, effective_timestamp: row.started_at,
  is_corrected: false, correction_id: null, correction_reason: null,
};
const timeline = {
  session_id: 82, pharmacy_id: 101, pharmacy_name: pharmacy.name, pharmacy_timezone: 'Australia/Sydney',
  worker_id: 18, worker_name: row.worker_name, is_provisional: true, timeline: [event],
};
const rosterManager = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(assignment => ({
  ...assignment, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
})) };

for (const [width, mode] of [[320, 'outage'], [1440, 'denied'], [390, 'wrong-record']]) {
  test(`attendance: ${mode} retains the selected review on ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const reads = [], writes = [];
    await installApiFixture(page, rosterManager, async (route, { method, path, url }) => {
      if (path.endsWith('/pharmacies/')) return json(route, [pharmacy]);
      if (path.endsWith('/attendance/manager/pending/') && method === 'GET') return json(route, [row]);
      if (path.includes('/attendance/') && method !== 'GET') writes.push(path);
      if (path.endsWith('/attendance/manager/timeline/82/') && method === 'GET') {
        reads.push(url.pathname);
        if (mode === 'outage' && reads.length === 1) return json(route, { detail: 'Synthetic service diagnostic' }, 503);
        if (mode === 'denied') return json(route, { detail: 'Synthetic authority diagnostic' }, 403);
        return json(route, mode === 'wrong-record' ? { ...timeline, pharmacy_id: 102 } : timeline);
      }
    });

    await page.goto('/dashboard/admin/101/attendance-reviews');
    const review = page.getByRole('article', { name: row.worker_name });
    const opener = review.getByRole('button', { name: 'Clock times' });
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Clock times' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: mode === 'outage' ? 'Couldn’t load clock times' : 'Clock times unavailable' })).toBeVisible();
    await expect(dialog.getByText(/Synthetic .* diagnostic/)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /Correct clock in/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);

    if (process.env.CT_ATTENDANCE_SHOTS) {
      await expect.poll(() => dialog.evaluate(el => Number(getComputedStyle(el.parentElement).opacity))).toBe(1);
      await page.screenshot({ path: testInfo.outputPath(`${mode}-${width}.png`), animations: 'disabled' });
    }

    if (mode === 'outage') {
      const retry = dialog.getByRole('button', { name: 'Reload clock times' });
      expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await retry.press('Enter');
      await expect(dialog.getByRole('table')).toBeVisible();
      await expect(dialog.getByRole('region', { name: 'Recorded and corrected clock times' })).toBeFocused();
      expect(reads).toHaveLength(2);
    } else {
      await expect(dialog.getByRole('button', { name: 'Reload clock times' })).toHaveCount(0);
      expect(reads).toHaveLength(1);
    }

    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(review).toBeVisible();
    expect(new Set(reads).size).toBe(1);
    expect(writes).toEqual([]);
  });
}
