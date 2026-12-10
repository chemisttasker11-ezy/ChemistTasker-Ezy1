import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const date = '2026-12-16';
const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

test('staff tick a planner checklist line and the feed reflects the new state', async ({ page }) => {
    let done = false;
    let sent;
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, []);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [
            { id: 91, date, title: 'Opening duties', status: 'OPEN', is_general: true, assignees: [], body: '',
              checklist_items: [
                { id: 501, label: 'Count safe', ordering: 0, done, completed_by: done ? ['Planner Worker'] : [] },
                { id: 502, label: 'Sign register', ordering: 1, done: false, completed_by: [] },
              ] },
        ] });
        if (path.includes('/work-notes/91/checklist/') && path.endsWith('/toggle/')) {
            sent = route.request().postDataJSON();
            done = !done;
            return json(route, { id: 91, date, title: 'Opening duties', status: 'OPEN' });
        }
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/summary/')) return json(route, { week: '2026-12-14', drafts_open: 0, drafts_unassigned: 0, notes: 1, notes_completed: 0, notes_open: 1, notes_signed_off: 0, excludes_recurring: true });
        if (path.endsWith('/calendar-drafts/101/readiness/')) return json(route, { month: '2026-12-01', days: [] });
        if (path.endsWith('/calendar-drafts/101/starters/')) return json(route, { items: [], has_more: false });
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Plan week' }).click();
    const agenda = page.getByRole('region', { name: 'Weekly planner' }).getByRole('list', { name: 'Selected day agenda' });
    const checklist = agenda.getByRole('list', { name: 'Checklist for Opening duties' });
    await expect(checklist.getByText('Count safe')).toBeVisible();
    await expect(checklist.getByText('Sign register')).toBeVisible();
    await checklist.getByRole('checkbox', { name: 'Tick Count safe' }).click();
    expect(sent).toEqual({ occurrence_date: date });
    await expect(checklist.getByRole('checkbox', { name: 'Untick Count safe' })).toBeChecked();
    await expect(checklist.getByText('(Planner Worker)')).toBeVisible();
    await checklist.getByRole('checkbox', { name: 'Untick Count safe' }).click();
    await expect(checklist.getByRole('checkbox', { name: 'Tick Count safe' })).not.toBeChecked();
});
