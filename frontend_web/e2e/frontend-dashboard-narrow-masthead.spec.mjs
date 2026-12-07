import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

for (const width of [320, 360, 375, 390]) {
  test(`navigation and search remain separate at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
    await installApiFixture(page, { ...roleUsers.pharmacist, public_community_enabled: true }, (route, { path }) => {
      if (path === '/api/v1/hub/context/') return json(route, {}, 503);
    });
    await page.goto('/dashboard/pharmacy-hub?scope=platform&platform_hub=pharmacist');
    await expect(page.getByText('Hubs couldn’t load', { exact: true })).toBeVisible();
    const masthead = page.locator('[data-ct-dashboard-masthead]');
    const logo = masthead.getByRole('link', { name: 'ChemistTasker home' });
    const search = masthead.getByRole('button', { name: 'open search' });
    const nav = masthead.getByRole('button', { name: 'Open dashboard navigation' });
    for (const el of [logo, search, nav]) await expect(el).toBeInViewport();
    const bounds = await Promise.all([logo, search, nav].map(el => el.boundingBox()));
    for (const box of bounds) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    for (const target of bounds.slice(1)) {
      expect(target.height).toBeGreaterThanOrEqual(44);
      const mark = bounds[0];
      const overlap = mark.x < target.x + target.width && mark.x + mark.width > target.x
        && mark.y < target.y + target.height && mark.y + mark.height > target.y;
      expect(overlap).toBe(false);
    }
    await page.screenshot({ path: testInfo.outputPath(`masthead-${width}.png`), animations: 'disabled' });
    await search.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'close search dialog' }).press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(search).toBeFocused();
  });
}
