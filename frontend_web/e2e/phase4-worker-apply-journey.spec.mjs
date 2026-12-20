import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const shiftId = 825;
const pharmacyName = 'Synthetic Northbank Pharmacy';
const cases = [
  { role: 'otherstaff', target: 'public', roleNeeded: 'TECHNICIAN', width: 320, height: 820, scale: 165, theme: 'light' },
  { role: 'pharmacist', target: String(shiftId), roleNeeded: 'PHARMACIST', width: 1440, height: 900, scale: 100, theme: 'dark' },
];
const baseline = process.env.CT_APPLY_BASELINE === '1';
const list = results => ({ results, count: results.length, next: null, previous: null });
const name = 'Select shift at Synthetic Northbank Pharmacy, Fri, 15 Jan 2027, 9:00 AM – 3:00 PM';
const second = 'Select shift at Synthetic Northbank Pharmacy, Fri, 22 Jan 2027, 11:00 AM – 5:00 PM';
const slot = (id, day, start, end) => ({ id, date: `2027-01-${day}`, start_time: start + ':00', end_time: end + ':00', rate: '65.00' });

async function capture(page, subject, info, label) {
  if (!process.env.CT_APPLY_CAPTURE) return;
  await page.evaluate(() => document.fonts.ready);
  await subject.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath(label + '.png'), animations: 'disabled' });
}

