import { expect, test } from '@playwright/test';
import { financeApi, invoice } from './support/financeFixture.mjs';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const history = '/dashboard/otherstaff/shifts/history?workspace=platform';
const finance = '/dashboard/otherstaff/invoice';
const pharmacy = { id: 101, name: 'Harbour Crest Pharmacy', timezone: 'Australia/Brisbane' };
const shift = {
  id: 1711, pharmacy_detail: pharmacy, role_needed: 'TECHNICIAN', rate_type: 'FIXED',
  fixed_rate: '62.50', owner_adjusted_rate: '62.50', workload_tags: [], support_on_shift: [],
  published_rates_visible: true, slots: [{ id: 3765, date: '2026-11-18', start_time: '09:00:00', end_time: '17:00:00' }],
  assigned_occurrences: [], booking_changes: [], line_items: [],
};
const source = {
  assignment_id: 2541, shift_id: shift.id, slot_id: 3765, date: '2026-11-18',
  start_time: '09:00', end_time: '17:00', hours: '8.00', rate: '62.50',
  pharmacy: { id: 101, name: pharmacy.name, abn: '', legal_name: '', email: '', address: '17 Example lane' },
};
const otherSource = { ...source, assignment_id: 3794, shift_id: 1712, slot_id: 3767, pharmacy: { ...source.pharmacy, name: 'Unrelated Pharmacy' } };
const secondDate = { ...source, assignment_id: 2542, slot_id: 3766, date: '2026-11-20' };
const methodPath = { path: '/api/v1/finance/invoices/internal-prefill/', method: 'POST' };
const before = process.env.CT_BOOKING_INVOICE_BASELINE === '1';

function draft(assignment = source) {
  const details = invoice(41, 'UNSAVED').payload;
  return {
    ...details, source_assignment_ids: [assignment.assignment_id],
    customer: { ...details.customer, name: assignment.pharmacy.name, address: assignment.pharmacy.address },
    lines: [{ description: 'Verified booked technician shift', quantity: assignment.hours, unit_price: assignment.rate, discount: '0.00',
      unit: 'Hours', source_assignment_id: assignment.assignment_id, worked_on: assignment.date }],
  };
}

async function mount(page, baseURL, { sources, isMulti = false, prefill = (route, selected) => json(route, draft(selected)) }) {
  const facts = { prefills: [], previews: [], writes: [], foreign: [], sourceReads: 0 };
  const financeRead = financeApi();
  const origin = new URL(baseURL).origin;
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    facts.foreign.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers.otherstaff, async (route, ctx) => {
    const { path, method } = ctx;
    if (path === '/api/v1/my-history-shifts/') return json(route, { count: 1, next: null, previous: null, results: [isMulti ? { ...shift, slots: [...shift.slots, { ...shift.slots[0], id: secondDate.slot_id, date: secondDate.date }] } : shift] });
    if (path.endsWith('/ratings/summary/')) return json(route, { target_type: 'pharmacy', target_id: 101, count: 0, average: 0 });
    if (path === '/api/v1/finance/invoices/internal-sources/' && method === 'GET') {
      facts.sourceReads++;
      return sources(route, facts.sourceReads);
    }
    if (path === methodPath.path && method === methodPath.method) {
      const request = route.request().postDataJSON();
      facts.prefills.push(request);
      const selected = [source, secondDate].find(row => request.assignment_ids?.length === 1 && request.assignment_ids[0] === row.assignment_id);
      if (!selected) return json(route, { detail: 'Unexpected booking selection' }, 400);
      return prefill(route, selected, facts.prefills.length);
    }
    if (path === '/api/v1/finance/invoices/preview/' && method === 'POST') {
      facts.previews.push(route.request().postDataJSON());
      return financeRead(route, ctx);
    }
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      facts.writes.push({ method, path });
      return json(route, { detail: 'Fixture does not permit writes' }, 405);
    }
    return financeRead(route, ctx);
  });
  return facts;
}

async function startFromWorkedBooking(page) {
  await page.goto(history);
  const card = page.getByRole('article', { name: pharmacy.name });
  await expect(card.getByText(/Worked · (1 date|2 dates)/)).toBeVisible();
  await card.getByRole('button', { name: 'Create invoice' }).click();
  await expect(page).toHaveURL(new RegExp(`${finance}\\?.*shift=${shift.id}`));
}

function noWrites(facts) {
  expect(facts.writes).toEqual([]);
  expect(facts.foreign).toEqual([]);
}

