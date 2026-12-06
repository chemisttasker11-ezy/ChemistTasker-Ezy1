import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const shift = {
  id: 51, pharmacy: 101, pharmacy_detail: { id: 101, name: 'Smoke Pharmacy', timezone: 'Australia/Brisbane' },
  visibility: 'PLATFORM', allowed_escalation_levels: ['PLATFORM'], role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  slots: [{ id: 61, date: '2026-12-30', start_time: '09:00:00', end_time: '17:00:00', rate: '65.00' }],
};
const detailHeading = /shift details/i;
const params = '?workspace=internal&pharmacy_id=101';
const owner = '/dashboard/owner';
const shiftDetail = '/shifts/active/51/';
const noShift = 'This shift isn’t available';

async function support(page, role, detail) {
  const trace = { reads: [], writes: [] };
  // No network beyond the isolated Vite app/API fixtures.
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await installApiFixture(page, role, (route, { method, path }) => {
    if (method !== 'GET' && path.includes('/shifts/')) trace.writes.push({ method, path });
    if (method === 'GET' && /\/shifts\/active\/\d+\/$/.test(path)) {
      trace.reads.push(path);
      return detail(route, path, trace.reads.length);
    }
    if (method === 'GET' && path.endsWith('/shifts/active/')) return json(route, []);
  });
  return trace;
}

for (const [area, role, status, width] of [
  [owner, roleUsers.owner, 403, 390],
  ['/dashboard/organization', roleUsers.organization, 404, 1440],
  ['/dashboard/admin/101', roleUsers.admin, 403, 320],
]) {
  test(`${role.username} can return to the same Shift Centre after a ${status} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    const trace = await support(page, role, route => json(route, { detail: 'Synthetic protected response' }, status));
    await page.goto(`${area}/shifts/51${params}`);
    await expect(page.getByRole('heading', { name: detailHeading, exact: true, level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: noShift, exact: true })).toBeVisible();
    await expect(page.getByText('Synthetic protected response')).toHaveCount(0);
    await expect(page.getByText(/check your connection/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /reload shift details|try again|post a shift/i })).toHaveCount(0);
    const back = page.getByRole('link', { name: 'Back to Shift Centre', exact: true });
    await expect(back).toHaveAttribute('href', `${area}/shift-center/active${params}`);
    await back.focus();
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${area}/shift-center/active(?:[?#]|$)`));
    await expect(page.getByRole('heading', { name: 'No active shifts', exact: true })).toBeVisible();
    const active = page.getByRole('tab', { name: 'Active', exact: true });
    await expect(active).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Post a shift', exact: true })).toBeVisible();
    expect(trace.reads).toEqual([expect.stringContaining(shiftDetail)]);
    expect(trace.writes).toEqual([]);
  });
}

test('a transient failure supports one keyboard reload of the same posting and displays the loaded posting', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 960 });
  const trace = await support(page, roleUsers.owner,
    (route, _path, attempt) => attempt === 1 ? json(route, { detail: 'Synthetic transient failure' }, 503) : json(route, shift));
  // The path identifies this standalone posting; return parameters never substitute a different posting.
  await page.goto(`${owner}/shifts/51${params}&shift_id=82`);
  await expect(page.getByRole('heading', { name: 'Shift details didn’t load' })).toBeVisible();
  const retry = page.getByRole('button', { name: 'Reload shift details' });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Smoke Pharmacy', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide candidates', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: detailHeading, exact: true, level: 1 })).toBeInViewport();
  await expect(retry).toHaveCount(0);
  expect(trace.reads).toEqual([expect.stringContaining(shiftDetail), expect.stringContaining(shiftDetail)]);
  expect(trace.writes).toEqual([]);
});

test('pending shift details never flash a create action or present a mismatched response', async ({ page }) => {
  let release;
  const response = new Promise(resolve => { release = resolve; });
  const trace = await support(page, roleUsers.owner, async route => {
    await response;
    return json(route, { ...shift, id: 52, pharmacy_detail: { ...shift.pharmacy_detail, name: 'Unexpected Pharmacy' } });
  });
  await page.goto(`${owner}/shifts/51${params}`);
  await expect(page.getByRole('status', { name: 'Loading shift details' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No active shifts' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Post a shift' })).toHaveCount(0);
  release();
  await expect(page.getByRole('heading', { name: 'Shift details didn’t load' })).toBeVisible();
  await expect(page.getByText('Unexpected Pharmacy')).toHaveCount(0);
  expect(trace.reads).toHaveLength(1);
  expect(trace.writes).toEqual([]);
});

test('malformed links do not read a record and offer the same recovery on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 920 });
  const trace = await support(page, roleUsers.owner, route => json(route, shift));
  await page.goto(`${owner}/shifts/2e3${params}&shift_id=51`);
  await expect(page.getByRole('heading', { name: noShift, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to Shift Centre' })).toHaveAttribute('href', `${owner}/shift-center/active${params}`);
  expect(trace.reads).toEqual([]);
  expect(trace.writes).toEqual([]);
});

for (const [width, mode, status] of [[320, 'light', 403], [1440, 'dark', 503]]) {
  test(`shift detail controls are legible and pass scoped axe at ${width}px (${mode})`, async ({ page }) => {
    test.skip(!process.env.CT_P4_AXE_JS, 'Use CT_P4_AXE_JS for local scoped accessibility.');
    await page.setViewportSize({ width, height: 960 });
    await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), mode);
    await support(page, roleUsers.owner, route => json(route, { detail: 'Synthetic error' }, status));
    await page.goto(`${owner}/shifts/51${params}`);
    await expect(page.locator('html')).toHaveAttribute('data-ct-theme', mode);
    const scoped = page.locator('main');
    await expect(scoped.getByRole('heading', { name: status === 403 ? noShift : 'Shift details didn’t load' })).toBeVisible();
    const back = scoped.getByRole('link', { name: 'Back to Shift Centre' });
    const box = await back.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.addScriptTag({ path: process.env.CT_P4_AXE_JS });
    const violations = await page.evaluate(async () => (await window.axe.run('main', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
    expect(violations).toEqual([]);
  });
}
