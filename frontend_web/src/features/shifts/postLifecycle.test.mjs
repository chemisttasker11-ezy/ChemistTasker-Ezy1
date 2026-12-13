import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred } = require('../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const jsx = (type, props = {}, key) => ({ type, props, key });
const copy = value => JSON.parse(JSON.stringify(value));
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children ?? node.props?.label) : '';
const endpoint = '/shifts/17/posting-state/';

function webCard() {
  const cache = new Map(), calls = [], noop = () => {};
  const visual = names => Object.fromEntries(names.split(' ').map(name => [name, name]));
  function load(relative) {
    const filename = path.resolve(root, relative);
    if (cache.has(filename)) return cache.get(filename);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const exports = {}; cache.set(filename, exports);
    const modules = {
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      '@mui/material': visual('Box Button Card Checkbox Divider FormControlLabel IconButton Skeleton Stack Tooltip Typography'),
      'lucide-react': visual('Building2 CalendarDays ChevronDown CreditCard Lock MapPin Pencil Share2 UserCheck Users Heart Network Sparkles Store'),
      './ReducedDatesReview': { ReducedDatesReview: 'ReducedDatesReview' },
      '../../shiftCenter/BookingAgreements': { BookingAgreements: 'BookingAgreements' },
      '../BookingPaymentCountdown': { BookingPaymentCountdown: 'BookingPaymentCountdown' },
      '../../shiftCenter/OfferWithdrawals': { OfferWithdrawals: 'OfferWithdrawals' },
      '../../../../features/shifts/PostLifecycle': { PostLifecycleControl: 'PostLifecycleControl' },
      '../../../../features/cancellations/CancellationLink': { ShiftNoShowLink: 'ShiftNoShowLink' },
      '../../../../features/cancellations/WholePostCancellationPreview': { WholePostCancellationPreview: 'WholePostCancellationPreview' },
      '../../../../features/booking-notes/BookingNotes': { BookingNotes: 'BookingNotes' },
      '../../../../features/offers/OfferRequirements': { ManagerOfferRequirements: 'ManagerOfferRequirements' },
      '../../../../components/ui/IconTile': { __esModule: true, default: 'IconTile' },
      '../../shiftCenter/ShiftCentreParts': visual('NewActivityBadge PlatformMark'),
      '../../../../components/ui/Hint': { Hint: 'Hint' }, '../../../../components/ui/Pill': { Pill: 'Pill' },
      './components/Escalation/EscalationStepper': { EscalationStepper: 'EscalationStepper' },
      './components/Candidates/PublicLevelView': { PublicLevelView: 'PublicLevelView' },
      './components/Candidates/CommunityLevelView': { CommunityLevelView: 'CommunityLevelView' },
    };
    vm.runInNewContext(compiled, { exports, module: { exports }, console,
      require(name) {
        if (name in modules) return modules[name];
        if (name === '@chemisttasker/shared-core') return { ...load('shared-core/src/domains/shifts/audience.ts'), ...load('shared-core/src/domains/shifts/bookingSelection.ts') };
        if (name.startsWith('.')) {
          const target = path.resolve(path.dirname(filename), name);
          return load(path.relative(root, fs.existsSync(`${target}.ts`) ? `${target}.ts` : `${target}.tsx`));
        }
        throw new Error(`Unmocked card import ${name}`);
      },
    }, { filename }); return exports;
  }
  const control = load('frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/ActiveShiftCard.tsx').default;
  const shift = { id: 17, visibility: 'FULL_PART_TIME', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
    slots: [{ id: 34, date: '2026-12-10', startTime: '09:00:00', endTime: '17:00:00' }], paymentOptions: [],
    postingState: { shiftId: 17, revision: 2, state: 'WITHDRAWN', withdrawnAt: '2026-11-30T12:00:00Z' } };
  const state = { expandedShifts: new Set(), selectedLevelByShift: {}, selectedSlotByShift: {}, paymentSlotSelection: {},
    setPaymentSlotSelection: noop, pillPayingShiftId: null, sharingShiftId: null, actionLoading: {}, slotHasUpdatesByShift: {},
    revealingInterestId: null, buzzLoadingOfferId: null, reviewLoadingId: null, setDeleteConfirmDialog: () => calls.push('delete'), setSelectedLevelByShift: noop };
  const actions = { getTabKey: (id, level) => `${id}:${level}`, toggleShiftExpansion: id => calls.push(['expand', id]),
    handleShare: value => calls.push(['share', value.id]), handleEditShift: id => calls.push(['edit', id]),
    loadTabDataForShift: async (value, level) => calls.push(['tab', value.id, level]), loadShifts: async () => calls.push('list') };
  const tree = control({ shift, dedicated: false, isDarkMode: false, data: { tabData: { '17:FULL_PART_TIME': { membersBySlot: {} } },
    counterOffersByShift: { 17: [] }, counterOffersLoadingByShift: {} }, state, actions });
  function nodes(node, output = []) {
    if (Array.isArray(node)) node.forEach(child => nodes(child, output));
    else if (node && typeof node === 'object') { output.push(node); nodes(node.props?.children, output); }
    return output;
  }
  return { tree, nodes: nodes(tree), calls, shift };
}

