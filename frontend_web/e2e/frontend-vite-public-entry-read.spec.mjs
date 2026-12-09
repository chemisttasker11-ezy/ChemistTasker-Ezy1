import { expect, test } from '@playwright/test';
import { json, legalDocuments } from './support/apiFixture.mjs';

const manifest = '/api/v1/users/legal/documents/';
const roleChoices = page => page.getByRole('radiogroup', { name: 'Account type', exact: true });

test.use({ viewport: { width: 390, height: 930 }, timezoneId: 'UTC', reducedMotion: 'reduce' });

async function fixture(page, baseURL, legalAvailable) {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Vite public entry fixtures require loopback.');
  const facts = { manifest: [], writes: [], actions: [] };
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method !== 'GET') {
      facts.writes.push([method, url.pathname]);
      return json(route, {}, 405);
    }
    if (url.pathname === manifest) {
      facts.manifest.push([method, url.search]);
      return legalAvailable() ? json(route, legalDocuments) : json(route, { detail: 'Synthetic legal diagnostic' }, 503);
    }
    if (/\/(?:register|otp|oauth|login|captcha|ahpra|identity)\//i.test(url.pathname)) facts.actions.push([method, url.pathname]);
    return json(route, {}, 401);
  });
  // Register this last so even external paths containing /api/ cannot reach a provider.
  await page.route(url => url.origin !== origin.origin, route => route.abort('blockedbyclient'));
  return facts;
}

function assertNoActions(facts) {
  expect(facts.writes).toEqual([]);
  expect(facts.actions).toEqual([]);
}

test('signed-out Vite Home has a named keyboard menu and opens neutral signup', async ({ page, baseURL }, testInfo) => {
  const facts = await fixture(page, baseURL, () => true);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'One Platform. Every Pharmacy Solution', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Dashboard', exact: true })).toHaveCount(0);
  const menu = page.getByRole('button', { name: 'Open navigation menu', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu).not.toHaveAttribute('aria-expanded', 'true');
  await menu.focus();
  await expect(menu).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#vite-home-nav-button')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#vite-home-nav-button')).toHaveAttribute('aria-controls', 'vite-home-nav-menu');
  const navigation = page.getByRole('menu', { name: 'Open navigation menu', exact: true });
  await expect(navigation).toBeVisible();
  const signup = navigation.getByRole('menuitem', { name: 'Sign Up', exact: true });
  await expect(signup).toHaveAttribute('href', '/register');
  await signup.focus();
  await expect(signup).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/register' && !url.search);
  await expect(page.getByRole('heading', { name: 'Create Account', exact: true })).toBeVisible();
  const choices = roleChoices(page).getByRole('radio');
  await expect(choices).toHaveCount(4);
  for (const choice of await choices.all()) await expect(choice).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Register', exact: true })).toBeDisabled();
  await roleChoices(page).screenshot({ path: testInfo.outputPath('neutral-role-entry.png'), animations: 'disabled' });
  expect(facts.manifest).toEqual([['GET', '']]);
  assertNoActions(facts);
});

test('direct Vite registration preserves Owner selection through legal-read retry without accepting or submitting', async ({ page, baseURL }) => {
  let legalReady = false;
  const facts = await fixture(page, baseURL, () => legalReady);
  await page.goto('/register?role=OWNER');
  await expect(page.getByRole('heading', { name: 'Create Account', exact: true })).toBeVisible();
  const owner = roleChoices(page).getByRole('radio', { name: /^Pharmacy owner/ });
  const consent = page.getByRole('checkbox', { name: /I agree to the Terms of Service and Privacy Policy/ });
  await expect(owner).toBeChecked();
  await expect(consent).toBeDisabled();
  await expect(consent).not.toBeChecked();
  const failure = page.getByRole('alert').filter({ hasText: 'Legal documents could not be loaded. Please try again.' });
  await expect(failure).toBeVisible();
  await expect(page.getByText('Synthetic legal diagnostic')).toHaveCount(0);
  const retry = failure.getByRole('button', { name: 'Retry', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  legalReady = true;
  await page.keyboard.press('Enter');
  await expect(consent).toBeEnabled();
  await expect(consent).not.toBeChecked();
  await expect(owner).toBeChecked();
  await expect(page.getByRole('button', { name: 'Register', exact: true })).toBeDisabled();
  await expect(page).toHaveURL(url => url.pathname === '/register' && url.searchParams.get('role') === 'OWNER');
  expect(facts.manifest).toEqual([['GET', ''], ['GET', '']]);
  assertNoActions(facts);
});
