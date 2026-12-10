import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

test('month view distinguishes assigned work from confirmed coverage and blocked drafts', async ({ page }) => {
    let readinessRequested = false;
    await page.setViewportSize({ width: 1200, height: 800 });
    await installApiFixture(page, roleUsers.owner, (route, { path, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, []);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [
            { id: 45, date: '2026-12-03', title: 'Assigned banking', status: 'OPEN', assignees: [{ membership_id: 702, user_name: 'Planner Worker' }] },
            { id: 46, date: '2026-12-04', title: 'Unassigned cleaning', status: 'OPEN', assignees: [] },
        ] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/readiness/')) {
            readinessRequested = true;
            expect(url.searchParams.get('month')).toBe('2026-12-01');
            return json(route, { month: '2026-12-01', days: [
                { date: '2026-12-03', total: 1, unassigned: 0 },
                { date: '2026-12-04', total: 1, unassigned: 1 },
                { date: '2026-12-05', total: 1, unassigned: 0, roster_unconfirmed: 0 },
            ] });
        }
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
    });
    await page.goto('/dashboard/owner/calendar?pharmacy_id=101&date=2026-12-03');
    await expect.poll(() => readinessRequested).toBe(true);
    await expect(page.getByLabel('December 3: roster review needed')).toBeVisible();
    await expect(page.getByLabel('December 4: needs assignment')).toBeVisible();
    await expect(page.getByText('Roster review needed', { exact: true })).toBeVisible();
    await expect(page.getByText('Needs assignment', { exact: true })).toBeVisible();
    await expect(page.getByLabel('December 5: ready to publish')).toBeVisible();
});

test('booked-worker month view never asks for private readiness', async ({ page }) => {
    let readinessRequested = false;
    await installApiFixture(page, { ...roleUsers.pharmacist, memberships: [], admin_assignments: [] }, (route, { path, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [{ ...pharmacy, can_manage: false, can_write_notes: false, can_daily_overview: false, working_dates: ['2026-12-03'] }]);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.includes('/calendar-drafts/')) { readinessRequested = true; return json(route, {}, 403); }
    });
    await page.goto('/dashboard/pharmacist/calendar?pharmacy_id=101&date=2026-12-03');
    await expect(page.getByText(/Read-only calendar for your confirmed working days/)).toBeVisible();
    await page.waitForTimeout(1500);
    expect(readinessRequested).toBe(false);
});
