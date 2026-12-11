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
            done = sent.checked;
            return json(route, { id: 91, date, title: 'Opening duties', status: 'OPEN' });
        }
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/summary/')) return json(route, { week: '2026-12-14', drafts_open: 0, drafts_unassigned: 0, notes: 1, notes_completed: 0, notes_open: 1, notes_signed_off: 0, excludes_recurring: true });
        if (path.endsWith('/calendar-drafts/101/readiness/')) return json(route, { month: '2026-12-01', days: [] });
        if (path.endsWith('/calendar-drafts/101/starters/')) return json(route, { items: [], has_more: false });
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    const agenda = page.getByRole('region', { name: 'Weekly planner' }).getByRole('list', { name: 'Selected day agenda' });
    const checklist = agenda.getByRole('list', { name: 'Checklist for Opening duties' });
    await expect(checklist.getByText('Count safe')).toBeVisible();
    await expect(checklist.getByText('Sign register')).toBeVisible();
    await checklist.getByRole('checkbox', { name: 'Tick Count safe' }).click();
    expect(sent).toEqual({ occurrence_date: date, checked: true });
    await expect(checklist.getByRole('checkbox', { name: 'Untick Count safe' })).toBeChecked();
    await expect(checklist.getByText('(Planner Worker)')).toBeVisible();
    await checklist.getByRole('checkbox', { name: 'Untick Count safe' }).click();
    await expect(checklist.getByRole('checkbox', { name: 'Tick Count safe' })).not.toBeChecked();
    expect(sent).toEqual({ occurrence_date: date, checked: false });
});

test('staff can complete published Planner work but cannot edit or delete it', async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${date}T01:00:00Z`));
    await installApiFixture(page, roleUsers.pharmacist, (route, { path, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [{ ...pharmacy, can_manage: false }]);
        if (path.endsWith('/memberships/')) return json(route, []);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [
            { id: 91, date, title: 'Published Planner work', status: 'OPEN', is_general: true, assignees: [], planner_managed: true,
              checklist_items: [{ id: 501, label: 'Count safe', ordering: 0, done: false, completed_by: [] }] },
            { id: 92, date, title: 'Ordinary calendar note', status: 'OPEN', is_general: true, assignees: [] },
        ] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
    });
    await page.goto(`/dashboard/pharmacist/calendar?pharmacy_id=101&date=${date}`);
    const plannerCard = page.getByRole('article', { name: 'Published Planner work' });
    const plannerNote = plannerCard.getByRole('button', { name: 'Published Planner work' });
    await plannerNote.focus();
    await plannerNote.press('Enter');
    await expect(plannerNote).toHaveAttribute('aria-expanded', 'true');
    await expect(plannerCard.getByRole('checkbox', { name: 'Tick Count safe' })).toBeEnabled();
    await expect(plannerCard.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(plannerCard.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
    await expect(plannerCard.getByRole('button', { name: 'Mark Done', exact: true })).toBeEnabled();
    const ordinaryCard = page.getByRole('article', { name: 'Ordinary calendar note' });
    await expect(ordinaryCard.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled();
    await ordinaryCard.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Ordinary calendar note');
});
