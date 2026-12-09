import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const origin = process.env.CT_PUBLIC_ETHICAL_ACCESS_ORIGIN;
test.skip(!origin, 'Run with an isolated Next app.');
const access = '/marketplace/ethical/access';
const entry = '/marketplace/medicines';
const blank = { contexts: [], application_enabled: false, private_read_enabled: false };
const diagnostic = 'Synthetic internal access diagnostic';

async function mount(page, { signedOut = false, responses = [] } = {}) {
  const audit = { reads: [], protectedCalls: [], writes: [] };
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, roleUsers.owner, async (route, { path, method }) => {
    if (signedOut && (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/'))) {
      return json(route, { detail: 'Signed out' }, 401);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      audit.writes.push([method, path]);
      return json(route, { detail: 'Read-only fixture' }, 405);
    }
    if (!path.includes('/ethical/')) return undefined;
    if (!path.endsWith('/ethical/me/access/')) {
      audit.protectedCalls.push(path);
      return json(route, [], 403);
    }
    audit.reads.push(path);
    const [status, data] = await (responses.shift() ?? [200, blank]);
    return json(route, data, status);
  });
  return audit;
}

test('public ethical guidance leads to exact signed-out access and sign-in without private reads', async ({ page }) => {
  test.setTimeout(50_000);
  const audit = await mount(page, { signedOut: true });
  await page.setViewportSize({ width: 320, height: 844 });
  const res = await page.goto(entry);
  expect(res.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Protected stock. Accountable exchange.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse public goods' })).toHaveAttribute('href', '/marketplace');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const open = page.getByRole('link', { name: 'Check secure access' });
  await open.focus();
  await open.press('Enter');
  await expect(page).toHaveURL(new URL(access, origin).href);
  const signIn = page.getByRole('link', { name: 'Sign in securely' });
  await expect(signIn).toBeVisible();
  const next = new URL(await signIn.getAttribute('href'), origin);
  expect(next.pathname).toBe('/login');
  expect(next.searchParams.get('next')).toBe(access);
  await signIn.focus();
  await signIn.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === access, { timeout: 25_000 });
  expect(audit).toEqual({ reads: [], protectedCalls: [], writes: [] });
});

test('access wait and temporary failure do not claim ineligibility; retry verifies the empty state', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const audit = await mount(page, { responses: [held, [200, blank]] });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(access);
  await expect.poll(() => audit.reads.length).toBe(1);
  await expect(page.getByText('Checking your secure marketplace access...')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No eligible pharmacy context.' })).toHaveCount(0);
  release([503, { detail: diagnostic }]);
  await expect(page.getByRole('heading', { name: 'Couldn’t check your pharmacy access' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No eligible pharmacy context.' })).toHaveCount(0);
  await expect(page.getByText(diagnostic)).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
  expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (process.env.CT_ETHICAL_ACCESS_AXE) {
    await page.addScriptTag({ path: process.env.CT_ETHICAL_ACCESS_AXE });
    const violations = await page.evaluate(async () => (await window.axe.run('.ethical-access-state', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations.map(({ id }) => id));
    expect(violations).toEqual([]);
  }
  if (process.env.CT_ETHICAL_VISUAL_DIR) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(process.env.CT_ETHICAL_VISUAL_DIR, 'ethical-access-recovery-320.png'), animations: 'disabled' });
  }
  await retry.focus();
  await retry.press('Enter');
  await expect(page.getByRole('heading', { name: 'No eligible pharmacy context.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Complete setup' })).toHaveAttribute('href', '/dashboard');
  expect(audit.reads).toHaveLength(2);
  expect(audit.protectedCalls).toEqual([]);
  expect(audit.writes).toEqual([]);
});

test('denied access has a public guidance exit, not an endless retry', async ({ page }) => {
  const audit = await mount(page, { responses: [[403, { detail: diagnostic }]] });
  await page.goto(access);
  await expect(page.getByRole('heading', { name: 'Private access isn’t available for this account' })).toBeVisible();
  await expect(page.getByText(diagnostic)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to access guidance' }).press('Enter');
  await expect(page).toHaveURL(new URL(entry, origin).href);
  expect(audit.reads).toHaveLength(1);
  expect(audit.protectedCalls).toEqual([]);
  expect(audit.writes).toEqual([]);
});

test('verified scoped read retains the existing admitted guidance without opening any other workspace', async ({ page }) => {
  const context = {
    pharmacy: { id: 31, label: 'Synthetic authorised site', suburb: '', state: 'QLD' },
    pharmacy_id: 31, admitted: true, is_owner: false, action: 'VIEW_CHAIN_ETHICAL',
    blockers: [], grant_actions: [],
  };
  const audit = await mount(page, { responses: [[200, { ...blank, contexts: [context], private_read_enabled: true }]] });
  await page.goto(access);
  await expect(page.getByRole('heading', { name: 'Access and premises approval.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Private access admitted.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create exact grant' })).toHaveCount(0);
  if (process.env.CT_ETHICAL_VISUAL_DIR) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(process.env.CT_ETHICAL_VISUAL_DIR, 'healthy-ethical-guidance.png'), animations: 'disabled' });
  }
  expect(audit.reads).toHaveLength(1);
  expect(audit.protectedCalls).toEqual([]);
  expect(audit.writes).toEqual([]);
});
