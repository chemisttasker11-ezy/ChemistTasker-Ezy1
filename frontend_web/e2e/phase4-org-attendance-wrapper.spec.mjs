import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const path = '/dashboard/organization/attendance-reviews';
const sydney = { id: 101, name: 'Sydney Night Pharmacy', state: 'NSW', organization: 301, resolved_timezone: 'Australia/Sydney' };
const brisbane = { id: 102, name: 'Brisbane River Pharmacy', state: 'QLD', organization: 301, resolved_timezone: 'Australia/Brisbane' };
const role = {
  ...roleUsers.organization,
  memberships: roleUsers.organization.memberships.map(membership => ({
    ...membership, capabilities: ['manage_roster'], pharmacies: [sydney, brisbane],
  })),
};
const row = {
  provisional_id: 72, session_id: 82, worker_id: 18, worker_name: 'Overnight Cover Worker',
  worker_email: 'cover@example.test', source_pharmacy_name: brisbane.name,
  started_at: '2026-12-03T11:00:00Z', ended_at: '2026-12-03T14:30:00Z',
  cover_type: 'CROSS_SITE_ORG', status: 'PENDING',
};

async function install(page, baseURL, { denySydney = false } = {}) {
  const reads = [], mutations = [];
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
    ? route.continue() : route.abort());
  await installApiFixture(page, role, (route, { method, path: api, url }) => {
    // The shell mints a WebSocket ticket on boot. Disable that connection in
    // this fixture; refresh and ticket are not attendance/workforce mutations.
    if (method === 'POST' && api === '/api/v1/users/ws-ticket/') return json(route, {}, 503);
    if (method !== 'GET' && api !== '/api/v1/users/token/refresh/') {
      mutations.push([method, api]);
      return json(route, { detail: 'Unexpected mutation' }, 400);
    }
    if (api.endsWith('/pharmacies/')) return json(route, [sydney, brisbane]);
    if (api.endsWith('/attendance/manager/pending/')) {
      const pharmacy = url.searchParams.get('pharmacy_id');
      reads.push(pharmacy);
      if (pharmacy === String(sydney.id)) {
        return denySydney ? json(route, { detail: 'BACKEND_DENIED_SHOULD_NOT_RENDER' }, 403) : json(route, [row]);
      }
      if (pharmacy === String(brisbane.id)) return json(route, []);
      return json(route, { detail: 'Unexpected scope' }, 422);
    }
  });
  return { reads, mutations };
}

async function checkAxe(page, selector) {
  if (!process.env.CT_AXE_PATH) return;
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_AXE_PATH });
  const violations = await page.evaluate(target => window.axe.run(target)
    .then(report => report.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))), selector);
  console.log(JSON.stringify({ selector, axeViolations: violations }));
  expect(violations).toEqual([]);
}

test.use({ timezoneId: 'Australia/Brisbane', locale: 'en-AU' });

