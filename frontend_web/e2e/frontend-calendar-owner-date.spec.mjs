import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers, emptyCalendarDay } from './support/apiFixture.mjs';

const date = '2027-01-13';
const today = '2026-12-04';
const ownerPath = '/dashboard/owner/calendar';
const site = (id, name) => ({
  id, pharmacy_id: id, name, timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null,
});
const alpha = site(101, 'Synthetic Alpha Pharmacy');
const beta = site(102, 'Synthetic Beta Pharmacy');
const activeSites = [alpha, beta];
const qs = (id, civilDate = date) => '?workspace=internal&pharmacy_id=' + id + '&date=' + civilDate;
const marker = id => 'Synthetic ' + (id === 101 ? 'Alpha' : 'Beta') + ' calendar item';
const title = page => page.getByRole('heading', { name: 'Pharmacy Calendar' });
const picker = page => page.getByRole('combobox', { name: 'Pharmacy', exact: true });
const text = (page, id) => page.getByText(marker(id), { exact: true }).first();
const overview = (page, civilDate = date) => page.getByRole('heading', { name: 'Daily overview · ' + civilDate, exact: true });
const isCalendarRead = path => ['/calendar-feed/', '/calendar-daily/', '/memberships/'].some(endpoint => path.endsWith(endpoint));
const monthRange = civilDate => {
  const range = {
    '2026-12': ['2026-12-01', '2026-12-31'],
    '2027-01': ['2027-01-01', '2027-01-31'],
    '2027-02': ['2027-02-01', '2027-02-28'],
  }[civilDate.slice(0, 7)];
  if (!range) throw new Error('Fixture month not supported: ' + civilDate);
  return range;
};

