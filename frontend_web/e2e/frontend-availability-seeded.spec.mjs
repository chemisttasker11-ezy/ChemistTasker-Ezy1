import { test, expect } from '@playwright/test';

const listPath = '/user-availability/';
const changePath = '/user-availability/offline-change/';
const reviewPath = '/user-availability/review/';
const rows = body => Array.isArray(body) ? body : body.results;
const responseFor = (page, method, path) => page.waitForResponse(response =>
  response.request().method() === method && new URL(response.url()).pathname.endsWith(path));


// Saved-state evidence must come from a request started by the new document,
// not a mutation-triggered GET from the previous page completing during reload.
async function reloadAvailability(page) {
  const afterCommit = new WeakSet();
  let committed = false;
  const onNavigation = frame => { if (frame === page.mainFrame()) committed = true; };
  const onRequest = request => {
    if (committed && request.method() === 'GET'
      && new URL(request.url()).pathname.endsWith(listPath)
      && !request.serviceWorker()
      && request.frame() === page.mainFrame()) afterCommit.add(request);
  };
  page.on('framenavigated', onNavigation);
  page.on('request', onRequest);
  try {
    const read = page.waitForResponse(response => afterCommit.has(response.request())).then(async response => {
      expect(response.status()).toBe(200);
      return rows(await response.json());
    });
    const [, persisted] = await Promise.all([page.reload(), read]);
    return persisted;
  } finally {
    page.off('framenavigated', onNavigation);
    page.off('request', onRequest);
  }
}

