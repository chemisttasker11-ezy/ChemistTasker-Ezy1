import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers, emptyCalendarDay } from './support/apiFixture.mjs';
const date = '2026-12-04';
const route = '/dashboard/admin/101/calendar?workspace=internal&pharmacy_id=101&date=' + date;
const memberPath = '/api/v1/memberships/';
const pharmacy = { id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane' };
const scope = ({ id, ...rest }) => ({ ...rest, id, pharmacy_id: id, can_manage: true, can_write_notes: true, can_daily_overview: true, working_dates: null });
const assignment = (id, site) => ({
  id, pharmacy_id: site.id, pharmacy_name: site.name, admin_level: 'ROSTER_MANAGER',
  capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'], is_active: true,
});
const primary = { id: 702, pharmacy_id: 101, role: 'PHARMACIST', employment_type: 'PART_TIME', is_active: true, status: 'ACCEPTED',
  user: 51, user_details: { id: 51, first_name: 'Jordan', last_name: 'Sample' } };
const successor = { ...primary, id: 703, user: 52, user_details: { id: 52, first_name: 'River', last_name: 'Sample' } };
const pending = { ...primary, id: 704, is_active: false, status: 'PENDING', user: null, invited_name: 'Pending invite' };
const delay = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return { release, promise }; };
const title = 'Synthetic cold-chain handover';
const details = 'Local draft only. Please review the temperature log.';
const dialog = page => page.getByRole('dialog', { name: 'Create Work Note' });
const retry = page => dialog(page).getByRole('button', { name: 'Retry staff directory' });
const assign = page => dialog(page).getByRole('combobox', { name: 'Assign to' });
const create = page => dialog(page).getByRole('button', { name: 'Create Work Note' });
const empty = page => dialog(page).getByText('No staff available to assign at this pharmacy.', { exact: true });
const directoryReads = facts => facts.reads.filter(read => read.path === memberPath);
const getDraft = page => dialog(page).getByRole('textbox', { name: 'Title', exact: true });
const getDetails = page => dialog(page).getByRole('textbox', { name: 'Details', exact: true });

