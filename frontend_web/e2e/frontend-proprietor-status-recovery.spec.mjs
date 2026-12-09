import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const pharma = { id: 101, name: 'Smoke Pharmacy', street_address: '20 Test Road', suburb: 'Brisbane',
  state: 'QLD', postcode: '4000', can_edit: true, can_manage_staff: true, proprietor: null,
  abn: '51824753556', timezone: 'Australia/Brisbane' };
const other = { ...pharma, id: 102, name: 'Different Pharmacy' };
const privateRecord = {
  id: 7, first_name: 'Private synthetic', last_name: 'Nomination', ahpra_number: 'PHA0000000000',
  mobile_number: '0400000000', ahpra_status: 'pending', confirmed_at: null, verified: false, sms_status: 'pending',
  retry_after_seconds: 0, locked_until: null, self_nominated: false, ahpra_note: 'Synthetic note',
};
const statusError = 'We couldn’t load proprietor status.';
const denied = 'You no longer have access to this pharmacy’s proprietor details. If you think this is a mistake, contact the pharmacy’s owner or admin.';
const path = area => `/dashboard/${area}/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101&view=detail&pharmacyId=101`;
const panel = page => page.getByRole('region', { name: 'Proprietor confirmation', exact: true });

async function setup(page, { role = roleUsers.owner, width = 390, mode = 'dark', canEdit = true,
  profiles = [pharma], detail = route => json(route, pharma) } = {}) {
  const trace = { reads: [], writes: [] };
  await page.setViewportSize({ width, height: 930 });
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), mode);
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', ws => ws.close());
  await installApiFixture(page, role, (route, { method, path: routePath }) => {
    if (!['GET', 'OPTIONS'].includes(method) && routePath.includes('/pharmacies/')) {
      trace.writes.push({ method, routePath });
      return json(route, { detail: 'Read-only synthetic scenario' }, 405);
    }
    if (method === 'GET' && routePath.endsWith('/pharmacies/')) {
      return json(route, profiles.map(row => row.id === 101 ? { ...row, can_edit: canEdit } : row));
    }
    if (method === 'GET' && /\/pharmacies\/\d+\/$/.test(routePath)) {
      trace.reads.push(routePath);
      return detail(route, trace.reads.length);
    }
  });
  return trace;
}

test('owner opens the exact nomination fields using the selected pharmacy’s direct action without writing', async ({ page }) => {
  const trace = await setup(page, { profiles: [pharma, other] });
  await page.goto(path('owner'));
  await expect(page.locator('html')).toHaveAttribute('data-ct-theme', 'dark');
  const section = panel(page);
  const action = section.getByRole('button', { name: 'Add proprietor details', exact: true });
  await expect(action).toBeVisible();
  expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(section.getByText(/internal staffing and private drafts remain available/)).toBeVisible();
  await action.focus();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('dialog');
  await expect(editor.getByRole('heading', { name: 'Edit pharmacy', exact: false })).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Pharmacy Name', exact: true })).toHaveValue(pharma.name);
  const self = editor.getByRole('checkbox', { name: 'I am the proprietor pharmacist' });
  await expect(self).toBeFocused();
  await expect(editor.getByRole('textbox', { name: 'Proprietor first name' })).toBeVisible();
  await expect(editor.getByText(/Enter the proprietor details above, then save your changes/)).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Add proprietor details' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(action).toBeFocused();
  expect(trace.reads.length).toBeGreaterThanOrEqual(2); // detail and the existing editor’s exact re-check
  expect([...new Set(trace.reads)]).toEqual([expect.stringContaining('/pharmacies/101/')]);
  expect(trace.writes).toEqual([]);
});

test('temporary owner read failure offers one read-only retry at the same site without status internals', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const trace = await setup(page, { detail: async (route, attempt) => {
    if (attempt === 1) return json(route, { detail: 'Synthetic internal diagnostics' }, 503);
    await pending;
    return json(route, pharma);
  } });
  await page.goto(path('owner'));
  const section = panel(page);
  await expect(section.getByRole('alert')).toHaveText(statusError);
  await expect(section.getByText(/503|Synthetic internal diagnostics/)).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Add proprietor details' })).toHaveCount(0);
  const reload = section.getByRole('button', { name: 'Reload proprietor status' });
  await reload.focus();
  await page.keyboard.press('Enter');
  await expect(section.getByRole('status', { name: 'Loading proprietor confirmation' })).toBeVisible();
  await expect(section.getByRole('heading', { name: 'Proprietor confirmation' })).toBeFocused();
  // A late response must not move the user back after they have navigated on.
  const next = page.getByRole('button', { name: 'Edit details', exact: true });
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  release();
  await expect(section.getByRole('button', { name: 'Add proprietor details' })).toBeVisible();
  await expect(next).toBeFocused();
  expect(trace.reads).toEqual(Array(2).fill(expect.stringContaining('/pharmacies/101/')));
  expect(trace.writes).toEqual([]);
});

