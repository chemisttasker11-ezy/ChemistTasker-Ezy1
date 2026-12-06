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
  const pharms = [pharmacy];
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

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`same pharmacy keyboard retry at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 960 });
    const hold = delay();
    const facts = await mount(page, baseURL, theme, async (_, attempt) => {
      if (attempt === 1 || attempt === 2) return 503;
      await hold.promise;
      return [primary, pending];
    });
    await fillDraft(page);
    await expect(retry(page)).toBeVisible();
    await expect(empty(page)).toHaveCount(0);
    await expect(assign(page)).toBeDisabled();
    await expect(create(page)).toBeDisabled();
    await saveEvidence(page, info, `${theme}-${width}-outage`, facts);
    await dialog(page).getByRole('combobox', { name: 'Repeats' }).focus();
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-width', '2px');
    await expect(retry(page)).toHaveCSS('min-height', '44px');
    await saveEvidence(page, info, `${theme}-${width}-focused`, facts, await focusEvidence(page, retry(page), true));
    const previous = facts.reads.length;
    if (width === 1440 && theme === 'light') {
      await dialog(page).getByLabel('Notify assignees at shift start').check();
      await dialog(page).getByRole('combobox', { name: 'Repeats' }).click();
      await page.getByRole('option', { name: 'Weekly' }).click();
      await dialog(page).getByRole('spinbutton', { name: 'Interval' }).fill('2');
      await dialog(page).getByLabel('Repeat until (optional)').fill('2026-12-29');
      await retry(page).focus();
    }
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByText('Couldn’t load staff for this pharmacy. Your draft is still here.')).toBeVisible();
    await expect(retry(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('status')).toHaveText('Loading staff…');
    await expect(create(page)).toBeDisabled();
    const pendingFocus = dialog(page).locator(':focus');
    await expect(pendingFocus).toHaveText('Loading staff…');
    await saveEvidence(page, info, `${theme}-${width}-pending`, facts, await focusEvidence(page, pendingFocus));
    hold.release();
    await expect(assign(page)).toBeFocused();
    await expect(create(page)).toBeEnabled(); // successful read permits an intentionally unassigned note
    await expect(getDraft(page)).toHaveValue(title);
    await expect(getDetails(page)).toHaveValue(details);
    await expect(dialog(page).getByLabel('Date', { exact: true })).toHaveValue(date);
    await expect(retry(page)).toHaveCount(0);
    if (width === 1440 && theme === 'light') {
      await expect(dialog(page).getByLabel('Notify assignees at shift start')).toBeChecked();
      await expect(dialog(page).getByRole('combobox', { name: 'Repeats' })).toHaveText('Weekly');
      await expect(dialog(page).getByRole('spinbutton', { name: 'Interval' })).toHaveValue('2');
      await expect(dialog(page).getByLabel('Repeat until (optional)')).toHaveValue('2026-12-29');
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: /Pending invite/ })).toHaveCount(0);
    await page.getByRole('option', { name: /Jordan Sample/ }).click();
    await page.keyboard.press('Escape');
    await expect(assign(page)).toHaveText(/Jordan Sample/);
    await expect(create(page)).toBeEnabled();
    await saveEvidence(page, info, `${theme}-${width}-recovered`, facts);
    expect(facts.reads.slice(previous)).toEqual([2, 3].map((attempt, i) => ({
      path: memberPath, method: 'GET', query: { pharmacy_id: '101', page: '1' }, attempt, status: i === 0 ? 503 : 200,
    })));
    await expect(page).toHaveURL(new RegExp('/dashboard/admin/101/calendar\\?.*pharmacy_id=101.*date=' + date));
    assertLocal(facts);
  });

  for (const situation of ['true-empty', 'loaded', 'denied']) test(`${situation} directory at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height: 960 });
    const facts = await mount(page, baseURL, theme, () => situation === 'true-empty' ? [] : situation === 'loaded' ? [primary] : 403);
    await fillDraft(page);
    if (situation === 'loaded') {
      await expect(assign(page)).toBeEnabled();
      await expect(empty(page)).toHaveCount(0);
    } else {
      await expect(dialog(page).getByText(situation === 'denied' ? 'Staff assignments aren’t available for this pharmacy.' : 'No staff available to assign at this pharmacy.')).toBeVisible();
      await expect(assign(page)).toBeDisabled();
    }
    await expect(retry(page)).toHaveCount(0);
    if (situation === 'denied') await expect(create(page)).toBeDisabled();
    else await expect(create(page)).toBeEnabled();
    await saveEvidence(page, info, `${theme}-${width}-${situation}`, facts);
    assertLocal(facts);
  });
}

