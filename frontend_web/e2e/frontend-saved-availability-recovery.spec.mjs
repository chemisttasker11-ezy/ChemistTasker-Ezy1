import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const path = '/api/v1/user-availability/';
const changePath = '/api/v1/user-availability/offline-change/';
const route = role => '/dashboard/' + role + '/availability';
const regular = { id: 1501, date: '2026-12-18', is_all_day: false, is_recurring: false, is_unavailable: false,
  start_time: '09:00:00', end_time: '15:00:00', notify_new_shifts: true, notes: 'Synthetic December cover preferred',
  recurring_days: [], recurring_end_date: null, updated_at: '2026-12-03T06:22:00Z' };
const dateOff = { id: 1502, date: '2026-12-22', is_all_day: true, is_recurring: false, is_unavailable: true,
  start_time: null, end_time: null, notify_new_shifts: false, notes: '', recurring_days: [],
  recurring_end_date: null, updated_at: '2026-12-03T06:23:00Z' };
const rows = (request, result) => json(request, { count: result.length, next: null, previous: null, results: result });
const read = { method: 'GET', path, query: { page: '1' } };
const outage = request => json(request, { detail: 'Synthetic read unavailable' }, 503);
const area = page => page.getByRole('region', { name: 'Saved availability' });
const refresh = page => area(page).getByRole('button', { name: 'Refresh saved availability' });
const offLabel = 'Tue, 22 Dec 2026';
const offDate = page => area(page).getByText(offLabel, { exact: true });
const slotsEmpty = page => page.getByText('No time slots added yet.', { exact: true });
const datesEmpty = page => area(page).getByText('No dates off saved.', { exact: true });
const slot = page => page.getByText(regular.notes, { exact: true });
const notify = page => page.getByRole('checkbox', { name: 'Notify me when new public shifts match my availability' });
const addSlot = page => page.getByRole('button', { name: 'Add Time Slot', exact: true });
const addOff = page => area(page).getByRole('button', { name: 'Add date off', exact: true });
const offInput = page => area(page).getByLabel('Date off', { exact: true });
const notes = page => page.getByLabel('Notes', { exact: true });
const storedError = page => area(page).getByRole('heading', { name: 'Couldn’t load saved availability' });
const status = page => area(page).getByRole('status').filter({ hasText: 'Checking saved availability' });
const deferred = () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  return { pending, release };
};

async function install(page, baseURL, { theme = 'light', role = 'pharmacist', onRead, onWrite }) {
  const origin = new URL(baseURL).origin;
  const reads = [], writes = [], unhandledWrites = [], blocked = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return request.fallback();
    blocked.push(url.origin);
    return request.abort('blockedbyclient');
  });
  const user = roleUsers[role];
  await installApiFixture(page, user, (request, { path: endpoint, method, url }) => {
    if (endpoint === path && method === 'GET') {
      reads.push({ method, path: endpoint, query: Object.fromEntries(url.searchParams) });
      return onRead(request, reads.length);
    }
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(endpoint)) {
      if (onWrite && (endpoint === path || endpoint === changePath || endpoint.startsWith(path))) {
        const data = request.request().postDataJSON();
        writes.push({ method, endpoint, data });
        return onWrite(request, data, writes.length);
      }
      unhandledWrites.push({ method, endpoint });
      return json(request, { detail: 'Unexpected test write blocked' }, 405);
    }
    if (endpoint.endsWith('/personal-calendar/busy/')) return json(request, { account_id: user.id, busy: [] });
    if (endpoint.endsWith('/personal-calendar/work/')) return json(request, { account_id: user.id, work: [] });
  });
  // Register after installApiFixture: its broad API pattern also matches
  // Google's /maps/api/... scripts. This calendar coverage never calls Maps.
  await page.route(/^https:\/\/maps\.(?:googleapis\.com|gstatic\.com)\//, route => route.abort('blockedbyclient'));
  return { reads, writes, unhandledWrites, blocked, errors };
}

function assertSandbox(facts) {
  expect(facts.unhandledWrites).toEqual([]);
  expect(facts.errors).toEqual([]);
  expect([...new Set(facts.blocked)]).toEqual([]);
  expect(facts.reads.length).toBeGreaterThan(0);
  expect(facts.reads.every(request => JSON.stringify(request) === JSON.stringify(read))).toBe(true);
}

