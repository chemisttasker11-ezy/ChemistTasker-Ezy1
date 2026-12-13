import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ timezoneId: 'America/Los_Angeles' }); // The pharmacy remains in Australia/Brisbane.

const path = '/dashboard/owner/post-shift?pharmacy_id=101&employment_type=LOCUM&workspace=internal';
const base = '/api/v1/shift-posting-drafts/';
const description = 'Check immunisation bookings before lunch and leave a handover note.';
const step = (page, name) => page.getByRole('region', { name: name + ' step', exact: true });
const tools = page => page.getByRole('group', { name: 'Draft and shift pattern tools' });
const dateInput = (page, name) => step(page, 'Dates').getByLabel(name, { exact: true }).first();
const next = page => page.getByRole('button', { name: 'Next', exact: true });
const back = page => page.getByRole('button', { name: 'Back', exact: true });
const save = (page, name = 'Save private draft') => tools(page).getByRole('button', { name, exact: true });
const saveReceipt = page => tools(page).getByText('Draft saved privately. It stays available until you delete it.', { exact: true });
const alert = page => tools(page).getByText('Your date edit is still open. Add the edited date or keep the original before saving this draft.', { exact: true });

async function fixture(page, width, theme, { dropFirstSaveReceipt = false, checkProprietor = false, lateRefusal = false } = {}) {
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(t => localStorage.setItem('ct-theme-mode', t), theme);
  const external = [], unexpected = [], writes = [], reads = [], rows = new Map(), errors = [], posts = [], eligibility = [], session = { expired: false };
  const readiness = lateRefusal ? { ready: true, state: 'VERIFIED', detail: 'Complete' }
    : { ready: false, state: 'MISSING', detail: 'Nominate the proprietor pharmacist before advertising publicly.' };
  const pharmacy = { id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane', software: [],
    ...(checkProprietor ? { allowed_escalation_levels: ['FULL_PART_TIME', 'PLATFORM'], public_pharmacist_advertising: readiness } : {}) };
  const proprietorReads = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return route.fallback();
    external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers.owner, async (route, request) => {
    const { path, method, url } = request;
    if (path.endsWith('/users/login/')) { session.expired = false; return json(route, { access: 'synthetic-access', user: roleUsers.owner }); }
    if (session.expired && /\/users\/(me|token\/refresh)\/$/.test(path)) return json(route, { detail: 'Token is invalid or expired.' }, 401);
    if (method === 'GET' && path.endsWith('/pharmacies/')) {
      return json(route, [pharmacy]);
    }
    if (checkProprietor && method === 'GET' && path === '/api/v1/pharmacies/101/') {
      proprietorReads.push(path);
      if (lateRefusal && proprietorReads.length === 1) return json(route, {}, 503);
      return json(route, { ...pharmacy, public_pharmacist_advertising: { ready: true, state: 'VERIFIED', detail: 'Complete' } });
    }
    if (method === 'POST' && path.endsWith('/shifts/calculate-rates/')) {
      return json(route, route.request().postDataJSON().slots.map(() => ({ rate: 80 }))); // Pure read/calculation with POST transport.
    }
    if (method === 'POST' && path === base) {
      const body = route.request().postDataJSON();
      expect(body.pharmacy_id).toBe(101);
      const stored = rows.get(body.id);
      if (dropFirstSaveReceipt && writes.length === 1) {
        expect(body).toEqual(writes[0]);
        writes.push(body);
        return json(route, stored, 200);
      }
      expect(body.expected_revision).toBe(stored?.revision ?? 0);
      writes.push(body);
      const row = { id: body.id, pharmacy_id: body.pharmacy_id, payload: body.payload,
        revision: body.expected_revision + 1, created_at: '2026-12-04T01:00:00Z', updated_at: '2026-12-04T01:00:00Z' };
      rows.set(body.id, row);
      if (dropFirstSaveReceipt && writes.length === 1) { await route.abort('failed'); return true; }
      return json(route, row, 201);
    }
    if (method === 'GET' && path.startsWith(base)) {
      reads.push({ path, pharmacy: url.searchParams.get('pharmacy_id') });
      if (path === base) return json(route, url.searchParams.get('pharmacy_id') === '101' ? [...rows.values()] : []);
      const row = rows.get(path.slice(base.length, -1));
      return json(route, row ?? {}, row ? 200 : 404);
    }
    if (method === 'POST' && path === '/api/v1/shifts/') {
      posts.push(route.request().postDataJSON());
      if (lateRefusal) return json(route, { code: 'PROPRIETOR_VERIFICATION_REQUIRED', proprietor_state: 'PENDING',
        detail: 'The new proprietor has not confirmed yet.' }, 400);
      return json(route, { id: 901 }, 201);
    }
    if (method === 'POST' && path.includes('/billing/posting-fee-preview/')) {
      return json(route, { currency: 'AUD', price_basis: 'per_worker_days', amount_cents: 0, estimate_only: true });
    }
    if (method === 'GET' && path.endsWith('/billing/posting-purchases/capability/')) return json(route, { enabled: true });
    if (method === 'POST' && path === '/api/v1/billing/posting-purchases/eligibility/') {
      eligibility.push(route.request().postDataJSON());
      return json(route, { pharmacy_id: 101, enabled: true, purchase_required: true, reason: 'external_advertising' });
    }
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      unexpected.push([method, path]);
      return json(route, {}, 405);
    }
  });
  return { writes, reads, external, unexpected, errors, posts, eligibility, session, proprietorReads };
}

