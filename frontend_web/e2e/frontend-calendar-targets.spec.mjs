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
    await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Weekly planner' })).toHaveCount(0);
});

test('eligible staff can retry a dropped contribution after leaving KPIs', async ({ page }) => {
    const writes = [];
    const portfolioRequests = [];
    await installApiFixture(page, roleUsers.pharmacist, async (route, { path }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [{ ...scope, can_manage: false }]);
        if (path.endsWith('/calendar-targets/portfolio/')) {
            portfolioRequests.push(path);
            return json(route, { detail: 'Forbidden' }, 403);
        }
        if (path.endsWith('/calendar-targets/101/')) return json(route, { items: [
            { ...row, total: writes.length >= 2 ? '3' : '1', mine: writes.length >= 2 ? '2' : '0' },
            { ...row, id: 14, title: 'Second target', total: '0', mine: '0' },
        ], today, presets: [], can_manage: false });
        if (path.endsWith('/calendar-targets/101/13/contributions/')) {
            writes.push(route.request().postDataJSON());
            if (writes.length === 1) {
                await route.abort('connectionreset');
                return true;
            }
            return json(route, { id: 1 }, 201);
        }
    });
    await page.goto(`/dashboard/pharmacist/calendar?pharmacy_id=101&date=${today}`);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Set target' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Across stores' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Planner', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Record contribution' }).first().click();
    await page.getByLabel('Quantity').fill('2');
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(page.getByText(/Retry uses the same request/)).toBeVisible();
    await page.getByRole('button', { name: 'Close for now' }).click();
    await expect(page.getByRole('button', { name: 'Record contribution' })).toBeEnabled();
    await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pharmacy targets' })).toHaveCount(0);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    await page.getByRole('button', { name: 'Resume pending contribution' }).click();
    await expect(page.getByLabel('Quantity')).toHaveValue('2');
    await expect(page.getByLabel('Quantity')).toBeDisabled();
    await page.getByRole('button', { name: 'Retry contribution' }).click();
    await expect(page.getByText('3 / 5')).toBeVisible();
    await expect(page.getByText('Recorded +2 for Customer app sign-ups.')).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual(writes[1]);
    expect(writes[0].period_start).toBe(today);
    expect(portfolioRequests).toEqual([]);
});

test('a rejected contribution shows the server message and allows a corrected amount with a new key', async ({ page }) => {
    const writes = [];
    await installApiFixture(page, roleUsers.pharmacist, (route, { path }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [{ ...scope, can_manage: false }]);
        if (path.endsWith('/calendar-targets/101/')) return json(route, {
            items: [{ ...row, total: '1', mine: '0' }], today, presets: [], can_manage: false,
        });
        if (path.endsWith('/calendar-targets/101/13/contributions/')) {
            writes.push(route.request().postDataJSON());
            return writes.length === 1 ? json(route, { detail: 'Choose a smaller quantity.' }, 400) : json(route, { id: 1 }, 201);
        }
    });
    await page.goto(`/dashboard/pharmacist/calendar?pharmacy_id=101&date=${today}`);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    await page.getByRole('button', { name: 'Record contribution' }).click();
    await page.getByLabel('Quantity').fill('3');
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(page.getByText('Choose a smaller quantity.')).toBeVisible();
    await expect(page.getByLabel('Quantity')).toBeEnabled();
    await page.getByLabel('Quantity').fill('2');
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(page.getByText('Recorded +2 for Customer app sign-ups.')).toBeVisible();
    expect(writes.map(request => request.value)).toEqual(['3', '2']);
    expect(writes[1].request_id).not.toBe(writes[0].request_id);
});

