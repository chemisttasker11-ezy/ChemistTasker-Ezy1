import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers, emptyCalendarDay } from './support/apiFixture.mjs';

const date = '2026-12-13';
const site = (id, name) => ({
  id, pharmacy_id: id, name, timezone: 'Australia/Brisbane', can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null,
});
const alpha = site(101, 'Synthetic Alpha Pharmacy');
const beta = site(102, 'Synthetic Beta Pharmacy');
const calendarOnly = site(103, 'Synthetic Calendar-only Pharmacy');
const ownerOnly = site(104, 'Synthetic Owner-only Pharmacy');
const inactive = site(105, 'Synthetic Inactive Pharmacy');
const noCalendar = site(106, 'Synthetic No Calendar Pharmacy');
const activeSites = [alpha, beta];
const scopedPath = id => '/dashboard/admin/' + id + '/calendar';
const qs = (id, civilDate = date) => '?workspace=internal&pharmacy_id=' + id + '&date=' + civilDate;
const marker = id => 'Synthetic ' + (id === 101 ? 'Alpha' : 'Beta') + ' calendar item';
const title = page => page.getByRole('heading', { name: 'Pharmacy Calendar' });
const picker = page => page.getByRole('combobox', { name: 'Pharmacy', exact: true });
const text = (page, id) => page.getByText(marker(id), { exact: true }).first();
const overview = (page, civilDate = date) => page.getByRole('heading', { name: 'Daily overview · ' + civilDate, exact: true });
const isCalendarRead = path => ['/calendar-feed/', '/calendar-daily/', '/memberships/'].some(endpoint => path.endsWith(endpoint));
const hold = () => { let release; const until = new Promise(resolve => { release = resolve; }); return { release, until }; };

