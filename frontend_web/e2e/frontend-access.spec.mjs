import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('wrong role names the page audience and the current role, offers no support request and opens no protected data', async ({ page }) => {
  const sent = [];
  let privateReads = 0;
  await installApiFixture(page, roleUsers.explorer, async (route, { path, method }) => {
    if (path.endsWith('/pharmacies/')) { privateReads++; return json(route, []); }
    if (path.endsWith('/users/contact/') && method === 'POST') { sent.push(route.request().postDataJSON()); return json(route, { id: 17 }, 201); }
  });
  await page.goto('/dashboard/owner/manage-pharmacies?ticket=never-forward-this#private');
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(page.getByText('This page is for pharmacy owners. You’re signed in as an explorer.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Request access|Contact support/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to my dashboard' })).toBeVisible();
  expect(privateReads).toBe(0);
  expect(sent).toEqual([]);
});

test('missing roster permission remains denied and points to the pharmacy owner or admin, never to support', async ({ page }) => {
  let requests = 0;
  let leaveReads = 0;
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (path.includes('/workforce/leave/')) { leaveReads++; return json(route, []); }
    if (path.endsWith('/users/contact/') && method === 'POST') { requests++; return json(route, { id: 18 }, 201); }
  });
  await page.goto('/dashboard/workforce/leave');
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await expect(page.getByText('You don’t have access to this at the pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Request access|Contact support/ })).toHaveCount(0);
  expect(requests).toBe(0);
  expect(leaveReads).toBe(0);
  await expect(page.getByRole('link', { name: 'Back to my dashboard' })).toHaveAttribute('href', '/dashboard/pharmacist/overview');
});

test('an authorised manager still opens the leave page through the same guard', async ({ page }) => {
  await installApiFixture(page, roleUsers.admin);
  await page.goto('/dashboard/workforce/leave');
  await expect(page.getByRole('heading', { name: 'Leave requests' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Access unavailable' })).toHaveCount(0);
});

test('a paused AHPRA account explains the pause and can contact support without its access changing', async ({ page }) => {
  const sent = [];
  let fail = true;
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (path.includes('/onboarding/')) return json(route, { ahpra: { state: 'suspended', frozen: true, attempts: 0, recheck_available_at: null } });
    if (path.endsWith('/users/contact/') && method === 'POST') {
      sent.push(route.request().postDataJSON());
      return fail ? json(route, { detail: 'Please try again shortly.' }, 503) : json(route, { id: 19 }, 201);
    }
  });
  await page.goto('/dashboard/pharmacist/chat?ticket=never-forward-this#private');
  await expect(page.getByText('Account Access Paused', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Account Details' })).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Contact support', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Contact support' });
  const message = dialog.getByLabel('Message');
  await expect(message).toHaveValue('Please review my access to /dashboard/pharmacist/chat.\n\nI need access because: ');
  await message.fill('My AHPRA registration was renewed yesterday. Please check my account.');
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  await dialog.getByRole('button', { name: 'Send to support' }).click();
  await expect(dialog.getByText('Reconnect before sending. Your request is kept here.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
  await dialog.getByRole('button', { name: 'Send to support' }).click();
  await expect(dialog.getByText('Your request could not be sent. You can retry without losing your message.')).toBeVisible();
  await expect(message).toHaveValue('My AHPRA registration was renewed yesterday. Please check my account.');
  fail = false;
  await dialog.getByRole('button', { name: 'Send to support' }).click();
  await expect(dialog.getByText('Your message has been sent to ChemistTasker support. Your permissions have not changed.')).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ email: roleUsers.pharmacist.email, subject: 'Access request', source: 'web' });
  expect(JSON.stringify(sent)).not.toContain('never-forward-this');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText('Account Access Paused', { exact: true })).toBeVisible();
});
