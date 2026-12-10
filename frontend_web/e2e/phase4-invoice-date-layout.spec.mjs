import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { financeApi } from './support/financeFixture.mjs';

const id = 48;
const cases = [
  { width: 320, text: 175, theme: 'light', stacked: true },
  { width: 390, text: 100, theme: 'light', stacked: false },
  { width: 1440, text: 100, theme: 'dark', stacked: false },
];
const legacy = {
  id, external: true, status: 'paid', issuer_first_name: 'Avery', issuer_last_name: 'Test',
  invoice_date: '2026-12-01', due_date: '2026-12-15', custom_bill_to_name: 'Fixture Clinic',
  line_items: [{ id: 1, description: 'Locum shift', quantity: '1.00', unit_price: '125.00', total: '125.00' }],
};

for (const c of cases) {
  test(`issuer native dates stay complete at ${c.width}px and ${c.text}% text`, async ({ page, baseURL, browserName }, info) => {
    const reads = [], writes = [];
    const fallback = financeApi();
    await page.setViewportSize({ width: c.width, height: 960 });
    await page.emulateMedia({ colorScheme: c.theme, reducedMotion: 'reduce' });
    await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), c.theme);
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(baseURL).origin ? r.continue() : r.abort());
    await installApiFixture(page, roleUsers.pharmacist, async (route, ctx) => {
      if (ctx.method === 'POST' && ctx.path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
      if (ctx.method !== 'GET' && !ctx.path.endsWith('/users/token/refresh/')) {
        writes.push([ctx.method, ctx.path]);
        return json(route, { detail: 'Unexpected mutation' }, 400);
      }
      if (ctx.path === `/api/v1/finance/invoices/${id}/`) { reads.push('managed'); return json(route, {}, 404); }
      if (ctx.path === `/api/v1/invoices/${id}/`) { reads.push('legacy'); return json(route, legacy); }
      return fallback(route, ctx);
    });

    await page.goto(`/dashboard/pharmacist/invoice/${id}`);
    await page.addStyleTag({ content: `html { font-size: ${c.text}% !important; }` });
    const dates = page.getByRole('region', { name: 'Dates', exact: true });
    const invoice = dates.getByLabel('Invoice date', { exact: true });
    const due = dates.getByLabel('Due date', { exact: true });
    await expect(invoice).toHaveAttribute('type', 'date');
    await expect(due).toHaveAttribute('type', 'date');
    await expect(invoice).toHaveValue('2026-12-01');
    await expect(due).toHaveValue('2026-12-15');
    await page.evaluate(() => document.fonts.ready);
    await dates.screenshot({ path: info.outputPath('dates.png'), animations: 'disabled' });

    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      const probe = [];
      for (const field of [invoice, due]) {
        const inputId = await field.getAttribute('id');
        const { result } = await cdp.send('Runtime.evaluate', { expression: `document.getElementById(${JSON.stringify(inputId)})` });
        const { node } = await cdp.send('DOM.describeNode', { objectId: result.objectId, depth: -1, pierce: true });
        const nodes = (n) => [n, ...(n.children ?? []).flatMap(nodes), ...(n.shadowRoots ?? []).flatMap(nodes)];
        const byPseudo = new Map(nodes(node).filter(n => n.attributes?.includes('pseudo')).map(n => [n.attributes[n.attributes.indexOf('pseudo') + 1], n.backendNodeId]));
        const bounds = async (pseudo) => {
          const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: byPseudo.get(pseudo) });
          return [Math.min(...[0, 2, 4, 6].map(i => model.border[i])), Math.max(...[0, 2, 4, 6].map(i => model.border[i]))];
        };
        const edit = await bounds('-webkit-datetime-edit');
        const year = await bounds('-webkit-datetime-edit-year-field');
        const picker = await bounds('-webkit-calendar-picker-indicator');
        probe.push({ edit, year, picker });
        expect(year[0]).toBeGreaterThanOrEqual(edit[0]);
        expect(year[1]).toBeLessThanOrEqual(edit[1] + 0.5);
        expect(year[1]).toBeLessThanOrEqual(picker[0] + 0.5);
      }
      await cdp.detach();
      console.log('Native date geometry:', JSON.stringify({ ...c, probe }));
    }

    const [firstBox, dueBox, cardBox] = await Promise.all([invoice.boundingBox(), due.boundingBox(), dates.boundingBox()]);
    for (const { x, width } of [firstBox, dueBox]) {
      expect(x).toBeGreaterThanOrEqual(cardBox.x);
      expect(x + width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 0.5);
    }
    if (c.stacked) expect(dueBox.y).toBeGreaterThanOrEqual(firstBox.y + firstBox.height);
    else expect(Math.abs(firstBox.y - dueBox.y)).toBeLessThan(1);

    if (process.env.CT_AXE_PATH) {
      await page.addScriptTag({ path: process.env.CT_AXE_PATH });
      expect(await dates.evaluate(node => window.axe.run(node).then(result => result.violations.map(v => v.id)))).toEqual([]);
    }

    await invoice.focus();
    await expect(invoice).toBeFocused();
    // Native date controls keep their own keyboard segments and ISO local date value.
    await invoice.press('ArrowUp');
    expect(await invoice.inputValue()).not.toBe('2026-12-01');
    await invoice.fill('2026-12-02');
    await expect(invoice).toHaveValue('2026-12-02');
    await expect(due).toHaveValue('2026-12-15');
    await expect.poll(() => reads).toEqual(['managed', 'legacy']);
    expect(writes).toEqual([]);
  });
}