test('an owner sets the same KPI at selected pharmacies and compares matching periods', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const bulkWrites = [];
    const pharmacies = [
        { id: 101, name: 'Brisbane pharmacy', today },
        { id: 202, name: 'Tweed pharmacy', today: '2026-12-07' },
    ];
    const comparisonRows = [
        { ...row, period: 'daily', period_start: '2026-12-07', period_end: '2026-12-07', id: 15, goal: '20', total: '8', mine: '0', pharmacy_id: 101, pharmacy_name: pharmacies[0].name, comparison_key: 'count:app-signups' },
        { ...row, period: 'daily', period_start: '2026-12-07', period_end: '2026-12-07', id: 16, goal: '20', total: '17', mine: '0', pharmacy_id: 202, pharmacy_name: pharmacies[1].name, comparison_key: 'count:app-signups' },
        { ...row, period: 'daily', period_start: '2026-12-08', period_end: '2026-12-08', id: 25, goal: '20', total: '11', mine: '0', pharmacy_id: 202, pharmacy_name: pharmacies[1].name, comparison_key: 'count:app-signups' },
    ];
    await installApiFixture(page, roleUsers.owner, (route, { path }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [scope]);
        if (path.endsWith('/calendar-targets/101/')) return json(route, { items: [], today, presets: [preset], can_manage: true });
        if (path.endsWith('/calendar-targets/portfolio/')) {
            if (route.request().method() === 'POST') {
                bulkWrites.push(route.request().postDataJSON());
                return json(route, { items: [{ id: 15, pharmacy_id: 101 }, { id: 16, pharmacy_id: 202 }] }, 201);
            }
            return json(route, { pharmacies, items: bulkWrites.length ? comparisonRows : [] });
        }
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${today}`);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    await page.getByRole('button', { name: 'Set target' }).click();
    const form = page.getByRole('dialog', { name: 'Set a pharmacy target' });
    await expect(form.getByRole('checkbox', { name: 'Brisbane pharmacy' })).toBeChecked();
    await form.getByRole('checkbox', { name: 'Tweed pharmacy' }).check();
    await expect(form.getByText(/Choose 7 Dec 2026 or later/)).toBeVisible();
    await form.getByLabel('Start date').fill('2026-12-07');
    await form.getByLabel('Start from a preset').click();
    await page.getByRole('option', { name: preset.title }).click();
    await form.getByLabel('Target quantity').fill('20');
    await form.getByLabel('Period', { exact: true }).click();
    await page.getByRole('option', { name: 'Daily' }).click();
    await form.getByRole('button', { name: 'Save target' }).click();
    await expect(page.getByText('Target saved to 2 pharmacies.')).toBeVisible();
    expect(bulkWrites).toEqual([{
        pharmacy_ids: [101, 202], target: expect.objectContaining({ goal: '20', period: 'daily', starts_on: '2026-12-07' }),
    }]);
    const compare = page.getByRole('region', { name: 'Across stores comparison' });
    await expect(compare.getByRole('article')).toHaveCount(2);
    await expect(compare.getByRole('article', { name: 'Brisbane pharmacy' }).getByText('40% of target')).toBeVisible();
    await expect(compare.getByRole('article', { name: 'Tweed pharmacy' }).getByText('85% of target')).toBeVisible();
    await expect(compare.getByText('11 / 20')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a manager schedules, pauses, resumes and explicitly ends a target without hiding history', async ({ page }) => {
    const moves = [];
    let status = 'active';
    await installApiFixture(page, roleUsers.owner, (route, { path }) => {
        if (path.endsWith('/calendar-scope/')) return json(route, [scope]);
        if (path.endsWith('/calendar-targets/101/')) {
            return json(route, { items: [{ ...row, total: '2', mine: '0', status, can_record: status === 'active', can_manage: status !== 'ended', can_adjust_next: true }], today, presets: [preset], can_manage: true });
        }
        if (path.endsWith('/calendar-targets/101/13/manage/')) {
            const body = route.request().postDataJSON();
            moves.push(body);
            if (body.action === 'pause') status = 'paused';
            if (body.action === 'resume') status = 'active';
            if (body.action === 'end') status = 'ended';
            return json(route, { id: 13 });
        }
        if (path.endsWith('/calendar-targets/101/13/contributions/')) return json(route, {
            items: [{ id: 900, value: '2', recorded_at: '2026-12-06T06:34:00Z', actor: 'Test team member', voided_at: null }],
        });
    });
    await page.goto(`/dashboard/owner/calendar?pharmacy_id=101&date=${today}`);
    await page.getByRole('button', { name: 'KPIs', exact: true }).click();
    const management = page.getByRole('dialog', { name: 'Manage target' });
    const open = () => page.getByRole('button', { name: 'Manage target' }).click();
    await open();
    await expect(management.getByLabel('Apply change')).toHaveText('Next period');
    await management.getByLabel('New goal').fill('7');
    await management.getByRole('button', { name: 'Save goal' }).click();
    await expect(page.getByText('Goal updated.')).toBeVisible();
    await open();
    await management.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record contribution' })).toHaveCount(0);
    await open();
    await management.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Record contribution' })).toBeVisible();
    await open();
    await management.getByRole('button', { name: 'End target' }).click();
    expect(moves).toHaveLength(3);
    await management.getByRole('button', { name: 'Keep target' }).click();
    expect(moves).toHaveLength(3);
    await management.getByRole('button', { name: 'End target' }).click();
    await management.getByRole('button', { name: 'Confirm end' }).click();
    await expect(page.getByText('Ended', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Manage target' })).toHaveCount(0);
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Customer app sign-ups history' }).getByText('2 · Test team member')).toBeVisible();
    expect(moves).toEqual([{ action: 'adjust', effective: 'next', goal: '7' },
        { action: 'pause' }, { action: 'resume' }, { action: 'end' }]);
});
