import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

const site = { id: 155, name: 'Harbourview Community Pharmacy and Wellness Centre', timezone: 'Australia/Brisbane' };
const actor = {
  id: 91, username: 'manager-visual-only', first_name: 'Morgan', last_name: 'Taylor',
  email: 'synthetic-manager@example.test', role: 'PHARMACY_MANAGER', is_mobile_verified: true,
  memberships: [{ id: 551, pharmacy_id: site.id, pharmacy_name: site.name, role: 'CONTACT', status: 'ACCEPTED', is_active: true }],
  pharmacies: [site],
  admin_assignments: [{
    id: 911, pharmacy_id: site.id, pharmacy_name: site.name, admin_level: 'ROSTER_MANAGER',
    capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'], is_active: true,
  }],
};
const names = ['Avery Jordan-Montgomery', 'Blair Counter', 'Chris Chen', 'Drew Valley', 'Ellis Zaman'];
const roles = ['PHARMACIST', 'TECHNICIAN', 'PHARMACIST', 'INTERN', 'ASSISTANT'];
const week = '2026-11-30';
const days = [week, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const expectedPath = '/dashboard/admin/155/manage-pharmacies/roster';

async function openRoster(page, info, { width, mode, draft = false, enlarged = false, staffMatrix = false, workspaceCase = null }) {
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-03T02:00:00Z'));
  await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), mode);
  const staff_view = names.map((worker_name, i) => {
    const shifts = days.slice(i % 3, i % 3 + 4).map((date, k) => ({
      assignment_id: 310 + i * 10 + k, slot_id: 130 + i * 10 + k, date,
      start_time: k % 2 ? '10:00' : '09:00', end_time: k % 2 ? '18:00' : '17:00',
      hours: 8, role: roles[i], editable: (draft || staffMatrix) && i === 0 && k === 0,
    }));
    return { worker_id: 71 + i, worker_name, role: roles[i], total_shifts: shifts.length, total_hours: shifts.length * 8, shifts };
  });
  const legacy = staff_view.flatMap(worker => worker.shifts.map(shift => ({
    id: shift.assignment_id, slot_date: shift.date, is_rostered: true, is_published_roster: !draft,
    user: worker.worker_id, slot: shift.slot_id, shift: 900 + shift.slot_id,
    user_detail: { id: worker.worker_id, first_name: worker.worker_name.split(' ')[0], last_name: worker.worker_name.split(' ').slice(1).join(' ') },
    slot_detail: { id: shift.slot_id, date: shift.date, start_time: shift.start_time, end_time: shift.end_time },
    shift_detail: { id: 900 + shift.slot_id, pharmacy_name: site.name, role_needed: shift.role },
  })));
  const vacant_slots = draft || staffMatrix ? [{
    slot_id: 991, date: week, start_time: '12:00', end_time: '16:00', type: 'VACANT',
    role: 'TECHNICIAN', role_needed: 'TECHNICIAN', editable: false, hours: 4,
  }] : [];
  if (staffMatrix) vacant_slots.push({
    slot_id: 992, date: days[1], start_time: '12:30', end_time: '16:30', type: 'VACANT',
    role: 'INTERN', role_needed: 'INTERN', editable: true, hours: 4,
  });
  const stacked_view = days.map(date => {
    const vacancies = vacant_slots.filter(slot => slot.date === date);
    const shifts = staff_view.flatMap(worker => worker.shifts.filter(s => s.date === date)
      .map(s => ({ ...s, type: 'ASSIGNED', worker_id: worker.worker_id, worker_name: worker.worker_name })));
    return { date, total_shifts: shifts.length + vacancies.length, vacant_count: vacancies.length, shifts: [...shifts, ...vacancies] };
  });
  const period = {
    period_id: 601, week_start: week, week_end: days.at(-1), draft_revision: 3,
    published_revision: draft ? (workspaceCase ? 0 : null) : 3, status: workspaceCase?.status ?? (draft ? 'DRAFT' : 'PUBLISHED'), total_assignments: 20,
    published_at: draft ? null : '2026-11-28T08:00:00+10:00',
    published_by: draft ? null : 'Fixture roster planner', staff_view, stacked_view, vacant_slots,
  };
  const coverage = workspaceCase && {
    requirement_id: 771, date: week, role: 'PHARMACIST', start_time: '09:00', end_time: '17:00',
    minimum_staff: workspaceCase.flagged ? 2 : 1, scheduled_staff: 1, assignment_ids: [310],
    is_covered: !workspaceCase.flagged, shortfall: workspaceCase.flagged ? 1 : 0,
  };
  const warning = coverage && {
    ...coverage, type: 'COVERAGE_SHORTFALL', warning_key: 'fixture-soft-warning',
    message: 'Pharmacist staffing shortfall: 09:00 to 17:00 (1 scheduled, 2 needed).',
    uncovered_intervals: [{ start_at: week + 'T09:00:00+10:00', end_at: week + 'T17:00:00+10:00', scheduled_staff: 1 }],
  };
  const workspace = workspaceCase && {
    period_id: period.period_id, week_start: period.week_start, week_end: period.week_end, status: period.status,
    draft_revision: period.draft_revision, published_revision: period.published_revision, validated_revision: draft ? null : 3,
    validation: { is_valid: true, errors: [], warnings: workspaceCase.flagged ? [warning] : [], total_assignments: 20, total_workers: 5 },
    grid: { assignments: legacy, removed_member_work: [], staff_view, stacked_view, vacant_slots },
    removed_member_work: [], coverage_view: [coverage],
    summary: { staff_count: 5, shift_count: 20, vacancy_count: 0, coverage_shortfalls: workspaceCase.flagged ? 1 : 0 },
  };
  const reads = [], writes = [], external = [], errors = [];
  await page.routeWebSocket('**/*', ws => ws.close());
  page.on('pageerror', e => errors.push(e.message));
  await installApiFixture(page, actor, (route, { path, method, url }) => {
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      writes.push({ method, path });
      return json(route, { detail: 'Synthetic fixture blocks writes' }, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, [site]);
    if (path.endsWith('/attendance/roster/period/')) {
      reads.push({ resource: 'period', site: url.searchParams.get('pharmacy_id'), week: url.searchParams.get('week_start') });
      return json(route, workspaceCase ? {
        ...period, pharmacy_id: site.id, pharmacy_name: site.name, created: false, assignments: legacy,
        removed_member_work: [], validated_revision: workspace.validated_revision,
      } : period);
    }
    if (workspace && path.endsWith('/workforce/roster/workspace/')) {
      reads.push({ resource: 'workspace', site: url.searchParams.get('pharmacy_id'), week: url.searchParams.get('week_start') });
      if (workspaceCase.error) return json(route, { error: 'Coverage checks are not available with this access.' }, workspaceCase.error);
      return json(route, workspace);
    }
    if (path.endsWith('/roster-owner/')) {
      reads.push({ resource: 'legacy-assignments', site: url.searchParams.get('pharmacy') });
      return json(route, { results: legacy, next: null, count: legacy.length });
    }
  });
  const app = new URL(info.project.use.baseURL).origin;
  await page.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin === app || u.origin === 'http://127.0.0.1:8000' && u.pathname.startsWith('/api/')) return r.fallback();
    external.push(u.origin);
    return r.abort();
  });
  await page.goto(expectedPath, { waitUntil: 'networkidle' });
  if (enlarged) await page.addStyleTag({ content: 'html { font-size: 125% !important; }' });
  const toolbar = page.getByRole('region', { name: 'Weekly roster planning' });
  await expect(toolbar).toBeVisible();
  await expect(page.getByText(names[0], { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { toolbar, reads, writes, external, errors };
}

async function capture(page, info, toolbar, view) {
  const absoluteTop = await toolbar.evaluate(el => el.getBoundingClientRect().top + scrollY);
  await page.evaluate(y => scrollTo(0, Math.max(0, y + 85)), absoluteTop);
  await page.screenshot({ path: info.outputPath(view + '-planner.png'), animations: 'disabled' });
  const positions = await page.evaluate(() => {
    const headings = [...document.querySelectorAll('h3,h4')].filter(n => n.getBoundingClientRect().width);
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      headings: headings.map(n => ({
        text: n.textContent.trim(), top: Math.round(n.getBoundingClientRect().top + scrollY),
        height: Math.round(n.getBoundingClientRect().height),
      })).slice(0, 30),
    };
  });
  await page.evaluate(() => scrollTo(0, 0));
  if (view === 'staff') {
    await page.screenshot({ path: info.outputPath('staff-full.png'), animations: 'disabled', fullPage: true });
  }
  return positions;
}

function assertScoped(page, { reads, writes, external, errors }) {
  const url = new URL(page.url());
  expect(url.pathname).toBe(expectedPath);
  expect(url.searchParams.get('pharmacy_id')).toBe('155');
  expect(reads.filter(r => r.resource === 'period')).toEqual(expect.arrayContaining([{ resource: 'period', site: '155', week }]));
  expect(reads.filter(r => r.resource === 'period').every(r => r.site === '155' && r.week === week)).toBe(true);
  expect(writes).toEqual([]);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
}

for (const mode of ['light', 'dark']) for (const width of [320, 390, 1440]) {
  test(`delegated published roster keeps Day planning distinct at ${width}px ${mode}`, async ({ page }, info) => {
    const result = await openRoster(page, info, { width, mode, enlarged: width === 320 });
    const { toolbar } = result;
    const staffButton = toolbar.getByRole('button', { name: 'Week by staff' });
    const dayButton = toolbar.getByRole('button', { name: 'Day by day' });
    const staff = page.getByRole('region', { name: width === 1440 ? 'Scrollable weekly staff schedule' : 'Mobile weekly roster' });
    const search = page.getByRole('textbox', { name: 'Search team members' });
    await expect(search).toBeVisible();
    const staffGeometry = await capture(page, info, toolbar, 'staff');

    await dayButton.press('Enter');
    const day = page.getByRole('region', { name: 'Day-by-day roster planner' });
    await expect(day).toBeVisible();
    const dayGeometry = await capture(page, info, toolbar, 'day');
    const facts = await day.locator('article').allTextContents();
    await writeFile(info.outputPath('geometry.json'), JSON.stringify({ staff: staffGeometry, day: dayGeometry, facts, reads: result.reads }, null, 2));
    await expect(dayButton).toHaveAttribute('aria-pressed', 'true');
    await expect(dayButton).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Daily staffing plan', exact: true })).toHaveCount(1);
    await expect(search).toHaveCount(0);
    await expect(page.getByRole('combobox').filter({ hasText: 'All Roles' })).toHaveCount(0);
    await expect(day).toContainText('Published · view only');
    await expect(day).not.toContainText(/edit draft/i);
    const metrics = day.getByRole('group', { name: 'Week totals' });
    for (const value of ['5 Staff', '160.0h Total', '20 Assigned']) await expect(metrics).toContainText(value);
    await expect(day.locator('article')).toHaveCount(7);
    await expect(day.getByText('View only', { exact: true })).toHaveCount(20);
    await expect(day.getByRole('button', { name: 'Add draft shift for Monday 30 Nov' })).toBeDisabled();
    expect(dayGeometry.overflow).toBeLessThanOrEqual(0);

    await staffButton.press('Enter');
    await expect(staffButton).toBeFocused();
    await expect(staffButton).toHaveAttribute('aria-pressed', 'true');
    await search.fill('Avery');
    await expect(staff.getByText(names[0], { exact: true }).first()).toBeVisible();
    await expect(staff.getByText(names[1], { exact: true })).toHaveCount(0);
    const roles = page.getByRole('combobox').filter({ hasText: 'All Roles' });
    await roles.click();
    await page.getByRole('option', { name: 'Technicians', exact: true }).click();
    await expect(page.getByText('No team members match your filters.')).toBeVisible();

    await dayButton.press('Enter');
    await expect(dayButton).toBeFocused();
    expect(await day.locator('article').allTextContents()).toEqual(facts);
    await expect(search).toHaveCount(0);
    await staffButton.press('Enter');
    await expect(staffButton).toBeFocused();
    await expect(search).toHaveValue('Avery');
    await expect(page.getByRole('combobox').filter({ hasText: 'Technicians' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).press('Enter');
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await expect(staff.getByText(names[1], { exact: true }).first()).toBeVisible();
    assertScoped(page, result);
  });
}

test('delegated draft Day plan retains its eligible actions and vacancy', async ({ page }, info) => {
  const result = await openRoster(page, info, { width: 390, mode: 'light', draft: true });
  await result.toolbar.getByRole('button', { name: 'Day by day' }).press('Enter');
  const day = page.getByRole('region', { name: 'Day-by-day roster planner' });
  await expect(day).toContainText('Draft · editable');
  await expect(day).toContainText('edit eligible draft shifts');
  await expect(day.getByRole('group', { name: 'Week totals' })).toContainText('1 Open');
  const monday = day.locator('article').first();
  await expect(monday).toContainText('Vacant shift');
  await expect(monday).toContainText('TECHNICIAN · 12:00 – 16:00');
  await expect(monday.getByRole('button', { name: 'Add draft shift for Monday 30 Nov' })).toBeEnabled();
  await expect(monday.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1);
  await expect(monday.getByText('View only', { exact: true })).toHaveCount(2);
  await capture(page, info, result.toolbar, 'draft');
  assertScoped(page, result);
});

for (const mode of ['light', 'dark']) for (const width of [390, 1440]) for (const draft of [true, false]) {
  test(`staff affordances match ${draft ? 'draft' : 'published'} eligibility at ${width}px ${mode}`, async ({ page }, info) => {
    const result = await openRoster(page, info, { width, mode, draft, staffMatrix: true });
    const { toolbar } = result;
    const desktop = width === 1440;
    const board = page.getByRole('region', { name: desktop ? 'Scrollable weekly staff schedule' : 'Mobile weekly roster' });
    const title = page.getByRole('heading', { name: 'Weekly staff schedule' });
    const monthMonday = desktop ? board.getByRole('row').filter({ hasText: 'Open / Vacant Shifts' }) :
      board.locator('article').filter({ has: page.getByRole('heading', { name: 'Monday 30 Nov' }) });
    await expect(monthMonday).toHaveCount(1);
    const top = await title.evaluate(el => el.getBoundingClientRect().top + scrollY);
    await page.evaluate(y => scrollTo(0, Math.max(0, y - 135)), top);
    await page.screenshot({ path: info.outputPath('staff-overview.png'), animations: 'disabled' });
    await monthMonday.scrollIntoViewIfNeeded();
    const rowTop = await monthMonday.evaluate(el => el.getBoundingClientRect().top + scrollY);
    await page.evaluate(y => scrollTo(0, Math.max(0, y - 135)), rowTop);
    await page.screenshot({ path: info.outputPath('staff-detail.png'), animations: 'disabled' });
    const observation = await board.evaluate(el => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      lockedCards: [...el.querySelectorAll('[draggable="false"]')].map(card => ({ text: card.textContent, buttonCount: card.querySelectorAll('button').length, handles: card.querySelectorAll('svg[aria-label^="Drag"]').length })),
      movableCards: [...el.querySelectorAll('[draggable="true"]')].map(card => ({ text: card.textContent, buttonNames: [...card.querySelectorAll('button')].map(b => b.getAttribute('aria-label')) })),
      assignTargets: [...el.querySelectorAll('button')].filter(b => b.innerText.startsWith('Assign')).map(b => ({ label: b.getAttribute('aria-label') || b.innerText, disabled: b.disabled })),
    }));
    const unpublish = toolbar.getByRole('button', { name: 'Unpublish whole week' });
    await writeFile(info.outputPath('staff-observation.json'), JSON.stringify({
      width, mode, draft, ...observation, unpublishVisible: await unpublish.isVisible(), reads: result.reads,
    }, null, 2));
    await expect(toolbar.getByRole('button', { name: 'Week by staff' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(draft ? 'Use shift actions to move or reassign editable shifts.' :
      'Individual shifts are view only while the week is published.', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search team members' })).toBeVisible();
    if (draft) await expect(unpublish).toHaveCount(0);
    else await expect(unpublish).toBeEnabled();
    expect(observation.overflow).toBe(0);
    if (desktop) {
      expect(observation.lockedCards).toHaveLength(draft ? 20 : 22);
      expect(observation.lockedCards.every(c => c.buttonCount === 0 && c.handles === 0)).toBe(true);
      expect(observation.movableCards).toHaveLength(draft ? 2 : 0);
      const locked = monthMonday.locator('[draggable="false"]').filter({ hasText: '12:00 - 16:00' });
      await expect(locked).toContainText('TECHNICIAN');
      await expect(locked).toContainText('View only');
      if (draft) {
        const assigned = board.getByRole('button', { name: 'Shift actions: Avery Jordan-Montgomery, Monday 30 Nov, 09:00 - 17:00' });
        const vacancy = monthMonday.getByRole('button', { name: 'Vacant shift actions: INTERN, Tuesday 1 Dec, 12:30 - 16:30' });
        const assign = monthMonday.getByRole('button', { name: 'Assign to... INTERN, Tuesday 1 Dec, 12:30 - 16:30' });
        await expect(board.getByText('View only', { exact: true })).toHaveCount(20);
        for (const button of [assigned, vacancy, assign]) {
          await expect(button).toBeEnabled();
          await expect(button).toHaveAttribute('aria-haspopup', 'menu');
          const rect = await button.boundingBox();
          expect(rect?.width).toBeGreaterThanOrEqual(24);
          expect(rect?.height).toBeGreaterThanOrEqual(24);
          await button.press('Enter');
          const menu = page.getByRole('menu');
          await expect(menu).toBeVisible();
          await expect(menu.getByRole('menuitem', { name: /Edit planned breaks/ })).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(menu).toHaveCount(0);
          await expect(button).toBeFocused();
        }
      } else {
        await expect(monthMonday.getByText('View only', { exact: true })).toHaveCount(2);
        await expect(board.getByRole('button', { name: /Shift actions:|Assign to/ })).toHaveCount(0);
      }
    } else {
      await expect(board.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(draft ? 1 : 0);
      await expect(board.getByText('View only', { exact: true })).toHaveCount(draft ? 19 : 20);
      await expect(monthMonday.getByText('TECHNICIAN · Unassigned')).toBeVisible();
      await expect(monthMonday.getByText('12:00 – 16:00', { exact: true })).toBeVisible();
      await expect(monthMonday.getByRole('button', { name: 'Assign', exact: true })).toBeDisabled();
      if (draft) {
        const tuesday = board.locator('article').filter({ has: page.getByRole('heading', { name: 'Tuesday 1 Dec' }) });
        await expect(tuesday.getByRole('button', { name: 'Assign', exact: true })).toBeEnabled();
      }
    }
    assertScoped(page, result);
  });
}

async function sampleCoverageContrast(locator) {
  return locator.evaluate(el => {
    const channels = (color) => color.match(/[0-9.]+/g).map(Number);
    const over = (front, back) => front.slice(0, 3).map((value, i) =>
      value * (front[3] ?? 1) + back[i] * (1 - (front[3] ?? 1)));
    const backdrop = (node) => {
      if (!node) return [255, 255, 255];
      const color = channels(getComputedStyle(node).backgroundColor);
      return (color[3] ?? 1) === 1 ? color.slice(0, 3) : over(color, backdrop(node.parentElement));
    };
    const linear = (v) => v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
    const luminance = (rgb) => rgb.reduce((sum, v, i) => sum + linear(v) * [0.2126, 0.7152, 0.0722][i], 0);
    const style = getComputedStyle(el);
    const background = backdrop(el);
    const foreground = over(channels(style.color), background);
    const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return { foreground, background, ratio: (high + 0.05) / (low + 0.05), outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle };
  });
}

for (const [width, mode] of [[390, 'light'], [1440, 'dark']]) {
  for (const status of ['DRAFT', 'PUBLISHED', 'ARCHIVED']) for (const flagged of [false, true]) {
    test(`coverage shows ${status.toLowerCase()} ${flagged ? 'flagged' : 'clean'} at ${width}px ${mode}`, async ({ page }, info) => {
      const draft = status === 'DRAFT';
      const result = await openRoster(page, info, { width, mode, draft, workspaceCase: { status, flagged } });
      const panel = page.getByRole('region', { name: 'Weekly coverage and validation' });
      const title = panel.getByRole('heading', { name: 'Coverage and validation' });
      const revision = 'Draft r3 · published r' + (draft ? 0 : 3);
      await expect(title).toBeVisible();
      await expect(panel.getByText(revision, { exact: true })).toBeVisible();
      const absoluteTop = await panel.evaluate(el => el.getBoundingClientRect().top + scrollY);
      await page.evaluate(y => scrollTo(0, Math.max(0, y - 130)), absoluteTop);
      await page.screenshot({ path: info.outputPath('coverage-context.png'), animations: 'disabled' });
      await panel.screenshot({ path: info.outputPath('coverage-collapsed.png'), animations: 'disabled' });
      const toggle = panel.getByRole('button', { name: 'View checks' });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      const contrast = { action: await sampleCoverageContrast(toggle) };
      await toggle.press('Enter');
      const opened = panel.getByRole('button', { name: 'Hide details' });
      await expect(opened).toBeFocused();
      await expect(opened).toHaveAttribute('aria-expanded', 'true');
      const requirement = flagged ? '1 scheduled / 2 required · 1 short' : '1 scheduled / 1 required · covered';
      await expect(panel.getByText(requirement, { exact: true })).toBeVisible();
      await expect(panel.getByText('Mon 30 Nov · 09:00–17:00', { exact: true })).toBeVisible();
      if (flagged) await expect(panel.getByRole('alert').filter({ hasText: 'Pharmacist staffing shortfall' })).toBeVisible();
      else await expect(panel.getByRole('alert')).toHaveCount(0);
      await panel.screenshot({ path: info.outputPath('coverage-open.png'), animations: 'disabled' });
      contrast.focusedAction = await sampleCoverageContrast(opened);
      const panelBounds = await panel.boundingBox();
      const actionBounds = await opened.boundingBox();
      const focusBounds = {
        x: actionBounds.x - panelBounds.x, y: actionBounds.y - panelBounds.y,
        width: actionBounds.width, height: actionBounds.height,
      };
      contrast.revision = await sampleCoverageContrast(panel.getByText(revision, { exact: true }));
      contrast.date = await sampleCoverageContrast(panel.getByText('Mon 30 Nov · 09:00–17:00', { exact: true }));
      contrast.role = await sampleCoverageContrast(panel.getByText('PHARMACIST', { exact: true }));
      contrast.requirement = await sampleCoverageContrast(panel.getByText(requirement, { exact: true }));
      let axe = null;
      if (process.env.CT_COVERAGE_AXE_FILE) {
        await page.addScriptTag({ path: process.env.CT_COVERAGE_AXE_FILE });
        axe = await page.evaluate(async () => {
          const scan = await window.axe.run('section[aria-label="Weekly coverage and validation"]', {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          });
          return { violations: scan.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ html: n.html, summary: n.failureSummary })) })),
            incomplete: scan.incomplete.map(i => i.id), passes: scan.passes.map(p => p.id) };
        });
      }
      const observation = await panel.evaluate(el => ({
        badge: el.querySelector('.MuiChip-label')?.textContent,
        subtitle: el.querySelector('p')?.textContent,
        overflow: document.documentElement.scrollWidth - innerWidth,
        outcomes: [...el.querySelectorAll('[aria-label="Validation outcomes"] .MuiChip-label')].map(n => n.textContent),
      }));
      await writeFile(info.outputPath('coverage-observation.json'), JSON.stringify({
        width, mode, status, flagged, ...observation, contrast, focusBounds, axe, reads: result.reads, writes: result.writes, external: result.external, errors: result.errors,
      }, null, 2));
      const expectedBadge = status[0] + status.slice(1).toLowerCase();
      await expect(panel.getByText(expectedBadge, { exact: true })).toBeVisible();
      const expectedGuidance = flagged
        ? draft ? 'Review issues before publishing.' : 'Review the flagged coverage checks for this week.'
        : 'No flagged issues under configured coverage rules.';
      await expect(panel.getByText(expectedGuidance, { exact: true })).toBeVisible();
      if (!draft) await expect(panel.getByText('Review issues before publishing.', { exact: true })).toHaveCount(0);
      expect(observation.outcomes).toEqual([
        '0 validation errors', (flagged ? 1 : 0) + ' warnings', (flagged ? 1 : 0) + ' coverage shortfalls', revision,
      ]);
      expect(observation.overflow).toBe(0);
      for (const [target, sample] of Object.entries(contrast)) expect(sample.ratio, target).toBeGreaterThanOrEqual(4.5);
      expect(contrast.focusedAction.outlineStyle).toBe('solid');
      expect(parseFloat(contrast.focusedAction.outlineWidth)).toBeGreaterThanOrEqual(2);
      await expect(opened.locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
      if (axe) expect(axe.violations).toEqual([]);
      await opened.press('Enter');
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(panel.getByText(requirement, { exact: true })).toHaveCount(0);
      const workspaceReads = result.reads.filter(r => r.resource === 'workspace');
      expect(workspaceReads.length).toBeGreaterThan(0);
      expect(workspaceReads.every(r => r.site === '155' && r.week === week)).toBe(true);
      assertScoped(page, result);
    });
  }
}

for (const [width, mode] of [[390, 'light'], [1440, 'dark']]) {
  test(`coverage 403 remains an explicit read failure at ${width}px ${mode}`, async ({ page }, info) => {
    const result = await openRoster(page, info, { width, mode, workspaceCase: { status: 'PUBLISHED', flagged: false, error: 403 } });
    const panel = page.getByRole('region', { name: 'Weekly coverage and validation' });
    await expect(panel.getByText('Unable to verify this week.', { exact: true })).toBeVisible();
    await expect(panel.getByRole('alert').filter({ hasText: 'Coverage checks are not available with this access.' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'View checks', exact: true })).toBeDisabled();
    for (const label of ['Draft', 'Published', 'Archived']) await expect(panel.getByText(label, { exact: true })).toHaveCount(0);
    expect(result.reads.some(r => r.resource === 'workspace' && r.site === '155' && r.week === week)).toBe(true);
    const absoluteTop = await panel.evaluate(el => el.getBoundingClientRect().top + scrollY);
    await page.evaluate(y => scrollTo(0, Math.max(0, y - 110)), absoluteTop);
    await page.screenshot({ path: info.outputPath('coverage-context.png'), animations: 'disabled' });
    await panel.screenshot({ path: info.outputPath('coverage-collapsed.png'), animations: 'disabled' });
    await writeFile(info.outputPath('coverage-failure.json'), JSON.stringify({
      width, mode, status: 403, disabledChecks: true, noStateBadge: true,
      reads: result.reads, writes: result.writes, external: result.external, errors: result.errors,
    }, null, 2));
    assertScoped(page, result);
  });
}
