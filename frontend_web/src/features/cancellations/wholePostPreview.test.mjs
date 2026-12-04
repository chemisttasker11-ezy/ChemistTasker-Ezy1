import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { load, jsx, createHookScheduler, deferred } from '../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

const label = 'Preview whole-post cancellation';
const shift = { id: 51, pharmacyDetail: { id: 101 } };
const sharedLoad = (path, modules = {}) => load(`../shared-core/src/${path}.ts`, modules, {}, ts);
const { hasAdminCapability } = sharedLoad('policy/accessPolicy', {
  '../constants/capabilities': sharedLoad('constants/capabilities'),
  '../constants/roles': sharedLoad('constants/roles'),
});
const payload = {
  shift_id: 51,
  worker_previews: [{ shift_id: 51, pharmacy_id: 101, party: 'pharmacy', kind: 'cancel', worker_id: 4, fee_amount: '9.00',
    occurrences: [{ assignment_id: 81, date: '2026-12-09', start_time: '22:00:00', end_time: '06:00:00',
      end_at: '2026-12-10T06:00:00+11:00', fee_amount: '9.00' }] }],
  unassigned_future_occurrences: [],
  released_booking_occurrences: [],
  checkout_review_occurrences: [],
  blocked_assignments: [],
  completed_assignment_ids: [],
  has_offers_awaiting_payment: false,
};
const button = (tree, text = label) => tree.find(n => n.type === 'Button' && n.props.children === text);
const dialog = tree => tree.some(n => n.type === 'Dialog' && n.props.open);
const open = (tree, text = label) => {
  const action = button(tree, text);
  assert.ok(action, text);
  action.props.onClick();
};

function setup() {
  const h = createHookScheduler(), reads = [], listeners = new Set();
  h.react.useId = () => 'dialog-id';
  const app = { useRealPolicy: false, user: { id: 7, role: 'OWNER' }, activePersona: 'staff', adminSite: null, has: true,
    workspace: 'internal', selected: 101, search: '?pharmacy_id=101', route: '/dashboard/owner/shift-center/confirmed', generation: 1, shift };
  const mod = load('../frontend_web/src/features/cancellations/WholePostCancellationPreview.tsx', {
    react: h.react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@mui/material': new Proxy({}, { get: (_, key) => String(key) }),
    'react-router-dom': { useLocation: () => ({ pathname: app.route, search: app.search }) },
    '../../../landing_next/shared/browser-session': {
      getSessionGeneration: () => app.generation,
      watchSession: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    },
    '../../contexts/AuthContext': { useAuth: () => ({ user: app.user, activePersona: app.activePersona, activeAdminPharmacyId: app.adminSite,
      hasCapability: (name, site) => app.useRealPolicy ? hasAdminCapability(app.user, name, { pharmacyId: site })
        : name === 'MANAGE_ROSTER' && site === 101 && app.has }) },
    '../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: app.workspace, selectedPharmacyId: app.selected }) },
    '@chemisttasker/shared-core': { fetchWholePostCancellationPreview(shiftId, config) {
      const req = deferred();
      reads.push({ shiftId, config, ...req });
      return req.promise;
    } },
  }, { AbortController }, ts);
  return { ...app, app, reads, render: () => h.settle(() => jsx(mod.WholePostCancellationPreview, { shift: app.shift })),
    rotate() { app.generation++; listeners.forEach(fn => fn()); }, unmount: h.unmount };
}

test('two taps use one GET and dates use authoritative local wall time', async () => {
  const s = setup();
  let tree = await s.render();
  assert.equal(s.reads.length, 0);
  open(tree); open(tree);
  assert.equal(s.reads.length, 1);
  assert.equal(s.reads[0].shiftId, 51);
  assert.equal(s.reads[0].config.expectedSessionGeneration, 1);
  s.reads[0].resolve(payload);
  tree = await s.render();
  assert.ok(dialog(tree));
  assert.match(JSON.stringify(tree), /Estimated cancellation pay:.*\$9.00/);
  assert.match(JSON.stringify(tree), /9 Dec 2026.*22:00.*06:00.*10 Dec 2026/);
  assert.deepEqual(tree.filter(n => n.type === 'Button').map(n => n.props.children), [label, 'Close preview']);
  s.unmount();
});

test('pharmacy switch and switch-back abort old requests without showing a previous preview', async () => {
  const s = setup();
  open(await s.render());
  s.app.selected = 202;
  assert.equal(button(await s.render()), undefined);
  assert.equal(s.reads[0].config.signal.aborted, true);
  s.app.selected = 101;
  open(await s.render());
  s.reads[0].resolve(payload);
  s.reads[1].resolve({ ...payload, worker_previews: [] });
  const tree = await s.render();
  assert.match(JSON.stringify(tree), /No dates or bookings were found/);
  assert.doesNotMatch(JSON.stringify(tree), /Estimated cancellation pay/);
  s.unmount();
});

test('account generation changes revoke a held click before React rerenders', async () => {
  const s = setup();
  const tree = await s.render();
  open(tree);
  s.rotate();
  open(tree);
  assert.equal(s.reads.length, 1);
  assert.equal(s.reads[0].config.signal.aborted, true);
  s.reads[0].resolve(payload);
  assert.equal(dialog(await s.render()), false);
  s.unmount();
});

test('only the matching delegated workspace and actual roster capability expose the preview', async () => {
  const s = setup();
  s.app.activePersona = 'admin';
  s.app.adminSite = 101;
  s.app.route = '/dashboard/admin/102/shift-center/active';
  assert.equal(button(await s.render()), undefined);
  s.app.route = '/dashboard/admin/101/shift-center/active';
  s.app.has = false;
  assert.equal(button(await s.render()), undefined);
  s.app.has = true;
  assert.ok(button(await s.render()));
  s.app.user = { id: 7, role: 'EXPLORER' };
  assert.equal(button(await s.render()), undefined);
  assert.equal(s.reads.length, 0);
  s.unmount();
});

test('a conflicting or duplicate pharmacy query closes the preview before context catches up', async () => {
  const s = setup();
  open(await s.render());
  s.app.search = '?pharmacy_id=202';
  assert.equal(button(await s.render()), undefined);
  assert.equal(s.reads[0].config.signal.aborted, true);
  s.app.search = '?pharmacy_id=101&pharmacy_id=101';
  assert.equal(button(await s.render()), undefined);
  s.unmount();
});

test('a roster-only grant, not staff-management authority, controls the exact delegated entry', async () => {
  const s = setup();
  Object.assign(s.app, { useRealPolicy: true, activePersona: 'admin', adminSite: 101,
    route: '/dashboard/admin/101/shift-center/active' });
  s.app.user = { id: 7, role: 'PHARMACIST', admin_assignments: [{ id: 8, pharmacy_id: 101,
    admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'] }] };
  assert.equal(hasAdminCapability(s.app.user, 'MANAGE_STAFF', { pharmacyId: 101 }), false);
  open(await s.render());
  assert.equal(s.reads.length, 1);
  s.app.user = { ...s.app.user, admin_assignments: [{ id: 8, pharmacy_id: 101,
    admin_level: 'COMMUNICATION_MANAGER', capabilities: ['MANAGE_COMMUNICATIONS'] }] };
  assert.equal(button(await s.render()), undefined);
  assert.equal(s.reads[0].config.signal.aborted, true);
  s.unmount();
});