for (const c of cases) {
  test(`${c.role} can select and apply for just one date without a booking at ${c.width}`, async ({ page, baseURL }, info) => {
    const publicBoard = c.target === 'public';
    const destination = `/dashboard/${c.role}/shifts/${c.target}` + (publicBoard ? '?workspace=platform' : '');
    const record = {
      id: shiftId, role_needed: c.roleNeeded, visibility: 'PLATFORM',
      eligibility: { eligible: true }, employment_type: 'LOCUM', fixed_rate: '65.00', rate_type: 'FIXED',
      pharmacy_detail: { id: 99, name: pharmacyName, suburb: 'Redcliffe', state: 'QLD', timezone: 'Australia/Brisbane' },
      slots: [slot(826, '15', '09:00', '15:00'), slot(827, '22', '11:00', '17:00')],
    };
    const user = { ...roleUsers[c.role], memberships: [], verified: true };
    const intentPath = `/api/v1/${publicBoard ? 'public-shifts' : 'shifts'}/${shiftId}/express_interest/`;
    const interestReads = [], submissions = [], unexpectedWrites = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let accepted = false;

    await page.setViewportSize({ width: c.width, height: c.height });
    await page.clock.setFixedTime(new Date('2026-12-06T05:00:00Z'));
    await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), c.theme);
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL).origin
      ? route.fallback() : route.abort());
    await installApiFixture(page, user, async (route, { path, method, url }) => {
      if (method === 'POST' && path === intentPath) {
        submissions.push(route.request().postDataJSON());
        await gate;
        accepted = true;
        return json(route, { id: 701, shift: shiftId, slot: 826 }, 201);
      }
      if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
        unexpectedWrites.push([method, path]);
        return json(route, {}, 405);
      }
      if (path === `/api/v1/shifts/${shiftId}/`) return json(route, record);
      if (path === '/api/v1/public-shifts/') return json(route, list([record]));
      if (path === '/api/v1/shift-interests/') {
        interestReads.push(url.searchParams.get('user'));
        return json(route, list(accepted ? [{ id: 701, shift: shiftId, slot: 826, user: user.id }] : []));
      }
    });
    await page.goto(destination);
    if (c.scale !== 100) await page.addStyleTag({ content: `html { font-size: ${c.scale}% !important; }` });
    const expand = page.getByRole('button', { name: 'Read More & Shift Breakdown', exact: true });
    const checks = page.getByRole('checkbox');
    const apply = page.getByRole('button', { name: 'Apply for selected slots', exact: true });
    const select = (label, index) => baseline ? checks.nth(index) : page.getByRole('checkbox', { name: label, exact: true });

    try {
      await expect(page.getByRole('heading', { name: pharmacyName, exact: true })).toBeVisible();
      await expand.press('Enter');
      await expect(checks).toHaveCount(2);
      if (baseline) {
        await expect(checks.first()).toHaveAccessibleName('');
        await expect(checks.last()).toHaveAccessibleName('');
      } else {
        await expect(select(name, 0)).toHaveAccessibleName(name);
        await expect(select(second, 1)).toHaveAccessibleName(second);
      }
      await expect(select(name, 0)).not.toBeChecked();
      await expect(select(second, 1)).not.toBeChecked();
      expect(submissions).toEqual([]);
      await capture(page, select(name, 0), info, 'healthy-expanded');
      const breakdownHeading = page.getByText('Shift Breakdown', { exact: true });
      if (process.env.CT_APPLY_CAPTURE) {
        await breakdownHeading.locator('..').screenshot({ path: info.outputPath('breakdown-heading.png'), animations: 'disabled' });
      }
      const breakdownLayout = await breakdownHeading.evaluate(heading => {
        const row = heading.parentElement;
        const box = row.getBoundingClientRect();
        const elements = Array.from(row.children, item => item.getBoundingClientRect());
        const badge = row.querySelector('.MuiChip-root');
        const label = badge.querySelector('.MuiChip-label');
        return {
          borderOverflow: Math.max(...elements.map(rect => Math.max(box.left - rect.left, rect.right - box.right))),
          hiddenLabel: label.scrollWidth > label.clientWidth,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(breakdownLayout.borderOverflow, 'All Shift Breakdown items fit inside the header').toBeLessThanOrEqual(1);
      expect(breakdownLayout.hiddenLabel, 'The shift-selection label is not clipped').toBe(false);
      expect(breakdownLayout.pageOverflow, 'No horizontal page scrolling').toBeLessThanOrEqual(1);

      if (process.env.CT_APPLY_AXE) {
        await page.addScriptTag({ path: process.env.CT_APPLY_AXE });
        const violations = await checks.first().evaluate(async elm => (await window.axe.run(elm, {
          runOnly: { type: 'rule', values: ['label'] },
        })).violations.map(issue => issue.id));
        expect(violations).toEqual(baseline ? ['label'] : []);
      }

      await select(name, 0).press('Space');
      await expect(select(name, 0)).toBeFocused();
      await expect(select(name, 0)).toBeChecked();
      await expect(select(second, 1)).not.toBeChecked();
      await capture(page, select(name, 0), info, 'keyboard-selected');
      await apply.press('Enter');
      await expect.poll(() => submissions).toEqual([{ slot_ids: [826] }]);
      // The selection stays local until the server replies; do not show that we applied early.
      await expect(page.getByText('Applied', { exact: true })).toHaveCount(0);
      if (!publicBoard) await expect(apply).toBeDisabled();
      release();
      await expect(page.getByText('Applied', { exact: true })).toHaveCount(1);
      await expect(select(second, 1)).toBeEnabled();
      await expect(select(second, 1)).not.toBeChecked();
      await capture(page, select(name, 0), info, 'applied');
      if (publicBoard) {
        await page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab', { name: 'Interested', exact: true }).press('Enter');
        await expect(page.getByRole('heading', { name: pharmacyName, exact: true })).toBeVisible();
        const breakdown = expand.or(page.getByRole('button', { name: 'Hide Details', exact: true }));
        await expect(breakdown).toBeVisible();
        if (await expand.isVisible()) await expand.press('Enter');
        await expect(page.getByText(baseline ? 'Friday, 15 January' : 'Fri, 15 Jan 2027', { exact: true })).toBeVisible();
        await expect(checks).toHaveCount(0);
        await expect(page.getByText('Applied', { exact: true })).toHaveCount(1);
        await expect(page.getByText(baseline ? 'Friday, 22 January' : 'Fri, 22 Jan 2027', { exact: true })).toHaveCount(0);
      }
      const readsBeforeReload = interestReads.length;
      await page.reload();
      if (c.scale !== 100) await page.addStyleTag({ content: `html { font-size: ${c.scale}% !important; }` });
      if (await page.getByRole('button', { name: 'Hide Details', exact: true }).count() === 0) await expand.press('Enter');
      await expect(page.getByText('Applied', { exact: true })).toHaveCount(1);
      await expect.poll(() => interestReads.length).toBeGreaterThan(readsBeforeReload);
      expect(interestReads.every(id => String(id) === String(user.id))).toBe(true);
      expect(submissions).toEqual([{ slot_ids: [826] }]);
      expect(unexpectedWrites).toEqual([]);
    } finally {
      release();
    }
  });
}