async function describePost(page) {
  await page.goto(path);
  await page.getByRole('radio', { name: 'Pharmacist', exact: true }).click();
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill(description);
}
async function goDates(page) {
  for (const name of ['Skills', 'Who sees it', 'Dates']) {
    await next(page).press('Enter');
    await expect(step(page, name)).toBeFocused();
  }
}
async function day(page, number) {
  const input = step(page, 'Dates').getByRole('group', { name: 'Date', exact: true });
  for (const [label, value] of [['Day', number], ['Month', '12'], ['Year', '2026']]) {
    await input.getByRole('spinbutton', { name: label, exact: true }).click();
    await page.keyboard.type(value);
  }
  await page.keyboard.press('Tab');
  await expect(input.getByRole('button', { name: new RegExp('selected date is Dec ' + number + ', 2026') })).toBeVisible();
}
const add = page => step(page, 'Dates').getByRole('button', { name: 'Add date', exact: true });
function slots(payload) {
  return payload.slots.map(({ date, startTime, endTime }) => [date, startTime, endTime]).sort();
}
async function resume(page) {
  await page.reload();
  await save(page, 'My saved drafts').press('Enter');
  await expect(page.getByRole('dialog', { name: 'My saved drafts' })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Load draft', exact: true }).press('Enter');
  await expect(tools(page).getByText('Draft loaded. Review dates, rates and audience before posting.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(description);
  await goDates(page);
}
function verifyNoSideEffects(state) {
  expect(state.external).toEqual([]);
  expect(state.unexpected).toEqual([]);
  expect(state.errors).toEqual([]);
}

for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`edited date survives a private draft checkpoint and real resume at ${width} ${theme}`, async ({ page }) => {
    const state = await fixture(page, width, theme);
    await describePost(page);
    await goDates(page);
    await day(page, '12');
    await add(page).press('Enter');
    await day(page, '13');
    await add(page).press('Enter');
    const dates = step(page, 'Dates');
    await expect(dates.getByRole('button', { name: 'Edit date', exact: true })).toHaveCount(2);

    await next(page).press('Enter');
    await expect(step(page, 'Pay')).toBeFocused();
    await step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true }).fill('89');
    await back(page).press('Enter');
    await dates.getByRole('button', { name: 'Edit date', exact: true }).first().press('Enter');
    await expect(dates.getByText(/Originally.*12.*9:00 AM.*5:00 PM/i)).toBeVisible();
    await expect(dates.getByText('Dates picked on the calendar', { exact: true })).toHaveCount(0);
    await dateInput(page, 'Start').fill('10:15');
    await dateInput(page, 'End').fill('16:30');
    await expect(dates.getByRole('button', { name: 'Edit date', exact: true })).toBeDisabled();

    // Save from a different wizard step: the recovery action must navigate and focus the retained, edited field group.
    await back(page).press('Enter');
    await expect(step(page, 'Who sees it')).toBeFocused();
    await save(page).press('Enter');
    await expect(alert(page)).toBeVisible();
    await expect(saveReceipt(page)).toHaveCount(0);
    expect(state.writes).toEqual([]);
    await save(page, 'Save as new draft').press('Enter');
    await expect(alert(page)).toBeVisible();
    expect(state.writes).toEqual([]);
    await save(page, 'Go to date editor').press('Enter');
    const editor = dates.getByRole('heading', { name: 'Edit date', exact: true });
    await expect(editor).toBeFocused();
    const header = await page.getByRole('banner').first().boundingBox();
    expect((await editor.boundingBox()).y).toBeGreaterThanOrEqual(header.y + header.height);
    await expect(dateInput(page, 'Start')).toHaveValue('10:15');
    await expect(dateInput(page, 'End')).toHaveValue('16:30');
    await expect(dates.getByRole('button', { name: 'Remove date', exact: true })).toHaveCount(1);

    await add(page).press('Enter');
    await expect(alert(page)).toHaveCount(0);
    await expect(dates.getByRole('button', { name: 'Edit date', exact: true })).toHaveCount(2);
    await expect(dates.getByText('Dates picked on the calendar', { exact: true })).toHaveCount(0);
    await save(page, width === 390 ? 'Save private draft' : 'Save as new draft').press('Enter');
    await expect(saveReceipt(page)).toBeVisible();
    expect(state.writes).toHaveLength(1);
    const [saved] = state.writes;
    expect(saved.expected_revision).toBe(0);
    expect(saved.payload.description).toBe(description);
    expect(saved.payload.rateSaturday).toBe('89');
    expect(slots(saved.payload)).toEqual([
      ['2026-12-12', '10:15', '16:30'], ['2026-12-13', '09:00', '17:00'],
    ]);

    await resume(page);
    await expect(dates.getByText('Sat, 12th of December 2026', { exact: true })).toBeVisible();
    await expect(dates.getByText('10:15 AM – 4:30 PM', { exact: true })).toBeVisible();
    await expect(dates.getByText('9:00 AM – 5:00 PM', { exact: true })).toBeVisible();
    await next(page).press('Enter');
    await expect(step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true })).toHaveValue('89');
    expect(state.reads).toEqual([{ path: base, pharmacy: '101' }, { path: base + saved.id + '/', pharmacy: null }]);
    expect(state.writes).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    verifyNoSideEffects(state);
  });
}

