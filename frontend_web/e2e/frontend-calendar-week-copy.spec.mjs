import { test, expect } from '@playwright/test';
import { emptyCalendarDay, installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const date = '2026-12-16';
const week = '2026-12-14';
const pharmacy = { id: 101, pharmacy_id: 101, name: 'Planner pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };

test('copy last week previews one-off notes and creates private drafts only', async ({ page }) => {
    let copied = false;
    let sent;
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path, method, url }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [pharmacy]);
        if (path.endsWith('/memberships/')) return json(route, [{ id: 702, is_active: true, status: 'ACCEPTED', pharmacy_id: 101, role: 'ASSISTANT', user_details: { full_name: 'Planner Worker' } }]);
        if (path.endsWith('/calendar-feed/')) return json(route, { events: [], work_notes: [] });
        if (path.endsWith('/calendar-daily/')) return json(route, emptyCalendarDay(101, url.searchParams.get('date')));
        if (path.endsWith('/calendar-drafts/101/copy-last-week/')) {
            if (method === 'GET') return json(route, { source_count: 2, skips_repeats: true, limit: 100 });
            sent = route.request().postDataJSON();
            copied = true;
            return json(route, { created_count: 2, already_copied_count: 0, skips_repeats: true });
        }
        if (path.endsWith('/calendar-drafts/101/')) {
            return json(route, { items: copied ? [
                { id: 51, revision: 1, title: 'Tuesday banking', body: '', date: '2026-12-15', assignee_ids: [], blocker: 'Choose at least one assignee.' },
                { id: 52, revision: 1, title: 'Fridge temperature log', body: '', date, assignee_ids: [], blocker: 'Choose at least one assignee.' },
            ] : [], has_more: false });
        }
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${date}`);
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    await page.getByRole('button', { name: 'Copy last week' }).click();
    const dialog = page.getByRole('dialog', { name: 'Copy last week to draft?' });
    await expect(dialog.getByText(/2 one-off work notes found/)).toBeVisible();
    await expect(dialog.getByText(/not assignees or completions/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Copy to draft' }).click();
    await expect(page.getByText('2 copied to draft. 0 already copied.')).toBeVisible();
    await expect(page.getByText('Tuesday banking')).toBeVisible();
    await expect(page.getByText('Fridge temperature log')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Weekly planner' }).getByText('Tuesday banking')).toHaveCount(0);
    expect(sent).toEqual({ week });
});
