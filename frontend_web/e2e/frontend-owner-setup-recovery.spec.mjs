import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const newOwner = {
  ...roleUsers.owner,
  username: 'new-owner',
  memberships: [],
  pharmacies: [],
};

for (const stage of [
  {
    label: 'owner setup',
    path: '/setup/owner/onboarding',
    nextHeading: 'Profile',
    profile: {},
  },
  {
    label: 'pharmacy setup',
    path: '/setup/owner/pharmacies',
    nextHeading: 'Add your pharmacy',
    profile: { submitted_for_verification: true, number_of_pharmacies: 1 },
  },
]) {
  test(`J02: ${stage.label} offers a read-only retry in the same step`, async ({ page }) => {
    const calls = [];
    let unavailable = true;
    await installApiFixture(page, newOwner, (route, { path, method }) => {
      if (path.endsWith('/owner/onboarding/me/')) {
        calls.push(method);
        if (unavailable) return json(route, { detail: 'Synthetic temporarily unavailable.' }, 503);
        return json(route, stage.profile);
      }
      if (path.endsWith('/pharmacies/')) {
        calls.push(method);
        return json(route, []);
      }
    });

    await page.goto(stage.path);
    const retry = page.getByRole('button', { name: 'Try again' });
    await expect(page.getByRole('alert').filter({ has: retry })).toContainText(`Couldn't load ${stage.label}`);
    await expect(page.getByRole('heading', { name: stage.nextHeading, exact: true })).toHaveCount(0);
    const readsBeforeRetry = calls.length;
    expect(readsBeforeRetry).toBeGreaterThan(0);
    expect(calls.every((method) => method === 'GET')).toBe(true);

    unavailable = false;
    await retry.focus();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('heading', { name: stage.nextHeading, exact: true })).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(stage.path);
    expect(calls.length).toBeGreaterThan(readsBeforeRetry);
    expect(calls.every((method) => method === 'GET')).toBe(true);
  });
}
