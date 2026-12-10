import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const name = 'Harbour Health Pharmacy and Wellness Centre';
const baseline = process.env.CT_OWNER_OVERVIEW_BASELINE === '1';
const pharmacy = { id: 101, name };
const owner = {
  ...roleUsers.owner,
  first_name: 'Morgan',
  last_name: 'Harper',
  memberships: [{ ...roleUsers.owner.memberships[0], pharmacy_name: name }],
  pharmacies: [pharmacy],
};
const scopedUrl = '/dashboard/owner/overview?workspace=internal&pharmacy_id=101';
const dashboard = {
  selected_pharmacy: pharmacy,
  shift_summary: { open_count: 3, confirmed_count: 9, upcoming_confirmed_count: 5, all_count: 9 },
  upcoming_stats: { today: 12, week: 20, month: 25 },
  workspace_upcoming_stats: { today: 2, week: 6, month: 11 },
  invoice_summary: { unpaid_count: 2, unpaid_total: '$12,740.50' },
  shifts: [{ id: 401, pharmacy_name: name, date: '2027-01-12' },
    { id: 402, pharmacy_name: name, date: '2027-01-13' }],
  activity: [{ title: 'Booked cover', description: name, kind: 'shift', time: 'Today' }],
};

async function fixture(page, { response = () => [dashboard, 200], user = owner, pharmacies = () => [[pharmacy], 200] } = {}) {
  const reads = [];
  const pharmacyReads = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' ? route.continue() : route.abort();
  });
  await installApiFixture(page, user, (route, { path, method, url }) => {
    if (path.endsWith('/dashboard/owner/')) {
      reads.push({ method, workspace: url.searchParams.get('workspace'), id: url.searchParams.get('pharmacy_id') });
      return json(route, ...response());
    }
    if (path.endsWith('/pharmacies/')) {
      pharmacyReads.push(method);
      return json(route, ...pharmacies());
    }
    if (path.endsWith('/pill-rewards/balance/')) return json(route, { balance: 46 });
  });
  return { reads, pharmacyReads };
}


