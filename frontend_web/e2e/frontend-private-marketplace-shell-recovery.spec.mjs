import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const origin = process.env.CT_PUBLIC_ETHICAL_SHELL_ORIGIN;
test.skip(!origin, 'Run with an isolated Next app.');
const base = '/marketplace/ethical';
const guidance = '/marketplace/medicines';
const access = '/marketplace/ethical/access';
const leaves = [base, base + '/inventory', base + '/listings', base + '/listings/new', base + '/transfers'];
const noContext = { contexts: [], application_enabled: false, private_read_enabled: false };
const diagnostic = 'Synthetic internal access diagnostic';
const view = page => page.locator('main#public-content .market-workspace');
const headline = (page, name) => view(page).getByRole('heading', { name, exact: true });

async function mount(page, { signedOut = false, user = roleUsers.owner, responses = [] } = {}) {
  const audit = { checks: [], protected: [], writes: [], external: [] };
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.fallback();
    audit.external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, user, async (route, { path, method }) => {
    // The browser-session module may perform a synthetic token refresh on a 401.
    if (signedOut && (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/'))) {
      return json(route, { detail: 'Signed out' }, 401);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      audit.writes.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (!path.includes('/ethical/')) return undefined;
    if (path.endsWith('/ethical/me/access/')) {
      audit.checks.push([method, path]);
      const [status, data] = await (responses.shift() ?? [200, noContext]);
      return json(route, data, status);
    }
    audit.protected.push([method, path]);
    return json(route, { detail: 'This fixture never opens operational tools or data' }, 403);
  });
  return audit;
}

for (const path of leaves) {
  test('signed-out shell resumes ' + path, async ({ page }) => {
    const audit = await mount(page, { signedOut: true });
    expect((await page.goto(path + '?ignore=arbitrary#ignored')).status()).toBe(200);
    await expect(headline(page, 'Sign in for the private ethical marketplace')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    const signIn = view(page).getByRole('link', { name: 'Sign in securely' });
    const target = new URL(await signIn.getAttribute('href'), origin);
    expect(target.pathname).toBe('/login');
    expect(target.searchParams.get('next')).toBe(path);
    if (path === base && process.env.CT_ETHICAL_SHELL_VISUAL_DIR) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(process.env.CT_ETHICAL_SHELL_VISUAL_DIR, 'shell-sign-in.png'), animations: 'disabled' });
    }
    if (path.endsWith('/transfers')) {
      await signIn.press('Enter');
      await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === path);
    }
    expect(audit).toEqual({ checks: [], protected: [], writes: [], external: [] });
  });

  test('denied shell exits to public guidance ' + path, async ({ page }) => {
    const audit = await mount(page, { user: roleUsers.admin, responses: [[403, { detail: diagnostic }]] });
    await page.goto(path);
    await expect(headline(page, 'Private access isn’t available for this account')).toBeVisible();
    await expect(view(page).getByText(diagnostic)).toHaveCount(0);
    await expect(view(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await view(page).getByRole('link', { name: 'Back to access guidance' }).press('Enter');
    await expect(page).toHaveURL(new URL(guidance, origin).href);
    expect(audit.checks).toHaveLength(1);
    expect(audit.protected).toEqual([]);
    expect(audit.writes).toEqual([]);
    expect(audit.external).toEqual([]);
  });
}

test('pending then unavailable shell offers same read and only shows empty after confirmation', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const audit = await mount(page, { responses: [held, [200, noContext]] });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(leaves[2]);
  await expect.poll(() => audit.checks.length).toBe(1);
  await expect(view(page).getByRole('status')).toHaveText('Checking secure ethical access…');
  await expect(headline(page, 'No eligible pharmacy context')).toHaveCount(0);
  release([503, { detail: diagnostic }]);
  await expect(headline(page, 'Couldn’t check your pharmacy access')).toBeVisible();
  await expect(headline(page, 'No eligible pharmacy context')).toHaveCount(0);
  await expect(view(page).getByText(diagnostic)).toHaveCount(0);
  await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
  const retry = view(page).getByRole('button', { name: 'Try again' });
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (process.env.CT_ETHICAL_SHELL_AXE) {
    await page.addScriptTag({ path: process.env.CT_ETHICAL_SHELL_AXE });
    const violations = await page.evaluate(async () => (await window.axe.run('.ethical-access-state', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations.map(({ id }) => id));
    expect(violations).toEqual([]);
  }
  if (process.env.CT_ETHICAL_SHELL_VISUAL_DIR) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(process.env.CT_ETHICAL_SHELL_VISUAL_DIR, 'shell-recovery-320.png'), animations: 'disabled' });
  }
  await retry.press('Enter');
  await expect(headline(page, 'No eligible pharmacy context')).toBeVisible();
  await expect(view(page).getByRole('link', { name: 'Check pharmacy access' })).toHaveAttribute('href', access);
  expect(audit.checks).toHaveLength(2);
  expect(audit.protected).toEqual([]);
  expect(audit.writes).toEqual([]);
  expect(audit.external).toEqual([]);
});

test('known blocker preserves the authority guidance and exposes the access link only', async ({ page }) => {
  const context = {
    pharmacy: { id: 101, label: 'Synthetic site awaiting verification', suburb: '', state: 'QLD' },
    pharmacy_id: 101, admitted: false, is_owner: true, action: '', blockers: [{ code: 'PHARMACY_APPROVAL_REQUIRED', message: 'Check pharmacy verification with your administrator.' }], grant_actions: [],
  };
  const audit = await mount(page, { responses: [[200, { ...noContext, contexts: [context] }]] });
  await page.goto(leaves[1]);
  await expect(headline(page, 'Complete these access steps')).toBeVisible();
  await expect(view(page).getByText('Check pharmacy verification with your administrator.')).toBeVisible();
  await expect(view(page).getByRole('link', { name: 'Check pharmacy access' })).toHaveAttribute('href', access);
  expect(audit.checks).toHaveLength(1);
  expect(audit.protected).toEqual([]);
  expect(audit.writes).toEqual([]);
  expect(audit.external).toEqual([]);
});
