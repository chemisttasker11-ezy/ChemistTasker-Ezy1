import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const date = '2026-12-16';
const week = '2026-12-14';
const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

test('manager saves privately, sees assignee, and publishes only ready drafts', async ({ page }) => {
    const held = { id: 32, revision: 1, title: 'Unassigned follow-up', body: '', date, assignee_ids: [], blocker: 'Choose at least one assignee.' };
    let saved, sent;
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, [{ id: 702, is_active: true, status: 'ACCEPTED', pharmacy_id: 101, role: 'ASSISTANT', user_details: { full_name: 'Planner Worker' } }]);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: sent ? [{ id: 1001, title: saved.title, date, status: 'OPEN', assignees: [] }] : [] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/publish/')) {
            sent = route.request().postDataJSON();
            return json(route, { published_note_ids: [1001] });
        }
        if (path.endsWith('/calendar-drafts/101/')) {
            if (method === 'GET') return json(route, { items: saved && !sent ? [held, saved] : [held], has_more: false });
            saved = { ...route.request().postDataJSON(), id: 33, revision: 1, blocker: null };
            return json(route, saved, 201);
        }
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Plan week' }).click();
    await page.getByRole('button', { name: 'Add draft' }).click();
    const editor = page.getByRole('dialog', { name: 'Add private draft' });
    await editor.getByRole('textbox', { name: 'Title' }).fill('Stock check');
    await editor.getByRole('textbox', { name: 'Checklist (optional, one per line)' }).fill('Count safe\nSign register');
    await editor.getByRole('combobox', { name: 'Assignees (optional in draft)' }).click();
    await page.getByRole('option', { name: /Planner Worker/ }).click();
    await page.keyboard.press('Escape');
    await editor.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved privately.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Weekly planner' }).getByText('Stock check')).toHaveCount(0);
    await page.getByRole('button', { name: 'Review & publish' }).click();
    const review = page.getByRole('dialog', { name: 'Review & publish' });
    await expect(review.getByText(/Planner Worker/)).toBeVisible();
    await expect(review.getByText('Checklist: 2 items')).toBeVisible();
    await expect(review.getByText('Held: Choose at least one assignee.')).toBeVisible();
    await review.getByRole('button', { name: 'Publish 1 work note', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Weekly planner' }).getByText('Stock check')).toBeVisible();
    expect(saved.assignee_ids).toEqual([702]);
    expect(saved.checklist).toEqual(['Count safe', 'Sign register']);
    expect(sent).toEqual({ week, items: [{ id: 33, revision: 1 }] });
    await expect(page.getByText(/Unassigned follow-up/)).toBeVisible();
});
