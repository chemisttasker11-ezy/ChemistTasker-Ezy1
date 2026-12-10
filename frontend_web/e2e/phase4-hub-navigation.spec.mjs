import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const hubPath = '/dashboard/pharmacy-hub';
const openNav = /^Hubs and groups\. Showing/;
const currentNav = 'nav[aria-label="Hubs and groups"]';
const pharmacist = 'Pharmacist Hub';
const publicHub = 'Everyone Hub';
const members = 'Labelled with the role, not a guessed workspace';
const context = {
  pharmacies: [],
  organizations: [],
  community_groups: [],
  organization_groups: [],
  chemisttasker_hubs: [
    { key: 'public', label: publicHub, audience_type: 'PUBLIC' },
    { key: 'pharmacist', label: pharmacist, audience_type: 'PHARMACIST' },
  ],
};
const group = {
  id: 47, pharmacy: 44, name: 'Fixture dispensary group', member_count: 5, is_member: true,
};
const pharmacy = {
  id: 44, name: 'Fixture Harbour Pharmacy', organization_id: 88, can_create_group: true,
};
const org = {
  id: 88, name: 'Fixture Harbour Group', can_manage_profile: false, is_org_admin: false,
};
const post = {
  id: 184, scope_type: 'platform', scope_target_id: 1, body: members, visibility: 'PLATFORM',
  allow_comments: true, comment_count: 0, reaction_summary: {}, created_at: '2026-12-03T10:00:00+10:00',
  author: {
    id: 9100, role: 'PHARMACIST',
    user_details: { id: 9101, first_name: 'Casey', last_name: 'Example', username: 'fixture-casey' },
  },
};

async function installHub(page, hubContext, user, theme) {
  const calls = [];
  await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), theme);
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    return ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ? route.continue() : route.abort();
  });
  await installApiFixture(page, { ...user, public_community_enabled: true }, (route, { path, method, url }) => {
    if (!path.startsWith('/api/v1/hub/')) return;
    calls.push({ path, method, params: Object.fromEntries(url.searchParams) });
    if (path === '/api/v1/hub/context/') return json(route, hubContext);
    if (path === '/api/v1/hub/posts/') {
      const results = url.searchParams.get('platform_hub') === 'pharmacist' ? [post] : [];
      return json(route, { results, count: results.length, next: null, previous: null });
    }
    if (path === '/api/v1/hub/polls/') return json(route, { results: [], count: 0, next: null, previous: null });
  });
  return calls;
}

