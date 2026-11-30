import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('forbidden workspace explains access and submits a deliberate support request without opening protected data', async ({ page }) => {
  const sent = [];
  let privateReads = 0;
  let fail = true;
  await installApiFixture(page, roleUsers.explorer, async (route, { path, method }) => {
    if (path.endsWith('/pharmacies/')) { privateReads++; return json(route, []); }
    if (path.endsWith('/users/contact/') && method === 'POST') {
      sent.push(route.request().postDataJSON());
      return fail ? json(route, { detail: 'Please try again shortly.' }, 503) : json(route, { id: 17 }, 201);
    }
  });
  await page.goto('/dashboard/owner/manage-pharmacies?ticket=never-forward-this#private');
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(page.getByText('Your current workspace does not have access to this page.', { exact: false })).toBeVisible();
  expect(privateReads).toBe(0);
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Request access', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Request access' });
  const message = dialog.getByLabel('Access request message');
  await expect(message).toHaveValue('Please review my access to /dashboard/owner/manage-pharmacies.\n\nI need access because: ');
  await message.fill('I need to manage the pharmacy roster. Please ask the authorised manager to review my access.');
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  await dialog.getByRole('button', { name: 'Submit access request' }).click();
  await expect(dialog.getByText('Reconnect before sending. Your request is kept here.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
  await dialog.getByRole('button', { name: 'Submit access request' }).click();
  await expect(dialog.getByText('Your request could not be sent. You can retry without losing your message.')).toBeVisible();
  await expect(message).toHaveValue('I need to manage the pharmacy roster. Please ask the authorised manager to review my access.');
  fail = false;
  await dialog.getByRole('button', { name: 'Submit access request' }).click();
  await expect(dialog.getByText('Your access request has been submitted for review. Your permissions have not changed.')).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ email: roleUsers.explorer.email, subject: 'Access request', source: 'web' });
  expect(JSON.stringify(sent)).not.toContain('never-forward-this');
  expect(privateReads).toBe(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
});

test('missing roster permission remains denied and cancelling an access request sends nothing', async ({ page }) => {
  let requests = 0;
  let leaveReads = 0;
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (path.includes('/workforce/leave/')) { leaveReads++; return json(route, []); }
    if (path.endsWith('/users/contact/') && method === 'POST') { requests++; return json(route, { id: 18 }, 201); }
  });
  await page.goto('/dashboard/workforce/leave');
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(page.getByText('Your current workspace does not have the permission needed for this page.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Request access', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(requests).toBe(0);
  expect(leaveReads).toBe(0);
  await expect(page.getByRole('link', { name: 'Return to my dashboard' })).toHaveAttribute('href', '/dashboard/pharmacist/overview');
});

test('an authorised manager still opens the leave page through the same guard', async ({ page }) => {
  await installApiFixture(page, roleUsers.admin);
  await page.goto('/dashboard/workforce/leave');
  await expect(page.getByRole('heading', { name: 'Leave requests' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toHaveCount(0);
});
