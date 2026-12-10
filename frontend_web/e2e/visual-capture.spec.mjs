import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

test.skip(!process.env.CT_VISUAL_CAPTURE_DIR, 'Set CT_VISUAL_CAPTURE_DIR to capture visual references.');
test.use({ locale: 'en-AU', timezoneId: 'Australia/Brisbane', launchOptions: { args: ['--lang=en-AU'] } });

const pharmacy = { id: 101, name: 'Harbour Health Pharmacy and Wellness Centre' };
const owner = { ...roleUsers.owner, first_name: 'Morgan', last_name: 'Harper',
  memberships: [{ ...roleUsers.owner.memberships[0], pharmacy_name: pharmacy.name }], pharmacies: [pharmacy] };
const ownerDashboard = {
  selected_pharmacy: pharmacy,
  shift_summary: { open_count: 3, confirmed_count: 9, upcoming_confirmed_count: 5, all_count: 9 },
  upcoming_stats: { today: 12, week: 20, month: 25 }, workspace_upcoming_stats: { today: 2, week: 6, month: 11 },
  invoice_summary: { unpaid_count: 2, unpaid_total: '$12,740.50' },
  shifts: [{ id: 401, pharmacy_name: pharmacy.name, date: '2027-01-12' }, { id: 402, pharmacy_name: pharmacy.name, date: '2027-01-13' }],
  activity: [{ title: 'Booked cover', description: pharmacy.name, kind: 'shift', time: 'Today' }],
};
const workerSite = 'Harbourview Community Pharmacy and Wellness Centre';
const worker = { ...roleUsers.pharmacist, first_name: 'Morgan',
  memberships: roleUsers.pharmacist.memberships.map(m => ({ ...m, pharmacy_name: workerSite })), pharmacies: [{ id: 101, name: workerSite }] };
const workerDashboard = {
  shifts: [{ id: 38, pharmacy_name: 'Rivergum Pharmacy', date: '2027-01-12', suburb: 'Brisbane City', start_time: '07:30:00', end_time: '15:30:00', status: 'Applied' },
    { id: 37, pharmacy_name: workerSite, date: '2027-01-12', suburb: 'Brisbane City', start_time: '09:00:00', end_time: '17:00:00', status: 'Confirmed' }],
  recommended_shifts: [{ id: 41, pharmacy_name: 'Oceanview Pharmacy', date: '2027-01-12', suburb: 'Brisbane City', start_time: '16:00:00', end_time: '21:00:00', status: 'Recommended' }],
  upcoming_stats: { today: 0, week: 0, month: 2 }, shift_summary: { open_count: 1, all_count: 2, confirmed_count: 1 },
  invoice_summary: { unpaid_count: 1, unpaid_total: '$385.00', total_billed: '$1,420.00' },
  activity: [{ title: 'Shift confirmed', description: workerSite, time: 'Today', kind: 'confirmed', action_url: '/dashboard/pharmacist/shifts/37' }],
};
const hubText = 'Labelled with the role, not a guessed workspace';
const hubContext = { pharmacies: [], organizations: [], community_groups: [], organization_groups: [], chemisttasker_hubs: [
  { key: 'public', label: 'Everyone Hub', audience_type: 'PUBLIC' },
  { key: 'pharmacist', label: 'Pharmacist Hub', audience_type: 'PHARMACIST' },
] };
const hubPost = { id: 184, scope_type: 'platform', scope_target_id: 1, body: hubText, visibility: 'PLATFORM', allow_comments: true,
  comment_count: 0, reaction_summary: {}, created_at: '2026-10-09T10:00:00+10:00',
  author: { id: 9100, role: 'PHARMACIST', user_details: { id: 9101, first_name: 'Casey', last_name: 'Example', username: 'fixture-casey' } } };
const orgUser = { ...roleUsers.organization, memberships: roleUsers.organization.memberships.map(m => ({ ...m, capabilities: ['manage_roster', 'manage_communications'] })) };
const orgDashboard = { organization: { id: 301, name: 'Harbour Health Group' }, selected_pharmacy: pharmacy,
  shift_summary: { open_count: 7, confirmed_count: 3 }, upcoming_stats: { today: 2, week: 5, month: 8 },
  invoice_summary: { total_billed: '$14,500.00', unpaid_count: 2, unpaid_total: '$3,100.00' },
  activity: [{ title: 'Cover confirmed', description: pharmacy.name, time: 'Today' }] };
const leaveAt = '2027-01-12T23:00:00Z';
const leaveBalance = { account_id: 13, membership_id: 702, pharmacy_id: 101, pharmacy_name: pharmacy.name, worker_id: 4,
  worker_name: 'Jordan Lee', account_code: 'ANNUAL', unit: 'hours', revision: 3, status: 'READY', as_of: leaveAt, opening_as_of: leaveAt,
  posted: '38.000000', approved_commitments: '8.000000', available: '30.000000',
  history: [{ id: 21, kind: 'OPENING', quantity: '38.000000', source_type: 'CERTIFIED_OPENING', source_key: 'payroll-import', effective_at: leaveAt, recorded_at: leaveAt }] };
