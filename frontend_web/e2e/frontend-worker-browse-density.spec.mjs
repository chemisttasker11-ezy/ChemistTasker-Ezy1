import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

test('worker Browse shows the first shift sooner without hiding lists or breaking keyboard navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort());
  const worker = { ...roleUsers.pharmacist, verified: true };
  const reads = [], writes = [];
  const fallback = reviewApi();
  await installApiFixture(page, worker, (route, ctx) => {
    const { path, method, url } = ctx;
    if (method === 'GET' && /\/(public|community)-shifts\/$/.test(path)) {
      reads.push({ path, query: url.search });
      return json(route, { results: [{
        id: 901, role_needed: 'PHARMACIST', role_label: 'Pharmacist',
        visibility: path.endsWith('/public-shifts/') ? 'PLATFORM' : 'LOCUM_CASUAL', employment_type: 'LOCUM',
        published_rates_visible: false,
        pharmacy_detail: { id: 900, name: 'Synthetic Shift Pharmacy', suburb: 'Indooroopilly' },
        slots: [{ id: 902, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '65.00' }],
      }], count: 1, next: null, previous: null });
    }
    if (method === 'GET' && path.endsWith('/shift-offers/')) return json(route, []);
    if (method !== 'GET' && /\/(shifts|public-shifts|community-shifts|shift-offers|saved-shifts)\//.test(path)) {
      writes.push(path);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    return fallback(route, ctx);
  });

  await page.goto('/dashboard/pharmacist/shifts/public?workspace=platform');
  const title = page.getByRole('heading', { name: 'Synthetic Shift Pharmacy', exact: true });
  const sections = page.getByRole('tablist', { name: 'Shift Centre sections' });
  const lists = page.getByRole('tablist', { name: 'Shift lists' });
  const expectGeometry = async (width, oneRow) => {
    const measures = await lists.getByRole('tab').evaluateAll(nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
    }));
    expect(measures).toHaveLength(5);
    if (oneRow) expect(new Set(measures.map(tab => tab.y)).size).toBe(1);
    for (const tab of measures) {
      expect(tab.height).toBeGreaterThanOrEqual(44);
      expect(tab.width).toBeGreaterThanOrEqual(44);
      expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth + 1);
      expect(tab.x).toBeGreaterThanOrEqual(0);
      expect(tab.x + tab.width).toBeLessThanOrEqual(width + 0.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  };
  await expect(title).toBeVisible();
  await expect(sections.getByRole('tab', { name: 'Public', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expectGeometry(390, true);
  expect((await title.boundingBox()).y).toBeLessThan(605);
  await expect(page.getByRole('button', { name: 'Save shift at Synthetic Shift Pharmacy', exact: true })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Apply Now', exact: true })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Open shift filters', exact: true })).toBeInViewport();
  await expect(page.getByRole('combobox', { name: 'Sort shifts', exact: true })).toBeInViewport();

  await page.setViewportSize({ width: 320, height: 844 });
  for (const name of ['Browse', /Saved/, 'Interested', 'Rejected', 'Offers']) await expect(lists.getByRole('tab', { name })).toBeVisible();
  await expectGeometry(320, false);
  const browse = lists.getByRole('tab', { name: 'Browse', exact: true });
  const offers = lists.getByRole('tab', { name: 'Offers', exact: true });
  await browse.focus();
  await page.keyboard.press('End');
  await expect(offers).toBeFocused();
  await expect(offers).toHaveCSS('outline-offset', '-2px');
  await expect(offers).toHaveCSS('outline-width', '2px');
  await page.keyboard.press('Enter');
  await expect(offers).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Offers', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review requested booking requirements', exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await sections.getByRole('tab', { name: 'Community', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/community(?:[?#]|$)/);
  await expect(sections.getByRole('tab', { name: 'Community', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Community', exact: true })).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: 'Browse', exact: true })).toBeVisible();
  await expect(title).toBeVisible();
  await expectGeometry(390, true);
  expect(reads.some(row => row.path.endsWith('/public-shifts/'))).toBe(true);
  expect(reads.some(row => row.path.endsWith('/community-shifts/'))).toBe(true);
  expect(writes).toEqual([]);
  await expect(page.getByText('$65.00', { exact: false })).toHaveCount(0);
});
