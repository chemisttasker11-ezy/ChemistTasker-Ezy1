import { writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const route = '/dashboard/admin/101/shifts/active?workspace=internal&pharmacy_id=101';
const memberPath = '/api/v1/shifts/51/member_status/';
const pharmacy = { id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane', suburb: 'Brisbane', state: 'QLD' };
const actor = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(item => ({ ...item,
  admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'], is_active: true })) };
const shift = {
  id: 51, pharmacy: 101, pharmacy_detail: pharmacy, role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  single_user_only: false, visibility: 'LOCUM_CASUAL', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'],
  min_hourly_rate: '70.00', max_hourly_rate: '70.00', rate_type: 'FIXED', fixed_rate: '70.00', slots: [
    { id: 61, date: '2026-12-16', start_time: '09:00:00', end_time: '17:00:00' },
    { id: 62, date: '2026-12-17', start_time: '10:00:00', end_time: '18:00:00' },
  ],
};
const applicant = (id, given, family) => ({
  user_id: id, name: given + ' ' + family, role: 'PHARMACIST', employment_type: 'LOCUM', status: 'interested', is_member: true,
  user_detail: { id, first_name: given, last_name: family, role_label: 'Pharmacist' },
});
const first = applicant(81, 'Taylor', 'First'), second = applicant(82, 'Casey', 'Second');
const nearby = applicant(83, 'Jordan', 'Other Audience');
const deferred = () => { let release; const pending = new Promise(resolve => { release = resolve; }); return { release, pending }; };

const dates = page => page.getByRole('group', { name: 'Choose a shift date' });
const firstDay = page => dates(page).getByRole('button', { name: /16 Dec/ });
const secondDay = page => dates(page).getByRole('button', { name: /17 Dec/ });
const network = page => page.getByRole('region', { name: 'Your network' });
const responses = page => page.getByRole('region', { name: 'Internal candidate responses' });
const retry = page => responses(page).getByRole('button', { name: /^Retry candidate responses for / });
const empty = page => network(page).getByText('No one has responded yet.', { exact: true });

async function mount(page, baseURL, theme, resolveTarget, healthySameDate = false) {
  const origin = new URL(baseURL).origin;
  const facts = { reads: [], writes: [], publicTraffic: [], external: [], errors: [] };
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
  let targetReads = 0;
  await installApiFixture(page, actor, async (request, { path, method, url }) => {
    const query = Object.fromEntries(url.searchParams);
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      facts.writes.push({ path, method });
      return json(request, { detail: 'Fixture blocks writes' }, 405);
    }
    if (/\/shift-interests\/$|\/public-shifts\//.test(path)) facts.publicTraffic.push({ path, method, query });
    if (path.endsWith('/pharmacies/')) return json(request, [pharmacy]);
    if (path.endsWith('/shifts/active/')) {
      facts.reads.push({ path, method, query });
      return json(request, [shift]);
    }
    if (path === memberPath) {
      facts.reads.push({ path, method, query });
      if (query.visibility === 'LOCUM_CASUAL' && query.slot_id === '62') {
        const answer = await resolveTarget(++targetReads);
        return Array.isArray(answer) ? json(request, answer) : json(request, { detail: 'Synthetic response unavailable' }, answer);
      }
      if (query.visibility === 'LOCUM_CASUAL' && query.slot_id === '61') return json(request, [first]);
      if (healthySameDate && query.visibility === 'FULL_PART_TIME' && query.slot_id === '62') return json(request, [nearby]);
      return json(request, []);
    }
    if (path.includes('/counter-offers')) return json(request, []);
  });
  return facts;
}

async function openCandidates(page) {
  await page.goto(route);
  await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
  await expect(network(page).getByText(first.name, { exact: true })).toBeVisible();
  await expect(firstDay(page)).toHaveAttribute('aria-label', /1 interested/);
  await secondDay(page).press('Enter');
  await expect(secondDay(page)).toHaveAttribute('aria-pressed', 'true');
}

const scopedRead = { path: memberPath, method: 'GET', query: { slot_id: '62', visibility: 'LOCUM_CASUAL' } };
const safe = facts => {
  expect(facts.writes).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.errors).toEqual([]);
  expect(facts.publicTraffic).toEqual([]);
};

async function capture(page, testInfo, name, facts, mode) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (process.env.CT_CANDIDATE_RESPONSES_SCREENSHOTS !== '1') return;
  await page.evaluate(() => document.fonts.ready);
  if (!mode) await dates(page).evaluate(node => window.scrollTo(0, Math.max(0, node.getBoundingClientRect().top + scrollY - 125)));
  let axe, focus;
  if (mode && process.env.CT_CANDIDATE_RESPONSES_AXE_FILE) {
    await page.addScriptTag({ path: process.env.CT_CANDIDATE_RESPONSES_AXE_FILE });
    axe = await page.evaluate(async () => {
      const result = await globalThis.axe.run('section[aria-label="Internal candidate responses"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      });
      return { violations: result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
        incomplete: result.incomplete.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })) };
    });
    expect(axe.violations).toEqual([]);
  }
  if (mode === 'keyboard' || mode === 'pending') focus = await (mode === 'keyboard' ? retry(page) : responses(page)).evaluate(target => {
    const style = getComputedStyle(target);
    return { rect: target.getBoundingClientRect().toJSON(), foreground: style.color, outlineColor: style.outlineColor,
      outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset };
  });
  await writeFile(testInfo.outputPath(name + '.json'), JSON.stringify({ ...facts, overflow, axe, focus }, null, 2));
  await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`candidate responses retry only the missing date and audience at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const gate = deferred();
    const facts = await mount(page, baseURL, theme, async n => { if (n < 3) return 503; await gate.pending; return [second]; });
    await openCandidates(page);
    await expect(retry(page)).toBeVisible();
    await expect(secondDay(page)).toHaveAttribute('aria-label', /Responses unavailable/);
    await expect(secondDay(page)).not.toHaveAttribute('aria-label', /No responses yet/);
    await expect(secondDay(page).getByText('0', { exact: true })).toHaveCount(0);
    await expect(network(page).getByLabel('0 people')).toHaveCount(0);
    const statusTotals = page.getByText('Total unavailable', { exact: true });
    await expect(statusTotals).toHaveCount(2);
    await expect(statusTotals.first()).toHaveClass(/sr-only/);
    await expect(statusTotals.last()).toHaveClass(/sr-only/);
    await expect(statusTotals.first()).toHaveCSS('position', 'absolute');
    await expect(statusTotals.last()).toHaveCSS('width', '1px');
    await expect(empty(page)).toHaveCount(0);
    await expect(network(page).getByText(first.name, { exact: true })).toHaveCount(0);
    await expect(firstDay(page)).toHaveAttribute('aria-label', /1 interested/);
    const original = [...facts.reads];
    expect(original.filter(item => item.path === memberPath)).toHaveLength(4);
    const target = original.find(item => item.path === memberPath && item.query.slot_id === '62' && item.query.visibility === 'LOCUM_CASUAL');
    expect(target).toEqual(scopedRead);
    await capture(page, testInfo, 'failed-selected', facts);
    await retry(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await expect(retry(page)).toHaveCSS('outline-width', '2px');
    await expect(retry(page).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
    const button = await retry(page).boundingBox();
    expect(button.height).toBeGreaterThanOrEqual(44);
    await capture(page, testInfo, 'failed-keyboard', facts, 'keyboard');
    await page.keyboard.press('Enter');
    await expect(retry(page)).toBeVisible();
    await expect(responses(page)).toBeFocused();
    expect(facts.reads.slice(original.length)).toEqual([scopedRead]);
    await page.keyboard.press('Tab');
    await expect(retry(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(responses(page).getByRole('status')).toContainText('Checking responses');
    await expect(responses(page)).toBeFocused();
    await expect(responses(page)).toHaveCSS('outline-width', '2px');
    await expect(empty(page)).toHaveCount(0);
    await expect(firstDay(page)).toHaveAttribute('aria-label', /1 interested/);
    await capture(page, testInfo, 'retry-loading', facts, 'pending');
    gate.release();
    await expect(network(page).getByText(second.name, { exact: true })).toBeVisible();
    await expect(responses(page)).toBeFocused();
    await expect(secondDay(page)).toHaveAttribute('aria-label', /1 interested/);
    await expect(retry(page)).toHaveCount(0);
    expect(facts.reads.slice(original.length)).toEqual([scopedRead, scopedRead]);
    await capture(page, testInfo, 'recovered-selected', facts);
    await firstDay(page).press('Enter');
    await expect(network(page).getByText(first.name, { exact: true })).toBeVisible();
    await expect(network(page).getByText(second.name, { exact: true })).toHaveCount(0);
    expect(facts.reads.slice(original.length)).toEqual([scopedRead, scopedRead]);
    await expect(page).toHaveURL(route);
    safe(facts);
  });

  for (const result of ['loaded', 'true-empty', 'denied']) test(`candidate responses ${result} control at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const facts = await mount(page, baseURL, theme, async () => result === 'loaded' ? [second] : result === 'true-empty' ? [] : 403);
    await openCandidates(page);
    if (result === 'loaded') {
      await expect(network(page).getByText(second.name, { exact: true })).toBeVisible();
      await expect(secondDay(page)).toHaveAttribute('aria-label', /1 interested/);
    } else if (result === 'true-empty') {
      await expect(empty(page)).toBeVisible();
      await expect(secondDay(page)).toHaveAttribute('aria-label', /No responses yet/);
    } else {
      await expect(responses(page).getByRole('alert')).toContainText('aren’t available for this date');
      await expect(empty(page)).toHaveCount(0);
      await expect(secondDay(page)).toHaveAttribute('aria-label', /Responses unavailable/);
    }
    await expect(retry(page)).toHaveCount(0);
    expect(facts.reads.filter(item => item.path === memberPath)).toHaveLength(4);
    safe(facts);
    await capture(page, testInfo, result + '-selected', facts);
  });
}