const leaveRequest = { id: 31, worker_name: 'Jordan Lee', pharmacy_name: pharmacy.name, leave_type: 'ANNUAL',
  start_at: '2027-01-18T23:00:00Z', end_at: '2027-01-19T07:00:00Z', timezone: 'Australia/Brisbane', status: 'PENDING',
  affected_assignments: [{ assignment_id: 901, start_at: '2027-01-19T09:00:00+10:00', end_at: '2027-01-19T17:00:00+10:00', timezone: 'Australia/Brisbane', can_request_cover: true, role: 'PHARMACIST', cover_audiences: ['PLATFORM'] }],
  leave_balance: { status: 'READY', account: leaveBalance, requested_quantity: '8', unit: 'hours', approval_token: 'demo-token' } };
const boardSlot = (id, day, start, end) => ({ id, date: `2027-01-${day}`, start_time: `${start}:00`, end_time: `${end}:00`, rate: '65.00' });
const boardShift = { id: 825, role_needed: 'PHARMACIST', visibility: 'PLATFORM', eligibility: { eligible: true }, employment_type: 'LOCUM',
  fixed_rate: '65.00', rate_type: 'FIXED', pharmacy_detail: { id: 99, name: 'Northbank Pharmacy', suburb: 'Redcliffe', state: 'QLD', timezone: 'Australia/Brisbane' },
  slots: [boardSlot(826, '15', '09:00', '15:00'), boardSlot(827, '22', '11:00', '17:00')] };
const boardList = results => ({ results, count: results.length, next: null, previous: null });
const alertPrefs = { categories: { offers: { app_enabled: true, email_enabled: false }, hub_tags: { app_enabled: true, email_enabled: true } },
  mandatory: ['money', 'security'], events: { offer_changed: { category: 'offers', label: 'Offer changed', channels: { app_enabled: null, email_enabled: false } } } };
const alertRows = [{ id: 91, title: 'A change to your confirmed Friday evening booking', body: 'Review the revised dates in your workspace. Please check before confirming.',
  read_at: null, created_at: '2026-10-10T01:00:00Z', action_url: '/dashboard/pharmacist/shifts', payload: { important: true } },
  { id: 92, title: 'Your availability was updated', body: 'Your current availability is saved.', read_at: '2026-10-09T00:00:00Z', created_at: '2026-10-08T23:00:00Z', action_url: null, payload: {} }];
const allViews = [
  ['org-dashboard', orgUser, '/dashboard/organization?workspace=internal&pharmacy_id=101', 'Cover confirmed'],
  ['my-leave', roleUsers.pharmacist, '/dashboard/my-leave', 'Leave balances'],
  ['manager-leave', roleUsers.owner, '/dashboard/workforce/leave?pharmacy_id=101', 'Jordan Lee'],
  ['my-attendance', roleUsers.pharmacist, '/dashboard/pharmacist/attendance', 'My attendance'],
  ['public-board', { ...roleUsers.pharmacist, memberships: [], verified: true }, '/dashboard/pharmacist/shifts/public?workspace=platform', 'Northbank Pharmacy'],
  ['shift-detail', { ...roleUsers.pharmacist, memberships: [], verified: true }, '/dashboard/pharmacist/shifts/825', 'Northbank Pharmacy'],
  ['alerts', roleUsers.pharmacist, '/dashboard/alerts', 'Your availability was updated'],
  ['alert-settings', roleUsers.pharmacist, '/dashboard/alerts/settings', 'Individual alerts'],
  ['profile', roleUsers.pharmacist, '/dashboard/pharmacist/onboarding', 'Your profile'],
  ['admin-overview', roleUsers.admin, '/dashboard/admin/101/overview?workspace=internal&pharmacy_id=101', 'Smoke Pharmacy'],
  ['admin-pharmacies', roleUsers.admin, '/dashboard/admin/101/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101', 'This pharmacy is unavailable.'],
  ['owner-dashboard', owner, '/dashboard/owner/overview?workspace=internal&pharmacy_id=101', 'Booked cover'],
  ['worker-dashboard', worker, '/dashboard/pharmacist/overview', workerSite],
  ['pharmacy-hub', { ...roleUsers.pharmacist, public_community_enabled: true }, '/dashboard/pharmacy-hub?scope=platform&platform_hub=pharmacist', hubText],
  ['invoices', roleUsers.pharmacist, '/dashboard/pharmacist/invoice?workspace=internal&pharmacy_id=101', 'Invoices'],
  ['shift-centre', roleUsers.pharmacist, '/dashboard/pharmacist/shifts/community?workspace=internal&pharmacy_id=101', 'No open shifts right now'],
];
// CT_VISUAL_VIEWS=a,b limits a capture run to those families.
const only = process.env.CT_VISUAL_VIEWS?.split(',');
const views = only ? allViews.filter(([name]) => only.includes(name)) : allViews;
const captures = views.flatMap(view => [390, 1440].flatMap(width => ['light', 'dark'].map(mode => ({ view, width, mode }))));
for (const view of views.filter(([name]) => name.endsWith('-dashboard'))) captures.push({ view, width: 320, mode: 'light' });
if (!only || only.includes('kiosk')) captures.push({ view: ['kiosk', null, '/kiosk', 'Use your staff PIN'], width: 1280, mode: 'light' });