async function mount(page, baseURL, theme, resolveDirectory, { recordWrite = false, feedNotes = [], openNew = true, verifyScope = () => true } = {}) {
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], external: [], errors: [] };
  const pharms = [pharmacy, { ...pharmacy, id: 102, name: "Riverside Pharmacy" }];
  const actor = { ...roleUsers.admin, memberships: [], admin_assignments: pharms.map((p, index) => assignment(201 + index, p)) };
  page.on('pageerror', error => facts.errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', request => {
    const url = new URL(request.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return request.fallback();
    facts.external.push(url.origin);
    return request.abort('blockedbyclient');
  });
  const directoryAttempts = new Map();
  await installApiFixture(page, actor, async (request, { path, method, url }) => {
    const query = Object.fromEntries(url.searchParams);
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      if (recordWrite && /^(POST|PATCH)$/.test(method) && /\/work-notes\/(?:\d+\/)?$/.test(path)) {
        const payload = request.request().postDataJSON();
        facts.writes.push({ path, method, payload });
        return json(request, { id: 601, ...payload }, 201);
      }
      facts.writes.push({ path, method });
      return json(request, { detail: 'Fixture blocks writes' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(request, pharms);
    if (path.endsWith('/calendar-scope/')) {
      facts.reads.push({ path, method, query });
      return json(request, pharms.map(site => ({ ...scope(site), can_write_notes: verifyScope() })));
    }
    if (path.endsWith('/calendar-feed/')) {
      facts.reads.push({ path, method, query });
      expect(pharms.map(p => String(p.id))).toContain(query.pharmacy_id);
      return json(request, { events: [{ id: 313, title: 'Synthetic counter handover', date, all_day: true, source: 'manual', description: 'Fixture only' }], work_notes: feedNotes });
    }
    if (path.endsWith('/calendar-daily/')) return json(request, emptyCalendarDay(Number(query.pharmacy_id), date));
    if (path === memberPath) {
      expect(query.page).toBe('1');
      expect(pharms.map(p => String(p.id))).toContain(query.pharmacy_id);
      const attempt = (directoryAttempts.get(query.pharmacy_id) ?? 0) + 1;
      directoryAttempts.set(query.pharmacy_id, attempt);
      const observation = { path, method, query, attempt };
      facts.reads.push(observation);
      const response = await resolveDirectory(Number(query.pharmacy_id), attempt);
      observation.status = Array.isArray(response) ? 200 : response;
      return Array.isArray(response)
        ? json(request, { count: response.length, next: null, previous: null, results: response })
        : json(request, { detail: 'Synthetic directory not available.' }, response);
    }
  });
  await page.goto(route);
  await page.getByText('Synthetic counter handover', { exact: true }).first().waitFor();
  if (openNew) {
    await page.getByRole('button', { name: 'Add Work Note', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
  }
  return facts;
}
async function fillDraft(page) {
  await getDraft(page).fill(title);
  await getDetails(page).fill(details);
}
async function focusEvidence(page, locator, testContrast = false) {
  const focus = await locator.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      foreground: css.color, outlineColor: css.outlineColor, outlineWidth: css.outlineWidth };
  });
  const axeFile = process.env.CT_CALENDAR_AXE_FILE;
  if (axeFile && !await page.evaluate(() => Boolean(window.axe))) {
    await page.addScriptTag({ path: axeFile });
  }
  const audit = axeFile ? await locator.evaluate(async (el, checkContrast) => {
    const conformance = await window.axe.run(el, { runOnly: { type: 'rule',
      values: checkContrast ? ['button-name', 'color-contrast'] : ['aria-valid-attr'] } });
    const details = ({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) });
    return { violations: conformance.violations.map(details), incomplete: conformance.incomplete.map(details) };
  }, testContrast) : undefined;
  if (audit) expect(audit.violations).toEqual([]);
  return { focus, axe: audit };
}
async function saveEvidence(page, testInfo, key, facts, extra = {}) {
  if (process.env.CT_CALENDAR_SCREENSHOTS !== '1') return;
  await dialog(page).screenshot({ path: testInfo.outputPath(key + '-dialog.png'), animations: 'disabled' });
  await page.screenshot({ path: testInfo.outputPath(key + '-viewport.png'), animations: 'disabled' });
  await writeFile(testInfo.outputPath(key + '.json'), JSON.stringify({
    key, route: new URL(page.url()).pathname + new URL(page.url()).search,
    source: process.env.CT_CALENDAR_SOURCE || 'unspecified', ...facts, ...extra,
  }, null, 2));
}
function assertLocal(facts, expectedWriteCount = 0) {
  expect(facts.writes).toHaveLength(expectedWriteCount);
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
}


test('diagnostic for admin calendar site selector URL oscillation', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    window.__calendarHistory = [];
    const addEntry = key => {
      const original = history[key].bind(history);
      history[key] = (...args) => {
        const result = original(...args);
        if (location.pathname.includes('/calendar') && window.__calendarHistory.length < 100) {
          window.__calendarHistory.push(location.pathname + location.search);
        }
        return result;
      };
    };
    addEntry('replaceState'); addEntry('pushState');
  });
  const facts = await mount(page, baseURL, 'light', () => [], { openNew: false });
  await page.getByRole('combobox', { name: 'Pharmacy' }).click();
  await page.getByRole('option', { name: 'Riverside Pharmacy' }).click();
  await expect.poll(() => page.evaluate(() => window.__calendarHistory.length), { timeout: 5_000 }).toBeGreaterThan(10);
  const history = await page.evaluate(() => window.__calendarHistory.slice(0, 14));
  const directory = directoryReads(facts).map(read => read.query.pharmacy_id).slice(0, 14);
  expect(history.some(path => path.includes('pharmacy_id=101'))).toBe(true);
  expect(history.some(path => path.includes('pharmacy_id=102'))).toBe(true);
  console.log(JSON.stringify({ history, directory, external: facts.external, writes: facts.writes }));
});
