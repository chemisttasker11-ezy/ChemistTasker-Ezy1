import { test, expect } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Run against the local Next public site');

async function anonymous(page, extra = () => undefined) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN || 'http://127.0.0.1:43979').origin;
  // Keep these acceptance journeys synthetic, including embeds and third-party scripts.
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, null, (route, request) => {
    const { path, method } = request;
    if (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/') || path === '/api/v1/auth/session') {
      return json(route, { detail: 'No active account' }, 401);
    }
    if (method !== 'GET' && method !== 'HEAD') return json(route, {});
    return extra(route, request);
  });
}

test('public role choices keep the selected role and lead into real signup choices', async ({ page }) => {
  await anonymous(page);
  await page.goto('/');
  const workspaces = page.locator('#workspaces');
  const selected = workspaces.getByRole('button', { name: 'Show Pharmacy Assistant benefits' });
  await page.clock.install();
  await selected.press('Enter');
  await expect(workspaces.getByRole('link', { name: 'Create a pharmacy team account' })).toBeVisible();
  await page.clock.fastForward(8000);
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'For pharmacy owners', exact: true }).first().press('Enter');
  const owner = workspaces.getByRole('link', { name: 'Create a pharmacy owner account' });
  await expect(owner).toHaveAttribute('href', '/register?role=OWNER');
  await owner.press('Enter');
  await expect(page).toHaveURL(/\/register\?role=OWNER$/, { timeout: 30000 });
  await expect(page.getByRole('radio', { name: /^Pharmacy owner/ })).toBeChecked();
  await expect(page.getByRole('link', { name: /privacy policy/i }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /terms of service/i }).first()).toBeVisible();
});

test('public manager choice gives invite guidance and newcomer opens Explorer without inventing a manager role', async ({ page }) => {
  await anonymous(page);
  await page.goto('/');
  const workspaces = page.locator('#workspaces');
  await workspaces.getByRole('button', { name: 'Show Pharmacy Manager benefits' }).press('Enter');
  await expect(workspaces.getByText(/Manager access comes from your pharmacy owner/)).toBeVisible();
  await expect(workspaces.getByRole('link', { name: 'Sign in to check invitations' })).toHaveAttribute('href', '/login?next=%2Fdashboard%2Fadmin-invitations');
  await page.getByRole('link', { name: 'New to pharmacy', exact: true }).first().press('Enter');
  await expect(page).toHaveURL(/\/register\?role=EXPLORER$/, { timeout: 30000 });
  await expect(page.getByRole('radio', { name: /New to pharmacy in Australia/ })).toBeChecked();
  await expect(page.getByRole('group', { name: 'Which describes you best?' })).toBeVisible();
});

test('public Talent distinguishes a failed read, a filtered empty board and an unavailable reference', async ({ page }) => {
  const attempts = [];
  let fail = false;
  await anonymous(page, (route, { path, url }) => {
    if (!path.endsWith('/explorer-posts/public-feed/')) return undefined;
    attempts.push(url.searchParams);
    return fail ? json(route, { detail: 'Service unavailable' }, 503)
      : json(route, { count: 0, results: [], facets: { roles: [], states: [], role_skills: {}, software: [] } });
  });
  await page.goto('/talent/public-board');
  await expect(page.getByRole('link', { name: 'Browse public shifts' })).toHaveAttribute('href', '/shifts/public-board');
  fail = true;
  await page.getByRole('textbox', { name: 'Search talent' }).fill('Brisbane');
  await expect(page.getByRole('heading', { name: 'We couldn’t load talent profiles' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset filters' })).toHaveCount(0);
  const firstSearch = attempts.at(-1).toString();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'No candidates found' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset filters' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Search talent' })).toHaveValue('Brisbane');
  expect(attempts.at(-1).toString()).toBe(firstSearch);
  await page.goto('/talent/public-board?reference_code=QRSYNTH1');
  await expect(page.getByRole('heading', { name: 'This talent profile is unavailable' })).toBeVisible();
  expect(attempts.at(-1).get('reference_code')).toBe('QRSYNTH1');
  await page.getByRole('link', { name: 'Browse public talent' }).press('Enter');
  await expect(page).toHaveURL(/\/talent\/public-board$/);
  await expect(page.getByRole('link', { name: 'Browse public shifts' })).toBeVisible();
});