test('keeping an original date is explicit; a never-added new date still does not become a saved shift', async ({ page }) => {
  const state = await fixture(page, 390, 'dark');
  await describePost(page);
  await goDates(page);
  await day(page, '12');
  await add(page).press('Enter');
  const dates = step(page, 'Dates');
  await dates.getByRole('button', { name: 'Edit date', exact: true }).press('Enter');
  await dateInput(page, 'Start').fill('11:15');

  // Independently select another day through a real calendar cell. That is not the edited date.
  const calendar = dates.locator('.rbc-calendar');
  const nextDay = calendar.getByRole('row', { name: /^13 14 15 16 17 18 19/ }).getByRole('cell').first();
  await nextDay.scrollIntoViewIfNeeded();
  await nextDay.click({ position: { x: 7, y: 5 } });
  await expect(dates.getByRole('button', { name: 'Add 13/12/2026', exact: true })).toBeVisible();
  await expect(dateInput(page, 'Start')).toHaveValue('11:15');
  await save(page).press('Enter');
  await expect(alert(page)).toBeVisible();
  expect(state.writes).toEqual([]);

  await dates.getByRole('button', { name: 'Keep original date', exact: true }).press('Enter');
  await expect(alert(page)).toHaveCount(0);
  await expect(dates.getByRole('button', { name: 'Add 13/12/2026', exact: true })).toBeVisible();
  await expect(dates.getByRole('heading', { name: 'Add a date', exact: true })).toBeFocused();
  await expect(dates.getByText('9:00 AM – 5:00 PM', { exact: true })).toBeVisible();
  await save(page).press('Enter');
  await expect(saveReceipt(page)).toBeVisible();
  expect(state.writes).toHaveLength(1);
  expect(slots(state.writes[0].payload)).toEqual([['2026-12-12', '09:00', '17:00']]);
  verifyNoSideEffects(state);
});

