import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const postingPath = '/dashboard/admin/101/post-shift';
const overviewPath = '/dashboard/admin/101/overview';
const base = '/api/v1/shift-posting-drafts/';
const purchase = '/api/v1/billing/posting-purchases/';
const sites = [
  { id: 101, name: 'Bayside Fixture Pharmacy', timezone: 'Australia/Brisbane', software: [] },
  { id: 102, name: 'River Fixture Pharmacy', timezone: 'Australia/Sydney', software: [] },
];
const description = 'Leave the synthetic handover at the dispensary counter.';
const scope = '?workspace=internal&pharmacy_id=101';
const tools = page => page.getByRole('group', { name: 'Draft and shift pattern tools' });
const button = (page, name) => tools(page).getByRole('button', { name, exact: true });
const editor = page => page.getByRole('textbox', { name: 'Description', exact: true });

async function wire(page, appUrl, { width = 390, dark = false, denied = false, outage = false } = {}) {
  await page.setViewportSize({ width, height: 950 });
  await page.clock.setFixedTime(new Date('2026-12-05T01:00:00Z'));
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
  await page.addInitScript(({ dark, width }) => {
    localStorage.setItem('ct-theme-mode', dark ? 'dark' : 'light');
    if (width === 320) document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '140%';
    });
  }, { dark, width });
  const errors = [], reads = [], writes = [], capabilities = [], unexpected = [];
  let stored;
  page.on('pageerror', error => errors.push(error.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  const user = { ...roleUsers.admin, admin_assignments: [
    { ...roleUsers.admin.admin_assignments[0], pharmacy_name: sites[0].name,
      admin_level: denied ? 'COMMUNICATION_MANAGER' : 'ROSTER_MANAGER',
      capabilities: denied ? ['MANAGE_COMMUNICATIONS'] : ['MANAGE_ROSTER'] },
    { ...roleUsers.admin.admin_assignments[0], id: 202, pharmacy_id: 102, pharmacy_name: sites[1].name,
      admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'] },
  ] };
  await installApiFixture(page, user, async (route, { path, method, url }) => {
    if (method === 'GET' && path === '/api/v1/pharmacies/') return json(route, sites);
    if (method === 'GET' && path === purchase + 'capability/') {
      capabilities.push(path);
      return json(route, { enabled: false });
    }
    if (method === 'GET' && path === base) {
      const site = Number(url.searchParams.get('pharmacy_id'));
      reads.push([path, site]);
      expect(site).toBe(101);
      if (outage && reads.length === 1) return json(route, { detail: 'Saved drafts are temporarily unavailable.' }, 503);
      return json(route, stored ? [stored] : []);
    }
    if (method === 'GET' && path.startsWith(base)) {
      reads.push([path, null]);
      expect(path).toBe(base + stored?.id + '/');
      return json(route, stored);
    }
    if (method === 'POST' && path === base) {
      const body = route.request().postDataJSON();
      writes.push(body);
      expect(denied).toBe(false);
      expect(body.pharmacy_id).toBe(101);
      expect(body.expected_revision).toBe(0);
      stored = { id: body.id, pharmacy_id: body.pharmacy_id, payload: body.payload, revision: 1,
        created_at: '2026-12-05T01:00:00Z', updated_at: '2026-12-05T01:00:00Z' };
      return json(route, stored, 201);
    }
    if (method === 'POST' && /\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      if (path.endsWith('/ws-ticket/')) return json(route, {}, 503);
      return undefined;
    }
    if (method !== 'GET' || path.startsWith(purchase)) {
      unexpected.push([method, path]);
      return json(route, {}, 405);
    }
  });
  await page.route(url => url.origin !== new URL(appUrl).origin, route => route.abort());
  return { reads, writes, capabilities, unexpected, errors };
}

async function assertCompactState(page, node, width, evidence, info) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const axeFile = process.env.CT_AXE_PATH;
  if (axeFile) {
    await page.addScriptTag({ path: axeFile });
    expect(await node.evaluate(async el => (await window.axe.run(el)).violations.map(issue => issue.id))).toEqual([]);
  }
  await page.screenshot({ path: info.outputPath(evidence + '.png'), animations: 'disabled' });
}

test('a delegated communication manager must not enter another capability through the posting URL', async ({ page, baseURL }, info) => {
  const audit = await wire(page, baseURL, { width: 320, denied: true });
  await page.goto(postingPath + '?workspace=internal&pharmacy_id=102');
  const notice = page.getByRole('alert').filter({ hasText: 'You don’t have permission to post shifts for this pharmacy.' });
  await expect(notice).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
  await expect(button(page, 'My saved drafts')).toHaveCount(0);
  const back = notice.getByRole('link', { name: 'Back to overview', exact: true });
  expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await assertCompactState(page, notice, 320, 'delegated-denied', info);
  await back.focus();
  await expect(back).toBeFocused();
  await back.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === overviewPath && url.search === scope);
  await expect(page.getByRole('heading', { name: 'Pharmacy operations' })).toBeVisible();
  expect(audit).toEqual({ reads: [], writes: [], capabilities: [], unexpected: [], errors: [] });
});

for (const [width, dark] of [[390, false], [1440, true]]) {
  test(`delegated roster manager reopens the exact private draft after a same-site read outage (${width})`, async ({ page, baseURL }, info) => {
    const audit = await wire(page, baseURL, { width, dark, outage: true });
    await page.goto(postingPath + '?workspace=internal&pharmacy_id=102');
    await expect(page).toHaveURL(url => url.pathname === postingPath && url.search === scope);
    await expect(page.getByRole('heading', { name: 'Create a New Shift' })).toBeVisible();
    const details = page.getByRole('region', { name: 'Details step' });
    await expect(details.getByText(sites[0].name, { exact: true })).toBeVisible();
    await expect(details.getByText(sites[1].name, { exact: true })).toHaveCount(0);
    await expect(details.getByRole('combobox', { name: 'Pharmacy', exact: true })).toHaveCount(0);
    await page.evaluate(() => document.activeElement?.blur());
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath(`delegated-healthy-${width}.png`), animations: 'disabled' });

    await details.getByRole('radio', { name: 'Pharmacist', exact: true }).press('Enter');
    await editor(page).fill(description);
    await button(page, 'Save private draft').press('Enter');
    await expect(tools(page).getByText('Draft saved privately. It stays available until you delete it.')).toBeVisible();
    expect(audit.writes.map(body => [body.pharmacy_id, body.expected_revision, body.payload.description]))
      .toEqual([[101, 0, description]]);

    await page.reload();
    await button(page, 'My saved drafts').press('Enter');
    await expect(tools(page).getByRole('alert')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'My saved drafts' })).toHaveCount(0);
    expect(audit.reads).toEqual([[base, 101]]);
    await button(page, 'My saved drafts').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'My saved drafts' });
    await expect(dialog.getByText(description, { exact: true })).toBeVisible();
    page.once('dialog', confirm => confirm.accept());
    await dialog.getByRole('button', { name: 'Load draft', exact: true }).press('Enter');
    await expect(editor(page)).toHaveValue(description);
    await expect(tools(page).getByText('Draft loaded. Review dates, rates and audience before posting.')).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === postingPath && url.search === scope);
    expect(audit.reads).toEqual([[base, 101], [base, 101], [base + audit.writes[0].id + '/', null]]);
    expect(audit.writes).toHaveLength(1);
    expect(audit.unexpected).toEqual([]);
    expect(audit.errors).toEqual([]);
  });
}
