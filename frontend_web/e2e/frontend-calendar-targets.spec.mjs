import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const today = '2026-12-06';
const scope = { id: 101, pharmacy_id: 101, name: 'Example pharmacy', timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null };
const preset = { id: 'app-signups', title: 'Customer app sign-ups', unit: 'count', roles: ['ASSISTANT'] };
const row = { id: 13, title: preset.title, unit: 'count', period: 'daily', goal: '5', period_start: today, period_end: today, can_record: true };

test('manager can create a custom-period target without changing Calendar or Planner', async ({ page }) => {
    const created = [];
    await page.setViewportSize({ width: 390, height: 844 });
    await installApiFixture(page, roleUsers.owner, (route, { path }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [scope]);
        if (path.endsWith('/calendar-drafts/101/')) return json(route, { items: [], has_more: false });
        if (path.endsWith('/calendar-targets/101/')) {
            if (route.request().method() === 'POST') {
                created.push(route.request().postDataJSON());
                return json(route, { id: 13 }, 201);
            }
            return json(route, { items: created.length ? [{ ...row, total: '0', mine: '0' }] : [], today, presets: [preset], can_manage: true });
        }
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${today}`);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pharmacy targets' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Weekly planner' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Set target' }).click();
    await page.getByLabel('Start from a preset').click();
    await page.getByRole('option', { name: 'Customer app sign-ups' }).click();
    await page.getByLabel('Target quantity').fill('5');
    await page.getByLabel('Period', { exact: true }).click();
    await page.getByRole('option', { name: 'Custom dates' }).click();
    await expect(page.getByRole('button', { name: 'Save target' })).toBeDisabled();
    await page.getByLabel('End date').fill('2026-12-18');
    await page.getByRole('button', { name: 'Save target' }).click();
    expect(created).toEqual([expect.objectContaining({ period: 'custom', repeats: false, ends_on: '2026-12-18', roles: ['ASSISTANT'] })]);
    await expect(page.getByRole('heading', { name: preset.title })).toBeVisible();
    await page.getByRole('button', { name: 'Planner', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Weekly planner' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pharmacy targets' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Weekly planner' })).toHaveCount(0);
});

test('eligible staff retry a contribution using the same request and never see manager controls', async ({ page }) => {
    const writes = [];
    await installApiFixture(page, roleUsers.pharmacist, (route, { path }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [{ ...scope, can_manage: false }]);
        if (path.endsWith('/calendar-targets/101/')) return json(route, { items: [{ ...row, total: writes.length >= 2 ? '2' : '1', mine: writes.length >= 2 ? '1' : '0' }], today, presets: [], can_manage: false });
        if (path.endsWith('/calendar-targets/101/13/contributions/')) {
            writes.push(route.request().postDataJSON());
            return writes.length === 1 ? json(route, { detail: 'Unavailable' }, 503) : json(route, { id: 1 }, 201);
        }
    });
    await page.goto(`/dashboard/pharmacist/calendar?pharmacy_id=101&date=${today}`);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Set target' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Planner', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Record contribution' }).click();
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await page.getByRole('button', { name: 'Retry contribution' }).click();
    await expect(page.getByText('2 / 5')).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual(writes[1]);
    expect(writes[0].period_start).toBe(today);
});