test('a lost save receipt retries the exact earlier revision and directs the owner back to the open date edit', async ({ page }) => {
  const state = await fixture(page, 390, 'dark', { dropFirstSaveReceipt: true });
  await describePost(page);
  await goDates(page);
  await day(page, '12');
  await add(page).press('Enter');
  await save(page).press('Enter');
  await expect(tools(page).getByText('Choose Save private draft to retry the earlier save.', { exact: true })).toBeVisible();
  expect(state.writes).toHaveLength(1);
  await expect(save(page, 'Save as new draft')).toBeDisabled();

  const dates = step(page, 'Dates');
  await dates.getByRole('button', { name: 'Edit date', exact: true }).press('Enter');
  await dateInput(page, 'Start').fill('10:15');
  await dateInput(page, 'End').fill('16:30');
  await back(page).press('Enter');
  await save(page).press('Enter');
  await expect(tools(page).getByText('The earlier draft was saved. Your open date edit is still unsaved.', { exact: true })).toBeVisible();
  await expect(saveReceipt(page)).toHaveCount(0);
  await expect(alert(page)).toBeVisible();
  expect(state.writes).toHaveLength(2);
  expect(state.writes[1]).toEqual(state.writes[0]);

  await save(page, 'Go to date editor').press('Enter');
  await expect(dates.getByRole('heading', { name: 'Edit date', exact: true })).toBeFocused();
  await expect(dateInput(page, 'Start')).toHaveValue('10:15');
  await add(page).press('Enter');
  await save(page).press('Enter');
  await expect(saveReceipt(page)).toBeVisible();
  expect(state.writes).toHaveLength(3);
  expect(state.writes[2].id).toBe(state.writes[0].id);
  expect(state.writes[2].expected_revision).toBe(1);
  expect(slots(state.writes[0].payload)).toEqual([['2026-12-12', '09:00', '17:00']]);
  expect(slots(state.writes[2].payload)).toEqual([['2026-12-12', '10:15', '16:30']]);
  verifyNoSideEffects(state);
});

