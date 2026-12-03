import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const params = 'reminder_assignment_id=51&reminder_version=initial';
const reminderUrl = `/dashboard/booking-reminder?${params}`;
const booking = { assignment_id: 51, pharmacy_name: 'Fixture Pharmacy',
  start_at: '2026-10-03T22:00:00Z', timezone: 'Australia/Sydney' };
test.use({ timezoneId: 'America/Los_Angeles' });

test('a booking reminder opens the exact pharmacy-local occurrence from the fallback worker URL', async ({ page }) => {
  const reads = [];
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (!path.endsWith('/booking-reminders/51/')) return;
    reads.push({ method, version: url.searchParams.get('version'), body: route.request().postData() });
    return json(route, booking);
  });
  await page.goto(`/dashboard/pharmacist/shifts?tab=accepted&shift_id=33&offer_id=41&${params}`);
  await expect(page).toHaveURL(url => url.pathname + url.search === reminderUrl);
  await expect(page.getByRole('heading', { name: 'Fixture Pharmacy' })).toBeVisible();
  await expect(page.getByText(/Starts Sun,? 4 Oct 2026.*9:00\s*am/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to alerts' })).toBeVisible();
  expect(reads).toEqual([{ method: 'GET', version: 'initial', body: null }]);
});

test('the booking reminder page refuses an ambiguous link before reading it, or a missing current occurrence', async ({ page }) => {
  const reads = [];
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (!path.endsWith('/booking-reminders/51/')) return;
    reads.push(method);
    return json(route, { detail: 'Not found.' }, 404);
  });
  await page.goto(`${reminderUrl}&reminder_assignment_id=52`);
  await expect(page.getByText('This booking reminder is no longer available.')).toBeVisible();
  expect(reads).toEqual([]);
  await page.goto(reminderUrl);
  await expect(page.getByText('This booking reminder is no longer available.')).toBeVisible();
  expect(reads).toEqual(['GET']);
});