async function capture(page, testInfo, name, target, facts, scan = false) {
  if (process.env.CT_AVAILABILITY_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  if (target) {
    await target.evaluate(node => window.scrollTo(0, Math.max(node.getBoundingClientRect().top + scrollY - 160, 0)));
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  let axe;
  const axeFile = process.env.CT_AVAILABILITY_AXE_FILE;
  if (scan && axeFile) {
    await page.addScriptTag({ path: axeFile });
    axe = await page.evaluate(async () => {
      const scan = await globalThis.axe.run('section[aria-label="Saved availability"] [data-ct-state="error"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      });
      return scan.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
    });
    expect(axe).toEqual([]);
  }
  let focus;
  if (name === 'outage-keyboard') {
    focus = await refresh(page).evaluate(button => {
      const style = getComputedStyle(button);
      return { bounds: button.getBoundingClientRect().toJSON(), foreground: style.color,
        outlineColor: style.outlineColor, outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset };
    });
  }
  const foreground = await target?.evaluate(node => {
    const style = getComputedStyle(node);
    return { color: style.color, bounds: node.getBoundingClientRect().toJSON() };
  });
  await writeFile(testInfo.outputPath(name + '.json'), JSON.stringify({ ...facts, overflow, axe, focus, foreground }, null, 2));
  await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`availability outage and keyboard retry at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const initial = deferred(), recovered = deferred();
    const facts = await install(page, baseURL, { theme, onRead: async (request, n) => {
      if (n === 1) await initial.pending;
      if (n < 3) return outage(request);
      await recovered.pending;
      return rows(request, [regular, dateOff]);
    } });
    await page.goto(route('pharmacist'));
    await expect(status(page)).toBeVisible();
    await expect(addSlot(page)).toBeDisabled();
    await expect(slotsEmpty(page)).toHaveCount(0);
    await expect(datesEmpty(page)).toHaveCount(0);
    initial.release();
    await expect(storedError(page)).toBeVisible();
    await expect(notify(page)).toHaveCount(0);
    await expect(addOff(page)).toBeDisabled();
    await expect(addSlot(page)).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Refresh saved availability' })).toHaveCount(1);
    await expect(page.getByText('Saved time slots could not be confirmed.')).toBeVisible();
    expect(facts.reads).toEqual([read]);
    await capture(page, testInfo, 'outage', storedError(page), facts, true);
    await refresh(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(refresh(page)).toBeFocused();
    await expect(refresh(page)).toHaveCSS('outline-width', '2px');
    await expect(refresh(page).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
    await capture(page, testInfo, 'outage-keyboard', null, facts, true);
    await page.keyboard.press('Enter');
    await expect(storedError(page)).toBeVisible();
    expect(facts.reads).toEqual([read, read]);
    await refresh(page).focus();
    await page.keyboard.press('Enter');
    await expect(status(page)).toBeVisible();
    await expect(area(page)).toBeFocused();
    await expect(addSlot(page)).toBeDisabled();
    await expect(slotsEmpty(page)).toHaveCount(0);
    recovered.release();
    await expect(offDate(page)).toBeVisible();
    await expect(slot(page)).toBeVisible();
    await expect(page.getByText('Fri, 18 Dec 2026 · 9:00 AM – 3:00 PM', { exact: true })).toBeVisible();
    await expect(notify(page)).toBeChecked();
    await expect(addSlot(page)).toBeEnabled();
    await expect(area(page)).toBeFocused();
    expect(facts.reads).toEqual([read, read, read]);
    expect(facts.writes).toEqual([]);
    assertSandbox(facts);
    await capture(page, testInfo, 'recovered', refresh(page), facts);
  });
  for (const loaded of [false, true]) test(`availability ${loaded ? 'populated' : 'verified empty'} at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const facts = await install(page, baseURL, { theme, onRead: request => rows(request, loaded ? [regular, dateOff] : []) });
    await page.goto(route('pharmacist'));
    if (loaded) {
      await expect(offDate(page)).toBeVisible();
      await expect(slot(page)).toBeVisible();
      await expect(notify(page)).toBeChecked();
    } else {
      await expect(datesEmpty(page)).toBeVisible();
      await expect(slotsEmpty(page)).toBeVisible();
      await expect(notify(page)).not.toBeChecked();
    }
    const slotsTitle = page.getByRole('heading', { name: 'Your Time Slots' });
    const headingColor = theme === 'dark' ? 'rgb(234, 241, 255)' : 'rgb(6, 18, 58)';
    await expect(page.getByRole('heading', { name: 'Set Your Availability' })).toHaveCSS('color', headingColor);
    await expect(slotsTitle).toHaveCSS('color', headingColor);
    if (!loaded) await expect(slotsEmpty(page)).toHaveCSS('color', theme === 'dark' ? 'rgb(169, 184, 211)' : 'rgb(94, 107, 141)');
    await expect(addSlot(page)).toBeEnabled();
    await expect(storedError(page)).toHaveCount(0);
    expect(facts.reads).toEqual([read]);
    expect(facts.writes).toEqual([]);
    assertSandbox(facts);
    await capture(page, testInfo, 'end-dates-off', refresh(page), facts);
    await capture(page, testInfo, 'end-notify', notify(page), facts);
    await capture(page, testInfo, 'end-time-slots', page.getByRole('heading', { name: 'Your Time Slots' }), facts);
  });
}

test('failed reread preserves saved rows and explicit drafts, while a later denied reread clears them', async ({ page, baseURL }) => {
  const facts = await install(page, baseURL, { onRead: (request, n) =>
    n === 2 ? outage(request) : n === 4 ? json(request, { detail: 'Access denied' }, 403) : rows(request, [regular, dateOff]) });
  await page.goto(route('pharmacist'));
  await expect(slot(page)).toBeVisible();
  await notify(page).uncheck();
  await notes(page).fill('Draft note, not sent');
  await offInput(page).fill('2026-12-23');
  await refresh(page).click();
  await expect(storedError(page)).toBeVisible();
  await expect(offDate(page)).toBeVisible();
  await expect(slot(page)).toBeVisible();
  await expect(area(page).getByRole('button', { name: 'Remove date off ' + offLabel })).toBeDisabled();
  await expect(addSlot(page)).toBeDisabled();
  await expect(notify(page)).not.toBeChecked();
  await refresh(page).click();
  await expect(addSlot(page)).toBeEnabled();
  await expect(notify(page)).not.toBeChecked();
  await expect(notes(page)).toHaveValue('Draft note, not sent');
  await expect(offInput(page)).toHaveValue('2026-12-23');
  await refresh(page).click();
  await expect(area(page).getByText('Saved availability isn’t accessible for this sign-in.')).toBeVisible();
  await expect(notify(page)).toHaveCount(0);
  await expect(slot(page)).toHaveCount(0);
  await expect(offDate(page)).toHaveCount(0);
  await expect(offInput(page)).toHaveValue('');
  await expect(notes(page)).toHaveValue('');
  await expect(addSlot(page)).toBeDisabled();
  await expect(refresh(page)).toHaveCount(0);
  expect(facts.reads).toEqual([read, read, read, read]);
  expect(facts.writes).toEqual([]);
  assertSandbox(facts);
});

test('Dates off explicit retry keeps the request ID and refreshes both lists after confirmation', async ({ page, baseURL }) => {
  const newDate = '2026-12-23';
  const delayedWrite = deferred();
  const facts = await install(page, baseURL, {
    onRead: (request, n) => rows(request, n < 3 ? [regular] : [regular, { ...dateOff, date: newDate }]),
    onWrite: async (request, data, n) => {
      if (n === 1) { await delayedWrite.pending; return outage(request); }
      return json(request, { id: dateOff.id, request_id: data.request_id, operation: data.operation });
    },
  });
  await page.goto(route('pharmacist'));
  await expect(slot(page)).toBeVisible();
  await notify(page).uncheck();
  await offInput(page).fill(newDate);
  await addOff(page).click();
  await expect.poll(() => facts.writes.length).toBe(1);
  await expect(refresh(page)).toBeDisabled();
  await expect(addSlot(page)).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(facts.reads).toEqual([read]);
  delayedWrite.release();
  const retryWrite = area(page).getByRole('button', { name: 'Retry saved change' });
  await expect(retryWrite).toBeEnabled();
  await refresh(page).click();
  await expect(retryWrite).toBeEnabled();
  expect(facts.writes).toHaveLength(1);
  await retryWrite.click();
  await expect(area(page).getByText('Wed, 23 Dec 2026', { exact: true })).toBeVisible();
  await expect(notify(page)).not.toBeChecked();
  expect(facts.writes).toHaveLength(2);
  expect(facts.writes[0]).toEqual(facts.writes[1]);
  expect(facts.writes[1]).toMatchObject({ method: 'POST', endpoint: changePath,
    data: { operation: 'create', values: { date: newDate, is_unavailable: true, is_all_day: true } } });
  expect(facts.reads).toEqual([read, read, read]);
  assertSandbox(facts);
});

for (const role of ['otherstaff', 'explorer']) test(`${role} availability alias loads once and recognizes genuine empty`, async ({ page, baseURL }) => {
  const facts = await install(page, baseURL, { role, onRead: request => rows(request, []) });
  await page.goto(route(role));
  await expect(page).toHaveURL(route(role));
  await expect(addSlot(page)).toBeEnabled();
  await expect(slotsEmpty(page)).toBeVisible();
  await expect(datesEmpty(page)).toBeVisible();
  expect(facts.reads).toEqual([read]);
  expect(facts.writes).toEqual([]);
  assertSandbox(facts);
});

test('Explorer cold availability entry keeps recovery in the Explorer workspace', async ({ page, baseURL }, testInfo) => {
  if (new URL(baseURL).hostname !== '127.0.0.1') throw new Error('Explorer availability fixtures require loopback.');
  await page.setViewportSize({ width: 320, height: 900 });
  const response = deferred();
  const facts = await install(page, baseURL, { role: 'explorer', onRead: async (request, n) => {
    if (n === 1) return outage(request);
    if (n === 2) {
      await response.pending;
      return rows(request, [regular, dateOff]);
    }
    return json(request, { detail: 'Access denied' }, 403);
  } });
  const explorerPath = route('explorer');
  await page.goto(explorerPath);
  await expect(page).toHaveURL(url => url.pathname === explorerPath);
  await expect(storedError(page)).toBeVisible();
  await expect(slotsEmpty(page)).toHaveCount(0);
  await expect(datesEmpty(page)).toHaveCount(0);
  await expect(addSlot(page)).toBeDisabled();
  const retry = refresh(page);
  const retryBounds = await retry.boundingBox();
  expect(retryBounds).not.toBeNull();
  expect(retryBounds.x).toBeGreaterThanOrEqual(0);
  expect(retryBounds.x + retryBounds.width).toBeLessThanOrEqual(320);
  expect(retryBounds.height).toBeGreaterThanOrEqual(44);
  await capture(page, testInfo, 'explorer-outage', storedError(page), facts, true);
  await retry.focus();
  await expect(refresh(page)).toBeFocused();
  await page.keyboard.press('Enter');
  try {
    await expect(status(page)).toBeVisible();
    await expect(area(page)).toBeFocused();
    await expect(addSlot(page)).toBeDisabled();
    await expect(slotsEmpty(page)).toHaveCount(0);
    await expect(datesEmpty(page)).toHaveCount(0);
    expect(facts.reads).toEqual([read, read]);
  } finally {
    response.release();
  }
  await expect(slot(page)).toBeVisible();
  await expect(offDate(page)).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === explorerPath);
  await capture(page, testInfo, 'explorer-recovered', area(page), facts);
  await refresh(page).click();
  await expect(area(page).getByText('Saved availability isn’t accessible for this sign-in.')).toBeVisible();
  await expect(slot(page)).toHaveCount(0);
  await expect(offDate(page)).toHaveCount(0);
  await expect(addSlot(page)).toBeDisabled();
  await expect(refresh(page)).toHaveCount(0);
  const overview = area(page).getByRole('link', { name: 'Open overview', exact: true });
  await expect(overview).toHaveAttribute('href', '/dashboard/explorer/overview');
  await overview.focus();
  await expect(overview).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/explorer/overview');
  expect(facts.reads).toEqual([read, read, read]);
  expect(facts.writes).toEqual([]);
  assertSandbox(facts);
});

