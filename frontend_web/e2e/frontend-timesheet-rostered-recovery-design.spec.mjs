import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const readPath = '/workforce/timesheets/11/';
const pharmacy = { id: 101, name: 'Sydney Night Pharmacy', timezone: 'Australia/Sydney' };
const worker = { id: 71, name: 'Christopher Montgomery' };
const timezone = 'Australia/Sydney';
const day = {
  date: '2026-11-24', assignment_id: 23, session_id: null,
  rostered_start: '2026-11-24T22:00:00+11:00', rostered_end: '2026-11-25T06:00:00+11:00',
  actual_start: null, actual_end: null, worked_minutes: 0, planned_break_minutes: 30, recorded_break_minutes: 0,
};
const detail = {
  id: 11, worker, pharmacy, status: 'NEEDS_REVIEW', period_status: 'OPEN', period_timezone: timezone,
  revision_number: 3, needs_rebuild: false, worked_minutes: 0,
  rostered_minutes: 480, planned_break_minutes: 30, recorded_break_minutes: 0, contracted_minutes: null,
  approved_leave_minutes: 0, reviewed_minutes: 0, blocking_checks: 0, warning_checks: 0,
  comments_count: 0, comments: [], checks: [], period_start: '2026-11-23', period_end: '2026-11-29',
  snapshot: { period: { timezone }, days: [day], leave: [] },
};
const manager = { ...roleUsers.admin, admin_assignments: roleUsers.admin.admin_assignments.map(row => ({
  ...row, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER'],
})) };
const cases = [
  { width: 320, theme: 'light', font: '175%' },
  { width: 390, theme: 'dark', font: '100%' },
  { width: 1440, theme: 'light', font: '100%' },
];

test.use({ timezoneId: 'Australia/Brisbane' });

for (const { width, theme, font } of cases) {
  test(`rostered recovery decision at ${width}px ${theme}`, async ({ page }, testInfo) => {
    const writes = [];
    await page.setViewportSize({ width, height: 940 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), theme);
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(testInfo.project.use.baseURL).origin ? r.continue() : r.abort());
    await installApiFixture(page, manager, async (route, { method, path }) => {
      if (method === 'GET' && path.endsWith('/pharmacies/')) return json(route, [pharmacy]);
      if (method === 'GET' && path.endsWith(readPath)) return json(route, detail);
      if (method === 'GET' && path.endsWith(`${readPath}correction-requests/`)) {
        return json(route, { timesheet_id: 11, contexts: [], requests: [] });
      }
      if (method !== 'GET' && (path.includes('/attendance/') || path.includes('/workforce/timesheets/'))) {
        writes.push([method, path]);
        return json(route, { detail: 'Fixture disallows writes' }, 400);
      }
    });
    await page.goto('/dashboard/workforce/timesheets?timesheet=11');
    await page.addStyleTag({ content: `html { font-size: ${font} !important; }` });
    await expect(page.getByText('Version 3', { exact: true })).toBeVisible();
    const entry = page.getByRole('button', { name: 'Use rostered times', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Use rostered times', exact: true });
    await entry.press('Enter');
    await expect(dialog).toContainText(/Nov 24, 2026.*10:00 PM/);
    await expect(dialog).toContainText(/Nov 25, 2026.*6:00 AM/);
    await expect(dialog).toContainText(/No attendance session was recorded/);
    await expect(dialog).toContainText(/Recorded breaks are preserved/);
    await expect(dialog).toContainText(/Planned breaks are not added as actual breaks/);
    const confirm = dialog.getByRole('checkbox', { name: /confirmed with the worker/ });
    const reason = dialog.getByRole('textbox', { name: 'Reason for recovery' });
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    const save = dialog.getByRole('button', { name: 'Save rostered hours' });
    await expect(save).toBeDisabled();
    await expect(confirm).not.toBeChecked();
    await expect(reason).toHaveValue('');
    await expect.poll(() => dialog.evaluate(el => Number(getComputedStyle(el.parentElement).opacity))).toBe(1);
    if (process.env.CT_ATTENDANCE_SHOTS) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`recovery-${width}-${theme}.png`), animations: 'disabled' });
    }
    const geometry = await dialog.evaluate(el => {
      const content = el.querySelector('.MuiDialogContent-root');
      const actions = el.querySelector('.MuiDialogActions-root');
      const boxes = [...actions.querySelectorAll('button')].map(x => ({ width: x.offsetWidth, height: x.offsetHeight }));
      return {
        width: el.clientWidth, scrollWidth: el.scrollWidth, content: content.clientWidth,
        contentScroll: content.scrollWidth, actions: actions.clientWidth, actionScroll: actions.scrollWidth,
        boxes, theme: document.documentElement.dataset.ctTheme,
      };
    });
    console.log(JSON.stringify({ width, font, theme, geometry }));
    expect(geometry.theme).toBe(theme);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.contentScroll).toBeLessThanOrEqual(geometry.content + 1);
    expect(geometry.actionScroll).toBeLessThanOrEqual(geometry.actions + 1);
    if (width < 600) for (const box of geometry.boxes) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeLessThanOrEqual(86);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    if (width < 600) {
      await expect(dialog.getByText('Pharmacy local time', { exact: true })).toBeVisible();
      const facts = await dialog.locator('.recovery-times').evaluate(el => {
        const caption = el.querySelector('.recovery-time-caption');
        const luminance = value => {
          const channels = value.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(x => Number(x) / 255);
          const [r, g, b] = channels.map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
          return r * 0.2126 + g * 0.7152 + b * 0.0722;
        };
        const style = getComputedStyle(el);
        const background = style.backgroundColor.match(/\d+(?:\.\d+)?/g).map(Number);
        const base = getComputedStyle(el.closest('[role="dialog"]')).backgroundColor.match(/\d+(?:\.\d+)?/g).map(Number);
        const alpha = background[3] ?? 1;
        const bg = luminance(`rgb(${background.slice(0, 3).map((channel, ix) => Math.round(alpha * channel + (1 - alpha) * base[ix])).join(',')})`);
        const ratio = fg => (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        return { time: ratio(luminance(style.color)), label: ratio(luminance(getComputedStyle(caption).color)), mode: bg < 0.25 ? 'dark' : 'light' };
      });
      console.log(JSON.stringify({ width, contrast: facts }));
      expect(facts.mode).toBe(theme);
      expect(facts.time).toBeGreaterThanOrEqual(4.5);
      expect(facts.label).toBeGreaterThanOrEqual(4.5);
    }
    if (process.env.CT_AXE_PATH) {
      await page.addScriptTag({ path: process.env.CT_AXE_PATH });
      const violations = await page.evaluate(() => window.axe.run('.MuiDialog-root:has(.recovery-context)')
        .then(report => report.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.target) }))));
      expect(violations).toEqual([]);
    }
    await reason.fill('Checked evidence with the worker.');
    await expect(save).toBeDisabled();
    await confirm.press('Space');
    await expect(save).toBeEnabled();
    await cancel.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(entry).toBeFocused();
    await expect(page.getByText('Version 3', { exact: true })).toBeVisible();
    expect(writes).toEqual([]);
  });
}
