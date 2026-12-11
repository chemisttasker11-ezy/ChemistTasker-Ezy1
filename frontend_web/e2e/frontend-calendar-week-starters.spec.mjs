import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const date = '2026-12-16';
const week = '2026-12-14';
const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

test('manager saves a starter, starts a draft from it, and deletes it', async ({ page }) => {
    let starters = [];
    let draftSaved;
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, [{ id: 702, is_active: true, status: 'ACCEPTED', pharmacy_id: 101, role: 'ASSISTANT', user_details: { full_name: 'Planner Worker' } }]);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/starters/')) {
            if (method === 'GET') return json(route, { items: starters, has_more: false });
            const body = route.request().postDataJSON();
            starters = [{ id: 61, ...body }];
            return json(route, starters[0], 201);
        }
        if (path.match(/calendar-drafts\/101\/starters\/\d+\//)) {
            starters = [];
            return route.fulfill({ status: 204, body: '' }).then(() => true);
        }
        if (path.endsWith('/calendar-drafts/101/')) {
            if (method === 'GET') return json(route, { items: [], has_more: false });
            draftSaved = route.request().postDataJSON();
            return json(route, { ...draftSaved, id: 71, revision: 1, blocker: null }, 201);
        }
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    await page.getByRole('button', { name: 'Starters' }).click();
    const manager = page.getByRole('dialog', { name: 'Work starters' });
    await manager.getByRole('button', { name: 'New starter' }).click();
    await manager.getByRole('textbox', { name: 'Starter name' }).fill('Fridge temperature');
    await manager.getByRole('textbox', { name: 'Instructions (optional)' }).fill('Record twice daily.');
    await manager.getByRole('button', { name: 'Save starter' }).click();
    await expect(manager.getByText('Fridge temperature')).toBeVisible();
    await manager.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'Add draft' }).click();
    const editor = page.getByRole('dialog', { name: 'Add private draft' });
    await editor.getByText('More options', { exact: true }).click();
    await editor.getByRole('combobox', { name: 'Start from a starter (optional)' }).click();
    await page.getByRole('option', { name: 'Fridge temperature' }).click();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Fridge temperature');
    await expect(editor.getByRole('textbox', { name: 'Instructions (optional)' })).toHaveValue('Record twice daily.');
    await editor.getByRole('combobox', { name: 'Assignees (optional in draft)' }).click();
    await page.getByRole('option', { name: /Planner Worker/ }).click();
    await page.keyboard.press('Escape');
    await editor.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved privately.')).toBeVisible();
    expect(draftSaved).toMatchObject({ title: 'Fridge temperature', body: 'Record twice daily.', date, assignee_ids: [702] });

    await page.getByRole('button', { name: 'Starters' }).click();
    await page.getByRole('dialog', { name: 'Work starters' }).getByRole('button', { name: 'Delete starter Fridge temperature' }).click();
    await expect(page.getByText('No starters yet.')).toBeVisible();
});
