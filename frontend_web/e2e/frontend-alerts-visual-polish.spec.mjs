import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ timezoneId: 'Australia/Brisbane' });

for (const [width, mode] of [[390, 'light'], [1440, 'dark']]) {
  test(`alerts and preferences stay readable at ${width}px in ${mode}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 940 });
    await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), mode);
    const title = 'A change to your confirmed Friday evening booking';
    const writes = [];
    const preferences = {
      categories: { offers: { app_enabled: true, email_enabled: false }, hub_tags: { app_enabled: true, email_enabled: true } },
      mandatory: ['money', 'security'],
      events: { offer_changed: { category: 'offers', label: 'Offer changed', channels: { app_enabled: null, email_enabled: false } } },
    };
    await installApiFixture(page, roleUsers.pharmacist, (route, { method, path }) => {
      if (path.endsWith('/alert-preferences/')) {
        if (method !== 'GET') writes.push([method, path]);
        return json(route, preferences);
      }
      if (path.endsWith('/alerts/') && method === 'GET') return json(route, { next: null, results: [
        { id: 91, title, body: 'Review the revised dates in your workspace.\nPlease check before confirming.',
          read_at: null, created_at: '2026-12-03T01:00:00Z', action_url: '/dashboard/pharmacist/shifts', payload: { important: true } },
        { id: 92, title: 'Your availability was updated', body: 'Your current availability is saved.',
          read_at: '2026-12-03T00:00:00Z', created_at: '2026-12-02T23:00:00Z', action_url: null, payload: {} },
      ] });
      if (path.endsWith('/alerts/mark-read/')) writes.push([method, path]);
    });
    await page.goto('/dashboard/alerts');
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
    const inbox = page.getByRole('region', { name: 'Recent alerts', exact: true });
    const firstRow = inbox.getByRole('listitem').filter({ hasText: title });
    await expect(firstRow.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(firstRow.getByText('Unread', { exact: true })).toBeVisible();
    await expect(firstRow.getByText('Important', { exact: true })).toBeVisible();
    await expect(firstRow.locator('time')).toHaveText('Thu, 3 Dec, 11:00 am');
    const geometry = await firstRow.evaluate(node => {
      const action = Array.from(node.querySelectorAll('button')).find(button => button.textContent.trim() === 'Open');
      const item = node.getBoundingClientRect(), control = action.getBoundingClientRect();
      return { contained: item.left <= control.left && control.right <= item.right, height: control.height, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    expect(geometry).toEqual({ contained: true, height: 44, overflow: false });
    await page.screenshot({ path: info.outputPath(`alerts-inbox-${width}-${mode}.png`) });
    await page.getByRole('button', { name: 'Settings', exact: true }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Alert settings', exact: true })).toBeVisible();
    const defaults = page.getByRole('region', { name: 'Alert preferences', exact: true });
    await expect(defaults.getByRole('group', { name: 'offers', exact: true }).getByRole('checkbox', { name: 'In app', exact: true })).toBeChecked();
    const controls = page.getByRole('region', { name: 'Individual alerts', exact: true });
    await controls.getByLabel('Alert type').selectOption('offer_changed');
    await expect(controls.getByLabel('In-app delivery')).toHaveValue('default');
    if (process.env.CT_P4_AXE_JS) {
      await page.addScriptTag({ path: process.env.CT_P4_AXE_JS });
      const findings = await defaults.evaluate(async node => (await window.axe.run(node,
        { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map(row => row.id));
      expect(findings).toEqual([]);
    }
    expect(writes).toEqual([]);
    await page.screenshot({ path: info.outputPath(`alerts-settings-${width}-${mode}.png`) });
  });
}
