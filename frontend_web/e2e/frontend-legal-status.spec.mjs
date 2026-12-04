import { test, expect } from '@playwright/test';
import { installApiFixture, json, legalAgreementStatus, roleUsers } from './support/apiFixture.mjs';

test('malformed successful agreement status shows retry and never invents recorded consent', async ({ page }) => {
  let requests = 0, writes = 0;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (!path.endsWith('/users/legal/agreements/')) return undefined;
    if (method !== 'GET') { writes++; return json(route, { detail: 'Unexpected consent' }, 400); }
    requests++;
    return json(route, requests === 1 ? { results: [] } : legalAgreementStatus);
  });
  await page.goto('/dashboard/pharmacist/onboarding');
  await expect(page.getByText('Your agreement history could not be loaded.')).toBeVisible();
  await expect(page.getByText('Your agreement to the current documents is recorded.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record my agreement' })).toHaveCount(0);
  expect(writes).toBe(0);
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'I have read and agree to these versions of the Terms of Service and Privacy Policy.' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Record my agreement' })).toBeDisabled();
  expect(requests).toBe(2);
  expect(writes).toBe(0);
  expect(errors).toEqual([]);
});

test('signed-in account menu opens the dedicated legal page without writing before explicit consent', async ({ page }) => {
  let reads = 0, writes = 0;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (!path.endsWith('/users/legal/agreements/')) return undefined;
    if (method !== 'GET') { writes++; return json(route, { detail: 'Unexpected consent' }, 400); }
    reads++;
    return json(route, legalAgreementStatus);
  });
  await page.goto('/dashboard/pharmacist/overview');
  const accountButton = page.locator('[aria-label="profile menu"]:visible').first();
  await expect(accountButton).toBeVisible();
  expect(reads).toBe(0);
  await accountButton.click();
  await expect(page.getByRole('menuitem', { name: /Legal agreements.*Please review your Terms of Service and Privacy Policy/ })).toBeVisible();
  expect(reads).toBe(1);
  await page.getByRole('menuitem', { name: /Legal agreements/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/legal-agreements$/);
  await expect(page.getByRole('heading', { name: 'Legal agreements', exact: true })).toBeVisible();
  const check = page.getByRole('checkbox', { name: 'I have read and agree to these versions of the Terms of Service and Privacy Policy.' });
  await expect(check).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Record my agreement' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Terms of Service', exact: true })).toHaveAttribute(
    'href', '/terms-of-service?version=' + legalAgreementStatus.current_versions['terms-of-service'],
  );
  expect(reads).toBe(2);
  expect(writes).toBe(0);
  expect(errors).toEqual([]);
});