for (const { view: [name, user, url, ready], width, mode } of captures) {
  test(`${name} ${mode} ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await page.clock.setFixedTime(new Date('2026-10-10T09:00:00Z'));
    await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), mode);
    await page.routeWebSocket('**/*', ws => ws.close());
    if (name === 'kiosk') {
      await installApiFixture(page, roleUsers.pharmacist, reviewApi());
      await page.addInitScript(() => {
        const qr = { qr_token: 'synthetic-attendance-qr', refresh_interval_seconds: 45, pharmacy_id: 101,
          pharmacy_name: 'Burleigh Waters Community Pharmacy and Wellness Centre', pharmacy_timezone: 'Australia/Brisbane' };
        window.__TAURI_INTERNALS__ = { invoke: async command => {
          if (command === 'kiosk_status') return { ...qr, paired: true, installation_id: 'synthetic-desktop-terminal' };
          if (command === 'fetch_online_qr') return { ...qr, expires_at: new Date(Date.now() + 45000).toISOString() };
          if (command === 'pending_count') return 0;
          throw new Error(`Unexpected synthetic bridge command: ${command}`);
        } };
      });
    } else {
      const review = reviewApi();
      await installApiFixture(page, user, (route, ctx) => {
        const { path } = ctx;
        if (name.startsWith('alert') && path.endsWith('/alert-preferences/')) return json(route, alertPrefs);
        if (name.startsWith('alert') && path.endsWith('/alerts/')) return json(route, { next: null, results: alertRows });
        if (path === '/api/v1/shifts/825/') return json(route, boardShift);
        if (path === '/api/v1/public-shifts/') return json(route, boardList([boardShift, { ...boardShift, id: 830, pharmacy_detail: { ...boardShift.pharmacy_detail, id: 98, name: 'Bayside Family Pharmacy', suburb: 'Manly' } }]));
        if (path === '/api/v1/shift-interests/') return json(route, boardList([]));
        if (name.endsWith('-leave') && path.endsWith('/workforce/leave-balances/')) return json(route, [leaveBalance]);
        if (name.endsWith('-leave') && path.endsWith('/workforce/leave/')) return json(route, ctx.url.searchParams.get('status') === 'APPROVED' ? [] : [leaveRequest]);
        if (name === 'manager-leave' && path.endsWith('/pharmacies/')) return json(route, [{ ...pharmacy, payroll_enabled: false }]);
        if (name === 'my-attendance' && path.endsWith('/attendance/worker/status/')) return json(route, { has_active_session: false, session_id: null, pharmacy_id: null, pharmacy_name: null });
        if (name === 'org-dashboard' && path.endsWith('/dashboard/organization/301/')) return json(route, orgDashboard);
        if (name === 'org-dashboard' && path.endsWith('/pill-rewards/balance/')) return json(route, { balance: 20, shift_post_cost: 5 });
        if (name === 'owner-dashboard' && path.endsWith('/dashboard/owner/')) return json(route, ownerDashboard);
        if (name === 'owner-dashboard' && path.endsWith('/pharmacies/')) return json(route, [pharmacy]);
        if (name === 'owner-dashboard' && path.endsWith('/pill-rewards/balance/')) return json(route, { balance: 46 });
        if (name === 'worker-dashboard' && path.endsWith('/dashboard/pharmacist/')) return json(route, workerDashboard);
        if (name === 'worker-dashboard' && path.endsWith('/pharmacies/')) return json(route, worker.pharmacies);
        if (name === 'pharmacy-hub' && path.endsWith('/hub/context/')) return json(route, hubContext);
        if (name === 'pharmacy-hub' && path.endsWith('/hub/posts/')) return json(route, { results: [hubPost], count: 1, next: null, previous: null });
        if (name === 'pharmacy-hub' && path.endsWith('/hub/polls/')) return json(route, { results: [], count: 0, next: null, previous: null });
        return review(route, ctx);
      });
    }
    await page.goto(url);
    await expect(page.getByText(ready, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    if (name === 'kiosk') await expect(page.locator('svg').filter({ has: page.locator('title', { hasText: 'Attendance QR code' }) })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    const directory = resolve(process.env.CT_VISUAL_CAPTURE_DIR);
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: resolve(directory, `${name}-${mode}-${width}.png`), fullPage: true, animations: 'disabled', caret: 'hide' });
  });
}
