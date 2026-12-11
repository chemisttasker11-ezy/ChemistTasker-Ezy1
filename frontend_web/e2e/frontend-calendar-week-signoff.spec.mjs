import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const date = '2026-12-16';
const week = '2026-12-14';
const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

test('manager sees weekly summary and signs off a completed note once', async ({ page }) => {
    let signed = false;
    let sent;
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, []);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [
            { id: 91, date, title: 'Banking', status: 'DONE', assignees: [{ membership_id: 702, user_name: 'Planner Worker' }],
              signed_off_at: signed ? '2026-12-16T10:00:00+10:00' : null, signed_off_by_name: signed ? 'Owner One' : null },
        ] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/summary/')) {
            expect(url.searchParams.get('week')).toBe(week);
            return json(route, { week, drafts_open: 2, drafts_unassigned: 1, notes: 1, notes_completed: 1, notes_open: 0, notes_signed_off: signed ? 1 : 0, excludes_recurring: true });
        }
        if (path.endsWith('/calendar-drafts/101/sign-off/')) {
            sent = route.request().postDataJSON();
            signed = true;
            return json(route, { note_id: 91, signed_off_at: '2026-12-16T10:00:00+10:00', signed_off_by: 'Owner One' });
        }
        if (path.endsWith('/calendar-drafts/101/readiness/')) return json(route, { month: '2026-12-01', days: [] });
        if (path.endsWith('/calendar-drafts/101/starters/')) return json(route, { items: [], has_more: false });
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    await expect(page.getByLabel('Weekly work summary')).toContainText('1 note');
    await expect(page.getByLabel('Weekly work summary')).toContainText('2 drafts open (1 needs assignment)');
    const agenda = page.getByRole('region', { name: 'Weekly planner' }).getByRole('list', { name: 'Selected day agenda' });
    await agenda.getByRole('button', { name: 'Sign off Banking' }).click();
    await expect(agenda.getByText('Signed off by Owner One')).toBeVisible();
    await expect(agenda.getByRole('button', { name: 'Sign off Banking' })).toHaveCount(0);
    await expect(page.getByLabel('Weekly work summary')).toContainText('1 signed off');
    expect(sent).toEqual({ note_id: 91 });
});
