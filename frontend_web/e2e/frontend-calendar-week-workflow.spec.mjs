import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const week = '2026-12-14';
const date = '2026-12-16';
const tomorrow = '2026-12-17';
const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };
const fixtureMembers = [
    { id: 702, is_active: true, status: 'ACCEPTED', pharmacy_id: 101, role: 'PHARMACIST', user_details: { full_name: 'Sam Pharmacist' } },
    { id: 703, is_active: true, status: 'ACCEPTED', pharmacy_id: 101, role: 'ASSISTANT', user_details: { full_name: 'Eli Assistant' } },
];

test('desktop previews the week; draft roster suggestions and day copy remain private', async ({ page }) => {
    let draft, copied, rosterQuery, copyQuery;
    await page.setViewportSize({ width: 1440, height: 960 });
    await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, fixtureMembers);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [
            { id: 71, date: week, title: 'Stock room handover', start_time: '09:00:00', end_time: '09:30:00', all_day: false },
        ], work_notes: [
            { id: 72, date, title: 'Temperature audit', status: 'OPEN', assignees: [], is_general: false },
        ] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/roster/')) {
            rosterQuery = Object.fromEntries(url.searchParams.entries());
            return json(route, { membership_ids: [702], roster_published: true });
        }
        if (path.endsWith('/calendar-drafts/101/copy-last-week/')) {
            if (method === 'GET') {
                copyQuery = Object.fromEntries(url.searchParams.entries());
                return json(route, { source_count: 1, skips_repeats: false, limit: 100 });
            }
            copied = route.request().postDataJSON();
            return json(route, { created_count: 1, already_copied_count: 0, skips_repeats: false });
        }
        if (path.endsWith('/calendar-drafts/101/')) {
            if (method === 'GET') return json(route, { items: draft ? [draft] : [], has_more: false });
            draft = { ...route.request().postDataJSON(), id: 33, revision: 1, blocker: null, roster_status: 'on_duty' };
            return json(route, draft, 201);
        }
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    const weekly = page.getByRole('region', { name: 'Weekly planner' });
    await expect(weekly.getByRole('group', { name: 'Days of the week' }).getByText('Stock room handover')).toBeVisible();
    await expect(weekly.getByRole('group', { name: 'Days of the week' }).getByText('Needs assignment')).toBeVisible();
    await expect(weekly.getByRole('button', { name: 'Share work note now' })).toBeVisible();
    await weekly.getByRole('button', { name: 'Add draft' }).click();
    const editor = page.getByRole('dialog', { name: 'Add private draft' });
    await editor.getByRole('textbox', { name: 'Title' }).fill('Medication fridge handover');
    await editor.getByText('More options', { exact: true }).click();
    await editor.getByLabel('Due time (optional)').fill('10:30');
    await editor.getByLabel('Requires an on-duty pharmacist').check();
    await editor.getByLabel('Remind assigned staff at shift start').check();
    await editor.getByRole('combobox', { name: /^Repeat/ }).click();
    await page.getByRole('option', { name: 'Weekly', exact: true }).click();
    await editor.getByRole('button', { name: 'Suggest from roster' }).click();
    await expect(editor.getByText(/On duty: Sam Pharmacist/)).toBeVisible();
    expect(draft).toBeUndefined();
    await editor.getByRole('button', { name: 'Add suggested staff' }).click();
    await editor.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved privately.')).toBeVisible();
    expect(rosterQuery).toEqual({ date, due_time: '10:30', requires_on_duty_pharmacist: 'true' });
    expect(draft).toMatchObject({ date, due_time: '10:30', assignee_ids: [702], recurrence: { freq: 'WEEKLY', interval: 1 }, notify_on_shift_start: true, requires_on_duty_pharmacist: true });
    await page.getByRole('button', { name: 'Duplicate draft Medication fridge handover' }).click();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Medication fridge handover');
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Copy day' }).click();
    const copy = page.getByRole('dialog', { name: 'Copy a day to draft' });
    await expect(copy.getByText(/1 one-off work note found/)).toBeVisible();
    expect(copyQuery).toEqual({ week, source_date: date, target_date: tomorrow });
    await copy.getByRole('button', { name: 'Copy to draft' }).click();
    await expect(page.getByText('1 copied to draft. 0 already copied.')).toBeVisible();
    expect(copied).toEqual({ week, source_date: date, target_date: tomorrow });
});