test('web: actual responsive ActiveShiftCard mounts current post review and preserves Edit, Share and expansion', async () => {
  const h = webCard(), controls = h.nodes.filter(node => node.type === 'PostLifecycleControl');
  assert.equal(controls.length, 2); // Existing phone/tablet and desktop action groups.
  for (const control of controls) {
    assert.equal(control.props.shiftId, 17); assert.equal(control.props.postingState, h.shift.postingState);
  }
  assert.equal(h.nodes.some(node => node.props['aria-label'] === 'Delete shift'), false);
  assert.ok(h.nodes.some(node => node.type === 'Pill' && node.props.label === 'Post withdrawn'));
  h.nodes.find(node => node.props['aria-label'] === 'Edit shift').props.onClick({ stopPropagation() {} });
  h.nodes.find(node => node.props['aria-label'] === 'Share shift link').props.onClick({ stopPropagation() {} });
  h.tree.props.onClick(); await controls[0].props.onChanged();
  assert.deepEqual(h.calls, [['edit', 17], ['share', 17], ['expand', 17], ['tab', 17, 'FULL_PART_TIME'], 'list']);
});

function app(platform) {
  const engine = createHookScheduler(), listeners = new Map(), cache = new Map(), replies = new Map();
  const state = { user: { id: 7, role: 'OWNER' }, session: 1, shiftId: 17, changes: 0, guardCalls: 0, calls: [],
    dto: { shift_id: 17, revision: 0, state: 'OPEN', withdrawn_at: null } };
  const waitFor = (method, value) => replies.set(method, [...(replies.get(method) || []), value]);
  const fetchApi = async (url, options = {}) => {
    const method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : null;
    state.calls.push({ url, method, body });
    const queue = replies.get(method);
    if (queue?.length) {
      const value = queue.shift(); if (value instanceof Error) throw value;
      return value?.promise ? value.promise : typeof value === 'function' ? value(body) : copy(value);
    }
    if (method === 'GET') return copy(state.dto);
    state.dto = { ...state.dto, revision: state.dto.revision + 1, state: body.action === 'withdraw' ? 'WITHDRAWN' : 'OPEN',
      withdrawn_at: body.action === 'withdraw' ? '2026-11-30T12:00:00Z' : null };
    return copy(state.dto);
  };
  const events = {
    addEventListener: (name, callback) => { const set = listeners.get(name) || new Set(); set.add(callback); listeners.set(name, set); return { remove: () => set.delete(callback) }; },
    removeEventListener: (name, callback) => listeners.get(name)?.delete(callback),
  };
  const Dialog = Object.assign(function Dialog(props) { return jsx('Dialog', props); }, { Title: 'DialogTitle', ScrollArea: 'DialogContent', Actions: 'DialogActions' });
  const ui = new Proxy({ Dialog }, { get: (obj, key) => obj[key] || key });
  const folder = platform === 'web' ? 'frontend_web/src/features/shifts' : 'frontend_mobile/features/shifts';
  function load(relative) {
    const filename = path.resolve(root, relative);
    if (cache.has(filename)) return cache.get(filename);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const exports = {}; cache.set(filename, exports);
    const modules = {
      react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, '@mui/material': ui,
      'react-native-paper': ui, '@/components/ui/Dialog': ui, 'react-native': { ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity', AppState: events },
      'lucide-react': { ArchiveX: 'ArchiveX', RotateCcw: 'RotateCcw' }, 'lucide-react-native': { ArchiveX: 'ArchiveX', RotateCcw: 'RotateCcw' },
      'expo-router': { useFocusEffect: engine.useFocusEffect }, '@/constants/tokens': { colors: {}, touch: { min: 44 } },
      '@/features/parity/utils': { idempotencyKey: randomUUID },
    };
    vm.runInNewContext(compiled, { exports, module: { exports }, console, Date, crypto: { randomUUID },
      window: events, document: { ...events, visibilityState: 'visible' },
      require(name) {
        if (name in modules) return modules[name];
        if (name === '@chemisttasker/shared-core') return { ...load('shared-core/src/domains/shifts/postLifecycle.ts'), getApiConfig: () => ({ getSessionGeneration: () => state.session }) };
        if (name === '../../transport/application') return { fetchApi };
        if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: state.user }) };
        if (name.endsWith('useUnsavedChangesGuard')) return { useUnsavedChangesGuard: () => {
          state.guardCalls++; return { markClean() {}, confirmDiscard(fn) { fn?.(); return Promise.resolve(true); } };
        } };
        if (name.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(filename), `${name}.ts`)));
        throw new Error(`Unmocked ${name}`);
      },
    }, { filename }); return exports;
  }
  const control = load(`${folder}/PostLifecycle.tsx`).PostLifecycleControl;
  const component = () => jsx(control, { shiftId: state.shiftId, postingState: { shiftId: state.shiftId, revision: state.dto.revision,
    state: state.dto.state, withdrawnAt: state.dto.withdrawn_at }, onChanged: () => { state.changes++; } });
  const render = () => engine.render(component), settle = () => engine.settle(component);
  const button = prefix => {
    const found = render().find(node => ['Button', 'IconButton', 'TouchableOpacity'].includes(node.type)
      && String(node.props['aria-label'] || node.props.accessibilityLabel || text(node)).replace(/\s+/g, ' ').startsWith(prefix));
    assert.ok(found, `Missing ${prefix}: ${render().map(text).join(' | ')}`); return found.props;
  };
  const press = async prefix => { const node = button(prefix); assert.equal(Boolean(node.disabled), false, prefix); (node.onClick || node.onPress)({ stopPropagation() {} }); await settle(); };
  const mount = async () => { await settle(); engine.focus(); await settle(); };
  return { state, waitFor, render, settle, button, press, mount, unmount: engine.unmount,
    async open() { await mount(); await press(state.dto.state === 'OPEN' ? 'Withdraw post' : 'Reopen post'); },
    input: () => render().find(node => node.type === (platform === 'web' ? 'TextField' : 'TextInput'))?.props,
    async type(value) { const node = this.input(); assert.ok(node); if (platform === 'web') node.onChange({ target: { value } }); else node.onChangeText(value); await settle(); },
    blur() { if (platform === 'web') for (const fn of listeners.get('blur') || []) fn(); else engine.blur(); },
    async focus() { if (platform === 'web') for (const fn of listeners.get('focus') || []) fn(); else engine.focus(); await settle(); },
    posts: () => state.calls.filter(row => row.method === 'POST'), display: () => render().map(text).join(' '),
  };
}