async function capture(page, testInfo, name, selector) {
  if (process.env.CT_BOOKING_INVOICE_CAPTURE !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  if (selector && process.env.CT_BOOKING_INVOICE_AXE) {
    await page.addScriptTag({ path: process.env.CT_BOOKING_INVOICE_AXE });
    const violations = await page.evaluate(async root => (await window.axe.run(root)).violations.map(item => item.id), selector);
    expect(violations).toEqual([]);
  }
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' });
}

async function exactDraft(page, facts, picked = source) {
  await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();
  await expect(page.getByText('From a ChemistTasker shift', { exact: true })).toBeVisible();
  await expect(page.getByRole('paragraph').filter({ hasText: picked.pharmacy.address })).toBeVisible();
  await expect(page.getByLabel('Work date')).toHaveValue(picked.date);
  await expect(page.getByRole('button', { name: 'Save invoice' })).toBeEnabled();
  await expect.poll(() => facts.previews.length).toBeGreaterThan(0);
  expect(facts.previews.every(receipt => JSON.stringify(receipt.source_assignment_ids) === JSON.stringify([picked.assignment_id]))).toBe(true);
  noWrites(facts);
}

test('worked technician booking opens its exact unsaved invoice through History', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const facts = await mount(page, baseURL, { sources: route => json(route, [otherSource, source]) });
  await startFromWorkedBooking(page);
  await exactDraft(page, facts);
  expect(facts.prefills).toEqual([{ assignment_ids: [source.assignment_id] }]);
  await capture(page, testInfo, 'exact-unsaved-booking');
});

test('authoritatively unavailable booking does not offer a blank substitute or a misleading retry', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 960 });
  const facts = await mount(page, baseURL, { sources: route => json(route, [otherSource]) });
  await startFromWorkedBooking(page);
  if (before) {
    await expect(page.getByRole('alert').filter({ hasText: 'You can still create the invoice below' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save invoice' })).toBeEnabled();
    await capture(page, testInfo, 'unavailable-booking');
  } else {
    await expect(page.getByRole('heading', { name: 'This shift isn’t available to invoice' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save invoice' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await capture(page, testInfo, 'unavailable-booking', 'section[aria-label="Booked shift invoice"]');
    await page.getByRole('button', { name: 'Back to invoices' }).click();
    await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
    // An intentional separate invoice still begins from the existing list action.
    await page.getByRole('button', { name: 'New invoice', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save invoice' })).toBeEnabled();
  }
  expect(facts.prefills).toEqual([]);
  noWrites(facts);
});

test('held linked read exposes no draft and transient failure retries the same eligible booking only', async ({ page, baseURL }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const facts = await mount(page, baseURL, {
    sources: async (route, attempt) => {
      if (attempt === 1) {
        await held;
        return json(route, { detail: 'Untrusted fixture failure text' }, 503);
      }
      return json(route, [otherSource, source]);
    },
  });
  try {
    await startFromWorkedBooking(page);
    await expect(page.getByText('Checking this shift…')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save invoice' })).toHaveCount(0);
    release();
    await expect(page.getByRole('heading', { name: 'Couldn’t check this shift' })).toBeVisible();
    await expect(page.getByText('Untrusted fixture failure text')).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.focus();
    await page.keyboard.press('Enter');
    await exactDraft(page, facts);
    expect(facts.sourceReads).toBe(2);
    expect(facts.prefills).toEqual([{ assignment_ids: [source.assignment_id] }]);
  } finally { release(); }
});

test('an explicit booking access refusal opens no editor or automatic retry', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, { sources: route => json(route, { detail: 'Fixture denied' }, 403) });
  await startFromWorkedBooking(page);
  await expect(page.getByRole('heading', { name: 'You can’t access this shift' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save invoice' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Back to invoices' })).toBeVisible();
  expect(facts.prefills).toEqual([]);
  noWrites(facts);
});

test('a multi-date booking waits for the worker to choose the exact accepted date', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, { isMulti: true, sources: route => json(route, [otherSource, source, secondDate]) });
  await startFromWorkedBooking(page);
  await expect(page.getByRole('heading', { name: 'Choose the shift date' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save invoice' })).toHaveCount(0);
  expect(facts.prefills).toEqual([]);
  await page.getByRole('button', { name: /20 Nov 2026/ }).click();
  await exactDraft(page, facts, secondDate);
  expect(facts.prefills).toEqual([{ assignment_ids: [secondDate.assignment_id] }]);
});

test('a failed prefill never falls through to a different available date on retry', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, {
    sources: (route, n) => json(route, n === 1 ? [source] : [secondDate]),
    prefill: route => json(route, { detail: 'Temporary fixture failure' }, 503),
  });
  await startFromWorkedBooking(page);
  await expect(page.getByRole('heading', { name: 'Couldn’t check this shift' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'This shift isn’t available to invoice' })).toBeVisible();
  expect(facts.prefills).toEqual([{ assignment_ids: [source.assignment_id] }]);
  await expect(page.getByRole('button', { name: 'Save invoice' })).toHaveCount(0);
  noWrites(facts);
});

test('a mismatched prefill response does not put another booking in the invoice editor', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, {
    sources: route => json(route, [source]),
    prefill: route => json(route, draft(otherSource)),
  });
  await startFromWorkedBooking(page);
  await expect(page.getByRole('heading', { name: 'Couldn’t check this shift' })).toBeVisible();
  await expect(page.getByText(otherSource.pharmacy.name, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save invoice' })).toHaveCount(0);
  expect(facts.prefills).toEqual([{ assignment_ids: [source.assignment_id] }]);
  expect(facts.previews).toEqual([]);
  noWrites(facts);
});