async function mount(page, baseURL, theme, {
  width = 390, role = 'admin', route = scopedPath(101) + qs(101), renderDate = date, delayRead,
  includeNonDelegated = false, visibility = () => true, populateDirectory = false, today = "2026-12-04",
} = {}) {
  const assigned = ({ id, name }, admin_level = 'ROSTER_MANAGER', is_active = true) => ({
    id: id + 400, pharmacy_id: id, pharmacy_name: name, admin_level, is_active, capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'],
  });
  const attachments = activeSites.map(p => assigned(p));
  if (includeNonDelegated) attachments.push(assigned(ownerOnly, 'OWNER'), assigned(inactive, 'ROSTER_MANAGER', false), assigned(noCalendar));
  const actor = role === 'owner'
    ? { ...roleUsers.owner, pharmacies: activeSites, memberships: activeSites.map(p => ({
      id: p.id + 500, pharmacy_id: p.id, pharmacy_name: p.name, role: 'OWNER', status: 'ACCEPTED', is_active: true,
    })) }
    : { ...roleUsers.admin, memberships: [], admin_assignments: attachments };
  const allCalendarScopes = includeNonDelegated ? [...activeSites, calendarOnly, ownerOnly, inactive] : activeSites;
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
      const view = { picker: brandedPicker?.innerText ?? null, alpha: seen.includes(alphaMarker), beta: seen.includes(betaMarker) };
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
    if (path.endsWith('/pharmacies/')) return json(request, [...allCalendarScopes, noCalendar]);
    if (path.endsWith('/calendar-scope/')) return json(request, allCalendarScopes.filter(p => visibility(p.id)));
    if (!isCalendarRead(path)) return;
    facts.reads.push({ path, method, query });
    const id = Number(query.pharmacy_id);
    await delayRead?.(path, id);
    if (path.endsWith('/calendar-daily/')) return json(request, emptyCalendarDay(id, query.date));
    if (path.endsWith('/memberships/')) return json(request, populateDirectory ? [{
      id: id + 900, pharmacy_id: id, is_active: true, status: 'ACCEPTED', role: 'PHARMACIST',
      user_details: { first_name: id === 101 ? 'Alpha' : 'Beta', last_name: 'Staff' },
    }] : []);
    return json(request, {
      events: [{ id: id + 500, title: marker(id), date: renderDate, all_day: true, source: 'manual', description: 'Synthetic fixture only.' }],
      work_notes: id === 101 ? [{ id: 601, title: 'Synthetic Alpha only work note', date: renderDate,
        all_day: true, body: 'Alpha-only local note', status: 'OPEN', assignees: [] }] : [],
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
function assertDelegatedReadsAndFrames(records) {
  for (const rec of records) {
    const pathname = rec.route.split('?')[0];
    if (rec.kind === 'read' && isCalendarRead(rec.resource)) {
      expect(pathname, JSON.stringify(rec)).toBe(scopedPath(rec.query.pharmacy_id));
    }
    if (rec.kind === 'frame') {
      if (rec.alpha || rec.picker === alpha.name) expect(pathname, JSON.stringify(rec)).toBe(scopedPath(101));
      if (rec.beta || rec.picker === beta.name) expect(pathname, JSON.stringify(rec)).toBe(scopedPath(102));
    }
  }
}
async function openBeta(page) {
  await picker(page).press('Enter');
  await expect(page.getByRole('option', { name: beta.name, exact: true })).toBeVisible();
  await page.getByRole('option', { name: beta.name, exact: true }).click();
}
async function shot(page, info, key) {
  if (process.env.CT_CALENDAR_SWITCH_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(key + '.png'), animations: 'disabled' });
}
async function evidence(info, key, records, facts) {
  if (process.env.CT_CALENDAR_SWITCH_SCREENSHOTS !== '1') return;
  await writeFile(info.outputPath(key + '.json'), JSON.stringify({
    source: process.env.CT_CALENDAR_SWITCH_SOURCE, records, ...facts,
  }, null, 2));
}
for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`delegated site switch at ${width}px ${theme} preserves selected civil date and coherent scope`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, theme, { width, route: scopedPath(101) + qs(101) + '&note_id=601' });
    await expect(title(page)).toBeVisible();
    await expect(text(page, 101)).toBeVisible();
    await expect(overview(page)).toBeVisible();
    await expect(picker(page)).toHaveText(alpha.name);
    await shot(page, info, `${theme}-${width}-admin-switch-before`);
    await phase(page, 'switch');
    await openBeta(page);
    await expect(page).toHaveURL(scopedPath(102) + qs(102));
    await expect(picker(page)).toHaveText(beta.name);
    await expect(overview(page)).toBeVisible();
    await expect(text(page, 102)).toBeVisible();
    await expect(text(page, 101)).toHaveCount(0);
    await expect(page.getByText('Synthetic Alpha only work note', { exact: true })).toHaveCount(0);
    await shot(page, info, `${theme}-${width}-admin-switch-after`);
    const records = await record(page);
    assertDelegatedReadsAndFrames(records);
    expect(records.filter(r => r.stage === 'switch' && /^(push|replace)State$/.test(r.kind))
      .map(r => r.route)).toEqual([scopedPath(102) + qs(102)]);
    const requests = records.filter(r => r.stage === 'switch' && r.kind === 'read' && isCalendarRead(r.resource));
    expect(requests.map(x => x.resource).sort()).toEqual(['/api/v1/calendar-daily/', '/api/v1/calendar-feed/', '/api/v1/memberships/']);
    expect(requests.every(row => row.query.pharmacy_id === '102')).toBe(true);
    expect(requests.find(row => row.resource.endsWith('/calendar-daily/')).query.date).toBe(date);
    await evidence(info, `${theme}-${width}-admin-switch`, records, facts);
    assertLocal(facts);
  });

  test(`owner picker remains on the owner path at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const ownerPath = '/dashboard/owner/calendar';
    const facts = await mount(page, baseURL, theme, { width, role: 'owner', today: date, route: ownerPath + qs(101) });
    await expect(text(page, 101)).toBeVisible();
    await shot(page, info, `${theme}-${width}-owner-switch-before`);
    await phase(page, 'switch');
    await openBeta(page);
    await expect(picker(page)).toHaveText(beta.name);
    await expect(overview(page)).toBeVisible();
    await expect(text(page, 102)).toBeVisible();
    await expect(page).toHaveURL(ownerPath + qs(102));
    const records = await record(page);
    expect(records.every(rec => rec.route.startsWith(ownerPath))).toBe(true);
    await shot(page, info, `${theme}-${width}-owner-switch-after`);
    await evidence(info, `${theme}-${width}-owner-switch`, records, facts);
    assertLocal(facts);
  });
}

test('mismatched delegated query and non-assignment directory rows never select another site', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'dark', {
    includeNonDelegated: true, route: scopedPath(101) + '?workspace=platform&pharmacy_id=103&date=' + date,
  });
  await expect(page).toHaveURL(scopedPath(101) + qs(101));
  await expect(text(page, 101)).toBeVisible();
  await picker(page).press('Enter');
  const allowed = page.getByRole('option');
  await expect(allowed).toHaveText([alpha.name, beta.name]);
  await page.keyboard.press('Escape');
  const records = await record(page);
  assertDelegatedReadsAndFrames(records);
  expect(facts.reads.every(r => r.query.pharmacy_id === '101')).toBe(true);
  await evidence(info, 'mismatched-query-and-filtered-picker', records, facts);
  assertLocal(facts);
});

test('independent direct Beta visit and browser Back retain exact delegated scope', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'light', { route: scopedPath(102) + qs(102) });
  await expect(text(page, 102)).toBeVisible();
  await expect(text(page, 101)).toHaveCount(0);
  const initial = await record(page);
  assertDelegatedReadsAndFrames(initial);
  await picker(page).press('Enter');
  await page.getByRole('option', { name: alpha.name }).click();
  await expect(text(page, 101)).toBeVisible();
  await page.goBack();
  await expect(text(page, 102)).toBeVisible();
  await expect(text(page, 101)).toHaveCount(0);
  await expect(page).toHaveURL(scopedPath(102) + qs(102));
  const records = await record(page);
  assertDelegatedReadsAndFrames(records);
  await evidence(info, 'direct-beta-browser-back', records, facts);
  assertLocal(facts);
});

test('late Alpha feed and staff directory cannot paint or populate Beta', async ({ page, baseURL }, info) => {
  const first = hold();
  const facts = await mount(page, baseURL, 'light', {
    delayRead: (_, id) => id === 101 ? first.until : undefined, populateDirectory: true,
  });
  await expect(picker(page)).toHaveText(alpha.name);
  await expect.poll(() => facts.reads.filter(row => row.query.pharmacy_id === '101').length).toBe(3);
  await openBeta(page);
  await expect(text(page, 102)).toBeVisible();
  const released = Promise.all(['/calendar-feed/', '/calendar-daily/', '/memberships/'].map(path => page.waitForResponse(response => {
    const u = new URL(response.url());
    return u.pathname.endsWith(path) && u.searchParams.get('pharmacy_id') === '101';
  })));
  first.release();
  await released;
  await page.getByRole('button', { name: 'Add Work Note', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Title', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByLabel('Date', { exact: true })).toHaveValue(date);
  await page.getByRole('dialog').getByRole('combobox', { name: 'Assign to' }).click();
  await expect(page.getByRole('option', { name: /Beta Staff/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Alpha Staff/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(text(page, 102)).toBeVisible();
  await expect(text(page, 101)).toHaveCount(0);
  const records = await record(page);
  assertDelegatedReadsAndFrames(records);
  await evidence(info, 'late-alpha-feed-and-staff', records, facts);
  assertLocal(facts);
});

test('a Calendar-only row cannot replace an unavailable routed assignment', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'dark', { includeNonDelegated: true, visibility: id => id !== 101 });
  await expect(page.getByText(/No pharmacy calendar is available/)).toBeVisible();
  await expect(picker(page)).toHaveCount(0);
  await expect(page).toHaveURL(scopedPath(101) + qs(101));
  expect(facts.reads).toEqual([]);
  await evidence(info, 'missing-scoped-calendar', await record(page), facts);
  assertLocal(facts);
});

test('invalid civil date is not propagated, and a new day can be selected on the routed site', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'light', { route: scopedPath(101) + qs(101, '2026-02-31'), renderDate: '2026-12-04' });
  await expect(text(page, 101)).toBeVisible();
  await expect(overview(page, '2026-12-04')).toBeVisible();
  await openBeta(page);
  await expect(page).toHaveURL(scopedPath(102) + qs(102, '2026-12-04'));
  await expect(text(page, 102)).toBeVisible();
  await page.getByText('13', { exact: true }).first().click();
  await expect(page).toHaveURL(scopedPath(102) + qs(102));
  await expect(overview(page)).toBeVisible();
  const records = await record(page);
  assertDelegatedReadsAndFrames(records);
  await evidence(info, 'invalid-civil-date-and-day-selection', records, facts);
  assertLocal(facts);
});
