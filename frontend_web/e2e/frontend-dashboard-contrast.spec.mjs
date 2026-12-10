import { test, expect } from '@playwright/test';
import { installApiFixture, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

test.describe.configure({ retries: 0 });

function rgba(value) {
  const values = value.match(/[\d.]+/g)?.map(Number);
  if (!values || values.length < 3) throw new Error(`Unsupported computed colour: ${value}`);
  return [...values.slice(0, 3), values[3] ?? 1];
}

function luminance(rgb) {
  const linear = rgb.slice(0, 3).map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(first, second) {
  const light = Math.max(luminance(first), luminance(second));
  const dark = Math.min(luminance(first), luminance(second));
  return (light + 0.05) / (dark + 0.05);
}

function minimumHeaderContrast(foreground, background) {
  const [r, g, b, alpha] = rgba(background);
  // The light header is translucent over scrolling content. Check both
  // extremes of its possible backing rather than assuming a white page.
  return Math.min(...[0, 255].map(backing => contrast(rgba(foreground),
    [r, g, b].map(channel => channel * alpha + backing * (1 - alpha)))));
}

for (const mode of ['dark', 'light']) test(`desktop title and approved logo stay readable in ${mode} mode without changing the phone shell`, async ({ page }) => {
  await installApiFixture(page, roleUsers.pharmacist, reviewApi());
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), mode);
    // Contrast is measured on an exact authorized Internal workspace, not the verified worker's default Platform.
    await page.goto('/dashboard/pharmacist/invoice?workspace=internal&pharmacy_id=101');
    await expect(page.getByText('Invoices', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
    const header = page.getByRole('banner');
    const title = header.getByText('Manage Invoices', { exact: true });
    const workspace = header.getByText('Internal Workspace', { exact: true });
    await expect(title).toBeVisible();
    await expect(workspace).toBeVisible();
    await expect(header.getByRole('button', { name: /Select pharmacy workspace\. Smoke Pharmacy\./ })).toBeVisible();
    const background = await header.evaluate(node => getComputedStyle(node).backgroundColor);
    for (const label of [workspace, title]) {
      const colour = await label.evaluate(node => getComputedStyle(node).color);
      expect.soft(minimumHeaderContrast(colour, background), `${mode} desktop title contrast`).toBeGreaterThanOrEqual(4.5);
    }

    const sidebar = page.getByRole('complementary', { name: 'Dashboard navigation' });
    const logo = sidebar.getByRole('link', { name: 'ChemistTasker home' });
    await expect(logo).toBeVisible();
    const logoImage = logo.getByRole('img', { name: 'ChemistTasker' });
    await expect(logoImage).toHaveCSS('width', '124px');
    // Owner 2026-12-10: dark mode shows the light-on-dark artwork instead of the navy wordmark on a white plate.
    const artwork = await logoImage.getAttribute('src');
    if (mode === 'dark') {
      expect(artwork, 'Dark sidebar shows the light-on-dark artwork').toMatch(/chemisttasker-logo-on-dark/);
      const sidebarBackground = rgba(await logo.evaluate(node => getComputedStyle(node.closest('aside')).backgroundColor));
      expect.soft(sidebarBackground[3], 'The dark sidebar behind the artwork is opaque').toBe(1);
      // #EAF1FF is the artwork's ink (the dark theme text colour); it must read on the sidebar it sits on.
      expect.soft(contrast([234, 241, 255, 1], sidebarBackground), 'Logo ink contrast on the dark sidebar').toBeGreaterThanOrEqual(4.5);
    } else {
      expect(artwork, 'Light sidebar keeps the approved navy artwork').not.toMatch(/chemisttasker-logo-on-dark/);
    }
    // Keyboard focus remains on the real home link, with a visible outline
    // against the surrounding sidebar; no overlay or replacement image.
    await page.keyboard.press('Tab');
    await expect(logo).toBeFocused();
    const focus = await logo.evaluate(node => ({
      visible: node.matches(':focus-visible'),
      width: parseFloat(getComputedStyle(node).outlineWidth),
      colour: getComputedStyle(node).outlineColor,
      background: getComputedStyle(node.closest('aside')).backgroundColor,
    }));
    expect(focus.visible).toBe(true);
    expect(focus.width).toBeGreaterThanOrEqual(2);
    expect(contrast(rgba(focus.colour), rgba(focus.background))).toBeGreaterThanOrEqual(3);
    await logo.hover();
    await expect(logo).toHaveCSS('opacity', '0.88');

    await page.setViewportSize({ width: 390, height: 960 });
    await expect(sidebar).toBeHidden();
    await expect(title).toBeHidden();
    await expect(header.getByRole('link', { name: 'ChemistTasker home' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Open dashboard navigation' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const [area, role, expectedTitle] of [
  ['owner', roleUsers.owner, 'Owner Dashboard'],
  ['admin/101', roleUsers.admin, 'Smoke Pharmacy'],
]) test(`desktop dark masthead has contrast for the ${area} role title and workspace label`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'dark'));
  await installApiFixture(page, role, reviewApi());
  const site = '?workspace=internal&pharmacy_id=101';
  await page.goto(`/dashboard/${area}/shifts/51${site}`);
  await expect(page.locator('html')).toHaveAttribute('data-ct-theme', 'dark');
  const masthead = page.locator('[data-ct-dashboard-masthead]');
  const title = masthead.getByText(expectedTitle, { exact: true });
  const workspace = masthead.getByText('Internal Workspace', { exact: true });
  const back = page.getByRole('link', { name: 'Back to Shift Centre' });
  await expect(back).toHaveAttribute('href', `/dashboard/${area}/shift-center/active${site}`);
  await expect(title).toBeVisible();
  await expect(workspace).toBeVisible();
  // The initial admin workspace shell can remount while its pharmacy resolves.
  // Measure the settled labels and their own header in the same browser call.
  for (const [label, name] of [[title, 'title'], [workspace, 'workspace']]) {
    const { colour, background } = await label.evaluate(node => ({
      colour: getComputedStyle(node).color,
      background: getComputedStyle(node.closest('[data-ct-dashboard-masthead]')).backgroundColor,
    }));
    expect.soft(minimumHeaderContrast(colour, background), `${area} dark masthead ${name}`).toBeGreaterThanOrEqual(4.5);
  }
  await page.setViewportSize({ width: 390, height: 920 });
  await expect(title).toBeHidden();
  await expect(workspace).toBeHidden();
  await expect(masthead.getByRole('button', { name: 'Open dashboard navigation' })).toBeVisible();
});