async function mount(page, baseURL, theme, { width = 390, route = ownerPath + qs(101), renderDate = date, noteDate } = {}) {
  const actor = { ...roleUsers.owner, pharmacies: activeSites, memberships: activeSites.map(p => ({
    id: p.id + 500, pharmacy_id: p.id, pharmacy_name: p.name, role: 'OWNER', status: 'ACCEPTED', is_active: true,
  })) };
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], external: [], errors: [] };
  page.on('pageerror', error => facts.errors.push(error.message));
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date(today + "T02:00:00Z"));
  await page.addInitScript(({ mode, alphaMarker, betaMarker }) => {
    localStorage.setItem('ct-theme-mode', mode);
    const log = [];
    const path = () => location.pathname + location.search;
    let stage = 'initial';
    Object.defineProperty(window, '__ctCalendarScope', { value: { log, stage: name => { stage = name; } } });
    const record = (kind, data) => {
      if (log.length < 200) log.push({ stage, kind, route: path(), ...data });
    };
    const fetch = window.fetch.bind(window);
    window.fetch = (resource, init) => {
      const address = new URL(resource instanceof Request ? resource.url : resource, location.origin);
      if (/\/(calendar-feed|calendar-daily|calendar-scope|memberships)\/$/.test(address.pathname)) {
        record('read', { resource: address.pathname, query: Object.fromEntries(address.searchParams) });
      }
      return fetch(resource, init);
    };
    let lastFrame = '';
    const inspect = () => {
      if (!document.body) return;
      const seen = document.body.innerText;
      const brandedPicker = [...document.querySelectorAll('[role=combobox]')]
        .find(el => el.getAttribute('aria-labelledby')?.includes('pharmacy-select-label'));
      const view = { picker: brandedPicker?.innerText ?? null, alpha: seen.includes(alphaMarker), beta: seen.includes(betaMarker),
        shownDay: /Daily overview\s*·\s*(\d{4}-\d{2}-\d{2})/.exec(seen)?.[1] ?? null };
      const key = JSON.stringify([path(), view]);
      if (key !== lastFrame) { lastFrame = key; record('frame', view); }
    };
    let scheduled = false;
    const nextFrame = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => { scheduled = false; inspect(); });
    };
    for (const action of ['replaceState', 'pushState']) {
      const original = history[action].bind(history);
      history[action] = (...args) => {
        const before = path();
        const result = original(...args);
        if (path() !== before) { record(action, { before }); nextFrame(); }
        return result;
      };
    }
    window.addEventListener('popstate', () => { record('popstate', {}); nextFrame(); });
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver(nextFrame).observe(document.body, { subtree: true, childList: true, characterData: true });
      nextFrame();
    }, { once: true });
  }, { mode: theme, alphaMarker: marker(101), betaMarker: marker(102) });
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => {
    const u = new URL(request.request().url());
    if (u.origin === origin || (u.origin === 'http://127.0.0.1:8000' && u.pathname.startsWith('/api/'))) return request.fallback();
    facts.external.push(u.origin);
    return request.abort('blockedbyclient');
  });
  await installApiFixture(page, actor, async (request, { path, method, url }) => {
    const query = Object.fromEntries(url.searchParams);
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      facts.writes.push({ method, path });
      return json(request, { detail: 'Synthetic fixture only; writes disabled.' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(request, activeSites);
    if (path.endsWith('/calendar-scope/')) return json(request, activeSites);
    if (!isCalendarRead(path)) return;
    facts.reads.push({ path, method, query });
    const id = Number(query.pharmacy_id);
    if (path.endsWith('/calendar-daily/')) return json(request, emptyCalendarDay(id, query.date));
    if (path.endsWith('/memberships/')) return json(request, []);
    return json(request, {
      events: renderDate >= query.date_from && renderDate <= query.date_to
        ? [{ id: id + 500, title: marker(id), date: renderDate, all_day: true, source: 'manual', description: 'Synthetic fixture only.' }]
        : [],
      work_notes: noteDate && id === 101 && noteDate >= query.date_from && noteDate <= query.date_to
        ? [{ id: 601, title: 'Synthetic Alpha work note', date: noteDate, all_day: true,
          body: 'Alpha note instructions', status: 'OPEN', assignees: [] }]
        : [],
    });
  });
  await page.goto(route);
  return facts;
}
async function record(page) { return page.evaluate(() => window.__ctCalendarScope.log); }
async function phase(page, name) { return page.evaluate(stage => window.__ctCalendarScope.stage(stage), name); }
function assertLocal(facts) {
  expect(facts.writes).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
}
function assertDateReads(records, stage, id, civilDate, { feedExpected = true, assigneesExpected = true } = {}) {
  const expected = [ ...(feedExpected ? ['/api/v1/calendar-feed/'] : []), '/api/v1/calendar-daily/',
    ...(assigneesExpected ? ['/api/v1/memberships/'] : []) ].sort();
  const reads = records.filter(rec => rec.stage === stage && rec.kind === 'read' && isCalendarRead(rec.resource));
  expect(reads.map(row => row.resource).sort(), JSON.stringify(reads)).toEqual(expected);
  expect(reads.every(row => row.query.pharmacy_id === String(id)), JSON.stringify(reads)).toBe(true);
  for (const read of reads) {
    if (read.resource.endsWith('/calendar-daily/')) expect(read.query.date).toBe(civilDate);
    if (read.resource.endsWith('/calendar-feed/')) {
      expect([read.query.date_from, read.query.date_to]).toEqual(monthRange(civilDate));
    }
  }
}
function historyEntries(records, stage) {
  return records.filter(rec => rec.stage === stage && /^(push|replace)State$/.test(rec.kind)).map(rec => rec.route);
}
async function openBeta(page) {
  await picker(page).press('Enter');
  await expect(page.getByRole('option', { name: beta.name, exact: true })).toBeVisible();
  await page.getByRole('option', { name: beta.name, exact: true }).click();
}
async function shot(page, info, key) {
  if (process.env.CT_OWNER_CALENDAR_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(key + '.png'), animations: 'disabled' });
}
async function evidence(info, key, records, facts) {
  if (process.env.CT_OWNER_CALENDAR_SCREENSHOTS !== '1') return;
  await writeFile(info.outputPath(key + '.json'), JSON.stringify({
    source: process.env.CT_OWNER_CALENDAR_SOURCE, records, ...facts,
  }, null, 2));
}
for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`owner direct deep link uses the requested month at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const route = ownerPath + qs(102) + '&ref=fixture';
    const facts = await mount(page, baseURL, theme, { width, route });
    await expect(title(page)).toBeVisible();
    await expect(text(page, 102)).toBeVisible();
    await expect(picker(page)).toHaveText(beta.name);
    await expect(overview(page)).toBeVisible();
    await expect(page.getByText('January 2027', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(route);
    await shot(page, info, `${theme}-${width}-owner-direct-after`);
    const records = await record(page);
    expect(historyEntries(records, 'initial')).toEqual([]);
    assertDateReads(records, 'initial', 102, date);
    const paintedDates = records.filter(rec => rec.kind === 'frame' && rec.shownDay).map(rec => rec.shownDay);
    expect(paintedDates.length).toBeGreaterThan(0);
    expect(new Set(paintedDates)).toEqual(new Set([date]));
    await evidence(info, `${theme}-${width}-owner-direct`, records, facts);
    assertLocal(facts);
  });

  test(`owner pharmacy switch retains the selected non-today date at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, theme, { width, route: ownerPath + qs(101) + '&ref=fixture' });
    await expect(text(page, 101)).toBeVisible();
    await expect(overview(page)).toBeVisible();
    await shot(page, info, `${theme}-${width}-owner-switch-before`);
    await phase(page, 'switch');
    await openBeta(page);
    await expect(picker(page)).toHaveText(beta.name);
    await expect(text(page, 102)).toBeVisible();
    await expect(overview(page)).toBeVisible();
    await expect(page).toHaveURL(ownerPath + qs(102) + '&ref=fixture');
    await shot(page, info, `${theme}-${width}-owner-switch-after`);
    const records = await record(page);
    expect(historyEntries(records, 'initial')).toEqual([]);
    expect(historyEntries(records, 'switch')).toEqual([ownerPath + qs(102) + '&ref=fixture']);
    assertDateReads(records, 'initial', 101, date);
    assertDateReads(records, 'switch', 102, date);
    expect(records.filter(rec => rec.kind === 'frame' && rec.shownDay).every(rec => rec.shownDay === date)).toBe(true);
    await evidence(info, `${theme}-${width}-owner-switch`, records, facts);
    assertLocal(facts);
  });

  test(`owner today switch matches established controls at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, theme, { width, route: ownerPath + qs(101, today), renderDate: today });
    await expect(text(page, 101)).toBeVisible();
    await shot(page, info, `${theme}-${width}-today-switch-before`);
    await phase(page, 'switch');
    await openBeta(page);
    await expect(text(page, 102)).toBeVisible();
    await expect(overview(page, today)).toBeVisible();
    await expect(page).toHaveURL(ownerPath + qs(102, today));
    await shot(page, info, `${theme}-${width}-today-switch-after`);
    const records = await record(page);
    assertDateReads(records, 'initial', 101, today);
    assertDateReads(records, 'switch', 102, today);
    expect(historyEntries(records, 'switch')).toEqual([ownerPath + qs(102, today)]);
    await evidence(info, `${theme}-${width}-today-switch`, records, facts);
    assertLocal(facts);
  });
}

test('owner can select a new month and day and return to Today without duplicate or wrong-month reads', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'light', { route: ownerPath + qs(101, today) + '&ref=fixture' });
  await expect(overview(page, today)).toBeVisible();
  const months = page.getByText('December 2026', { exact: true }).locator('xpath=..').getByRole('button');
  await phase(page, 'next-month');
  await months.nth(1).click();
  await expect(overview(page, '2027-01-04')).toBeVisible();
  await phase(page, 'selected-day');
  await page.getByText('13', { exact: true }).click();
  await expect(text(page, 101)).toBeVisible();
  await expect(overview(page)).toBeVisible();
  await expect(page).toHaveURL(ownerPath + qs(101) + '&ref=fixture');
  await phase(page, 'today');
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(overview(page, today)).toBeVisible();
  await expect(page).toHaveURL(ownerPath + qs(101, today) + '&ref=fixture');
  const records = await record(page);
  assertDateReads(records, 'next-month', 101, '2027-01-04', { assigneesExpected: false });
  assertDateReads(records, 'selected-day', 101, date, { feedExpected: false, assigneesExpected: false });
  assertDateReads(records, 'today', 101, today, { assigneesExpected: false });
  await evidence(info, 'month-day-today', records, facts);
  assertLocal(facts);
});

test('owner invalid civil date settles once without dropping unrelated params or accepting a wrong scope', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'dark', { route: ownerPath + qs(999, '2027-02-31') + '&ref=fixture', renderDate: today });
  await expect(text(page, 101)).toBeVisible();
  await expect(overview(page, today)).toBeVisible();
  await expect(page).toHaveURL(ownerPath + qs(101, today) + '&ref=fixture');
  const records = await record(page);
  assertDateReads(records, 'initial', 101, today);
  expect(historyEntries(records, 'initial')).toEqual([ownerPath + qs(101, today) + '&ref=fixture']);
  await evidence(info, 'invalid-date-and-scope', records, facts);
  assertLocal(facts);
});

test('owner valid note deep link keeps its intended day until a deliberate date choice', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'dark', { route: ownerPath + qs(101) + '&note_id=601&ref=fixture', noteDate: date });
  await expect(page.getByText('Alpha note instructions', { exact: true })).toBeVisible();
  await expect(overview(page)).toBeVisible();
  await phase(page, 'new-day');
  await page.getByText('14', { exact: true }).click();
  await expect(overview(page, '2027-01-14')).toBeVisible();
  await expect(page).toHaveURL(ownerPath + qs(101, '2027-01-14') + '&ref=fixture');
  const records = await record(page);
  assertDateReads(records, 'initial', 101, date);
  assertDateReads(records, 'new-day', 101, '2027-01-14', { feedExpected: false, assigneesExpected: false });
  await evidence(info, 'private-note-link', records, facts);
  assertLocal(facts);
});

test('browser Back restores the prior owner pharmacy and civil day from its saved link', async ({ page, baseURL }, info) => {
  const initial = ownerPath + qs(101) + '&ref=fixture';
  const facts = await mount(page, baseURL, 'light', { route: initial });
  await expect(text(page, 101)).toBeVisible();
  await expect(overview(page)).toBeVisible();
  await page.goto(ownerPath + qs(102, today) + '&ref=fixture');
  await expect(picker(page)).toHaveText(beta.name);
  await expect(overview(page, today)).toBeVisible();
  const beforeBack = facts.reads.length;
  await page.goBack();
  await expect(page).toHaveURL(initial);
  await expect(picker(page)).toHaveText(alpha.name);
  await expect(overview(page)).toBeVisible();
  await expect(text(page, 101)).toBeVisible();
  // The browser might restore a cached document. Either a fresh read or no read is valid,
  // but any new one must be scoped exclusively to the restored link.
  const reads = facts.reads.slice(beforeBack);
  expect(reads.every(row => row.query.pharmacy_id === '101')).toBe(true);
  expect(reads.filter(row => row.path.endsWith('/calendar-daily/')).every(row => row.query.date === date)).toBe(true);
  expect(reads.filter(row => row.path.endsWith('/calendar-feed/')).every(row =>
    [row.query.date_from, row.query.date_to].join(',') === monthRange(date).join(','))).toBe(true);
  const records = await record(page);
  expect(historyEntries(records, 'initial')).toEqual([]);
  await evidence(info, 'owner-browser-back', records, facts);
  assertLocal(facts);
});
