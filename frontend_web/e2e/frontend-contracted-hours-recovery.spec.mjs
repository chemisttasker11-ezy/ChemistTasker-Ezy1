import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const route = '/dashboard/workforce/settings?pharmacy_id=101&workspace=internal';
const work = '/api/v1/workforce/work-settings/';
const payroll = '/api/v1/workforce/payroll-configuration/';
const coverage = '/api/v1/workforce/coverage-requirements/';
const kiosk = '/api/v1/attendance/manager/kiosk-devices/';
const alpha = { id: 101, name: 'Smoke Pharmacy' };
const beta = { id: 102, name: 'Smoke Second Pharmacy' };
const row = { membership_id: 701, worker_id: 41, worker_name: 'Jordan Sample', role: 'PHARMACIST',
  employment_type: 'PART_TIME', contracted_weekly_minutes: 1920, effective_from: '2026-11-02',
  work_pattern: { mon: [360], note: 'Synthetic pattern' }, employment_engagement_eligible: true, award_classification_options: [] };
const betaRow = { ...row, membership_id: 702, worker_id: 42, worker_name: 'River Other', contracted_weekly_minutes: 1200 };
const records = id => id === 101 ? [row] : [betaRow];
const config = id => ({ pharmacy_id: id, pharmacy_name: id === 101 ? alpha.name : beta.name,
  use_chemisttasker_payroll: false, requirements: {} });
const hoursTab = page => page.getByRole('tab', { name: 'Contracted hours', exact: true });
const panel = page => page.getByRole('region', { name: 'Contracted hours', exact: true });
const editHours = page => panel(page).getByRole('textbox', { name: 'Contracted h/week', exact: true });
const retryHours = page => panel(page).getByRole('button', { name: 'Retry contracted hours', exact: true });
const retryPayroll = page => panel(page).getByRole('button', { name: 'Retry payroll settings', exact: true });
const noStaff = page => panel(page).getByText('No staff to show for this pharmacy.');
const payrollToggle = page => page.getByText('Use ChemistTasker Payroll', { exact: true });
const deferred = () => { let release; const until = new Promise(resolve => { release = resolve; }); return { release, until }; };

