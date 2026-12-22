import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ timezoneId: 'America/Los_Angeles' }); // Posting dates are the selected pharmacy's local dates.
const date = '2026-12-12';
const description = 'Review the handover notes before opening, then leave an update for the next pharmacist.';
const estimateLine = 'Estimated platform fee: AUD $25 for the selected day.';
const step = (page, label) => page.getByRole('region', { name: label + ' step', exact: true });
const next = page => page.getByRole('button', { name: 'Next', exact: true });
const fee = page => step(page, 'Review').getByRole('alert').filter({ hasText: 'Platform fee estimate' });
const baseline = process.env.CT_J03_CHARACTERIZE === '1';

async function screenshot(page, name) {
  if (!process.env.CT_J03_EVIDENCE) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ animations: 'disabled', path: process.env.CT_J03_EVIDENCE + '/' + name + '.png' });
}

for (const [persona, width, theme, site, location] of [
  ['owner', 320, 'dark', 101, 'Coast Community Pharmacy'],
  ['organization', 1440, 'light', 102, 'River Community Pharmacy'],
]) {
  test(`${persona} corrects a missing slot and reviews the exact local shift without posting (${width}px)`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 960 });
    await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
    await page.addInitScript(({ width, theme }) => {
      localStorage.setItem('ct-theme-mode', theme);
      if (width === 320) document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = '140%';
        document.body.style.fontSize = '1rem';
      });
    }, { width, theme });
    const sites = [
      { id: 101, name: 'Coast Community Pharmacy', timezone: 'Australia/Brisbane', software: [] },
      { id: 102, name: 'River Community Pharmacy', timezone: 'Australia/Sydney', software: [] },
    ];
    const user = persona === 'organization' ? { ...roleUsers.organization,
      memberships: roleUsers.organization.memberships.map(row => ({ ...row, pharmacies: sites, organization_pharmacies: sites })),
    } : { ...roleUsers.owner, pharmacies: [sites[0]],
      memberships: roleUsers.owner.memberships.map(row => ({ ...row, pharmacy_name: sites[0].name })),
    };
    const previews = [], unexpected = [], external = [], errors = [];
    let releaseRetry;
    const heldRetry = new Promise(resolve => { releaseRetry = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.fallback();
      external.push(url.origin);
      return route.abort();
    });
    await installApiFixture(page, user, async (route, { path, method }) => {
      if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, persona === 'owner' ? [sites[0]] : sites);
      if (method === 'POST' && path.endsWith('/shifts/calculate-rates/')) {
        return json(route, route.request().postDataJSON().slots.map(() => ({ rate: 87 })));
      }
      if (method === 'POST' && path.includes('/billing/posting-fee-preview/')) {
        previews.push([path, route.request().postDataJSON()]);
        if (previews.length === 1) { await route.abort('failed'); return true; }
        await heldRetry;
        return json(route, { currency: 'AUD', price_basis: 'per_worker_days', amount_cents: 2500,
          selected_day_count: 1, trial_days_remaining: 0, trial_covered_days: 0, lines: [estimateLine] });
      }
      if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
        unexpected.push([method, path]);
        return json(route, { detail: 'Unexpected fixture operation' }, 405);
      }
    });
    await page.goto('/dashboard/' + persona + '/post-shift?pharmacy_id=' + site + '&employment_type=LOCUM&workspace=internal');
    if (persona === 'owner') await expect(step(page, 'Details')).toContainText('Pharmacy: ' + location);
    else await expect(page.getByRole('combobox', { name: 'Pharmacy' })).toContainText(location);
    await page.getByRole('radio', { name: 'Pharmacist', exact: true }).click();
    await page.getByRole('textbox', { name: 'Description', exact: true }).fill(description);
    for (const label of ['Skills', 'Who sees it', 'Dates']) {
      await next(page).press('Enter');
      await expect(step(page, label)).toBeFocused();
    }

    const dates = step(page, 'Dates');
    await next(page).press('Enter');
    await expect(page.getByText('Add at least one date before you continue.')).toBeVisible();
    expect(previews).toHaveLength(0);
    await page.getByText('Add at least one date before you continue.').scrollIntoViewIfNeeded();
    await screenshot(page, persona + '-missing-date');
    await page.getByRole('button', { name: 'Go to date fields' }).press('Enter');
    const editor = dates.getByRole('heading', { name: 'Add a date', exact: true });
    await expect(editor).toBeFocused();
    const input = dates.getByRole('group', { name: 'Date', exact: true });
    for (const [label, value] of [['Day', '12'], ['Month', '12'], ['Year', '2026']]) {
      await input.getByRole('spinbutton', { name: label, exact: true }).click();
      await page.keyboard.type(value);
    }
    await page.keyboard.press('Tab');
    await expect(input.getByRole('button', { name: /selected date is Dec 12, 2026/ })).toBeVisible();
    await dates.getByLabel('Start', { exact: true }).first().fill('10:15');
    await dates.getByLabel('End', { exact: true }).first().fill('16:30');
    const time = dates.getByLabel('Start', { exact: true }).first();
    const timeBounds = await time.boundingBox();
    if (width === 320) {
      if (baseline) expect(timeBounds.width).toBeLessThan(125);
      else expect(timeBounds.width).toBeGreaterThanOrEqual(160);
    }
    await time.scrollIntoViewIfNeeded();
    await screenshot(page, persona + '-filled-time');
    await dates.getByRole('button', { name: 'Add date', exact: true }).press('Enter');
    await expect(dates.getByRole('button', { name: 'Edit date', exact: true })).toHaveCount(1);
    await next(page).press('Enter');
    await expect(step(page, 'Pay')).toBeFocused();
    await step(page, 'Pay').getByRole('radio', { name: /Fixed rate/ }).click();
    await step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true }).fill('87');
    await next(page).press('Enter');

    const review = step(page, 'Review');
    await expect(review).toBeFocused();
    const job = review.locator('[aria-label="Job board preview"]');
    await expect(job).toContainText(location);
    await expect(job).toContainText('Pharmacist');
    await expect(job).toContainText(/12 Dec|Dec 12/i);
    await expect(job).toContainText('10:15 AM – 4:30 PM');
    await expect(job.getByRole('heading', { name: '87/hr', exact: true })).toBeVisible();
    await expect(job.getByRole('button', { name: 'Apply Now', exact: true })).toBeDisabled();
    await expect(review.getByText(estimateLine, { exact: true })).toHaveCount(0);
    const retry = fee(page).getByRole('button', { name: 'Retry fee estimate' });
    await expect(retry).toBeVisible();
    if (baseline) await expect(fee(page)).toContainText('Failed to fetch');
    else {
      await expect(fee(page)).toContainText('We couldn’t load the fee estimate.');
      await expect(fee(page)).not.toContainText('Failed to fetch');
    }
    const request = ['/api/v1/billing/posting-fee-preview/' + site + '/', { employment_type: 'LOCUM', dates: [date] }];
    expect(previews).toEqual([request]);
    await retry.scrollIntoViewIfNeeded();
    await screenshot(page, persona + '-estimate-recovery');
    if (!baseline && process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await fee(page).evaluate(async node => (await window.axe.run(node, {
        runOnly: { type: 'rule', values: ['button-name', 'aria-valid-attr-value', 'aria-allowed-attr'] },
      })).violations.map(violation => violation.id));
      expect(violations).toEqual([]);
    }
    await retry.press('Enter');
    await expect(fee(page).getByRole('status')).toContainText('Loading the current fee estimate');
    if (baseline) await expect(page.locator('body')).toBeFocused();
    else await expect(fee(page).getByText('Platform fee estimate', { exact: true })).toBeFocused();
    releaseRetry();
    await expect(fee(page).getByText(estimateLine, { exact: true })).toBeVisible();
    expect(previews).toEqual([request, request]);
    await review.focus();
    await fee(page).scrollIntoViewIfNeeded();
    await screenshot(page, persona + '-healthy-review');

    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter');
    await expect(step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true })).toHaveValue('87');
    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter');
    await dates.getByRole('button', { name: 'Edit date', exact: true }).press('Enter');
    await expect(dates.getByLabel('Start', { exact: true }).first()).toHaveValue('10:15');
    await expect(dates.getByLabel('End', { exact: true }).first()).toHaveValue('16:30');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
    expect(unexpected).toEqual([]);
  });
}