const openEditBlock = page => page.getByText('Your date edit is still open. Add the edited date or keep the original before you continue.', { exact: true });
for (const audience of ['Your pharmacy team', 'Everyone on ChemistTasker']) {
  test(`an open date edit blocks Next until it is resolved, then posts both dates (${audience})`, async ({ page }) => {
    const state = await fixture(page, 390, 'light');
    await describePost(page);
    await next(page).press('Enter');
    await next(page).press('Enter');
    await expect(step(page, 'Who sees it')).toBeFocused();
    await step(page, 'Who sees it').getByRole('radio', { name: new RegExp('^' + audience) }).click();
    await next(page).press('Enter');
    await expect(step(page, 'Dates')).toBeFocused();
    await day(page, '12');
    await add(page).press('Enter');
    await day(page, '13');
    await add(page).press('Enter');
    const dates = step(page, 'Dates');
    await dates.getByRole('button', { name: 'Edit date', exact: true }).first().press('Enter');
    await dateInput(page, 'Start').fill('10:15');
    await dateInput(page, 'End').fill('16:30');

    await next(page).press('Enter');
    await expect(openEditBlock(page)).toBeVisible();
    await expect(step(page, 'Dates')).toBeVisible();
    await expect(step(page, 'Pay')).toHaveCount(0);

    await add(page).press('Enter');
    await expect(openEditBlock(page)).toHaveCount(0);
    await next(page).press('Enter');
    await expect(step(page, 'Pay')).toBeFocused();
    await step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true }).fill('89');
    await step(page, 'Pay').getByRole('spinbutton', { name: 'Sunday', exact: true }).fill('89');
    await next(page).press('Enter');
    await expect(step(page, 'Review')).toBeFocused();
    await page.getByRole('button', { name: 'Post Shift', exact: true }).click();
    await expect.poll(() => state.posts.length).toBe(1);
    expect(state.posts[0].slots.map(({ date, start_time, end_time }) => [date, start_time, end_time]).sort()).toEqual([
      ['2026-12-12', '10:15', '16:30'], ['2026-12-13', '09:00', '17:00'],
    ]);
    verifyNoSideEffects(state);
  });
}

test('switching to permanent work keeps the original of an open date edit in the purchase review', async ({ page }) => {
  const state = await fixture(page, 1440, 'light');
  await describePost(page);
  await goDates(page);
  await day(page, '12');
  await add(page).press('Enter');
  await day(page, '13');
  await add(page).press('Enter');
  await step(page, 'Dates').getByRole('button', { name: 'Edit date', exact: true }).first().press('Enter');
  await dateInput(page, 'Start').fill('10:15');
  for (let i = 0; i < 3; i++) await back(page).press('Enter');
  await expect(step(page, 'Details')).toBeFocused();
  await page.getByRole('button', { name: 'Full-time', exact: true }).click();
  for (let i = 0; i < 3; i++) await next(page).press('Enter');
  await expect(step(page, 'Pay')).toBeFocused();
  await page.getByRole('spinbutton', { name: 'From', exact: true }).fill('50');
  await page.getByRole('spinbutton', { name: 'Up to', exact: true }).fill('60');
  await next(page).press('Enter');
  await page.getByRole('button', { name: 'Review purchase', exact: true }).click();
  await expect.poll(() => state.eligibility.length).toBeGreaterThan(0);
  for (const body of state.eligibility) {
    expect(body.posting_payload.slots.map(({ date, start_time, end_time }) => [date, start_time, end_time]).sort()).toEqual([
      ['2026-12-12', '09:00', '17:00'], ['2026-12-13', '09:00', '17:00'],
    ]);
  }
  expect(state.posts).toEqual([]);
});

test('an open date edit survives session expiry with its original, and still blocks Next', async ({ page }) => {
  const state = await fixture(page, 1440, 'light');
  await describePost(page);
  await goDates(page);
  await day(page, '12');
  await add(page).press('Enter');
  await day(page, '13');
  await add(page).press('Enter');
  const dates = step(page, 'Dates');
  await dates.getByRole('button', { name: 'Edit date', exact: true }).first().press('Enter');
  await dateInput(page, 'Start').fill('10:15');

  state.session.expired = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Your session ended. Sign in to carry on where you left off.')).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(roleUsers.owner.email);
  await page.getByLabel('Password', { exact: true }).fill('synthetic-only');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname + url.search === path);

  await expect(dates.getByRole('heading', { name: 'Edit date', exact: true })).toBeVisible();
  await expect(dates.getByText(/Originally.*12.*9:00 AM.*5:00 PM/i)).toBeVisible();
  await expect(dateInput(page, 'Start')).toHaveValue('10:15');
  await next(page).press('Enter');
  await expect(openEditBlock(page)).toBeVisible();
  await dates.getByRole('button', { name: 'Keep original date', exact: true }).press('Enter');
  await next(page).press('Enter');
  await expect(step(page, 'Pay')).toBeFocused();
  await step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true }).fill('89');
  await step(page, 'Pay').getByRole('spinbutton', { name: 'Sunday', exact: true }).fill('89');
  await next(page).press('Enter');
  await page.getByRole('button', { name: 'Post Shift', exact: true }).and(page.locator(':not([aria-current])')).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0].slots.map(({ date, start_time, end_time }) => [date, start_time, end_time]).sort()).toEqual([
    ['2026-12-12', '09:00', '17:00'], ['2026-12-13', '09:00', '17:00'],
  ]);
  verifyNoSideEffects(state);
});

