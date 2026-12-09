import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { financeApi } from './support/financeFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const id = 48;
const raw = 'Fixture diagnostic must never render';
const baseline = process.env.CT_FINANCE_BASELINE === '1';
const axe = process.env.CT_AXE_PATH;
const legacy = {
  id, external: true, status: 'paid', issuer_first_name: 'Avery',
  issuer_last_name: 'Test', invoice_date: '2026-12-01', due_date: '2026-12-15',
  custom_bill_to_name: 'Fixture Clinic', line_items: [{
    id: 1, description: 'Locum shift', quantity: '1.00', unit_price: '125.00', total: '125.00',
  }],
};
const contexts = [
  { actor: 'pharmacist', segment: 'pharmacist', kind: 'invoices', width: 320, theme: 'light', font: 175 },
  { actor: 'organization', segment: 'organization', kind: 'received-invoices', width: 1440, theme: 'dark', font: 100 },
];

async function wire(page, baseURL, c, { managed, older }) {
  const reads = [], writes = [];
  let managedCount = 0, legacyCount = 0;
  const fallback = c.actor === 'pharmacist' ? financeApi() : reviewApi();
  await page.setViewportSize({ width: c.width, height: 960 });
  await page.emulateMedia({ colorScheme: c.theme, reducedMotion: 'reduce' });
  await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), c.theme);
  await page.route('**/*', r => new URL(r.request().url()).origin === new URL(baseURL).origin ? r.continue() : r.abort());
  await installApiFixture(page, roleUsers[c.actor], async (route, ctx) => {
    if (ctx.method === 'POST' && ctx.path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (ctx.method !== 'GET' && !ctx.path.endsWith('/users/token/refresh/')) {
      writes.push([ctx.method, ctx.path]);
      return json(route, { detail: 'Unexpected mutation' }, 400);
    }
    const managedPath = ctx.path.match(/\/finance\/(invoices|received-invoices)\/(\d+)\/$/);
    if (managedPath) {
      reads.push([managedPath[1], Number(managedPath[2])]);
      expect(managedPath.slice(1)).toEqual([c.kind, String(id)]);
      const status = managed[Math.min(managedCount++, managed.length - 1)];
      return json(route, { detail: raw }, status);
    }
    const legacyPath = ctx.path.match(/^\/api\/v1\/invoices\/(\d+)\/$/);
    if (legacyPath) {
      reads.push(['legacy', Number(legacyPath[1])]);
      expect(legacyPath[1]).toBe(String(id));
      const status = older[Math.min(legacyCount++, older.length - 1)];
      return json(route, status === 200 ? legacy : { detail: raw }, status);
    }
    return fallback(route, ctx);
  });
  return { reads, writes };
}

async function open(page, c) {
  const scope = c.actor === 'organization' ? '?workspace=internal&pharmacy_id=101' : '';
  await page.goto(`/dashboard/${c.segment}/invoice/${id}${scope}`);
  await page.addStyleTag({ content: `html { font-size: ${c.font}% !important; }` });
}

async function capture(page, info, label, { target, accessibility = true } = {}) {
  if (target && accessibility && axe) {
    if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: axe });
    const scope = await target.evaluate(node => window.axe.run(node)
      .then(result => result.violations.map(v => [v.id, v.nodes.map(n => n.target)])));
    expect(scope).toEqual([]);
  }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(label + '.png'), animations: 'disabled' });
}

for (const c of contexts) {
  test(`${c.actor} unavailable invoice returns to the same list without repeating the read`, async ({ page, baseURL }, info) => {
    const direct = c.actor === 'pharmacist';
    const audit = await wire(page, baseURL, c, { managed: [direct ? 403 : 404], older: [410] });
    await open(page, c);
    const alert = page.locator('[data-ct-state="error"]');
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('heading')).toHaveText(baseline ? /can't load right now/ : 'Invoice unavailable');
    await expect(page.getByText(raw)).toHaveCount(0);
    await capture(page, info, 'terminal', { target: alert, accessibility: !baseline });
    if (!baseline) await expect(alert.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
    const back = baseline ? page.getByRole('main').getByRole('button', { name: 'Invoices', exact: true })
      : alert.getByRole('button', { name: 'Back to invoices', exact: true });
    if (!baseline) expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await back.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/dashboard/${c.segment}/invoice(?:[?#].*)?$`));
    await expect(page.getByRole('heading', { name: direct ? 'Your invoices' : 'Received invoices', exact: true })).toBeVisible();
    if (!baseline && !direct) expect(new URL(page.url()).searchParams.get('pharmacy_id')).toBe('101');
    expect(audit.reads).toEqual(direct ? [[c.kind, id]] : [[c.kind, id], ['legacy', id]]);
    expect(audit.writes).toEqual([]);
  });

  test(`${c.actor} temporary failure retries only the same invoice and shows the unchanged paid design`, async ({ page, baseURL }, info) => {
    const direct = c.actor === 'pharmacist';
    const audit = await wire(page, baseURL, c, {
      managed: direct ? [503, 404] : [404], older: direct ? [200] : [503, 200],
    });
    await open(page, c);
    const alert = page.locator('[data-ct-state="error"]');
    await expect(alert.getByRole('heading')).toHaveText(baseline ? /can't load right now/ : 'This invoice didn’t load');
    await expect(page.getByText(raw)).toHaveCount(0);
    await capture(page, info, 'transient', { target: alert, accessibility: !baseline });
    const retry = alert.getByRole('button', { name: 'Try again', exact: true });
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await retry.press('Enter');
    await expect(page.getByRole('heading', { name: /Invoice #48/ })).toBeVisible();
    await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
    if (direct) await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue('Locum shift');
    else await expect(page.getByText('Locum shift', { exact: true })).toBeVisible();
    // Compare the healthy design without the intentional recovery focus change.
    await page.evaluate(() => document.activeElement?.blur());
    await capture(page, info, 'healthy');
    expect(audit.reads).toEqual(direct
      ? [[c.kind, id], [c.kind, id], ['legacy', id]]
      : [[c.kind, id], ['legacy', id], [c.kind, id], ['legacy', id]]);
    expect(audit.writes).toEqual([]);
  });
}

for (const c of contexts) {
  test(`${c.actor} expired session returns to sign-in with the exact invoice destination`, async ({ page, baseURL }) => {
    const audit = await wire(page, baseURL, c, { managed: [401], older: [] });
    await open(page, c);
    await expect(page).toHaveURL(/\/login\?/);
    const login = new URL(page.url());
    const originalScope = c.actor === 'organization' ? '?workspace=internal&pharmacy_id=101' : '';
    expect(login.searchParams.get('next')).toBe(`/dashboard/${c.segment}/invoice/${id}${originalScope}`);
    expect(login.searchParams.get('sessionEnded')).toBe('1');
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
    await expect(page.getByText(raw)).toHaveCount(0);
    // The shared client replays the exact GET once after existing cookie refresh,
    // then runs the normal expired-session flow. It never tries the legacy read.
    expect(audit.reads).toEqual([[c.kind, id], [c.kind, id]]);
    expect(audit.writes).toEqual([]);
  });
}
