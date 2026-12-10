const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx, createHookScheduler, deferred } = require('./m4-notification-harness.cjs');
const names = value => Object.fromEntries(value.split(' ').map(name => [name, name]));
const words = value => typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(words).join(' ') : words(value?.props?.children || '');
const text = tree => tree.map(node => [words(node), node.props?.title, node.props?.subtitle, node.props?.description].filter(Boolean).join(' ')).join(' ').replace(/\s+/g, ' ');
const receipts = load('../shared-core/src/domains/workforce/leaveAdministrationReceipts.ts', {});
const pure = load('../shared-core/src/domains/workforce/leaveAdministration.ts', { './leaveAdministrationReceipts': receipts });
const forms = load('../shared-core/src/domains/workforce/leaveAdministrationForms.ts', { './leaveAdministration': pure });
const controller = load('../shared-core/src/domains/workforce/leaveAdministrationWorkspace.ts', {
  './leaveAdministration': pure, './leaveAdministrationForms': forms,
});
const helpers = load('../shared-core/src/domains/workforce/leaveBalance.ts', {});
const baseState = {
  pharmacy_id: 7, pharmacy_name: 'Authorized Pharmacy', timezone: 'Australia/Brisbane', observed_at: '2026-12-01T03:00:00Z',
  capabilities: ['READ_BALANCES', 'CONFIGURE_POLICY', 'IMPORT_OPENINGS'], can_designate_administrators: false,
  memberships: [{ id: 9, user_id: 10, name: 'Employee Alpha', employment_type: 'FULL_TIME', status: 'ACCEPTED', is_active: true }],
  policies: [{ scope_id: 11, account_code: 'ANNUAL', version: 1, inputs: { unit: 'hours' }, effective_from: '2026-01-01', effective_to: null }],
  accounts: [], certifications: [], sources: [], engagements: [], next_membership_cursor: null, policies_truncated: false,
};
function canonicalReceipt(kind, body) {
  if (kind === 'approval-corrections') return { pharmacy_id: body.pharmacy_id, id: 70, leave_id: body.leave_id,
    request_key: body.request_key, review_hash: body.review_hash, reason: body.reason, source_reference: body.source_reference,
    replacement_id: body.replacement ? 71 : null, replacement_status: body.replacement ? 'PENDING' : null,
    replacement_request: body.replacement, status: 'CANCELLED', reversal_ids: [72], staffing: [], recorded_at: '2026-12-01T03:00:00Z' };
  if (kind === 'dated-hours') return { pharmacy_id: body.pharmacy_id, id: 80, membership_id: body.membership_id,
    request_key: body.request_key, version: body.expected_version + 1, start_date: body.start_date, end_date: body.end_date,
    days: body.days, source_reference: body.source_reference, agreement_reference: body.agreement_reference,
    recorded_at: '2026-12-01T03:00:00Z' };
  assert.equal(kind, 'opening-import');
  return { pharmacy_id: body.pharmacy_id, import_id: 5, batch_key: body.batch_key, preview_hash: body.preview_hash,
    recorded_at: '2026-12-01T03:00:00Z', receipts: body.rows.map((row, index) => ({ account_id: index + 20,
      entry_id: index + 30, membership_id: row.membership_id, revision: row.expected_revision + 1, unit: row.unit, quantity: row.quantity })) };
}
function harness(platform, options = {}) {
  controller.clearLeaveCommandSessions();
  const engine = createHookScheduler(), env = { user: { id: 1 }, generation: 1, state: structuredClone(baseState), saved: null, ...options.env };
  engine.focus();
  const bind = (_account, _pharmacy, isCurrent) => ({ isCurrent,
    load: async () => env.saved,
    save: async value => { env.saved = JSON.parse(JSON.stringify(value)); if (options.save) await options.save(value); },
    finish: async () => { env.saved = null; },
  });
  const calls = { submit: [], preview: [], state: [], own: [] };
  const workforce = {
    getLeaveAdministrationScopes: async () => ({ pharmacies: options.noAdmin ? [] : [{ id: 7, name: 'Authorized Pharmacy' }, { id: 8, name: 'Second Pharmacy' }], next_cursor: null }),
    listLeaveBalances: async query => { calls.own.push(query); return []; },
    getLeaveAdministration: async (id, query) => { calls.state.push([id, query]); return options.read ? options.read(id, env) : structuredClone(env.state); },
    previewLeaveOpenings: async body => { calls.preview.push(body); return options.preview ? options.preview(body) : { preview_hash: 'a'.repeat(64), rows: body.rows }; },
    submitLeaveAdministration: async (kind, body) => { calls.submit.push([kind, body]); return options.submit ? options.submit(kind, body, env) : canonicalReceipt(kind, body); },
    getLeaveBalanceHistory: async () => ({ history: [] }), downloadLeaveLedgerCsv: async () => ({ csv: '', filename: 'leave.csv' }),
  };
  const shared = { ...pure, ...forms, ...controller, ...helpers, workforce };
  const common = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@chemisttasker/shared-core': shared };
  let Component;
  if (platform === 'web') Component = load('../frontend_web/src/features/workforce/LeaveAdministrationPage.tsx', {
    ...common, '@mui/material': names('Alert Box Button Container MenuItem Paper Stack TextField Typography'),
    'react-router-dom': { Link: 'Link' }, '../../contexts/AuthContext': { useAuth: () => ({ user: env.user }) },
    './LeaveBalanceSummary': { LeaveBalanceAccounts: 'LeaveBalanceAccounts' },
    './leavePending': { bindWebLeavePending: bind, getSessionGeneration: () => env.generation },
  }).default;
  else Component = load('app/workforce/leave-balances.tsx', {
    ...common, 'react-native': { View: 'View' }, 'react-native-paper': names('Button Text'),
    'expo-router': { useRouter: () => ({ push() {} }), useFocusEffect: engine.useFocusEffect },
    'expo-file-system': { File: class {}, Paths: { cache: '/tmp' } }, 'expo-sharing': {},
    '@/context/AuthContext': { useAuth: () => ({ user: env.user }) }, '@/utils/authSession': { getSessionGeneration: () => env.generation },
    '@/features/parity/ParityUI': names('Field InfoNote ParityPage Section'),
    '@/features/workforce/LeaveBalanceSummary': { LeaveBalanceAccounts: 'LeaveBalanceAccounts' },
    '@/features/workforce/LeaveSelect': { LeaveSelect: 'LeaveSelect' },
    '@/features/workforce/leavePending': { bindNativeLeavePending: bind },
  }).default;
  const Page = () => jsx(Component, {});
  const button = (tree, label) => { const value = tree.find(row => row.type === 'Button' && words(row.props.children) === label); assert.ok(value, `Missing ${label}`); return value; };
  const click = node => (node.props.onClick || node.props.onPress)();
  const field = (tree, label, value) => {
    const node = tree.find(row => ['TextField', 'Field', 'LeaveSelect'].includes(row.type) && row.props.label === label);
    assert.ok(node, `Missing field ${label}`);
    if (node.type === 'TextField') node.props.onChange({ target: { value } });
    else (node.props.onChangeText || node.props.onChange)(value);
  };
  const opening = async () => {
    let tree = await engine.settle(Page); field(tree, 'Leave operation', 'opening-import'); tree = await engine.settle(Page);
    for (const [label, value] of [['Employee', '9'], ['Leave account', 'ANNUAL'], ['Certified opening hours', '0'],
      ['Opening as of', '2026-12-01T00:00:00+10:00'], ['Evidence / retained source record', 'Signed opening statement'],
      ['What the opening includes and where new accrual begins', 'Service after the certified date only']]) {
      field(tree, label, value); tree = await engine.settle(Page);
    }
    click(button(tree, 'Preview certified openings')); return engine.settle(Page);
  };
  return { engine, env, calls, Page, button, click, field, opening };
}