for (const [width, theme] of [[1440, 'light'], [390, 'light'], [320, 'dark']]) {
  test(`scoped public navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await installHub(page, context, roleUsers.pharmacist, theme);
    await page.goto(hubPath + '?scope=platform&platform_hub=pharmacist');
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', theme);
    await expect(page.getByRole('heading', { name: pharmacist, exact: true })).toBeVisible();
    await expect(page.getByText(members, { exact: true })).toBeVisible();

    const drawerButton = page.getByRole('button', { name: openNav });
    const mobile = width < 900;
    if (mobile) await drawerButton.click();
    await expect(page.getByText('ChemistTasker hubs', { exact: true })).toBeVisible();

    if (process.env.CT_HUB_NAV_CAPTURE) {
      const phase = process.env.CT_HUB_NAV_BEFORE ? 'before' : 'after';
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(process.env.CT_HUB_NAV_CAPTURE, `${phase}-public-${width}-${theme}.png`), animations: 'disabled' });
    }
    if (process.env.CT_HUB_NAV_BEFORE) {
      // Prove the fully loaded baseline offers an inert Pharmacy home without a pharmacy.
      await expect(page.getByText('Pharmacy home', { exact: true })).toBeVisible();
      return;
    }

    const nav = page.getByRole('navigation', { name: 'Hubs and groups', exact: true });
    await expect(nav).toBeVisible();
    await expect(nav.getByText(/Pharmacy home|Community groups|Organisation groups|Organisation home/)).toHaveCount(0);
    await expect(nav.getByRole('combobox')).toHaveCount(0);
    await expect(nav.getByRole('button', { name: /Create.*group/i })).toHaveCount(0);
    const current = nav.getByRole('button', { name: new RegExp(pharmacist) });
    const next = nav.getByRole('button', { name: new RegExp(publicHub) });
    await expect(current).toHaveAttribute('aria-current', 'location');
    await expect(next).not.toHaveAttribute('aria-current', 'location');
    await expect(current).toBeInViewport();
    // Read the rail and row in one animation frame. Comparing separate
    // Playwright boxes sampled during Drawer Slide mixes two transforms.
    const geometry = () => current.evaluate((node) => {
      const row = node.getBoundingClientRect();
      const rail = node.closest('nav').getBoundingClientRect();
      return {
        left: rail.left,
        right: rail.right,
        width: rail.width,
        height: rail.height,
        rowHeight: row.height,
        leftInset: row.left - rail.left,
        rightInset: rail.right - row.right,
      };
    });
    await expect.poll(async () => (await geometry()).left).toBeGreaterThanOrEqual(-1);
    const rail = await geometry();
    expect(rail.right).toBeLessThanOrEqual(width + 1);
    expect(rail.rowHeight).toBeGreaterThanOrEqual(44);
    expect(rail.leftInset).toBeGreaterThanOrEqual(8);
    expect(Math.abs(rail.leftInset - rail.rightInset)).toBeLessThanOrEqual(2);
    if (!mobile) {
      expect(rail.width).toBeLessThanOrEqual(220);
      expect(rail.height).toBeLessThan(260);
    }
    if (mobile) {
      const close = nav.getByRole('button', { name: 'Close hub navigation' });
      await expect(close).toBeInViewport();
      expect((await close.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    if (process.env.CT_HUB_NAV_AXE) {
      await page.addScriptTag({ path: process.env.CT_HUB_NAV_AXE });
      const violations = await page.evaluate(selector =>
        window.axe.run(selector, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })
          .then(result => result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))), currentNav);
      expect(violations).toEqual([]);
    }
    if (!mobile) {
      const collapse = nav.getByRole('button', { name: 'Collapse hub navigation' });
      await collapse.focus();
      await page.keyboard.press('Enter');
      const expand = nav.getByRole('button', { name: 'Expand hub navigation' });
      await expect(expand).toBeFocused();
      await expect(expand).toHaveAttribute('aria-expanded', 'false');
      await expect(nav.getByRole('button', { name: pharmacist, exact: true })).toHaveAttribute('aria-current', 'location');
      await expect(nav.getByRole('button', { name: publicHub, exact: true })).toBeVisible();
    } else {
      await page.keyboard.press('Escape');
      await expect(drawerButton).toBeFocused();
      await expect(drawerButton).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Enter');
    }
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: publicHub, exact: true })).toBeVisible();
    await expect.poll(() => calls.some(call => call.path === '/api/v1/hub/posts/' && call.params.platform_hub === 'public')).toBeTruthy();
    expect(calls.every(call => call.method === 'GET' && !call.params.pharmacy_id)).toBe(true);
  });
}

test('mixed navigation retains authorised pharmacy and organisation destinations without offering unavailable creation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls = await installHub(page, {
    ...context,
    pharmacies: [pharmacy], organizations: [org], community_groups: [group],
    default_pharmacy_id: pharmacy.id, default_organization_id: org.id,
  }, roleUsers.organization, 'light');
  await page.goto(hubPath);

  const nav = page.getByRole('navigation', { name: 'Hubs and groups', exact: true });
  const pharmacyHome = nav.getByRole('button', { name: 'Pharmacy home' });
  await expect(page.getByRole('heading', { name: pharmacy.name, exact: true })).toBeVisible();
  await expect(pharmacyHome).toHaveAttribute('aria-current', 'location');
  await expect(nav.getByRole('combobox', { name: 'Pharmacy' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Create community group', exact: true })).toBeEnabled();
  await expect(nav.getByRole('button', { name: 'Create organisation group', exact: true })).toHaveCount(0);
  const groupButton = nav.getByRole('button', { name: new RegExp(group.name) });
  await groupButton.click();
  await expect(page.getByRole('heading', { name: group.name, exact: true })).toBeVisible();
  await expect(groupButton).toHaveAttribute('aria-current', 'location');
  const organisation = nav.getByRole('button', { name: new RegExp('Organisation home.*' + org.name) });
  await organisation.click();
  await expect(page.getByRole('heading', { name: org.name, exact: true })).toBeVisible();
  await expect(organisation).toHaveAttribute('aria-current', 'location');
  await expect(pharmacyHome).not.toHaveAttribute('aria-current', 'location');
  expect(calls.every(call => call.method === 'GET')).toBe(true);
});