async function mount(page, baseURL, theme, {
  width = 390, sites = [alpha], response = (resource, id) => resource === work ? records(id) : config(id), write,
} = {}) {
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], external: [], errors: [] };
  const owner = { ...roleUsers.owner, pharmacies: sites, memberships: sites.map(p => ({
    id: p.id + 10, pharmacy_id: p.id, pharmacy_name: p.name, role: 'OWNER', status: 'ACCEPTED', is_active: true,
  })) };
  page.on('pageerror', error => facts.errors.push(error.message));
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', request => {
    const u = new URL(request.request().url());
    if (u.origin === origin || (u.origin === 'http://127.0.0.1:8000' && u.pathname.startsWith('/api/'))) return request.fallback();
    facts.external.push(u.origin);
    return request.abort('blockedbyclient');
  });
  const attempts = new Map();
  await installApiFixture(page, owner, async (request, { path, method, url }) => {
    const q = Object.fromEntries(url.searchParams);
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      const payload = request.request().postDataJSON();
      facts.writes.push({ path, method, payload });
      return write && method === 'POST' && path === work
        ? json(request, await write(payload), 200)
        : json(request, { detail: 'Synthetic fixture blocks writes' }, 405);
    }
    if (path === '/api/v1/pharmacies/') return json(request, sites);
    if ([work, payroll, kiosk, coverage].includes(path)) {
      const id = Number(q.pharmacy_id);
      expect(sites.map(s => s.id)).toContain(id);
      const key = path + id;
      const attempt = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, attempt);
      const receipt = { path, method, q, attempt };
      facts.reads.push(receipt);
      if (path === kiosk || path === coverage) {
        receipt.status = 200;
        return json(request, path === kiosk ? { devices: [] } : []);
      }
      const body = await response(path, id, attempt);
      receipt.status = typeof body === 'number' ? body : 200;
      return json(request, typeof body === 'number' ? { detail: 'Synthetic upstream status' } : body, receipt.status);
    }
  });
  await page.goto(route);
  await expect(hoursTab(page)).toBeEnabled();
  await hoursTab(page).press('Enter');
  await expect(panel(page)).toBeVisible();
  return facts;
}
function assertLocal(facts, writes = 0) {
  expect(facts.writes).toHaveLength(writes);
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
}
async function evidence(page, info, key, facts, extras = {}) {
  if (process.env.CT_CONTRACTED_HOURS_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(key + '.png'), animations: 'disabled' });
  await writeFile(info.outputPath(key + '.json'), JSON.stringify({
    source: process.env.CT_CONTRACTED_HOURS_SOURCE, route: new URL(page.url()).pathname + new URL(page.url()).search,
    ...facts, ...extras,
  }, null, 2));
}
async function inspectFocus(page, locator, rules) {
  const focus = await locator.evaluate(el => {
    const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
    return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      foreground: css.color, outlineColor: css.outlineColor, outlineWidth: css.outlineWidth };
  });
  const axeFile = process.env.CT_CONTRACTED_HOURS_AXE_FILE;
  if (axeFile && !await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ path: axeFile });
  const axe = axeFile ? await locator.evaluate(async (el, values) => {
    const audit = await window.axe.run(el, { runOnly: { type: 'rule', values } });
    const item = ({ id, nodes }) => ({ id, targets: nodes.map(n => n.target) });
    return { violations: audit.violations.map(item), incomplete: audit.incomplete.map(item) };
  }, rules) : undefined;
  if (axe) expect(axe.violations).toEqual([]);
  return { axe, focus };
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`verified hours stay visible during payroll recovery at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const hold = deferred();
    const facts = await mount(page, baseURL, theme, { width, response: async (resource, id, n) => {
      if (resource === work) return records(id);
      if (n <= 2) return 503;
      await hold.until;
      return config(id);
    } });
    await expect(editHours(page)).toHaveValue('32.00');
    await expect(editHours(page)).not.toBeEditable();
    await expect(payrollToggle(page)).toHaveCount(0);
    await expect(retryPayroll(page)).toBeVisible();
    await expect(retryHours(page)).toHaveCount(0);
    await editHours(page).focus();
    await page.keyboard.press('Tab');
    expect(facts.writes).toEqual([]);
    await retryPayroll(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retryPayroll(page)).toBeFocused();
    await expect(retryPayroll(page)).toHaveCSS('min-height', '44px');
    await expect(retryPayroll(page)).toHaveCSS('outline-width', '2px');
    await evidence(page, info, `${theme}-${width}-focused`, facts, await inspectFocus(page, retryPayroll(page), ['button-name', 'color-contrast']));
    const baseReads = facts.reads.length;
    await page.keyboard.press('Enter');
    await expect(retryPayroll(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panel(page)).toBeFocused();
    await expect(panel(page).getByRole('status')).toHaveText('Checking payroll settings…');
    await expect(editHours(page)).toHaveValue('32.00');
    await expect(editHours(page)).not.toBeEditable();
    await expect(payrollToggle(page)).toHaveCount(0);
    await evidence(page, info, `${theme}-${width}-pending`, facts, await inspectFocus(page, panel(page), ['aria-valid-attr']));
    hold.release();
    await expect(editHours(page)).toBeEditable();
    await expect(editHours(page)).toHaveValue('32.00');
    await expect(payrollToggle(page)).toBeVisible();
    await expect(retryPayroll(page)).toHaveCount(0);
    await editHours(page).focus();
    await page.keyboard.press('Tab');
    expect(facts.reads.slice(baseReads)).toEqual([503, 200].map((status, i) => ({
      path: payroll, method: 'GET', q: { pharmacy_id: '101' }, attempt: i + 2, status,
    })));
    await expect(page).toHaveURL(route);
    await hoursTab(page).focus();
    await evidence(page, info, `${theme}-${width}-recovered`, facts);
    assertLocal(facts);
  });

  for (const state of ['loaded', 'empty', 'denied']) test(`contracted hours ${state} control at ${width}px ${theme}`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, theme, { width, response: (resource, id) => resource === work
      ? state === 'empty' ? [] : records(id)
      : state === 'denied' ? 403 : config(id),
    });
    if (state === 'empty') {
      await expect(noStaff(page)).toBeVisible();
      await expect(editHours(page)).toHaveCount(0);
    } else {
      await expect(editHours(page)).toHaveValue('32.00');
      if (state === 'denied') await expect(editHours(page)).not.toBeEditable();
      else await expect(editHours(page)).toBeEditable();
    }
    if (state === 'denied') {
      await expect(panel(page).getByText(/Payroll settings aren’t available/)).toBeVisible();
      await expect(payrollToggle(page)).toHaveCount(0);
    } else await expect(payrollToggle(page)).toBeVisible();
    await expect(retryHours(page)).toHaveCount(0);
    await expect(retryPayroll(page)).toHaveCount(0);
    await evidence(page, info, `${theme}-${width}-${state}`, facts);
    assertLocal(facts);
  });
}

test('contracted hours failure never claims empty and retries only work settings', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'dark', { response: (kind, id, n) => kind === payroll ? config(id) : n === 1 ? 503 : records(id) });
  await expect(retryHours(page)).toBeVisible();
  await expect(noStaff(page)).toHaveCount(0);
  await expect(editHours(page)).toHaveCount(0);
  await expect(payrollToggle(page)).toBeVisible();
  const base = facts.reads.length;
  await retryHours(page).click();
  await expect(editHours(page)).toHaveValue('32.00');
  await expect(editHours(page)).toBeEditable();
  expect(facts.reads.slice(base)).toEqual([{ path: work, method: 'GET', q: { pharmacy_id: '101' }, attempt: 2, status: 200 }]);
  await evidence(page, info, 'independent-work-settings-retry', facts);
  assertLocal(facts);
});

test('unknown payroll never renders inferred timesheet-only text or an employment editor', async ({ page, baseURL }, info) => {
  const facts = await mount(page, baseURL, 'light', { response: (kind, id) => kind === payroll ? 503 : records(id) });
  await expect(retryPayroll(page)).toBeVisible();
  await page.getByRole('tab', { name: 'Employment & pay' }).click();
  const employment = page.getByRole('region', { name: 'Employment and pay', exact: true });
  await expect(employment.getByRole('button', { name: 'Retry payroll settings' })).toBeVisible();
  await expect(page.getByText(/Dated employment terms are optional in timesheet-only mode/)).toHaveCount(0);
  await expect(payrollToggle(page)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Coverage requirements' }).click();
  await expect(page.getByRole('button', { name: 'Retry payroll settings' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add rule' })).toBeVisible();
  await evidence(page, info, 'inactive-tab-scope-isolated', facts);
  assertLocal(facts);
});

test('late payroll verification cannot unlock another selected pharmacy', async ({ page, baseURL }, info) => {
  const hold = deferred();
  const facts = await mount(page, baseURL, 'dark', { width: 1440, sites: [alpha, beta], response: async (kind, id, n) => {
    if (kind === work) return records(id);
    if (id === beta.id) return 403;
    if (n === 1) return 503;
    await hold.until;
    return config(id);
  } });
  await retryPayroll(page).click();
  await expect(panel(page).getByRole('status')).toHaveText('Checking payroll settings…');
  await expect.poll(() => facts.reads.filter(r => r.path === payroll && r.q.pharmacy_id === '101').length).toBe(2);
  await page.getByRole('combobox', { name: 'Pharmacy' }).click();
  await page.getByRole('option', { name: beta.name, exact: true }).click();
  await expect(editHours(page)).toHaveValue('20.00');
  await expect(panel(page).getByText(/Payroll settings aren’t available/)).toBeVisible();
  const released = page.waitForResponse(res => new URL(res.url()).pathname === payroll && new URL(res.url()).searchParams.get('pharmacy_id') === '101' && res.status() === 200);
  hold.release();
  await released;
  await expect(editHours(page)).toHaveValue('20.00');
  await expect(editHours(page)).not.toBeEditable();
  await expect(panel(page).getByText(row.worker_name, { exact: true })).toHaveCount(0);
  await expect(payrollToggle(page)).toHaveCount(0);
  await editHours(page).focus();
  await page.keyboard.press('Tab');
  await evidence(page, info, 'late-other-pharmacy-payroll', facts);
  assertLocal(facts);
});

test('an explicit hours change preserves the untouched effective date and pattern in the existing write', async ({ page, baseURL }, info) => {
  let current = row;
  const facts = await mount(page, baseURL, 'light', {
    response: (kind, id) => kind === payroll ? config(id) : [current],
    write: body => { current = { ...row, ...body }; return current; },
  });
  await expect(editHours(page)).toBeEditable();
  await editHours(page).focus();
  await page.keyboard.press('Tab');
  expect(facts.writes).toEqual([]);
  await editHours(page).fill('33.5');
  await page.keyboard.press('Tab');
  await expect(editHours(page)).toHaveValue('33.50');
  expect(facts.writes).toEqual([{ path: work, method: 'POST', payload: {
    membership_id: 701, contracted_weekly_minutes: 2010, effective_from: row.effective_from, work_pattern: row.work_pattern,
  } }]);
  expect(facts.reads.filter(r => r.path === work)).toHaveLength(1);
  expect(facts.reads.filter(r => r.path === payroll)).toHaveLength(1);
  await evidence(page, info, 'intentional-hours-change-preserves-metadata', facts);
  assertLocal(facts, 1);
});

test('delayed save on the first row cannot overwrite or blur a second staff draft', async ({ page, baseURL }, info) => {
  const hold = deferred();
  const second = { ...betaRow, worker_name: 'Casey Second' };
  const facts = await mount(page, baseURL, 'dark', {
    width: 1440,
    response: (kind, id) => kind === payroll ? config(id) : [row, second],
    write: async body => { await hold.until; return body; },
  });
  const firstInput = editHours(page).nth(0);
  const secondInput = editHours(page).nth(1);
  await expect(firstInput).toBeEditable();
  await firstInput.fill('33.5');
  await secondInput.focus();
  await secondInput.fill('22.25');
  await expect.poll(() => facts.writes.length).toBe(1);
  hold.release();
  await expect(firstInput).toHaveValue('33.50');
  await expect(secondInput).toBeFocused();
  await expect(secondInput).toHaveValue('22.25');
  expect(facts.writes.map(r => r.payload.membership_id)).toEqual([701]);
  expect(facts.reads.filter(r => r.path === work)).toHaveLength(1);
  await evidence(page, info, 'late-first-save-preserves-second-draft', facts);
  assertLocal(facts, 1);
});

test('a pending same-row save prevents a revert until the confirmed value arrives', async ({ page, baseURL }, info) => {
  const hold = deferred();
  const facts = await mount(page, baseURL, 'light', {
    response: (kind, id) => kind === payroll ? config(id) : [row],
    write: async body => { await hold.until; return body; },
  });
  const input = editHours(page);
  const elsewhere = page.getByRole('combobox', { name: 'Pharmacy' });
  await expect(input).toHaveValue('32.00');
  await input.fill('33');
  await elsewhere.focus();
  await expect.poll(() => facts.writes.length).toBe(1);
  await expect(panel(page).getByText('Saving contracted hours…')).toBeVisible();
  await expect(input).not.toBeEditable();
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('32');
  await expect(input).toHaveValue('33');
  await elsewhere.focus();
  expect(facts.writes.map(r => r.payload.contracted_weekly_minutes)).toEqual([1980]);
  hold.release();
  await expect(input).toBeEditable();
  await expect(input).toHaveValue('33.00');
  await input.fill('32');
  await elsewhere.focus();
  await expect.poll(() => facts.writes.map(r => r.payload.contracted_weekly_minutes)).toEqual([1980, 1920]);
  await expect(input).toHaveValue('32.00');
  await evidence(page, info, 'pending-same-row-guard-then-revert', facts);
  assertLocal(facts, 2);
});
