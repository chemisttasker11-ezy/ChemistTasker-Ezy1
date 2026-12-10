import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Run only against the isolated built Next public site');

const normalName = 'My account';
const longName = 'Alexandria Christopherson';
async function openFixture(page, { signedIn, width, large = false, path = '/' }) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN ?? 'http://127.0.0.1:43979').origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('The header fixture requires a loopback server');
  const user = { ...roleUsers.otherstaff, first_name: large ? longName : '', email: 'public-header@example.test' };
  const writes = [];
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installApiFixture(page, user, (route, { path, method }) => {
    if (path.endsWith('/users/token/refresh/') && method === 'POST') {
      // Existing session recovery stays inside this fixture; it never changes account state.
      return signedIn ? json(route, { access: 'synthetic-access' }) : json(route, { detail: 'No synthetic session' }, 401);
    }
    if (!['GET', 'HEAD'].includes(method)) {
      writes.push({ method, path });
      return json(route, { detail: 'No writes permitted by the header fixture' }, 405);
    }
    if (path.endsWith('/users/me/')) return signedIn ? json(route, user) : json(route, { detail: 'No synthetic session' }, 401);
    if (path.endsWith('/marketplace/me/listing-options/')) return json(route, { eligible_pharmacies: [], role_guidance: [] });
    return undefined;
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await page.goto(path);
  if (large) await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await page.evaluate(() => document.fonts.ready);
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'ChemistTasker home', exact: true })).toBeVisible();
  if (signedIn) await expect(header.locator('summary', { hasText: large ? longName : normalName })).toBeVisible();
  else await expect(header.getByText('Checking your session…')).toHaveCount(0);
  return { header, writes };
}

async function capture(page, target, label) {
  if (!process.env.CT_PUBLIC_HEADER_EVIDENCE) return;
  await page.evaluate(() => document.fonts.ready);
  await target.screenshot({ path: `${process.env.CT_PUBLIC_HEADER_EVIDENCE}/${label}.png` });
}

async function fitHeader(page, header) {
  const overflow = await header.evaluate(node => {
    const visibleControls = [...node.querySelectorAll('a,button,summary')]
      .filter(el => el.getClientRects().length && !el.classList.contains('skip-link'));
    return visibleControls.flatMap(el => {
      const rect = el.getBoundingClientRect();
      return rect.x < 0 || rect.right > innerWidth + 0.5
        ? [{ label: el.textContent, left: rect.x, right: rect.right }] : [];
    });
  });
  expect(overflow, 'All visible header controls fit horizontally').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);
}

async function auditHeader(page, header, testInfo) {
  if (!process.env.CT_AXE_SCRIPT) return;
  await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
  const violations = await header.evaluate(async node => {
    const result = await window.axe.run(node, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }));
  });
  await testInfo.attach('header-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
  expect(violations).toEqual([]);
}

for (const fixture of [
  { width: 390, signedIn: true },
  { width: 320, signedIn: true, large: true },
  { width: 390, signedIn: true, path: '/pricing' },
  { width: 320, signedIn: true, large: true, path: '/pricing' },
  { width: 390, signedIn: false },
  { width: 1440, signedIn: true },
  { width: 1440, signedIn: false },
]) {
  const { width, signedIn, large, path } = fixture;
  const label = `${width}-${signedIn ? 'signed-in' : 'signed-out'}${large ? '-large' : ''}${path === '/pricing' ? '-pricing' : ''}`;
  test(`public header fits and its navigation remains operable: ${label}`, async ({ page }, testInfo) => {
    const { header, writes } = await openFixture(page, fixture);
    const toggle = header.getByRole('button', { name: 'Open menu' });
    const accountSummary = header.locator('.nav-actions summary');
    await capture(page, header, `closed-${label}`);

    await fitHeader(page, header);
    const logo = await header.getByRole('link', { name: 'ChemistTasker home' }).boundingBox();
    expect(logo.width).toBe(width <= 760 ? 112 : 132);
    if (width < 500) {
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      const dimensions = await toggle.boundingBox();
      expect(dimensions.width).toBeGreaterThanOrEqual(44);
      expect(dimensions.height).toBeGreaterThanOrEqual(44);
      await toggle.press('Enter');
      const close = header.getByRole('button', { name: 'Close menu' });
      await expect(close).toHaveAttribute('aria-expanded', 'true');
      const menu = header.getByRole('navigation', { name: 'Mobile navigation' });
      await expect(menu).toBeVisible();
      await expect(close).toHaveAttribute('aria-controls', await menu.getAttribute('id'));
      await fitHeader(page, header);
      if (signedIn) {
        if (path === '/pricing') await expect(menu.getByRole('link', { name: 'Pricing', exact: true })).toHaveAttribute('aria-current', 'page');
        await expect(menu.getByRole('link', { name: 'Add marketplace item', exact: true })).toHaveAttribute('href', '/marketplace/new');
      } else {
        await expect(menu.getByRole('link', { name: 'Log in', exact: true })).toHaveAttribute('href', /^\/login/);
        await expect(menu.getByRole('link', { name: 'Create account' })).toHaveAttribute('href', '/register');
      }
      await capture(page, page, `mobile-menu-${label}`);
      await auditHeader(page, header, testInfo);
      const link = menu.getByRole('link', { name: 'Contact', exact: true });
      await link.focus();
      await expect(link).toBeInViewport();
      await link.press('Escape');
      await expect(menu).not.toBeVisible();
      await expect(toggle).toBeFocused();
    } else {
      await expect(header.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
      await expect(toggle).not.toBeVisible();
      if (signedIn) await expect(header.getByRole('link', { name: '+ Add item', exact: true })).toBeVisible();
      else await expect(header.getByRole('link', { name: 'Create account' })).toHaveAttribute('href', '/register');
    }

    if (signedIn) {
      await expect(accountSummary).toHaveAccessibleName(large ? longName : normalName);
      if (large) expect(await accountSummary.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(28);
      expect((await accountSummary.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await accountSummary.press('Enter');
      const account = header.getByRole('navigation', { name: 'Account', exact: true });
      await expect(account.getByRole('link', { name: 'My dashboard' })).toHaveAttribute('href', '/dashboard');
      await expect(account.getByRole('link', { name: '+ Add marketplace item' })).toHaveAttribute('href', '/marketplace/new');
      await expect(account.getByRole('link', { name: 'My listings' })).toHaveAttribute('href', '/marketplace/mine');
      await expect(account.getByRole('button', { name: 'Log out' })).toBeVisible();
      await fitHeader(page, header);
      await capture(page, page, `account-${label}`);
      await auditHeader(page, header, testInfo);
      if (width < 500) {
        await account.getByRole('link', { name: 'My dashboard' }).press('Escape');
        await expect(account).not.toBeVisible();
        await expect(accountSummary).toBeFocused();
      }
    }
    expect(writes).toEqual([]);
  });
}
