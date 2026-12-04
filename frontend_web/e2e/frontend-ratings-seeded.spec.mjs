import { test as base, expect } from '@playwright/test';

const API = '/api/v1/';
const PHARMACY = 'Acceptance ratings pharmacy';
const ownerComment = 'Clear communication during the completed booking.';
const workerComment = 'The pharmacy prepared the agreed work.';
const next = () => process.env.CT_SEEDED_NEXT_ORIGIN;
const vite = () => process.env.CT_SEEDED_VITE_ORIGIN;
const rows = body => body.results ?? body;

const test = base.extend({
  actor: async ({ browser }, use) => {
    const contexts = [];
    try {
      await use(async (role, path) => {
        const context = await browser.newContext(); contexts.push(context);
        const page = await context.newPage();
        await page.goto(`${next()}/login?next=${encodeURIComponent(path)}`);
        await page.getByLabel('Email', { exact: true }).fill(`ratings-${role}@browser-acceptance.example.test`);
        await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
        const login = page.waitForResponse(response => new URL(response.url()).origin === next()
          && new URL(response.url()).pathname === '/api/platform/users/login/' && response.request().method() === 'POST');
        await page.getByRole('button', { name: 'Login', exact: true }).click();
        expect((await login).status()).toBe(200);
        await page.waitForURL(url => url.origin === vite() && url.pathname === path.split('?')[0]);
        expect((await context.cookies()).find(cookie => cookie.name === 'ct_refresh')?.httpOnly).toBe(true);
        const me = await read(page, 'users/me/');
        expect(me.email).toBe(`ratings-${role}@browser-acceptance.example.test`);
        return { page, id: me.id };
      });
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  },
});

test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable real Django/Next/Vite stack.');

// Reads and refusal/replay controls reach the real authenticated backend. There
// are no intercepted responses, browser-side DB writes or provider operations.
async function read(page, path, status = 200) {
  const result = await page.evaluate(async path => {
    const response = await fetch(path, { credentials: 'include' });
    return { status: response.status, body: await response.json() };
  }, API + path);
  expect(result.status).toBe(status);
  return result.body;
}

async function control(page, method, path, body, status) {
  const result = await page.evaluate(async ({ method, path, body }) => {
    const csrf = await fetch('/api/v1/users/csrf/', { credentials: 'include' });
    if (csrf.status !== 200) throw new Error(`CSRF setup failed: ${csrf.status}`);
    const { csrfToken } = await csrf.json();
    const response = await fetch(path, { method, credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, { method, path: API + path, body });
  expect(result.status).toBe(status);
  return result.body;
}

async function clickMutation(page, method, path, button, status = 200) {
  const pending = page.waitForResponse(response => new URL(response.url()).pathname === API + path && response.request().method() === method);
  await button.click();
  const response = await pending;
  expect(response.status()).toBe(status);
  return { body: await response.json(), payload: response.request().postDataJSON() };
}

async function publicBoard(page, expectedId, visible) {
  const initial = page.waitForResponse(response => new URL(response.url()).pathname === API + 'public-shifts/' && response.request().method() === 'GET');
  await page.goto(`${vite()}/dashboard/pharmacist/shifts/public?workspace=platform`);
  expect((await initial).status()).toBe(200);
  const pending = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === API + 'public-shifts/' && url.searchParams.get('search') === PHARMACY && response.request().method() === 'GET';
  });
  await page.getByLabel('Search shifts', { exact: true }).fill(PHARMACY);
  const response = await pending;
  expect(response.status()).toBe(200);
  const ids = rows(await response.json()).map(row => row.id);
  expect(ids).toEqual(visible ? [expectedId] : []);
  const heading = page.getByRole('heading', { name: PHARMACY, exact: true });
  if (visible) await expect(heading).toBeVisible();
  else {
    await expect(page.getByRole('heading', { name: 'No shifts match your filters', exact: true })).toBeVisible();
    await expect(heading).toHaveCount(0);
  }
  await expect(page.getByRole('region', { name: 'Private pharmacy setting', exact: true })).toHaveCount(0);
}

test('real first-pair ratings and a pharmacy-private block preserve completed work and privacy', async ({ actor }, testInfo) => {
  test.setTimeout(180_000);
  expect(process.env.E2E_SEEDED_RATINGS).toBe('1');
  const owner = await actor('owner', '/dashboard/owner/shifts/history');
  const worker = await actor('worker', '/dashboard/pharmacist/shifts/history');
  const outsider = await actor('outsider', '/dashboard/pharmacist/shifts/history');
  const history = rows(await read(owner.page, 'shifts/history/'));
  expect(history).toHaveLength(1);
  expect(history[0].pharmacy_detail.name).toBe(PHARMACY);
  const pharmacyId = history[0].pharmacy_detail.id;
  const completedId = history[0].id;
  const future = rows(await read(worker.page, 'public-shifts/')).filter(row => row.pharmacy_detail?.id === pharmacyId);
  expect(future).toHaveLength(1);
  const futureId = future[0].id;
  const workerPrompt = `ratings/work-again/?target_type=worker&target_id=${worker.id}`;
  const pharmacyPrompt = `ratings/work-again/?target_type=pharmacy&target_id=${pharmacyId}`;
  expect(await read(owner.page, workerPrompt)).toEqual({ mode: 'initial' });
  expect(await read(worker.page, pharmacyPrompt)).toEqual({ mode: 'initial' });

  await owner.page.getByRole('button', { name: 'View dates', exact: true }).click();
  await expect(owner.page.getByText('Ratings Worker Acceptance', { exact: true })).toBeVisible();
  await owner.page.getByRole('button', { name: 'Rate', exact: true }).click();
  let dialog = owner.page.getByRole('dialog');
  await expect(dialog.getByText('Select a star rating:', { exact: true })).toBeVisible();
  await dialog.locator('label').filter({ hasText: /^4 Stars$/ }).click();
  await expect(dialog.getByRole('radio', { name: '4 Stars', exact: true })).toBeChecked();
  await dialog.getByLabel('Comment (optional)', { exact: true }).fill(ownerComment);
  const ownerRating = await clickMutation(owner.page, 'POST', 'ratings/', dialog.getByRole('button', { name: 'Save Rating', exact: true }), 201);
  expect(ownerRating.payload).toEqual({ direction: 'OWNER_TO_WORKER', ratee_user: worker.id, stars: 4, comment: ownerComment });
  expect(ownerRating.body).toMatchObject({ rater_user_id: owner.id, ratee_user_id: worker.id, stars: 4, comment: ownerComment });
  await expect(owner.page.getByText('Feedback saved successfully!', { exact: true })).toBeVisible();
  expect(await control(owner.page, 'POST', 'ratings/', ownerRating.payload, 200)).toEqual(ownerRating.body);

  await worker.page.getByRole('button', { name: 'Rate pharmacy', exact: true }).click();
  dialog = worker.page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: `Rate ${PHARMACY}`, exact: true })).toBeVisible();
  await dialog.locator('label').filter({ hasText: /^5 Stars$/ }).click();
  await expect(dialog.getByRole('radio', { name: '5 Stars', exact: true })).toBeChecked();
  await dialog.getByLabel('Comment (optional)', { exact: true }).fill(workerComment);
  const pharmacyRating = await clickMutation(worker.page, 'POST', 'ratings/', dialog.getByRole('button', { name: 'Save rating', exact: true }), 201);
  expect(pharmacyRating.payload).toEqual({ direction: 'WORKER_TO_PHARMACY', ratee_pharmacy: pharmacyId, stars: 5, comment: workerComment });
  expect(pharmacyRating.body).toMatchObject({ rater_user_id: worker.id, ratee_pharmacy_id: pharmacyId, stars: 5, comment: workerComment });
  await expect(worker.page.getByText('Thanks. Your feedback is saved.', { exact: true })).toBeVisible();
  expect(await control(worker.page, 'POST', 'ratings/', pharmacyRating.payload, 200)).toEqual(pharmacyRating.body);
  expect(await read(owner.page, workerPrompt)).toEqual({ mode: 'complete' });
  expect(await read(worker.page, pharmacyPrompt)).toEqual({ mode: 'complete' });
  await owner.page.getByRole('button', { name: 'Rate', exact: true }).click();
  dialog = owner.page.getByRole('dialog');
  await expect(dialog.getByText('All eligible feedback is recorded.', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save Rating', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  const receivedWorker = await read(worker.page, 'ratings/received/');
  const receivedPharmacy = await read(owner.page, `ratings/received/?pharmacy_id=${pharmacyId}`);
  expect(receivedWorker.results).toEqual([ownerRating.body]);
  expect(receivedPharmacy.results).toEqual([pharmacyRating.body]);
  expect([receivedWorker.count, receivedPharmacy.count]).toEqual([1, 1]);
  const notifications = rows(await read(worker.page, 'notifications/')).map(row => row.id).sort((a, b) => a - b);
  await publicBoard(worker.page, futureId, true);

  const profile = await clickMutation(owner.page, 'POST', `shifts/history/${completedId}/view_assigned_profile/`, owner.page.getByRole('button', { name: 'View profile', exact: true }));
  expect(profile.payload).toEqual({ user_id: worker.id, slot_id: history[0].slots[0].id });
  expect(profile.body.id).toBe(worker.id);
  for (const key of ['email', 'phone_number', 'resume']) expect(profile.body).not.toHaveProperty(key);
  dialog = owner.page.getByRole('dialog', { name: 'Worker profile', exact: true });
  await expect(dialog.getByText('Ratings Worker Acceptance', { exact: true })).toBeVisible();
  const setting = dialog.getByRole('region', { name: 'Private pharmacy setting', exact: true });
  await expect(setting.getByText(`Not blocked for ${PHARMACY}`, { exact: true })).toBeVisible();
  const path = `ratings/pharmacy-worker-blocks/${pharmacyId}/${worker.id}/`;
  const writes = [];
  owner.page.on('request', request => {
    if (new URL(request.url()).pathname === API + path && request.method() === 'PUT') writes.push(request.postDataJSON());
  });
  await setting.getByRole('button', { name: 'Block worker for this pharmacy', exact: true }).click();
  await setting.getByRole('button', { name: 'Keep current setting', exact: true }).click();
  expect(writes).toEqual([]);
  expect(await read(owner.page, path)).toEqual({ pharmacy_id: pharmacyId, worker_id: worker.id, blocked: false });
  await setting.getByRole('button', { name: 'Block worker for this pharmacy', exact: true }).click();
  const blocked = await clickMutation(owner.page, 'PUT', path, setting.getByRole('button', { name: 'Confirm block', exact: true }));
  expect(blocked).toEqual({ payload: { blocked: true }, body: { pharmacy_id: pharmacyId, worker_id: worker.id, blocked: true } });
  await expect(setting.getByText(`Blocked for ${PHARMACY}`, { exact: true })).toBeVisible();
  for (const actor of [worker, outsider]) {
    expect(await read(actor.page, path, 404)).not.toHaveProperty('blocked');
    expect(await control(actor.page, 'PUT', path, { blocked: false }, 404)).not.toHaveProperty('blocked');
  }
  await publicBoard(worker.page, futureId, false);
  expect(rows(await read(worker.page, 'my-history-shifts/')).map(row => row.id)).toEqual([completedId]);
  expect((await read(worker.page, 'ratings/received/')).results).toEqual(receivedWorker.results);
  expect((await read(owner.page, `ratings/received/?pharmacy_id=${pharmacyId}`)).results).toEqual(receivedPharmacy.results);
  expect(rows(await read(worker.page, 'notifications/')).map(row => row.id).sort((a, b) => a - b)).toEqual(notifications);
  await worker.page.goto(`${vite()}/dashboard/pharmacist/shifts/history`);
  await expect(worker.page.getByRole('button', { name: 'Rate pharmacy', exact: true })).toBeVisible();
  await expect(worker.page.getByRole('region', { name: 'Private pharmacy setting', exact: true })).toHaveCount(0);

  await setting.getByRole('button', { name: 'Unblock worker for this pharmacy', exact: true }).click();
  const unblocked = await clickMutation(owner.page, 'PUT', path, setting.getByRole('button', { name: 'Confirm unblock', exact: true }));
  expect(unblocked).toEqual({ payload: { blocked: false }, body: { pharmacy_id: pharmacyId, worker_id: worker.id, blocked: false } });
  await expect(setting.getByText(`Not blocked for ${PHARMACY}`, { exact: true })).toBeVisible();
  expect(writes).toEqual([{ blocked: true }, { blocked: false }]);
  await publicBoard(worker.page, futureId, true);
  await testInfo.attach('real-first-pair-ratings-and-private-block', {
    body: Buffer.from(JSON.stringify({ fixture_prerequisite: 'Pre-existing accepted completed booking; payment/acceptance were not executed',
      pharmacy_id: pharmacyId, worker_id: worker.id, completed_shift: completedId, future_shift: futureId,
      owner_rating: ownerRating.body, pharmacy_rating: pharmacyRating.body, private_writes: writes,
      worker_and_unrelated_manager_denials: [404, 404], existing_history_preserved: true, ratings_preserved: true,
      notification_ids_unchanged: notifications }, null, 2)), contentType: 'application/json',
  });
});
