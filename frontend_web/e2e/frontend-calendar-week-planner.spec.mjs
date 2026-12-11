import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const sunday = '2026-12-06';
const monday = '2026-11-30';
const scope = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

function fixture(page, user, authority, feeds) {
    return installApiFixture(page, user, (route, { path, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [authority]);
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
        if (path.endsWith('/calendar-feed/')) {
            const from = url.searchParams.get('date_from');
            const to = url.searchParams.get('date_to');
            feeds.push([from, to, url.searchParams.get('pharmacy_id')]);
            const contains = day => from <= day && day <= to;
            return json(route, {
                events: contains(sunday) ? [{ id: 44, date: sunday, title: 'Sunday handover', start_time: '10:00:00', end_time: '10:15:00', all_day: false, source: 'manual' }] : [],
                work_notes: contains(monday) ? [{ id: 45, date: monday, title: 'Monday stock check', status: 'DONE', assignees: [{ user_name: 'Planner Worker' }] }] : [],
            });
        }
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
    });
}

test('week mode loads both sides of a month boundary and preserves the selected date when returning to Month', async ({ page }) => {
    const feeds = [];
    await page.setViewportSize({ width: 390, height: 844 });
    await fixture(page, roleUsers.owner, scope, feeds);
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${sunday}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    const week = page.getByRole('region', { name: 'Weekly planner' });
    const agenda = week.getByRole('list', { name: 'Selected day agenda' });
    await expect(agenda.getByText('Sunday handover')).toBeVisible();
    await expect(agenda.getByText('10:00 - 10:15')).toBeVisible();
    await week.getByRole('button', { name: 'Monday 30 November 2026' }).click();
    await expect(agenda.getByText('Monday stock check')).toBeVisible();
    await expect(agenda.getByText('Planner Worker')).toBeVisible();
    await expect(agenda.getByText('Done', { exact: true })).toBeVisible();
    expect(feeds).toContainEqual([monday, sunday, '101']);
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(week).toHaveCount(0);
    await expect(page).toHaveURL(/date=2026-11-30/);
    expect(feeds.every(feed => feed[2] === '101')).toBe(true);
});

test('booked-worker mode does not expose manager week planning', async ({ page }) => {
    await fixture(page, { ...roleUsers.pharmacist, memberships: [], admin_assignments: [] },
        { ...scope, can_manage: false, can_write_notes: false, can_daily_overview: false, working_dates: [sunday] }, []);
    await page.goto(`/dashboard/pharmacist/calendar?pharmacy_id=101&date=${sunday}`);
    await expect(page.getByText(/Read-only calendar for your confirmed working days/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Planner', exact: true })).toHaveCount(0);
});