test('seeded availability persists regular hours, dates off and review without replacing saved hours', async ({ page }, testInfo) => {
  test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable seeded Django backend and live Next/Vite servers.');
  test.setTimeout(120_000);
  // Availability's unrelated location widget must not contact Google. Local
  // application requests are never intercepted or supplied fixture responses.
  await page.route('https://maps.googleapis.com/**', route => route.abort('blockedbyclient'));
  const next = process.env.CT_SEEDED_NEXT_ORIGIN;
  const vite = process.env.CT_SEEDED_VITE_ORIGIN;
  const destination = '/dashboard/pharmacist/availability';
  const date = new Date(Date.now() + 28 * 86_400_000).toISOString().slice(0, 10);
  const note = 'Seeded browser availability roundtrip';
  const creates = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith(listPath)) {
      creates.push(request.postDataJSON());
    }
  });

  await page.goto(`${next}/login?next=${encodeURIComponent(destination)}`);
  await page.getByLabel('Email', { exact: true }).fill('worker@browser-acceptance.example.test');
  await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
  const login = responseFor(page, 'POST', '/users/login/');
  const initialRead = responseFor(page, 'GET', listPath);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  expect((await login).status()).toBe(200);
  await page.waitForURL(url => url.origin === vite && url.pathname === destination);
  expect((await initialRead).status()).toBe(200);
  expect(rows(await (await initialRead).json())).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Set Your Availability', exact: true })).toBeVisible();
  await expect(page.getByText('No time slots added yet.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Pick specific dates', exact: true }).click();
  await page.getByLabel('Date', { exact: true }).fill(date);
  await page.getByLabel('Start Time', { exact: true }).fill('09:00');
  await page.getByLabel('End Time', { exact: true }).fill('08:00');
  await page.getByLabel('Notes', { exact: true }).fill(note);
  await page.getByRole('button', { name: 'Add Time Slot', exact: true }).click();
  await expect(page.getByText('End must be after start', { exact: true })).toBeVisible();
  expect(creates).toHaveLength(0);

  await page.getByLabel('End Time', { exact: true }).fill('17:00');
  const createResponse = responseFor(page, 'POST', listPath);
  await page.getByRole('button', { name: 'Add Time Slot', exact: true }).click();
  const createdResponse = await createResponse;
  expect(createdResponse.status()).toBe(201);
  const created = await createdResponse.json();
  expect(created).toMatchObject({ date, start_time: '09:00:00', end_time: '17:00:00',
    is_unavailable: false, is_recurring: false, notify_new_shifts: false, notes: note });
  expect(creates).toHaveLength(1);
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  expect(await reloadAvailability(page)).toEqual([created]);
  await expect(page.getByText(note, { exact: true })).toBeVisible();

  await page.getByLabel('Date off', { exact: true }).fill(date);
  const offResponse = responseFor(page, 'POST', changePath);
  await page.getByRole('button', { name: 'Add date off', exact: true }).click();
  const off = await offResponse;
  expect(off.status()).toBe(200);
  const offReceipt = await off.json();
  expect(offReceipt.operation).toBe('create');
  expect(offReceipt.request_id).toBe(off.request().postDataJSON().request_id);
  await expect(page.getByText('Date off saved.', { exact: true })).toBeVisible();
  const withOff = await reloadAvailability(page);
  expect(withOff).toHaveLength(2);
  expect(withOff.find(row => row.id === created.id)).toEqual(created);
  expect(withOff.find(row => row.id === offReceipt.id)).toMatchObject({ date, is_unavailable: true, is_all_day: true });
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Remove date off ${new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(date))}`, exact: true }).click();
  const removeOffResponse = responseFor(page, 'POST', changePath);
  await page.getByRole('group', { name: 'Confirm removing date off', exact: true })
    .getByRole('button', { name: 'Confirm remove date off', exact: true }).click();
  const removedOff = await removeOffResponse;
  expect(removedOff.status()).toBe(200);
  expect(await removedOff.json()).toMatchObject({ operation: 'delete', id: offReceipt.id,
    request_id: removedOff.request().postDataJSON().request_id });
  await expect(page.getByText('Date off removed.', { exact: true })).toBeVisible();
  expect(await reloadAvailability(page)).toEqual([created]);
  await expect(page.getByText('No dates off saved.', { exact: true })).toBeVisible();

  const reviewRead = responseFor(page, 'GET', reviewPath);
  await page.getByRole('button', { name: 'Last updated and reminders', exact: true }).click();
  expect((await reviewRead).status()).toBe(200);
  const review = await (await reviewRead).json();
  expect(review.count).toBe(1);
  await page.locator('#availability-review-reminder').click();
  await page.getByRole('option', { name: '7 days', exact: true }).click();
  const confirmResponse = responseFor(page, 'POST', reviewPath);
  await page.getByRole('button', { name: 'Confirm my availability is current', exact: true }).click();
  const confirmedResponse = await confirmResponse;
  expect(confirmedResponse.status()).toBe(200);
  const confirmed = await confirmedResponse.json();
  expect(confirmed).toMatchObject({ account_id: review.account_id, count: 1, is_current: true,
    fingerprint: review.fingerprint });
  expect(confirmedResponse.request().postDataJSON()).toMatchObject({ version: review.version,
    fingerprint: review.fingerprint, remind_after_days: 7 });
  expect(Date.parse(confirmed.remind_at) - Date.parse(confirmed.confirmed_at)).toBe(7 * 86_400_000);
  await expect(page.getByText(/^Reminder requested for /)).toBeVisible();
  await page.reload();
  await expect(page.getByText(note, { exact: true })).toBeVisible();
  const persistedReview = responseFor(page, 'GET', reviewPath);
  await page.getByRole('button', { name: 'Last updated and reminders', exact: true }).click();
  expect((await persistedReview).status()).toBe(200);
  expect(await (await persistedReview).json()).toMatchObject({ confirmed_at: confirmed.confirmed_at,
    remind_at: confirmed.remind_at, is_current: true, count: 1, fingerprint: review.fingerprint });
  await expect(page.getByText(/^Last confirmed:/)).toBeVisible();
  await expect(page.getByText(/^Last confirmed:/)).not.toContainText('Not yet confirmed');

  const deleteResponse = responseFor(page, 'DELETE', `/user-availability/${created.id}/`);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  expect((await deleteResponse).status()).toBe(204);
  expect(await reloadAvailability(page)).toEqual([]);
  await expect(page.getByText('No time slots added yet.', { exact: true })).toBeVisible();
  await testInfo.attach('availability-roundtrip.json', { contentType: 'application/json',
    body: Buffer.from(JSON.stringify({ created, withOff, offReceipt, confirmed, finalRows: [] }, null, 2)) });
});