for (const platform of ['web', 'native']) {
  test(`actual ${platform} approved correction requires its exact reviewed staffing and resets confirmation after edits`, async () => {
    const state = { ...structuredClone(baseState), capabilities: ['REVERSE_APPROVED_COMMITMENT'], leave_requests: [
      { id: 20, membership_id: 9, leave_type: 'ANNUAL', status: 'APPROVED', start_at: '2026-12-02T09:00:00+10:00', end_at: '2026-12-02T17:00:00+10:00',
        correction_review: { review_hash: 'c'.repeat(64), entry_ids: [42], retains_cover_and_payroll: true,
          staffing: [{ assignment_id: 12, start_at: '2026-12-02T09:00:00+10:00', end_at: '2026-12-02T17:00:00+10:00',
            result: 'RETAIN_RELEASED_OR_BOOKED_COVER', cover_vacancy: { id: 14, status: 'FILLED', filled_assignment_id: 15 } }] } } ] };
    const h = harness(platform, { env: { state } }); let tree = await h.engine.settle(h.Page);
    for (const [label, value] of [['Employee', '9'], ['Approved leave request', '20'], ['Correction outcome', 'withdraw'],
      ['Agreed correction reason', 'Employee and manager agreed'], ['Evidence / retained source record', 'Retained agreement']]) {
      h.field(tree, label, value); tree = await h.engine.settle(h.Page);
    }
    h.click(h.button(tree, 'Record operation')); tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.submit.length, 0);
    h.field(tree, 'Confirm the current staffing and ledger effect', 'c'.repeat(64)); tree = await h.engine.settle(h.Page);
    h.field(tree, 'Agreed correction reason', 'Corrected agreed reason'); tree = await h.engine.settle(h.Page);
    h.click(h.button(tree, 'Record operation')); tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.submit.length, 0, 'editing a command must clear the earlier staffing confirmation');
    h.field(tree, 'Confirm the current staffing and ledger effect', 'c'.repeat(64)); tree = await h.engine.settle(h.Page);
    h.click(h.button(tree, 'Record operation')); await h.engine.settle(h.Page);
    assert.equal(h.calls.submit.length, 1);
    assert.equal(h.calls.submit[0][1].review_hash, 'c'.repeat(64));
    assert.equal(h.calls.submit[0][1].replacement, null); assert.equal(h.env.saved, null);
    h.engine.unmount();
  });
  test(`actual ${platform} dated hours retain explicit nonworking dates and require fresh complete-period confirmation`, async () => {
    const h = harness(platform, { env: { state: { ...structuredClone(baseState), capabilities: ['MANAGE_WORK_EVIDENCE'] } } });
    let tree = await h.engine.settle(h.Page); h.field(tree, 'Leave operation', 'dated-hours'); tree = await h.engine.settle(h.Page);
    const csv = 'date,start,end\n' + Array.from({ length: 7 }, (_, index) => {
      const date = `2026-12-0${index + 1}`; return index < 5 ? `${date},${date}T08:00:00+10:00,${date}T15:36:00+10:00` : `${date},,`;
    }).join('\n');
    for (const [label, value] of [['Employee', '9'], ['First date (YYYY-MM-DD)', '2026-12-01'], ['Last date (YYYY-MM-DD)', '2026-12-07'],
      ['Complete dated paid ordinary intervals', csv], ['Retained employee-agreed ordinary-hours record or accepted dated variation', 'Agreed dated source'],
      ['Evidence / retained source record', 'Complete paid ordinary roster']]) { h.field(tree, label, value); tree = await h.engine.settle(h.Page); }
    h.field(tree, 'Have you verified every date, paid ordinary interval and time-zone offset?', 'yes'); tree = await h.engine.settle(h.Page);
    h.field(tree, 'Evidence / retained source record', 'Reviewed complete roster'); tree = await h.engine.settle(h.Page);
    h.click(h.button(tree, 'Record operation')); tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.submit.length, 0);
    h.field(tree, 'Have you verified every date, paid ordinary interval and time-zone offset?', 'yes'); tree = await h.engine.settle(h.Page);
    h.click(h.button(tree, 'Record operation')); await h.engine.settle(h.Page);
    assert.equal(h.calls.submit.length, 1); assert.equal(h.calls.submit[0][1].days.length, 7);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.submit[0][1].days[6])), { date: '2026-12-07', intervals: [] }); assert.equal(h.env.saved, null);
    h.engine.unmount();
  });
  test(`actual ${platform} standalone setup is reachable with server leave authority and no payroll/roster flags`, async () => {
    const h = harness(platform); const tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('Payroll connection is optional'));
    assert.ok(text(tree).includes('Authorized Pharmacy'));
    assert.ok(tree.some(row => row.props?.label === 'Leave operation'));
    assert.deepEqual(h.calls.own, [undefined], 'worker list never requests another employee scope');
    h.engine.unmount();
  });
  test(`actual ${platform} worker without designation sees own balances and no administrative controls`, async () => {
    const h = harness(platform, { noAdmin: true }); const tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('No pharmacy currently authorizes'));
    assert.equal(h.calls.state.length, 0); assert.ok(!tree.some(row => row.props?.label === 'Leave operation'));
    h.engine.unmount();
  });
  test(`actual ${platform} opening import requires a human preview and preserves exact certified zero`, async () => {
    const h = harness(platform); let tree = await h.opening();
    assert.equal(h.calls.submit.length, 0); assert.ok(text(tree).includes('Employee Alpha')); assert.ok(text(tree).includes('ANNUAL')); assert.ok(text(tree).includes('0 hours')); assert.equal(h.calls.preview[0].rows[0].membership_id, 9);
    const confirm = h.button(tree, 'Confirm certified openings'); h.click(confirm); h.click(confirm);
    tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.submit.length, 1); assert.equal(h.calls.submit[0][1].rows[0].quantity, '0');
    assert.equal(h.calls.submit[0][1].preview_hash, 'a'.repeat(64)); assert.ok(text(tree).includes('Recorded.'));
    h.engine.unmount();
  });
  test(`actual ${platform} unknown opening outcome locks controls and retries the same request only`, async () => {
    let count = 0; const h = harness(platform, { submit: async (kind, body) => { if (!count++) throw { status: 503, message: 'Result unknown' }; return canonicalReceipt(kind, body); } });
    let tree = await h.opening(); h.click(h.button(tree, 'Confirm certified openings')); tree = await h.engine.settle(h.Page);
    assert.ok(text(tree).includes('exact request is retained'));
    assert.equal(h.button(tree, 'Edit preview').props.disabled, true);
    h.field(tree, 'Authorized pharmacy', '8'); tree = await h.engine.settle(h.Page);
    assert.equal(h.calls.state.length, 1, 'uncertain command cannot switch pharmacy');
    h.click(h.button(tree, 'Confirm certified openings')); assert.equal(h.calls.submit.length, 1);
    h.click(h.button(tree, 'Retry same action')); tree = await h.engine.settle(h.Page);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.submit[1])), JSON.parse(JSON.stringify(h.calls.submit[0])));
    assert.ok(text(tree).includes('Recorded.')); h.engine.unmount();
  });
  test(`actual ${platform} a revoked write refreshes server capabilities and removes mutation controls`, async () => {
    const h = harness(platform, { submit: async (_kind, _body, env) => {
      env.state = { ...env.state, capabilities: ['READ_BALANCES'] }; throw { status: 403 };
    } });
    let tree = await h.opening(); h.click(h.button(tree, 'Confirm certified openings')); tree = await h.engine.settle(h.Page);
    assert.ok(!tree.some(row => row.props?.label === 'Leave operation'));
    assert.ok(text(tree).includes('not authorized')); assert.equal(h.calls.submit.length, 1); h.engine.unmount();
  });
  test(`actual ${platform} switching accounts discards late old-scope records before rendering`, async () => {
    const old = deferred(); const h = harness(platform, { read: (_id, env) => env.user.id === 1 ? old.promise : Promise.resolve({ ...baseState, pharmacy_name: 'New account scope' }) });
    await h.engine.settle(h.Page); h.env.user = { id: 2 }; let tree = await h.engine.settle(h.Page);
    old.resolve({ ...baseState, pharmacy_name: 'OLD PRIVATE SCOPE' }); tree = await h.engine.settle(h.Page);
    assert.ok(!text(tree).includes('OLD PRIVATE SCOPE')); assert.ok(text(tree).includes('New account scope')); h.engine.unmount();
  });
  test(`actual ${platform} malformed success cannot show Recorded or unlock a second operation`, async () => {
    let count = 0; const h = harness(platform, { submit: async (kind, body) => count++ ? canonicalReceipt(kind, body) : {} });
    let tree = await h.opening(); h.click(h.button(tree, 'Confirm certified openings')); tree = await h.engine.settle(h.Page);
    assert.ok(!text(tree).includes('Recorded.')); assert.ok(text(tree).includes('could not be confirmed'));
    assert.equal(h.button(tree, 'Edit preview').props.disabled, true);
    const saved = JSON.parse(JSON.stringify(h.env.saved)); h.click(h.button(tree, 'Retry same action'));
    tree = await h.engine.settle(h.Page); assert.ok(text(tree).includes('Recorded.'));
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.submit[1])), [saved.kind, saved.body]); h.engine.unmount();
  });
  test(`actual ${platform} stale confirmation cannot dispatch after session generation changes before rerender`, async () => {
    const h = harness(platform); const tree = await h.opening();
    const stale = h.button(tree, 'Confirm certified openings'); h.env.generation++; h.click(stale);
    await h.engine.settle(h.Page); assert.equal(h.calls.submit.length, 0); h.engine.unmount();
  });
}