test('general note remains an explicit option during directory outage and keeps original payload', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, 'dark', () => 503, { recordWrite: true });
  await fillDraft(page);
  await expect(retry(page)).toBeVisible();
  await expect(create(page)).toBeDisabled();
  await dialog(page).getByLabel('Applies to all staff (general note)').click();
  await expect(retry(page)).toHaveCount(0);
  await expect(create(page)).toBeEnabled();
  await create(page).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(facts.writes[0].payload).toEqual({
    pharmacy: 101, title, body: details, date, notify_on_shift_start: false, is_general: true, assignee_membership_ids: [], recurrence: null,
  });
  expect(directoryReads(facts)).toHaveLength(1);
  assertLocal(facts, 1);
});

test('a pending retry cannot survive revocation of note authority at the same pharmacy', async ({ page, baseURL }) => {
  const hold = delay();
  let canWriteNotes = true;
  const facts = await mount(page, baseURL, 'light', async (_, attempt) => {
    if (attempt === 1) return 503;
    if (attempt === 3) return [successor];
    await hold.promise;
    return [primary];
  }, { verifyScope: () => canWriteNotes });
  await retry(page).click();
  await expect(dialog(page).getByRole('status')).toHaveText('Loading staff…');
  await expect.poll(() => directoryReads(facts).length).toBe(2);
  canWriteNotes = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add Work Note' })).toBeDisabled();
  expect(directoryReads(facts)).toHaveLength(2);
  canWriteNotes = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => directoryReads(facts).at(-1)?.status).toBe(200);
  await page.getByRole('button', { name: 'Add Work Note' }).click();
  await expect(assign(page)).toBeEnabled();
  const response = page.waitForResponse(r => new URL(r.url()).pathname === memberPath && r.status() === 200);
  hold.release();
  await response;
  await assign(page).click();
  await expect(page.getByRole('option', { name: /River Sample/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Jordan Sample/ })).toHaveCount(0);
  expect(directoryReads(facts).map(r => [r.query.pharmacy_id, r.status])).toEqual([['101', 503], ['101', 200], ['101', 200]]);
  assertLocal(facts);
});

test('verified empty directory still permits an intentionally unassigned note', async ({ page, baseURL }) => {
  const facts = await mount(page, baseURL, 'light', () => [], { recordWrite: true });
  await fillDraft(page);
  await expect(empty(page)).toBeVisible();
  await create(page).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(facts.writes[0].payload).toMatchObject({ pharmacy: 101, date, is_general: false, assignee_membership_ids: [] });
  assertLocal(facts, 1);
});

for (const removed of [false, true]) test(`existing ${removed ? 'removed assignee' : 'unassigned'} work note keeps its policy`, async ({ page, baseURL }) => {
  const original = { id: 601, title: 'Existing private work note', body: 'Stored instructions.', date, is_general: false,
    status: 'OPEN', assignees: removed ? [{ membership_id: primary.id, user_name: 'Jordan Sample' }] : [] };
  const facts = await mount(page, baseURL, 'dark', () => [], { recordWrite: true, openNew: false, feedNotes: [original] });
  await page.getByRole('tab', { name: 'Notes', exact: true }).click();
  await page.getByText(original.title, { exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  const update = dialog(page).getByRole('button', { name: 'Update Work Note' });
  await expect(getDraft(page)).toHaveValue(original.title);
  await expect(empty(page)).toBeVisible();
  if (removed) {
    await expect(update).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Remove unavailable staff' }).click();
    expect(facts.writes).toEqual([]);
  }
  await expect(update).toBeEnabled();
  await update.click();
  await expect(dialog(page)).toHaveCount(0);
  expect(facts.writes[0]).toMatchObject({
    path: '/api/v1/work-notes/601/', method: 'PATCH',
    payload: { pharmacy: 101, date, is_general: false, assignee_membership_ids: [] },
  });
  assertLocal(facts, 1);
});