for (const [width, theme] of [[390, 'light'], [1440, 'dark']]) {
  test(`public pharmacist verification gives a direct pharmacy action without losing the draft (${width})`, async ({ page }) => {
    const state = await fixture(page, width, theme, { checkProprietor: true });
    await describePost(page);
    for (const name of ['Skills', 'Who sees it']) {
      await next(page).press('Enter');
      await expect(step(page, name)).toBeFocused();
    }
    const audience = step(page, 'Who sees it');
    await audience.getByRole('radio', { name: /Everyone on ChemistTasker/ }).click();
    const warning = audience.getByRole('alert').filter({ hasText: 'Verify this pharmacy’s proprietor to post publicly' });
    await expect(warning).toBeVisible();
    await expect(warning.getByRole('link', { name: /Open pharmacy details/ })).toHaveAttribute('href',
      '/dashboard/owner/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await warning.getByRole('button', { name: 'Go to private draft tools' }).press('Enter');
    await expect(tools(page)).toBeFocused();
    await save(page).press('Enter');
    await expect(saveReceipt(page)).toBeVisible();
    expect(state.writes.map(row => [row.pharmacy_id, row.payload.description])).toEqual([[101, description]]);
    await warning.getByRole('button', { name: 'Check verification status' }).click();
    await expect(audience.getByText('Proprietor verified. You can continue with this shift.')).toBeVisible();
    await expect(warning).toHaveCount(0);
    await expect(audience.getByRole('radio', { name: /Everyone on ChemistTasker/ })).toHaveAttribute('aria-checked','true');
    expect(state.proprietorReads).toEqual(['/api/v1/pharmacies/101/']);
    expect(state.posts).toEqual([]);
    verifyNoSideEffects(state);
  });
}

test('late proprietor refusal reveals Web recovery and an unavailable refresh does not retry the post', async ({ page }) => {
  const state = await fixture(page, 390, 'light', { checkProprietor: true, lateRefusal: true });
  await describePost(page);
  await next(page).press('Enter');
  await next(page).press('Enter');
  await step(page, 'Who sees it').getByRole('radio', { name: /Everyone on ChemistTasker/ }).click();
  await next(page).press('Enter');
  await day(page, '12');
  await add(page).press('Enter');
  await next(page).press('Enter');
  await step(page, 'Pay').getByRole('spinbutton', { name: 'Saturday', exact: true }).fill('89');
  await next(page).press('Enter');
  const post = page.getByRole('button', { name: 'Post Shift', exact: true });
  await expect(post).toBeEnabled();
  await post.click();
  const recovery = step(page, 'Review').getByRole('alert').filter({ hasText: 'The new proprietor has not confirmed yet.' });
  await expect(recovery).toBeVisible();
  await expect(post).toBeDisabled();
  await recovery.getByRole('button', { name: 'Check verification status' }).click();
  await expect(recovery.getByText('Could not refresh verification.', { exact: false })).toBeVisible();
  expect(state.posts).toHaveLength(1);
  await recovery.getByRole('button', { name: 'Go to private draft tools' }).click();
  await save(page).click();
  await expect(saveReceipt(page)).toBeVisible();
  expect(state.writes[0].payload.description).toBe(description);
  await recovery.getByRole('button', { name: 'Check verification status' }).click();
  await expect(post).toBeEnabled();
  expect(state.posts).toHaveLength(1);
  verifyNoSideEffects(state);
});