test('signed-out Explorer availability asks for sign-in before any private reads', async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Explorer availability fixtures require loopback.');
  const privateReads = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => new URL(request.request().url()).origin === origin
    ? request.fallback() : request.abort('blockedbyclient'));
  await page.route('**/api/**', request => {
    const { pathname } = new URL(request.request().url());
    if (!/\/users\/(?:me|csrf|token\/refresh)\/$/.test(pathname)) privateReads.push(pathname);
    return json(request, {}, 401);
  });
  const explorerPath = route('explorer');
  await page.goto(explorerPath);
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === explorerPath);
  await expect(area(page)).toHaveCount(0);
  expect(privateReads).toEqual([]);
});

test('partly confirmed regular save never resubmits already-confirmed dates after reread', async ({ page, baseURL }) => {
  const successDate = '2026-12-20', missedDate = '2026-12-21', confirmed = [];
  const lastResult = deferred();
  const facts = await install(page, baseURL, {
    onRead: request => rows(request, [regular, ...confirmed]),
    onWrite: async (request, data, n) => {
      if (data.date === missedDate && n <= 2) { await lastResult.pending; return outage(request); }
      const row = { ...regular, ...data, id: 300 + n, notes: data.notes };
      confirmed.push(row);
      return json(request, row, 201);
    },
  });
  await page.goto(route('pharmacist'));
  await expect(slot(page)).toBeVisible();
  await notify(page).uncheck();
  await notes(page).fill('New draft hours');
  await page.getByRole('button', { name: 'Sunday, 20 December 2026', exact: true }).click();
  await page.getByRole('button', { name: 'Monday, 21 December 2026', exact: true }).click();
  await addSlot(page).click();
  await expect.poll(() => facts.writes.length).toBe(2);
  await expect(page.getByRole('button', { name: 'Adding...', exact: true })).toBeDisabled();
  await expect(refresh(page)).toBeDisabled();
  await notes(page).fill('Retained edit while saving');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(facts.reads).toEqual([read]);
  lastResult.release();
  await expect(area(page).getByRole('heading', { name: 'Your change wasn’t fully confirmed' })).toBeVisible();
  await expect(addSlot(page)).toBeDisabled();
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('');
  await expect(notify(page)).not.toBeChecked();
  await expect(notes(page)).toHaveValue('Retained edit while saving');
  await refresh(page).click();
  await expect(addSlot(page)).toBeEnabled();
  await expect(page.getByText('New draft hours', { exact: true })).toBeVisible();
  await addSlot(page).click();
  await expect(page.getByText('Please select a date', { exact: true })).toBeVisible();
  expect(facts.writes).toHaveLength(2);
  await page.getByLabel('Date', { exact: true }).fill(missedDate);
  await addSlot(page).click();
  await expect(page.getByText('Time slot added', { exact: true })).toBeVisible();
  expect(facts.writes.map(row => row.data.date)).toEqual([successDate, missedDate, missedDate]);
  expect(facts.writes[2].data).toMatchObject({ date: missedDate, notes: 'Retained edit while saving', notify_new_shifts: false });
  expect(facts.reads).toEqual([read, read]);
  assertSandbox(facts);
});