test('actual native route blur during durable preparation cannot dispatch or discard the exact saved command', async () => {
  const saved = deferred(), release = deferred();
  const h = harness('native', { save: async () => { saved.resolve(); await release.promise; } });
  let tree = await h.opening(); h.click(h.button(tree, 'Confirm certified openings')); await saved.promise;
  h.engine.blur(); release.resolve(); await h.engine.settle(h.Page);
  assert.equal(h.calls.submit.length, 0); assert.ok(h.env.saved);
  const exact = JSON.parse(JSON.stringify(h.env.saved)); h.engine.focus(); tree = await h.engine.settle(h.Page);
  h.click(h.button(tree, 'Retry same action')); tree = await h.engine.settle(h.Page);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.submit[0])), [exact.kind, exact.body]);
  assert.ok(text(tree).includes('Recorded.')); h.engine.unmount();
});

for (const platform of ['web', 'native']) test(`actual ${platform} history pages remain bound to the selected account`, async () => {
  const engine = createHookScheduler(), calls = [];
  const account = { account_id: 22, pharmacy_id: 7, membership_id: 9, account_code: 'ANNUAL', unit: 'hours', revision: 3,
    status: 'READY', as_of: '2026-12-01T00:00:00Z', opening_as_of: '2026-11-01T00:00:00Z', posted: '8.000000', approved_commitments: '0.000000', available: '8.000000' };
  const entry = (id, source) => ({ id, kind: 'OPENING', quantity: '8.000000', effective_at: '2026-11-01T00:00:00Z',
    recorded_at: '2026-11-01T00:00:00Z', source_type: 'CERTIFIED_OPENING', source_key: source, leave_id: null, reverses_id: null });
  const shared = { ...helpers, leaveAdministrationError: pure.leaveAdministrationError, workforce: {
    getLeaveBalanceHistory: async (id, before) => {
      calls.push([id, before]);
      return calls.length === 1 ? { ...account, history: [entry(101, 'SCOPED_SOURCE')], history_before: 101, history_has_more: true }
        : { ...account, account_id: 999, pharmacy_id: 88, history: [entry(90, 'FOREIGN_PRIVATE_SOURCE')], history_before: null, history_has_more: false };
    },
  } };
  const common = { react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@chemisttasker/shared-core': shared };
  const Component = (platform === 'web'
    ? load('../frontend_web/src/features/workforce/LeaveBalanceSummary.tsx', {  './leaveLabels': load('../frontend_web/src/features/workforce/leaveLabels.ts', {}), ...common, '@mui/material': names('Alert Box Button Paper Stack Typography') })
    : load('features/workforce/LeaveBalanceSummary.tsx', { ...common, 'react-native': { View: 'View' },
      'react-native-paper': names('Button Text'), '@/features/parity/ParityUI': names('InfoNote Section'), '@/constants/tokens': { touch: { min: 48 } } })).LeaveBalanceAccounts;
  const Page = () => jsx(Component, { accounts: [account], loading: false, onRefresh() {} });
  const tap = (tree, label) => { const button = tree.find(node => node.type === 'Button' && words(node.props.children) === label); assert.ok(button, label); (button.props.onClick || button.props.onPress)(); };
  let tree = await engine.settle(Page); assert.equal(calls.length, 0); tap(tree, 'Show balance history'); tree = await engine.settle(Page);
  assert.ok(text(tree).includes('SCOPED_SOURCE')); tap(tree, 'Load earlier entries'); tree = await engine.settle(Page);
  assert.deepEqual(calls, [[22, undefined], [22, 101]]); assert.ok(!text(tree).includes('FOREIGN_PRIVATE_SOURCE'));
  assert.ok(text(tree).includes('does not match this leave account')); engine.unmount();
});