test('an occurrence correction explicitly acknowledges a flexible roster warning and leaves the series alone', async ({ page }) => {
    const requests = [];
    let reassigned = false;
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, fixtureMembers);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [
            { id: reassigned ? 92 : `91-${date}`, date, title: 'Opening rounds', status: 'DONE', is_occurrence: !reassigned,
                series_id: reassigned ? 92 : 91, is_general: false, recurrence: reassigned ? null : { freq: 'WEEKLY' },
                can_sign_off: false,
                assignees: [{ membership_id: reassigned ? 703 : 702, user_name: reassigned ? 'Eli Assistant' : 'Sam Pharmacist' }] },
        ] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/work-notes/91/reassign-occurrence/')) {
            const body = route.request().postDataJSON();
            requests.push(body);
            if (!body.confirm_roster_warning) return json(route, {
                confirm_roster_warning: ['Eli is not on duty.'], reviewed_roster_warning: ['Eli is not on duty.'],
            }, 400);
            if (body.reviewed_roster_warning !== 'The published roster changed.') return json(route, {
                confirm_roster_warning: ['The published roster changed.'], reviewed_roster_warning: 'The published roster changed.',
            }, 400);
            reassigned = true;
            return json(route, { id: 92, date }, 201);
        }
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    const agenda = page.getByRole('region', { name: 'Weekly planner' }).getByRole('list', { name: 'Selected day agenda' });
    await expect(agenda.getByRole('button', { name: 'Sign off Opening rounds' })).toHaveCount(0);
    await agenda.getByRole('button', { name: 'Change this occurrence of Opening rounds' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change just this occurrence' });
    await dialog.getByRole('combobox', { name: 'Assignees for this occurrence' }).click();
    await page.getByRole('option', { name: /Sam Pharmacist/ }).click();
    await page.getByRole('option', { name: /Eli Assistant/ }).click();
    await page.keyboard.press('Escape');
    const save = dialog.getByRole('button', { name: 'Save this occurrence' });
    await save.click();
    await expect(dialog.getByText('Eli is not on duty.')).toBeVisible();
    await expect(save).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Reassign despite this roster warning' }).check();
    await save.click();
    await expect(dialog.getByText('The published roster changed.')).toBeVisible();
    await expect(dialog.getByRole('checkbox', { name: 'Reassign despite this roster warning' })).not.toBeChecked();
    await expect(save).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Reassign despite this roster warning' }).check();
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(agenda.getByText('Eli Assistant')).toBeVisible();
    expect(requests).toEqual([
        { occurrence_date: date, assignee_ids: [703] },
        { occurrence_date: date, assignee_ids: [703], confirm_roster_warning: true, reviewed_roster_warning: 'Eli is not on duty.' },
        { occurrence_date: date, assignee_ids: [703], confirm_roster_warning: true, reviewed_roster_warning: 'The published roster changed.' },
    ]);
});

test('Planner Today follows the pharmacy clock even when the browser is across midnight', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T13:30:00Z'));
    await installApiFixture(page, roleUsers.owner, (route, { path, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [{ ...pharmacy, timezone: 'Australia/Sydney' }]);
        if (path.endsWith('/memberships/')) return json(route, []);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    await page.getByRole('region', { name: 'Weekly planner' }).getByRole('button', { name: 'Today', exact: true }).click();
    await expect(page).toHaveURL(/date=2026-12-11/);
});