test('uncertain recurrence disarms its original nonoccurrence end bound', async ({ page, baseURL }) => {
  const facts = await install(page, baseURL, { onRead: request => rows(request, [regular]),
    onWrite: async request => outage(request) });
  await page.goto(route('pharmacist'));
  await expect(slot(page)).toBeVisible();
  await page.getByRole('button', { name: 'Recurring availability' }).click();
  await page.getByLabel('Start date', { exact: true }).fill('2026-12-20');
  await page.getByLabel('End date', { exact: true }).fill('2026-12-24');
  await page.getByRole('button', { name: 'Mon', exact: true }).click();
  await notes(page).fill('Recurring hours draft');
  await addSlot(page).click();
  await expect(area(page).getByRole('heading', { name: 'Your change wasn’t fully confirmed' })).toBeVisible();
  expect(facts.writes[0].data).toMatchObject({ date: '2026-12-20', recurring_end_date: '2026-12-24', recurring_days: [1] });
  await expect(page.getByLabel('Start date', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('End date', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Mon', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(notes(page)).toHaveValue('Recurring hours draft');
  await refresh(page).click();
  await expect(addSlot(page)).toBeEnabled();
  expect(facts.reads).toEqual([read, read]);
  expect(facts.writes).toHaveLength(1);
  assertSandbox(facts);
});