for (const platform of ['web', 'mobile']) {
  test(`${platform}: opening the actual withdrawal control reads authorized state without deleting or changing the post`, async () => {
    const h = app(platform); await h.mount(); assert.equal(h.state.calls.length, 0); assert.equal(h.state.guardCalls, 0);
    await h.press('Withdraw post'); assert.deepEqual(h.state.calls, [{ url: endpoint, method: 'GET', body: null }]);
    assert.ok(h.state.guardCalls > 0); assert.match(h.display(), /close its pending applications and offers/); h.unmount();
  });
  test(`${platform}: confirmed withdrawal uses a fresh read, optional note, exact revision and UUID`, async () => {
    const h = app(platform); await h.open(); await h.type('  Dates changed.\nPlease check again.  '); await h.press('Confirm withdrawal');
    assert.deepEqual(h.state.calls.map(row => row.method), ['GET', 'GET', 'POST']);
    assert.equal(h.posts()[0].body.action, 'withdraw'); assert.equal(h.posts()[0].body.expected_revision, 0);
    assert.equal(h.posts()[0].body.reason, 'Dates changed.\nPlease check again.');
    assert.match(h.posts()[0].body.request_id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    assert.equal(h.state.changes, 1); assert.match(h.display(), /Post withdrawn/); h.unmount();
  });
  test(`${platform}: reopening preserves the same post endpoint and explicitly asks for fresh worker consent`, async () => {
    const h = app(platform); h.state.dto = { ...h.state.dto, revision: 2, state: 'WITHDRAWN', withdrawn_at: '2026-11-30T12:00:00Z' };
    await h.open(); assert.match(h.display(), /Workers must apply or accept again/); await h.press('Confirm reopening');
    assert.equal(h.posts()[0].url, endpoint); assert.equal(h.posts()[0].body.action, 'reopen'); assert.equal(h.posts()[0].body.expected_revision, 2);
    assert.equal(h.posts()[0].body.reason, ''); assert.match(h.display(), /Post reopened/); h.unmount();
  });
  test(`${platform}: unknown outcomes preserve the same UUID and note across close and checking the receipt`, async () => {
    const h = app(platform); await h.open(); await h.type('Original decision note.');
    h.waitFor('POST', new TypeError('Connection dropped')); await h.press('Confirm withdrawal');
    const first = copy(h.posts()[0].body); assert.equal(h.input().disabled, true);
    await h.type('A stale input event must not change this request.'); await h.press('Close'); await h.press('Check previous post change');
    await h.press('Check previous request'); assert.deepEqual(h.posts().map(row => row.body), [first, first]); h.unmount();
  });
  test(`${platform}: checking an older withdrawal never claims a later reopened post was withdrawn again`, async () => {
    const h = app(platform); await h.open(); h.waitFor('POST', new TypeError('Response lost')); await h.press('Confirm withdrawal');
    const first = copy(h.posts()[0].body);
    h.state.dto = { ...h.state.dto, revision: 2, state: 'OPEN' }; h.waitFor('POST', h.state.dto);
    await h.press('Check previous request'); assert.deepEqual(h.posts().map(row => row.body), [first, first]);
    assert.match(h.display(), /earlier request has been checked.*currently open/); assert.doesNotMatch(h.display(), /Post withdrawn\./); h.unmount();
  });
  test(`${platform}: a revision change or wrong-shift read prevents an unreviewed mutation`, async () => {
    for (const update of [{ revision: 4 }, { shift_id: 99 }]) {
      const h = app(platform); await h.open(); h.state.dto = { ...h.state.dto, ...update }; await h.press('Confirm withdrawal');
      assert.equal(h.posts().length, 0); assert.match(h.display(), /changed|could not be verified/); h.unmount();
    }
  });
  test(`${platform}: concurrent confirm taps submit at most one decision`, async () => {
    const h = app(platform); await h.open(); const pending = deferred(); h.waitFor('GET', pending);
    const button = h.button('Confirm withdrawal'); (button.onClick || button.onPress)(); (button.onClick || button.onPress)();
    pending.resolve(copy(h.state.dto)); await h.settle(); assert.equal(h.posts().length, 1); assert.equal(h.state.changes, 1); h.unmount();
  });
  test(`${platform}: focus denial clears the review and rejects a retained confirm handler`, async () => {
    const h = app(platform); await h.open(); const confirm = h.button('Confirm withdrawal'); h.blur();
    h.waitFor('GET', Object.assign(new Error('No longer available'), { status: 404 })); await h.focus();
    (confirm.onClick || confirm.onPress)(); await h.settle();
    assert.equal(h.posts().length, 0); assert.doesNotMatch(h.display(), /Post #/); h.unmount();
  });
  test(`${platform}: logout or authorization-context replacement during the fresh read prevents a change`, async () => {
    for (const change of ['logout', 'scope']) {
      const h = app(platform); await h.open(); const pending = deferred(); h.waitFor('GET', pending);
      const confirm = h.button('Confirm withdrawal'); (confirm.onClick || confirm.onPress)();
      if (change === 'logout') h.state.session++; else h.state.user = { ...h.state.user, memberships: [] };
      await h.settle(); pending.resolve(copy(h.state.dto)); await h.settle(); assert.equal(h.posts().length, 0); h.unmount();
    }
  });
  test(`${platform}: a late post response cannot report success after account change or unmount`, async () => {
    for (const change of ['account', 'unmount']) {
      const h = app(platform); await h.open(); const pending = deferred(); h.waitFor('POST', pending); await h.press('Confirm withdrawal');
      if (change === 'account') { h.state.user = { id: 88, role: 'OWNER' }; h.state.session++; await h.settle(); } else h.unmount();
      pending.resolve({ ...h.state.dto, revision: 1, state: 'WITHDRAWN' }); await h.settle(); assert.equal(h.state.changes, 0); h.unmount();
    }
  });
  test(`${platform}: roster, confirmation and payment conflicts require a new read without retrying a mutation automatically`, async () => {
    for (const message of ['Use the roster workflow.', 'Confirmed work cannot be withdrawn.', 'A payment attempt owns this post.']) {
      const h = app(platform); await h.open(); h.waitFor('POST', Object.assign(new Error(message), { status: 409 })); await h.press('Confirm withdrawal');
      assert.equal(h.posts().length, 1); assert.equal(h.state.changes, 0); assert.match(h.display(), new RegExp(message.replaceAll('.', '\\.')));
      assert.equal(h.input(), undefined); await h.press('Refresh post status'); assert.equal(h.posts().length, 1); h.unmount();
    }
  });
  test(`${platform}: optional notes are bounded and stale invalid submissions cannot bypass the control`, async () => {
    const h = app(platform); await h.open(); const confirm = h.button('Confirm withdrawal');
    await h.type('x'.repeat(1001)); assert.equal(h.button('Confirm withdrawal').disabled, true);
    (confirm.onClick || confirm.onPress)(); await h.settle(); assert.equal(h.posts().length, 0);
    await h.type(''); await h.press('Confirm withdrawal'); assert.equal(h.posts()[0].body.reason, ''); h.unmount();
  });
}