test('known rows from another audience remain visible while late recovery only updates its own selected date', async ({ page, baseURL }) => {
  const pending = deferred();
  const facts = await mount(page, baseURL, 'dark', async n => {
    if (n === 1) return 503;
    await pending.pending;
    return [second];
  }, true);
  await openCandidates(page);
  await expect(network(page).getByText(nearby.name, { exact: true })).toBeVisible();
  await expect(network(page).getByLabel('1 people')).toHaveCount(0);
  await expect(secondDay(page)).toHaveAttribute('aria-label', /Responses unavailable/);
  const prior = [...facts.reads];
  await retry(page).click();
  await expect(responses(page).getByRole('status')).toContainText('Checking responses');
  await firstDay(page).press('Enter');
  await expect(network(page).getByText(first.name, { exact: true })).toBeVisible();
  await expect(network(page).getByText(nearby.name, { exact: true })).toHaveCount(0);
  pending.release();
  await expect(secondDay(page)).toHaveAttribute('aria-label', /2 interested/);
  await expect(network(page).getByText(first.name, { exact: true })).toBeVisible();
  await expect(network(page).getByText(second.name, { exact: true })).toHaveCount(0);
  await secondDay(page).press('Enter');
  await expect(network(page).getByText(second.name, { exact: true })).toBeVisible();
  await expect(network(page).getByText(nearby.name, { exact: true })).toBeVisible();
  expect(facts.reads.slice(prior.length)).toEqual([scopedRead]);
  safe(facts);
});
