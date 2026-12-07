import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const postingPath = '/dashboard/organization/post-shift';
const draftPath = '/api/v1/shift-posting-drafts/';
const sites = [
  { id: 101, name: 'Coast Community Pharmacy', timezone: 'Australia/Brisbane', software: [] },
  { id: 102, name: 'River Community Pharmacy', timezone: 'Australia/Sydney', software: [] },
];
const firstDescription = 'Confirm the morning handover.';
const nextDescription = 'Confirm the morning handover and leave a note at the counter.';
const receipt = 'Draft saved privately. It stays available until you delete it.';
const draftTools = page => page.getByRole('group', { name: 'Draft and shift pattern tools' });
const button = (page, name) => draftTools(page).getByRole('button', { name, exact: true });
const editor = page => page.getByRole('textbox', { name: 'Description', exact: true });

async function setup(page, { width, dark, holdFirst = false }) {
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(({ dark, width }) => {
    localStorage.setItem('ct-theme-mode', dark ? 'dark' : 'light');
    if (width === 320) document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '140%';
      document.body.style.fontSize = '1rem';
    });
  }, { dark, width });
  const writes = [], reads = [], errors = [], blocked = [], unexpected = [], rows = new Map();
  let release = () => {};
  const held = new Promise(resolve => { release = resolve; });
  const org = { ...roleUsers.organization,
    memberships: roleUsers.organization.memberships.map(row => ({ ...row, pharmacies: sites, organization_pharmacies: sites })) };
  page.on('pageerror', error => errors.push(error.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return route.fallback();
    blocked.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, org, async (route, { path, method, url }) => {
    if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, sites);
    if (method === 'GET' && path === draftPath) {
      const site = Number(url.searchParams.get('pharmacy_id'));
      reads.push([path, site]);
      return json(route, [...rows.values()].filter(row => row.pharmacy_id === site));
    }
    if (method === 'GET' && path.startsWith(draftPath)) {
      reads.push([path, null]);
      const row = rows.get(path.slice(draftPath.length, -1));
      return json(route, row || {}, row ? 200 : 404);
    }
    if (method === 'POST' && path === draftPath) {
      const request = route.request().postDataJSON();
      writes.push(request);
      if (holdFirst && writes.length === 2) {
        expect(request).toEqual(writes[0]);
        return json(route, rows.get(request.id));
      }
      expect(request.expected_revision).toBe(rows.get(request.id)?.revision ?? 0);
      const row = { id: request.id, pharmacy_id: request.pharmacy_id, payload: request.payload,
        revision: request.expected_revision + 1, created_at: '2026-12-04T01:00:00Z', updated_at: '2026-12-04T01:00:00Z' };
      rows.set(row.id, row);
      if (holdFirst && writes.length === 1) {
        await held;
        await route.abort('failed');
        return true;
      }
      return json(route, row, 201);
    }
    if (method === 'POST' && path.endsWith('/shifts/calculate-rates/')) {
      return json(route, route.request().postDataJSON().slots.map(() => ({ rate: 80 })));
    }
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      unexpected.push([method, path]);
      return json(route, {}, 405);
    }
  });
  await page.goto(postingPath + '?pharmacy_id=102&employment_type=LOCUM&workspace=internal');
  await expect.poll(() => new URL(page.url()).pathname).toBe(postingPath);
  await expect(page.getByRole('combobox', { name: 'Pharmacy' })).toContainText(sites[1].name);
  await page.getByRole('radio', { name: 'Pharmacist', exact: true }).click();
  await editor(page).fill(firstDescription);
  return { writes, reads, release, assertReadOnlyExceptDrafts() {
    expect(blocked).toEqual([]);
    expect(errors).toEqual([]);
    expect(unexpected).toEqual([]);
  } };
}

async function saveWithKeyboard(page) {
  const save = button(page, 'Save private draft');
  await save.focus();
  await expect(save).toBeFocused();
  await save.press('Enter');
}

async function screenshot(page, name) {
  const directory = process.env.CT_ORG_DRAFT_EVIDENCE;
  if (directory) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: directory + '/' + name + '.png', fullPage: true, animations: 'disabled' });
  }
}

