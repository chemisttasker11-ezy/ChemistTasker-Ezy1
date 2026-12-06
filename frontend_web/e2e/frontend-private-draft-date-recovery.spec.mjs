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

async function fixture(page, width, theme, { dropFirstSaveReceipt = false } = {}) {
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(t => localStorage.setItem('ct-theme-mode', t), theme);
  const external = [], unexpected = [], writes = [], reads = [], rows = new Map(), errors = [];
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
    if (method === 'GET' && path.endsWith('/pharmacies/')) {
      return json(route, [{ id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane', software: [] }]);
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
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      unexpected.push([method, path]);
      return json(route, {}, 405);
    }
  });
  return { writes, reads, external, unexpected, errors };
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
