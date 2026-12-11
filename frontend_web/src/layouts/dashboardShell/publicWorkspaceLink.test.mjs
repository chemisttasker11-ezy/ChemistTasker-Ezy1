import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHookScheduler, deferred } from '../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

const source = readFileSync(new URL('./useDashboardWorkspaceScope.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const ownerScope = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./ownerPharmacyScope.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: ownerScope });
function mount({ path = '/dashboard/pharmacist/shifts/public', query = 'workspace=platform', workspace = 'platform', forceAdminScope = false } = {}) {
  const h = createHookScheduler(), reads = [], writes = [], selectedWrites = [], listeners = new Set();
  const env = { user: { id: 4, role: 'PHARMACIST', memberships: [{ pharmacy_id: 101 }] }, persona: 'staff',
    pharmacies: [{ id: 101, name: 'Verified member pharmacy' }], workspace, online: true, generation: 1, path };
  let selected = workspace === 'internal' ? 101 : null, params = new URLSearchParams(query), current;
  const setWorkspace = value => { writes.push(['workspace', value]); env.workspace = value; };
  const setSelectedPharmacyId = value => { selectedWrites.push(value); selected = value; };
  const navigate = (path, options) => {
    writes.push(['navigate', path, options]);
    const at = new URL(path, 'https://fixture.invalid');
    env.path = at.pathname; params = at.searchParams;
  };
  const setSearchParams = change => { params = change(params); writes.push(['query', params.toString()]); };
  const mocks = {
    react: h.react,
    'react-router-dom': {
      useLocation: () => ({ pathname: env.path, search: params.size ? '?' + params : '', hash: '' }), useNavigate: () => navigate,
      useMatch: () => {
        const match = /^\/dashboard\/(pharmacist|otherstaff)\/shifts(?:\/(public|community))?\/?$/i.exec(env.path);
        return match ? { params: { role: match[1], section: match[2] } } : null;
      },
      useSearchParams: () => [params, setSearchParams],
    },
    '../../contexts/AuthContext': { useAuth: () => ({ user: env.user, activePersona: env.persona,
      activeAdminPharmacyId: env.activeAdminPharmacyId, adminAssignments: [] }) },
    '../../contexts/WorkspaceContext': { useWorkspace: () => ({ workspace: env.workspace, setWorkspace, selectedPharmacyId: selected, setSelectedPharmacyId, canUseInternal: true }) },
    '../dashboardRouteScope': { isCancellationInvoiceRoute: pathname => pathname === '/dashboard/booking-cancellation-invoice', addDashboardScopeParams: (path, id) => `${path}?workspace=internal&pharmacy_id=${id}` },
    '../../../landing_next/shared/browser-session': {
      getSessionGeneration: () => env.generation,
      watchSession(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    },
    './ownerPharmacyScope': ownerScope,
    './shellModel': { collectPharmacies: () => env.pharmacies },
    '@chemisttasker/shared-core': {
      getOnboardingDetail(role) { const read = deferred(); reads.push({ role, ...read }); return read.promise; },
      hasVerifiedWorkerProfile: profile => profile?.verified === true || profile?.ahpra_verified === true,
      getOrganizationMembership: () => null, hasFavoriteStaffMembership: () => false,
      isInternalPharmacyMembership: row => row.pharmacy_id != null && row.is_active !== false,
      hasOrganizationAccess: () => false, fetchPharmaciesService: () => Promise.resolve([]),
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, URLSearchParams,
    navigator: { get onLine() { return env.online; } },
    require(name) { assert.ok(name in mocks, name); return mocks[name]; },
  });
  const component = () => { current = exports.useDashboardWorkspaceScope(forceAdminScope); return null; };
  return { env, reads, writes, selectedWrites, selected: () => selected, flush: h.flush, render: async () => { await h.settle(component); return current; },
    go(path, query) { env.path = path; params = new URLSearchParams(query); },
    rotate: () => { env.generation++; for (const fn of listeners) fn('login', true); }, unmount: h.unmount,
  };
}

for (const workspace of ['platform', 'internal']) {
  test(`a still-mounted personal overview does not rewrite its ${workspace} preference while delegated Admin loads`, async () => {
    const query = workspace === 'internal' ? 'workspace=internal&pharmacy_id=101' : 'workspace=platform';
    const h = mount({ path: '/dashboard/pharmacist/overview', query, workspace });
    await h.render();
    await h.flush();
    h.writes.length = 0;
    h.selectedWrites.length = 0;
    // Context persona changes immediately; the lazy Admin route has not mounted.
    h.env.activeAdminPharmacyId = 144;
    h.env.persona = 'admin';
    const retained = await h.render();
    assert.equal(retained.showPharmacySelector, false);
    assert.deepEqual(h.writes, [], 'do not normalize someone else’s route during the transition');
    assert.deepEqual(h.selectedWrites, [], 'do not mirror delegated site to personal state');
    assert.equal(h.env.workspace, workspace);
    assert.equal(h.selected(), workspace === 'internal' ? 101 : null);
    h.unmount();
  });
}

test('the real forced Admin shell can still use the active exact delegated site', async () => {
  const h = mount({ path: '/dashboard/admin/144/overview', query: 'workspace=internal&pharmacy_id=144',
    workspace: 'internal', forceAdminScope: true });
  h.env.persona = 'admin';
  h.env.activeAdminPharmacyId = 144;
  const view = await h.render();
  assert.equal(view.selectedPharmacyId, 144);
  assert.equal(view.showPharmacySelector, false);
  assert.equal(h.selected(), 144);
  assert.ok(h.selectedWrites.includes(144));
  assert.deepEqual(h.writes, []);
  h.unmount();
});

for (const [segment, role] of [['pharmacist','PHARMACIST'], ['otherstaff','OTHER_STAFF']]) {
  test(`cold ${segment} Overview keeps an explicit own pharmacy rather than the first delegated choice`, async () => {
    const h = mount({ path: `/dashboard/${segment}/overview`, workspace: 'platform',
      query: 'workspace=internal&pharmacy_id=101' });
    h.env.user = { ...h.env.user, role };
    h.env.pharmacies = [{ id:144,name:'Earlier Delegated Pharmacy' },{ id:101,name:'My Pharmacy' }];
    const view = await h.render();
    assert.equal(h.env.workspace, 'internal');
    assert.equal(view.selectedPharmacyId, 101);
    assert.equal(h.selected(), 101);
    assert.ok(h.selectedWrites.length > 0);
    assert.ok(h.selectedWrites.every(id => id === 101), 'valid explicit scope must not be cleared or replaced during hydration');
    assert.ok(h.writes.every(([operation]) => operation === 'workspace'));
    h.unmount();
  });
}

test('a valid cold Public destination waits, then outranks the current Internal workspace only when allowed', async () => {
  const h = mount({ workspace: 'internal' });
  let view = await h.render();
  assert.equal(view.publicLinkState, 'checking');
  assert.equal(h.writes.length, 0);
  assert.equal(h.reads.length, 1);
  h.reads[0].resolve({ verified: true });
  view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.deepEqual(h.writes, [['workspace', 'platform']]);
  assert.equal(view.selectedPharmacyId, null);
  h.unmount();
});

test('offline or malformed reads preserve the public destination; only an explicit authorized Community action leaves it', async () => {
  const h = mount();
  let view = await h.render();
  h.reads[0].reject(Error('Offline synthetic'));
  view = await h.render();
  assert.equal(view.publicLinkState, 'unavailable');
  assert.equal(h.writes.length, 0);
  view.retryWorkerVerification();
  view = await h.render();
  assert.equal(view.publicLinkState, 'checking');
  h.reads[1].resolve({});
  view = await h.render();
  assert.equal(view.publicLinkState, 'unavailable');
  assert.equal(h.writes.length, 0);
  view.retryWorkerVerification();
  await h.render();
  h.reads[2].resolve({ verified: false, ahpra_verified: false });
  view = await h.render();
  assert.equal(view.publicLinkState, 'denied');
  assert.equal(h.writes.length, 0);
  assert.equal(view.canOpenCommunity, true);
  const staleChoice = view.openCommunity;
  view.openCommunity();
  view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.equal(view.selectedPharmacyId, null);
  assert.deepEqual(JSON.parse(JSON.stringify(h.writes)), [
    ['navigate','/dashboard/pharmacist/shifts/community?workspace=internal',{replace:true}],
    ['workspace','internal'],
  ]);
  h.go('/dashboard/pharmacist/overview', 'workspace=internal&pharmacy_id=101');
  await h.render();
  const after = h.writes.length;
  staleChoice();
  assert.equal(h.writes.length, after);
  h.unmount();
});

test('explicit Community without a site preserves all eligible rows, then permits exact site selection', async () => {
  const h = mount({ path: '/dashboard/pharmacist/shifts/community', query: 'workspace=internal', workspace: 'internal' });
  h.env.user = { ...h.env.user, memberships: [{ pharmacy_id: 101 }, { pharmacy_id: 102 }] };
  h.env.pharmacies = [{ id: 90, name: 'Admin only' }, { id: 101, name: 'One' }, { id: 102, name: 'Two' }];
  let view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.equal(view.selectedPharmacyId, null);
  assert.equal(h.writes.length, 0, 'do not put the prior site into the aggregate Community URL');
  view.openCommunity(102);
  view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.equal(view.selectedPharmacyId, 102);
  assert.equal(h.writes.at(-1)[1], '/dashboard/pharmacist/shifts/community?workspace=internal&pharmacy_id=102');
  view.openCommunity();
  view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.equal(view.selectedPharmacyId, null);
  assert.equal(h.writes.at(-1)[1], '/dashboard/pharmacist/shifts/community?workspace=internal');
  h.go('/dashboard/pharmacist/shifts', '');
  view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.equal(view.selectedPharmacyId, null);
  assert.equal(h.writes.at(-1)[1], '/dashboard/pharmacist/shifts/community?workspace=internal');
  h.unmount();
});

test('a delegated Admin does not write worker scope from a matching Community route', async () => {
  const h = mount({ path: '/dashboard/pharmacist/shifts/community', query: 'workspace=internal&pharmacy_id=101' });
  h.env.persona = 'admin';
  const view = await h.render();
  assert.equal(view.publicLinkState, 'denied');
  assert.equal(view.selectedPharmacyId, null);
  assert.equal(view.canOpenCommunity, false);
  assert.equal(h.reads.length, 0);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('a session replacement does not start a new read as the retained actor or display its late verification', async () => {
  const h = mount();
  let view = await h.render();
  assert.equal(view.publicLinkState, 'checking');
  const heldRetry = view.retryWorkerVerification;
  h.rotate();
  heldRetry();
  h.reads[0].resolve({ verified: true });
  view = await h.render();
  assert.equal(view.publicLinkState, 'session');
  assert.equal(view.canOpenCommunity, false);
  assert.equal(h.reads.length, 1);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('normal unqualified entries keep their workspace until known denial, and never persist an offline fallback', async () => {
  const h = mount({ path: '/dashboard/pharmacist/shifts', query: '' });
  await h.render();
  assert.equal(h.writes.length, 0);
  h.env.online = false;
  h.reads[0].resolve({ verified: false });
  const view = await h.render();
  assert.equal(view.publicLinkState, 'denied');
  assert.equal(h.writes.length, 0);
  h.unmount();

  const normal = mount({ path: '/dashboard/pharmacist/shifts', query: '', workspace: 'internal' });
  const internal = await normal.render();
  assert.equal(internal.publicLinkState, 'ready');
  normal.reads[0].resolve({ verified: true });
  await normal.render();
  assert.equal(normal.env.workspace, 'internal');
  assert.deepEqual(JSON.parse(JSON.stringify(normal.writes)), [
    ['navigate','/dashboard/pharmacist/shifts/community?workspace=internal&pharmacy_id=101',{replace:true}],
  ]);
  normal.unmount();
});

test('malformed or unauthorized site scope starts no verifier and never guesses a different pharmacy', async () => {
  const h = mount({ query: 'workspace=platform&pharmacy_id=101' });
  assert.equal((await h.render()).publicLinkState, 'invalid');
  assert.equal(h.reads.length, 0);
  assert.equal(h.writes.length, 0);
  h.env.user = { ...h.env.user, memberships: [{ pharmacy_id: 101 }, { pharmacy_id: 102 }] };
  h.env.pharmacies = [{ id: 90, name: 'Admin only' }, { id: 101, name: 'One' }, { id: 102, name: 'Two' }];
  h.go('/dashboard/pharmacist/shifts/community', 'workspace=internal&pharmacy_id=90');
  let view = await h.render();
  assert.equal(view.publicLinkState, 'choose-community');
  assert.deepEqual([...view.communityPharmacies.map(site => site.id)], [101, 102]);
  assert.equal(h.writes.length, 0);
  view.openCommunity(90);
  assert.equal(h.writes.length, 0);
  view.openCommunity(102);
  view = await h.render();
  assert.equal(view.publicLinkState, 'ready');
  assert.equal(view.selectedPharmacyId, 102);
  h.unmount();
});