for (const [width, dark] of [[320, false], [1440, true]]) {
  test(`organization opens and resumes a private draft only at the selected site (${width})`, async ({ page }) => {
    const state = await setup(page, { width, dark });
    expect(state.writes).toEqual([]);
    await expect(page.getByRole('heading', { name: 'Create a New Shift', exact: true })).toBeVisible();
    await editor(page).blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await screenshot(page, `healthy-${width}`);
    const roleGrid = page.getByRole('radiogroup', { name: 'Role needed', exact: true });
    const spill = await roleGrid.evaluate(group => {
      const bounds = group.getBoundingClientRect();
      return [...group.querySelectorAll('[role="radio"]')].filter(role => {
        const box = role.getBoundingClientRect();
        return box.left < bounds.left - 1 || box.right > bounds.right + 1 || role.scrollWidth > role.clientWidth + 2;
      }).map(role => role.textContent);
    });
    expect(spill, 'every role control and label fits its grid').toEqual([]);
    const axeScript = process.env.CT_AXE_SCRIPT;
    if (axeScript) {
      await page.addScriptTag({ path: axeScript });
      const roles = await page.evaluate(async () => (await window.axe.run(
        '[role="radiogroup"][aria-label="Role needed"]',
        { runOnly: { type: 'rule', values: ['aria-required-children', 'aria-valid-attr-value', 'button-name'] } },
      )).violations.map(rule => rule.id));
      expect(roles).toEqual([]);
    }
    await saveWithKeyboard(page);
    await expect(draftTools(page).getByText(receipt, { exact: true })).toBeVisible();
    expect(state.writes).toHaveLength(1);
    const saved = state.writes[0];
    expect(saved.pharmacy_id).toBe(102);
    expect(saved.expected_revision).toBe(0);
    expect(saved.payload.description).toBe(firstDescription);
    await page.reload();
    await button(page, 'My saved drafts').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'My saved drafts' });
    await expect(dialog.getByText(firstDescription, { exact: true })).toBeVisible();
    page.once('dialog', confirmation => confirmation.accept());
    await dialog.getByRole('button', { name: 'Load draft', exact: true }).press('Enter');
    await expect(editor(page)).toHaveValue(firstDescription);
    await expect(draftTools(page).getByText(/Draft loaded/)).toBeVisible();
    const picker = page.getByRole('combobox', { name: 'Pharmacy' });
    await picker.press('Enter');
    await page.getByRole('option', { name: sites[0].name, exact: true }).press('Enter');
    await expect(picker).toContainText(sites[0].name);
    await button(page, 'My saved drafts').press('Enter');
    await expect(dialog.getByText('No saved drafts for this pharmacy.', { exact: true })).toBeVisible();
    await expect(dialog.getByText(firstDescription, { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    expect(state.reads).toEqual([[draftPath, 102], [draftPath + saved.id + '/', null], [draftPath, 101]]);
    expect(state.writes).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    state.assertReadOnlyExceptDrafts();
  });
}

test('organization draft retry keeps newer text separate from the earlier acknowledged save', async ({ page }) => {
  const state = await setup(page, { width: 320, dark: false, holdFirst: true });
  try {
    await saveWithKeyboard(page);
    await expect.poll(() => state.writes.length).toBe(1);
    await expect(button(page, 'Save private draft')).toBeDisabled();
    await expect(draftTools(page).getByText(receipt, { exact: true })).toHaveCount(0);
    await editor(page).fill(nextDescription);
  } finally { state.release(); }
  await expect(draftTools(page).getByText('Choose Save private draft to retry the earlier save.', { exact: true })).toBeVisible();
  await screenshot(page, 'unconfirmed-320');
  await expect(draftTools(page).getByText('Draft save not confirmed', { exact: true })).toBeVisible();
  await expect(draftTools(page).getByText(/Failed to fetch|Request failed with status|Network Error/)).toHaveCount(0);
  await expect(button(page, 'Save as new draft')).toBeDisabled();
  await saveWithKeyboard(page);
  await expect(draftTools(page).getByText(/Your newer edits are still unsaved/)).toBeVisible();
  await expect(draftTools(page).getByText(receipt, { exact: true })).toHaveCount(0);
  await expect(editor(page)).toHaveValue(nextDescription);
  expect(state.writes).toHaveLength(2);
  expect(state.writes[1]).toEqual(state.writes[0]);
  await saveWithKeyboard(page);
  await expect(draftTools(page).getByText(receipt, { exact: true })).toBeVisible();
  expect(state.writes.map(row => [row.pharmacy_id, row.id, row.expected_revision, row.payload.description])).toEqual([
    [102, state.writes[0].id, 0, firstDescription], [102, state.writes[0].id, 0, firstDescription],
    [102, state.writes[0].id, 1, nextDescription],
  ]);
  state.assertReadOnlyExceptDrafts();
});
