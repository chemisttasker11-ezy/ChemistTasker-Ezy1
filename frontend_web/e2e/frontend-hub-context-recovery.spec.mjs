import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const destination = '/dashboard/pharmacy-hub?scope=platform&platform_hub=pharmacist';
const context = {
  pharmacies: [], organizations: [], community_groups: [], organization_groups: [],
  chemisttasker_hubs: [
    { key: 'public', label: 'Everyone Hub', audience_type: 'PUBLIC' },
    { key: 'pharmacist', label: 'Pharmacist Hub', audience_type: 'PHARMACIST' },
  ],
};

for (const [width, theme] of [[390, 'light'], [320, 'dark'], [1440, 'light']]) {
  test(`hub context recovery preserves the requested hub at ${width}px in ${theme} mode`, async ({ page }) => {
    let contextReads = 0;
    let releaseRetry;
    const pendingRetry = new Promise(resolve => { releaseRetry = resolve; });
    const hubCalls = [];
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), theme);
    await installApiFixture(page, { ...roleUsers.pharmacist, public_community_enabled: true }, async (route, { path, method, url }) => {
      if (!path.startsWith('/api/v1/hub/')) return;
      hubCalls.push({ path, method, params: Object.fromEntries(url.searchParams) });
      if (path === '/api/v1/hub/context/' && method === 'GET') {
        if (++contextReads === 1) return json(route, { detail: 'Synthetic provider error' }, 503);
        await pendingRetry;
        return json(route, context);
      }
    });

    await page.goto(destination);
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', theme);
    const error = page.getByRole('alert').filter({ hasText: 'Hubs couldn’t load' });
    await expect(error.getByRole('heading', { name: 'Hubs couldn’t load' })).toBeVisible();
    await expect(page.getByText(/Synthetic provider error|No posts yet/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /^(Everyone|Pharmacist) Hub$/ })).toHaveCount(0);
    expect(hubCalls.map(call => [call.path, call.method])).toEqual([['/api/v1/hub/context/', 'GET']]);

    const retry = error.getByRole('button', { name: 'Retry loading hubs', exact: true });
    await expect(retry).toBeInViewport();
    await retry.focus();
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    try {
      await expect(error.getByRole('button', { name: 'Loading hubs…', exact: true })).toBeDisabled();
      await expect.poll(() => contextReads).toBe(2);
      await expect(page).toHaveURL(new RegExp(destination.replace('?', '\\?') + '$'));
    } finally {
      releaseRetry();
    }

    const recoveredTitle = page.getByRole('heading', { name: 'Pharmacist Hub', exact: true });
    await expect(recoveredTitle).toBeVisible();
    await expect(recoveredTitle).toBeFocused();
    await expect(error).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Everyone Hub', exact: true })).toHaveCount(0);
    const readFeed = () => hubCalls.filter(call => /\/(posts|polls)\/$/.test(call.path));
    await expect.poll(() => readFeed().length).toBeGreaterThanOrEqual(2);
    for (const call of readFeed()) expect(call.params).toMatchObject({ scope: 'platform', platform_hub: 'pharmacist' });
    expect(hubCalls.every(call => call.method === 'GET')).toBe(true);
    expect(contextReads).toBe(2);
  });
}

test('hub access denial does not present a network retry, disclose server details, or open another hub', async ({ page }) => {
  const calls = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (!path.startsWith('/api/v1/hub/')) return;
    calls.push([path, method]);
    if (path === '/api/v1/hub/context/') return json(route, { detail: 'Synthetic protected detail' }, 403);
  });
  await page.goto(destination);
  const denial = page.getByRole('alert').filter({ hasText: 'Hub access unavailable' });
  await expect(denial).toContainText('You no longer have access to this hub. If you think this is a mistake, contact the pharmacy’s owner or admin.');
  await expect(denial.getByRole('button')).toHaveCount(0);
  await expect(page.getByText('Synthetic protected detail')).toHaveCount(0);
  expect(calls).toEqual([['/api/v1/hub/context/', 'GET']]);
});


test('Hub recovery does not take focus after the user moves to search', async ({ page }) => {
  let contextReads = 0;
  let releaseRetry;
  const pendingRetry = new Promise(resolve => { releaseRetry = resolve; });
  await page.setViewportSize({ width: 390, height: 900 });
  await installApiFixture(page, { ...roleUsers.pharmacist, public_community_enabled: true }, async (route, { path }) => {
    if (path !== '/api/v1/hub/context/') return;
    if (++contextReads === 1) return json(route, { detail: 'Synthetic outage' }, 503);
    await pendingRetry;
    return json(route, context);
  });
  await page.goto(destination);
  const retry = page.getByRole('button', { name: 'Retry loading hubs', exact: true });
  await expect(retry).toBeVisible();
  await retry.focus();
  await page.keyboard.press('Enter');
  const search = page.getByRole('button', { name: 'open search', exact: true });
  try {
    await expect.poll(() => contextReads).toBe(2);
    await search.focus();
    await expect(search).toBeFocused();
  } finally {
    releaseRetry();
  }
  await expect(page.getByRole('heading', { name: 'Pharmacist Hub', exact: true })).toBeVisible();
  await expect(search).toBeFocused();
});

test('Hub ready state gives writers one clear action and preserves the audience in keyboard use', async ({ page }) => {
  const hubCalls = [];
  await page.setViewportSize({ width: 390, height: 900 });
  await installApiFixture(page, { ...roleUsers.pharmacist, public_community_enabled: true }, (route, { path, method }) => {
    if (!path.startsWith('/api/v1/hub/')) return;
    hubCalls.push([path, method]);
    if (path === '/api/v1/hub/context/') return json(route, context);
    if (/\/(posts|polls)\/$/.test(path)) return json(route, []);
  });
  await page.goto(destination);
  const panel = page.getByRole('tabpanel', { name: 'Discussion' });
  await expect(panel.getByRole('heading', { name: 'No posts yet' })).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Write a post/ })).toHaveCount(1);
  const write = panel.getByRole('button', { name: 'Write a post to Pharmacist Hub' });
  await expect(write).toBeInViewport();
  expect((await write.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await write.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('textbox', { name: 'Post text' })).toBeFocused();
  await expect(panel.getByText(/posting to Pharmacist Hub/i)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Post', exact: true })).toBeDisabled();
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(write).toBeVisible();
  const discussion = page.getByRole('tab', { name: 'Discussion' });
  await discussion.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const about = page.getByRole('tabpanel', { name: 'About' });
  await expect(about.getByText('Pharmacists on ChemistTasker')).toBeVisible();
  expect(hubCalls.every(([, method]) => method === 'GET')).toBe(true);
});