for (const { width, theme, font } of [
  { width: 320, theme: 'light', font: '175%' },
  { width: 390, theme: 'dark', font: '100%' },
  { width: 1440, theme: 'light', font: '100%' },
]) {
  test(`organisation roster authority shows only the selected pharmacy at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: theme });
    const { reads, mutations } = await install(page, baseURL);
    await page.goto(path);
    await page.addStyleTag({ content: `html { font-size: ${font} !important; }` });
    const heading = page.getByRole('heading', { name: 'Attendance approvals', level: 1 });
    const queue = page.getByRole('heading', { name: 'Hours needing attention', level: 2 });
    const pharmacy = page.getByRole('combobox', { name: 'Pharmacy' });
    const article = page.getByRole('article', { name: row.worker_name });
    const rosterLink = page.getByRole('link', { name: 'Open rostered timesheets' });
    const empty = page.getByRole('heading', { name: 'Nothing to approve' });

    await expect(heading).toBeVisible();
    await expect(queue).toBeVisible();
    if (width === 1440) await expect(page.getByRole('navigation', { name: 'Dashboard pages' }).getByRole('button', { name: 'Attendance approvals', exact: true })).toBeVisible();
    await expect(pharmacy).toContainText(sydney.name);
    await expect(article.getByRole('heading', { name: row.worker_name, level: 3 })).toBeVisible();
    await expect(article.getByText('Ready to review')).toBeVisible();
    await expect(article.getByText('Cover from your organisation')).toBeVisible();
    await expect(article).toContainText(/Thu, 3 Dec 2026.*10:00.*AEDT.*Fri, 4 Dec 2026.*1:30.*AEDT/);
    await expect(page.getByText('Pharmacy local time', { exact: true })).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(rosterLink).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=101');
    for (const name of ['Clock times', 'Approve', 'Reject']) {
      const action = article.getByRole('button', { name, exact: true });
      await expect(action).toBeEnabled();
      const box = await action.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    }
    const geometry = await heading.evaluate(element => ({
      scrollWidth: document.documentElement.scrollWidth,
      theme: getComputedStyle(element).getPropertyValue('--ct-text-primary').trim(),
      font: getComputedStyle(element).fontFamily,
    }));
    expect(geometry.scrollWidth).toBeLessThanOrEqual(width + 1);
    expect(geometry.font).toContain('Outfit');
    expect(geometry.theme).toBe(theme === 'dark' ? '#EAF1FF' : '#06123A');
    console.log(JSON.stringify({ width, font, theme, geometry }));
    if (process.env.CT_ORG_ATTENDANCE_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`organisation-attendance-${width}-${theme}-pending.png`), animations: 'disabled', fullPage: true });
    }

    await checkAxe(page, 'article[aria-label="Overnight Cover Worker"]');
    await pharmacy.press('Enter');
    await page.getByRole('option', { name: brisbane.name }).press('Enter');
    await expect(pharmacy).toContainText(brisbane.name);
    await expect(empty).toBeVisible();
    await expect(article).toHaveCount(0);
    await expect(rosterLink).toHaveAttribute('href', '/dashboard/workforce/timesheets?pharmacy_id=102');
    expect(reads).toEqual(['101', '102']);
    expect(mutations).toEqual([]);
    if (process.env.CT_ORG_ATTENDANCE_SHOTS) {
      await page.screenshot({ path: testInfo.outputPath(`organisation-attendance-${width}-${theme}-empty.png`), animations: 'disabled', fullPage: true });
    }
    await checkAxe(page, '[data-ct-state="empty"]');
    await rosterLink.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/workforce\/timesheets\?pharmacy_id=102$/);
    await expect(page.getByRole('heading', { name: 'Timesheets', level: 1 })).toBeVisible();
    expect(mutations).toEqual([]);
  });
}

test('the organisation wrapper keeps loss of attendance access distinct from a genuine empty queue', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { reads, mutations } = await install(page, baseURL, { denySydney: true });
  await page.goto(`${path}?pharmacy_id=101`);
  await expect(page.getByRole('heading', { name: 'Attendance access is unavailable' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nothing to approve' })).toHaveCount(0);
  await expect(page.getByRole('article', { name: row.worker_name })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Pharmacy' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open rostered timesheets' })).toHaveCount(0);
  await expect(page.getByText('BACKEND_DENIED_SHOULD_NOT_RENDER')).toHaveCount(0);
  expect(reads).toEqual(['101']);
  if (process.env.CT_ORG_ATTENDANCE_SHOTS) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: testInfo.outputPath('organisation-attendance-390-dark-denied.png'), animations: 'disabled', fullPage: true });
  }
  await checkAxe(page, '[data-ct-state="error"]');
  await expect(page.getByRole('heading', { name: 'Attendance access is unavailable', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Open dashboard', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/organization(?:\/overview)?$/);
  expect(mutations).toEqual([]);
});