for (const { width, mode, amount } of [
  { width: 390, mode: 'light', amount: '$12,740.50' },
  { width: 1440, mode: 'light', amount: '$12,740.50' },
  { width: 320, mode: 'dark', amount: '$912,740.50' },
]) {
  test(`owner operational overview shows current scope and visible work at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), mode);
    const { reads } = await fixture(page, { response: () => [{
      ...dashboard, invoice_summary: { ...dashboard.invoice_summary, unpaid_total: amount },
    }, 200] });
    await page.goto(scopedUrl);
    const heading = page.getByRole('heading', { name: 'Upcoming shifts' });
    await expect(heading).toBeVisible();
    await expect(page.getByText(amount, { exact: true })).toBeVisible();
    await expect(page.getByText('Booked cover', { exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
    expect(reads.at(-1)).toEqual({ method: 'GET', workspace: 'internal', id: '101' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!baseline) {
      await expect(page.getByRole('heading', { name: 'Pharmacy operations', level: 1 })).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toBeInViewport();
      const metrics = page.getByRole('region', { name: 'Operational overview' });
      await expect(metrics.getByRole('button', { name: /Outstanding invoices.*View invoices/ })).toContainText('2 unpaid invoices');
      await expect(metrics.getByText(amount, { exact: true })).toBeInViewport();
      await expect(metrics.getByRole('button', { name: /Confirmed cover/ })).toContainText('5');
      await expect(metrics.getByRole('button', { name: /Shifts today/ })).toContainText('2');
      const shifts = page.getByRole('region', { name: 'Upcoming shifts' });
      await expect(shifts.getByText(/Tue, 12 Jan/)).toBeInViewport();
      await expect(shifts.getByText(/Wed, 13 Jan/)).toBeVisible();
      await expect(shifts.getByRole('button', { name: 'Shift Centre', exact: true })).toBeVisible();
      expect(await heading.evaluate(node => node.getBoundingClientRect().height <= 1.1 * parseFloat(getComputedStyle(node).lineHeight))).toBe(true);
      // A dated row must not look like a detail action if it does not open that shift.
      await expect(shifts.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
      expect((await heading.boundingBox()).y).toBeLessThan(width < 600 ? 640 : 540);
      expect((await page.getByRole('button', { name: 'Post a shift', exact: true }).boundingBox()).height).toBeGreaterThanOrEqual(44);
      if (process.env.CT_OWNER_OVERVIEW_AXE) {
        await page.addScriptTag({ path: process.env.CT_OWNER_OVERVIEW_AXE });
        const problems = await page.evaluate(async () => {
          const overview = document.querySelector('main [data-ct-tokens]:has(h1)');
          const results = await window.axe.run(overview, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
          return results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }));
        });
        expect(problems).toEqual([]);
      }
    }
    const screenshotPath = testInfo.outputPath(`owner-overview-${width}.png`);
    await page.screenshot({ path: screenshotPath, animations: 'disabled' });
    const geometry = await page.evaluate(() => {
      const position = node => {
        if (!node) return null;
        const {x,y,width,height} = node.getBoundingClientRect();
        return {x,y,width,height};
      };
      const title = document.querySelector('main h1');
      const heading = [...document.querySelectorAll('main h2')].find(node => node.textContent === 'Upcoming shifts');
      const stage = title?.closest('header') ?? title?.closest('section');
      const post = [...(stage?.querySelectorAll('button') ?? [])].find(node => node.textContent.trim() === 'Post a shift');
      const art = stage?.querySelector('svg[viewBox="0 0 300 150"]');
      return {
        title: position(title), stage: position(stage), post: position(post), upcoming: position(heading),
        artwork: art ? { ariaHidden: art.getAttribute('aria-hidden'), focusable: art.getAttribute('focusable') } : null,
      };
    });
    await testInfo.attach('overview-geometry', {body: JSON.stringify({...geometry, reads}, null, 2), contentType: 'application/json'});
    if (!baseline) {
      expect(geometry.artwork).toEqual({ariaHidden: 'true', focusable: 'false'});
      const masthead = page.getByRole('heading', { name: 'Pharmacy operations', level: 1 });
      await expect(masthead).toHaveCSS('font-family', /Outfit/);
      const background = await masthead.evaluate(node => getComputedStyle(node.closest('header')).backgroundImage);
      expect(background).toContain('linear-gradient');
      // Even at 320px with a wrapped scope, the branded stage is not an oversized hero.
      expect(geometry.stage.height).toBeLessThan(width < 600 ? 180 : 125);
    }
    if (!baseline && width === 1440) {
      const post = page.getByRole('button', { name: 'Post a shift', exact: true });
      await post.focus();
      await expect(post).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/dashboard\/owner\/post-shift(?:[/?#]|$)/);
    }
    if (!baseline && width === 390) {
      const confirmed = page.getByRole('button', { name: /Confirmed cover/ });
      await confirmed.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/dashboard\/owner\/shift-center\/confirmed/);
      await expect(page.getByRole('tab', { name: 'Confirmed' })).toHaveAttribute('aria-selected', 'true');
    }
    if (!baseline && width === 320) {
      const invoices = page.getByRole('button', { name: /Outstanding invoices.*View invoices/ });
      await invoices.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/dashboard\/owner\/invoice/);
    }
  });
}

test('owner overview outage keeps tools available and keyboard recovery only reloads its scoped read', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 960 });
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'light'));
  let outage = true;
  const { reads } = await fixture(page, {
    response: () => outage ? [{ detail: 'Synthetic upstream unavailable' }, 503] : [dashboard, 200],
  });
  await page.goto(scopedUrl);
  const retry = page.getByRole('button', { name: baseline ? 'Retry' : 'Reload overview', exact: true });
  await expect(retry).toBeVisible();
  if (!baseline) {
    await expect(retry).toHaveText('Reload');
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByText('No upcoming shifts in this view.')).toHaveCount(0);
  await expect(page.getByText('$12,740.50')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toBeInViewport();
  const before = reads.length;
  await page.screenshot({ path: testInfo.outputPath('owner-overview-outage-390.png'), animations: 'disabled' });
  if (baseline) return;

  outage = false;
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Pharmacy operations', level: 1 })).toBeFocused();
  await expect(page.getByText('$12,740.50', { exact: true })).toBeInViewport();
  await expect(page).toHaveURL(/\/dashboard\/owner\/overview\?workspace=internal&pharmacy_id=101/);
  expect(reads.slice(before)).toEqual([{ method: 'GET', workspace: 'internal', id: '101' }]);
});