for (const [kind, profile] of [['wrong pharmacy', { ...other, proprietor: privateRecord }], ['missing capability', { ...pharma, proprietor: privateRecord, can_edit: undefined }]]) {
  test(`${kind} cannot disclose a nomination, enable edit or expose SMS controls`, async ({ page }) => {
    const trace = await setup(page, { detail: route => json(route, profile) });
    await page.goto(path('owner'));
    const section = panel(page);
    await expect(section.getByRole('alert')).toHaveText(statusError);
    await expect(section.getByRole('button', { name: 'Reload proprietor status' })).toBeVisible();
    await expect(section.getByText(/Private synthetic|PHA0000000000|0400000000/)).toHaveCount(0);
    await expect(section.getByRole('button', { name: /Add proprietor details|Send confirmation SMS|Confirm code|Recheck AHPRA/ })).toHaveCount(0);
    expect(trace.reads).toEqual([expect.stringContaining('/pharmacies/101/')]);
    expect(trace.writes).toEqual([]);
  });
}

test('a read-only organisation pharmacy detail neither sees nor reads the proprietor panel', async ({ page }) => {
  const trace = await setup(page, { role: roleUsers.organization, canEdit: false });
  await page.goto(path('organization'));
  await expect(page.getByRole('heading', { name: 'Smoke Pharmacy', exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Add proprietor details|Edit details/ })).toHaveCount(0);
  expect(trace.reads).toEqual([]);
  expect(trace.writes).toEqual([]);
});

test('later denial of proprietor details leaves the authorized page visible and suppresses retries and controls', async ({ page }) => {
  const trace = await setup(page, { role: roleUsers.organization, detail: route => json(route, { detail: 'Private denial diagnostics' }, 403) });
  await page.goto(path('organization'));
  await expect(page.getByRole('heading', { name: 'Smoke Pharmacy', exact: true })).toBeVisible();
  const section = panel(page);
  await expect(section.getByRole('alert')).toHaveText(denied);
  await expect(section.getByRole('button')).toHaveCount(0);
  expect(trace.reads).toEqual([expect.stringContaining('/pharmacies/101/')]);
  expect(trace.writes).toEqual([]);
});

test('an existing authorized pending nomination keeps its status and controls without sending anything', async ({ page }) => {
  const trace = await setup(page, { detail: route => json(route, { ...pharma, proprietor: privateRecord }) });
  await page.goto(path('owner'));
  const section = panel(page);
  await expect(section.getByText('Proprietor checks are incomplete.')).toBeVisible();
  await expect(section.getByText(/Awaiting SMS confirmation/)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Send confirmation SMS' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Confirm code' })).toBeDisabled();
  await expect(section.getByRole('button', { name: 'Recheck AHPRA' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Add proprietor details' })).toHaveCount(0);
  expect(trace.reads).toEqual([expect.stringContaining('/pharmacies/101/')]);
  expect(trace.writes).toEqual([]);
});

test('the separate delegated route retains its ordinary scoped profile and never enters the proprietor workflow', async ({ page }) => {
  const trace = await setup(page, { role: roleUsers.admin, detail: route => json(route, { ...pharma, can_edit: false }) });
  await page.goto(path('admin/101'));
  await expect(page.getByRole('heading', { name: 'Smoke Pharmacy', exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add proprietor details' })).toHaveCount(0);
  expect(trace.reads).toEqual([expect.stringContaining('/pharmacies/101/')]);
  expect(trace.writes).toEqual([]);
});

test('320px and 130% text retain unclipped recovery and nomination controls', async ({ page }) => {
  await setup(page, { width: 320, detail: (route, attempt) => attempt === 1
    ? json(route, { detail: 'Synthetic outage' }, 503) : json(route, pharma) });
  await page.goto(path('owner'));
  await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
  const section = panel(page);
  const checkButton = async button => {
    await expect(button).toBeVisible();
    const { x, width, height } = await button.boundingBox();
    expect(height).toBeGreaterThanOrEqual(44);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(320);
    const metrics = await button.evaluate(node => ({
      size: parseFloat(getComputedStyle(node).fontSize), scroll: node.scrollWidth, client: node.clientWidth,
    }));
    expect(metrics.size).toBeGreaterThanOrEqual(18);
    expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
  };
  const reload = section.getByRole('button', { name: 'Reload proprietor status' });
  await checkButton(reload);
  await reload.focus();
  await page.keyboard.press('Enter');
  await checkButton(section.getByRole('button', { name: 'Add proprietor details' }));
  await expect(section.getByRole('heading', { name: 'Proprietor confirmation' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

for (const [mode, width] of [['dark', 390], ['light', 1440]]) test(`exact proprietor recovery affordances pass scoped axe at ${width} ${mode}`, async ({ page }) => {
  test.skip(!process.env.CT_P4_AXE_JS, 'Set CT_P4_AXE_JS for local scoped accessibility.');
  await setup(page, { mode, width });
  await page.goto(path('owner'));
  const section = panel(page);
  await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
  await expect(section.getByRole('button', { name: 'Add proprietor details' })).toBeVisible();
  await page.addScriptTag({ path: process.env.CT_P4_AXE_JS });
  const violations = await section.evaluate(async element => (await window.axe.run(element, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
  expect(violations).toEqual([]);
});
