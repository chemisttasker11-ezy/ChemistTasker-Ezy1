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
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children ?? node.props?.label) : '';
const copy = value => JSON.parse(JSON.stringify(value));
const endpoint = '/shifts/4/booking-notes/';
const booked = (id = 12) => ({ assignment_id: id, worker_name: id === 12 ? 'Booked Worker' : 'Second Worker',
  date: '2026-12-09', start_time: '09:00:00', end_time: '17:00:00', timezone: 'Australia/Sydney', version: 'booking-v1' });
const note = (row = booked(), body = 'Ask for the duty manager on arrival.') => ({
  id: 'note-1', ...row, body, created_at: '2026-11-30T12:00:00Z', author_label: 'Booking manager',
});
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

/** Executes both complete production controls, their hooks, and the real shared HTTP/auth transport. */
function app(platform, { readOnly = false, instances = 1, workerParent = null } = {}) {
  const engine = createHookScheduler(), listeners = new Map(), cache = new Map(), receipts = new Map();
  const state = { user: { id: 7, role: readOnly ? 'PHARMACIST' : 'OWNER' }, session: 1, readOnly,
    dto: { can_write: !readOnly, bookings: [booked(), booked(13)], notes: [] }, calls: [], routes: [], guards: 0 };
  const replies = new Map();
  const waitFor = (method, reply) => replies.set(method, [...(replies.get(method) || []), reply]);
  const commit = body => {
    if (!state.dto.can_write) return json({ detail: 'No longer a current booking manager.' }, 403);
    if (receipts.has(body.request_id)) {
      assert.deepEqual(body, receipts.get(body.request_id), 'exact request is replayed');
      return json(copy(state.dto));
    }
    const current = state.dto.bookings.find(row => row.assignment_id === body.assignment_id && row.version === body.expected_booking_version);
    if (!current) return json({ detail: 'The booking changed. Refresh and review its current version.' }, 409);
    receipts.set(body.request_id, copy(body));
    state.dto = { ...state.dto, notes: [...state.dto.notes, { ...note(current, body.body), id: `note-${receipts.size}` }] };
    return json(copy(state.dto), 201);
  };
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : null;
    const route = new URL(url).pathname.replace('/api/v1', '');
    state.calls.push({ method, url: route, body, authorization: new Headers(options.headers).get('Authorization') });
    assert.equal(route, endpoint);
    const queue = replies.get(method);
    if (queue?.length) {
      const result = queue.shift();
      if (result instanceof Error) throw result;
      const value = await (result?.promise ? result.promise : typeof result === 'function' ? result(body) : result);
      return value instanceof Response ? value : json(copy(value));
    }
    return method === 'GET' ? json(copy(state.dto)) : commit(body);
  };
  const events = {
    currentState: 'active',
    addEventListener: (name, callback) => { const set = listeners.get(name) || new Set(); set.add(callback); listeners.set(name, set); return { remove: () => set.delete(callback) }; },
    removeEventListener: (name, callback) => listeners.get(name)?.delete(callback),
  };
  const document = { ...events, visibilityState: 'visible' };
  const Dialog = Object.assign(function Dialog(props) { return props.open === false || props.visible === false ? null : jsx('Dialog', props); },
    { Title: 'DialogTitle', ScrollArea: 'DialogContent', Actions: 'DialogActions' });
  const Card = Object.assign(function Card(props) { return jsx('Card', props); }, { Content: 'CardContent' });
  const ui = new Proxy({ Dialog, Card }, { get: (obj, key) => obj[key] || key });
  const guard = { markClean() {}, confirmDiscard(fn) { fn?.(); return Promise.resolve(true); } };
  function load(relative) {
    const filename = path.resolve(root, relative);
    if (cache.has(filename)) return cache.get(filename);
    const exports = {}; cache.set(filename, exports);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const modules = {
      react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      '@mui/material': ui, 'react-native-paper': ui, '@/components/ui/Dialog': ui,
      'react-native': { View: 'View', ScrollView: 'ScrollView', Pressable: 'Pressable', AppState: events,
        StyleSheet: { create: value => value }, Linking: { openURL() {} }, Platform: { select: value => value.default } },
      'expo-router': { useFocusEffect: engine.useFocusEffect, useRouter: () => ({ push: value => state.routes.push(value) }) }, '@/features/parity/utils': { idempotencyKey: randomUUID },
      'lucide-react': ui, 'lucide-react-native': ui,
      '@/components/ui': { ContentState: 'ContentState' }, '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'ActivityIndicator' },
      '@/constants/tokens': { colors: { status: { green: {}, amber: {} }, tone: { magenta: {} } }, radius: {}, space: {} },
    };
    vm.runInNewContext(compiled, { exports, module: { exports }, console, Date, URL, URLSearchParams, Headers, Request, Response, FormData,
      Blob, ReadableStream, window: events, document, crypto: { randomUUID },
      require(name) {
        if (name in modules) return modules[name];
        if (name === '@chemisttasker/shared-core') return {
          ...load('shared-core/src/domains/shifts/bookingNotes.ts'), ...load('shared-core/src/transport/application.ts'),
          ...load('shared-core/src/utils/slotDisplay.ts'),
          bookedShiftRateLabel: () => 'Agreed rate', hasVisibleBookedShiftBonus: () => false,
        };
        if (name === '@/features/booking-notes/BookingNotes') return load('frontend_mobile/features/booking-notes/BookingNotes.tsx');
        if (name === '@/features/cancellations/CancellationLink') return load('frontend_mobile/features/cancellations/CancellationLink.tsx');
        if (name.endsWith('/BookingChanges')) return { BookingChanges: 'BookingChanges' };
        if (name.endsWith('/BookingAgreements')) return { BookingAgreements: 'BookingAgreements' };
        if (name.endsWith('/ShiftTermsSummary')) return { ShiftTermsSummary: 'ShiftTermsSummary' };
        if (name.endsWith('/IconTile') || name.endsWith('/DashboardContentState')) return { default: 'PresentationOnly', __esModule: true };
        if (name.endsWith('/Pill')) return { Pill: 'Pill' };
        if (name.endsWith('/utils/labels')) return { humanizeEnum: value => value };
        if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: state.user }) };
        if (name.endsWith('useUnsavedChangesGuard')) return { useUnsavedChangesGuard() {
          engine.react.useEffect(() => { state.guards++; return () => { state.guards--; }; }, []); return guard;
        } };
        if (name.startsWith('.')) {
          const base = path.resolve(path.dirname(filename), name);
          const target = ['.ts', '.tsx', ''].map(ext => base + ext).find(candidate => fs.existsSync(candidate));
          assert.ok(target, `${name} in ${filename}`); return load(path.relative(root, target));
        }
        throw new Error(`Unmocked ${name} in ${filename}`);
      },
    }, { filename });
    return exports;
  }
  load('shared-core/src/transport/application.ts').configureApi({ baseURL: 'https://example.test/api/v1',
    getToken: () => state.user ? `account-${state.user.id}` : null, getSessionGeneration: () => state.session, fetchImpl });
  const folder = platform === 'web' ? 'frontend_web/src/features/booking-notes' : 'frontend_mobile/features/booking-notes';
  const screen = load(`${folder}/BookingNotes.tsx`).BookingNotes;
  const parent = workerParent && load(platform === 'web'
    ? 'frontend_web/src/pages/dashboard/shiftCenter/WorkerBookedShifts.tsx'
    : 'frontend_mobile/roles/shared/shifts/WorkerBookedShifts.tsx');
  const shift = { id: 4, slots: [{ id: 8, date: '2026-12-09', startTime: '09:00:00', endTime: '17:00:00' }], pharmacyDetail: { name: 'Booked Pharmacy' } };
  const component = () => workerParent ? (platform === 'web'
    ? jsx(parent.WorkerBookedShiftBoard, { shifts: [shift], mode: workerParent, loading: false, actions: () => null })
    : jsx(parent.WorkerBookedShiftCard, { shift, mode: workerParent, actions: null }))
    : Array.from({ length: instances }, (_, i) => jsx(screen, { shiftId: 4, readOnly: state.readOnly }, i));
  const render = () => engine.render(component);
  const settle = async () => { await engine.settle(component); await new Promise(setImmediate); return engine.settle(component); };
  const button = (prefix, index = 0) => {
    const node = render().filter(row => row.type === 'Button' && text(row).replace(/\s+/g, ' ').startsWith(prefix))[index];
    assert.ok(node, `Missing button ${prefix}: ${render().map(text).join(' | ')}`); return node.props;
  };
  const invoke = props => (props.onClick || props.onPress)();
  const press = async (prefix, index) => { const node = button(prefix, index); assert.equal(Boolean(node.disabled), false, `${prefix} disabled`); invoke(node); await settle(); };
  const mount = async () => { await settle(); engine.focus(); await settle(); };
  const blur = () => { if (platform === 'web') for (const fn of listeners.get('blur') || []) fn(); else engine.blur(); };
  const focus = async () => { if (platform === 'web') for (const fn of listeners.get('focus') || []) fn(); else engine.focus(); await settle(); };
  return { state, waitFor, commit, render, settle, button, invoke, press, mount, blur, focus, engine,
    unmount: engine.unmount, posts: () => state.calls.filter(row => row.method === 'POST'),
    display: () => render().map(text).join(' '),
    async open() { await mount(); await press('Booking notes'); },
    async edit(value) {
      const input = render().find(node => ['TextField', 'TextInput'].includes(node.type) && node.props.label === 'Booking note');
      assert.ok(input); assert.equal(Boolean(input.props.disabled), false);
      if (platform === 'web') input.props.onChange({ target: { value } }); else input.props.onChangeText(value);
      await settle();
    },
    async draft(body = 'Ask for the duty manager on arrival.') { await press('Booked Worker'); await this.edit(body); },
  };
}

for (const platform of ['web', 'mobile']) {
  test(`${platform}: actual confirmed-booking controls send the selected current snapshot through authenticated HTTP`, async () => {
    const h = app(platform); await h.open(); await h.draft(); const before = h.state.calls.length;
    await h.press('Add booking note');
    assert.deepEqual(h.state.calls.slice(before).map(row => [row.method, row.url]), [['GET', endpoint], ['POST', endpoint]]);
    const body = h.posts()[0].body;
    assert.equal(body.assignment_id, 12); assert.equal(body.expected_booking_version, 'booking-v1');
    assert.equal(body.body, 'Ask for the duty manager on arrival.');
    assert.match(body.request_id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    assert.ok(h.state.calls.every(row => row.authorization === 'Bearer account-7'));
    assert.match(h.display(), /Booking note added/); assert.match(h.display(), /Booking manager/);
    assert.match(h.display(), /do not change accepted hours, pay or site/);
    assert.equal(h.state.dto.notes.length, 1); h.unmount();
  });
  test(`${platform}: a new note cannot silently adopt a changed booking version or removed assignment`, async () => {
    for (const remove of [false, true]) {
      const h = app(platform); await h.open(); await h.draft();
      h.state.dto.bookings = remove ? [] : h.state.dto.bookings.map(row => ({ ...row, version: 'amended-v2' }));
      await h.press('Add booking note');
      assert.equal(h.posts().length, 0); assert.match(h.display(), /The booking changed/);
      if (!remove) assert.equal(h.button('Add booking note').disabled, true);
      h.unmount();
    }
  });
  test(`${platform}: lost committed response replays the exact receipt after amendment or assignment deletion and close`, async () => {
    for (const remove of [false, true]) {
      const h = app(platform); await h.open(); await h.draft();
      h.waitFor('POST', body => { h.commit(body); throw new TypeError('Response lost after commit'); });
      await h.press('Add booking note'); const first = copy(h.posts()[0].body);
      h.state.dto.bookings = remove ? [] : h.state.dto.bookings.map(row => ({ ...row, version: 'amended-v2' }));
      await h.press('Close'); await h.press('Booking notes'); await h.press('Retry same note');
      assert.deepEqual(h.posts().map(row => row.body), [first, first]);
      assert.equal(h.state.dto.notes.length, 1); assert.match(h.display(), /Booking note added/); h.unmount();
    }
  });
  test(`${platform}: uncertain unrecorded request reaches the server unchanged and stale 409 requires explicit review`, async () => {
    const h = app(platform); await h.open(); await h.draft();
    h.waitFor('POST', new TypeError('Connection lost before commit')); await h.press('Add booking note');
    const first = copy(h.posts()[0].body); h.state.dto.bookings[0].version = 'amended-v2';
    await h.press('Retry same note');
    assert.deepEqual(h.posts().map(row => row.body), [first, first]); assert.equal(h.state.dto.notes.length, 0);
    assert.match(h.display(), /The booking changed/); assert.doesNotMatch(h.display(), /Retry same note/);
    await h.press('Refresh booking notes'); assert.equal(h.button('Add booking note').disabled, true);
    await h.press('Booked Worker'); await h.press('Add booking note');
    assert.notEqual(h.posts()[2].body.request_id, first.request_id); assert.equal(h.posts()[2].body.expected_booking_version, 'amended-v2');
    assert.equal(h.state.dto.notes.length, 1); h.unmount();
  });
  test(`${platform}: double taps create one note and blank or overlong bodies never reach the write API`, async () => {
    const h = app(platform); await h.open(); await h.press('Booked Worker');
    for (const invalid of ['  \n ', 'x'.repeat(2001)]) {
      await h.edit(invalid); const save = h.button('Add booking note'); assert.equal(save.disabled, true);
      h.invoke(save); await h.settle(); assert.equal(h.posts().length, 0);
    }
    await h.edit('Arrival information.'); const request = deferred(); h.waitFor('GET', request);
    const save = h.button('Add booking note'); h.invoke(save); h.invoke(save); await h.settle();
    request.resolve(copy(h.state.dto)); await h.settle();
    assert.equal(h.posts().length, 1); assert.equal(h.state.dto.notes.length, 1); h.unmount();
  });
  test(`${platform}: worker history stays read-only even if a broad server projection claims management authority`, async () => {
    const h = app(platform, { readOnly: true }); h.state.dto.can_write = true; h.state.dto.notes = [note()];
    await h.open(); assert.match(h.display(), /Booking manager/); assert.match(h.display(), /read-only/);
    assert.doesNotMatch(h.display(), /Add a note|Add booking note/); assert.equal(h.posts().length, 0); h.unmount();
  });
  test(`${platform}: current-authority read denial clears the private draft, pending receipt and old handlers`, async () => {
    const h = app(platform); h.state.dto.notes = [note()]; await h.open(); await h.draft('Private draft text');
    h.waitFor('POST', new TypeError('Unknown outcome')); await h.press('Add booking note');
    const retry = h.button('Retry same note'); h.blur();
    h.waitFor('GET', json({ detail: 'Scope removed' }, 403)); await h.focus();
    assert.doesNotMatch(h.display(), /Booked Worker|Private draft text|Booking manager/);
    const count = h.state.calls.length; h.invoke(retry); await h.settle(); assert.equal(h.state.calls.length, count);
    h.state.dto.notes = []; await h.press('Refresh booking notes'); assert.doesNotMatch(h.display(), /Retry same note/); h.unmount();
  });
  test(`${platform}: current manager loss cannot replay an uncertain note through read-only authority`, async () => {
    const h = app(platform); await h.open(); await h.draft(); h.waitFor('POST', new TypeError('Unknown'));
    await h.press('Add booking note'); h.state.dto.can_write = false; await h.press('Retry same note');
    assert.equal(h.posts().length, 1); assert.match(h.display(), /can no longer add notes/);
    assert.doesNotMatch(h.display(), /Retry same note/); h.unmount();
  });
  test(`${platform}: session or same-id account replacement during the fresh read cannot write`, async () => {
    for (const replace of [false, true]) {
      const h = app(platform); await h.open(); await h.draft(); const request = deferred(); h.waitFor('GET', request);
      h.invoke(h.button('Add booking note')); await h.settle();
      if (replace) h.state.user = { ...h.state.user }; else h.state.session++;
      request.resolve(copy(h.state.dto)); await h.settle();
      assert.equal(h.posts().length, 0); assert.doesNotMatch(h.display(), /Booking note added/); h.unmount();
    }
  });
  test(`${platform}: account replacement cannot adopt a late successful write response`, async () => {
    const h = app(platform); await h.open(); await h.draft(); const request = deferred(); h.waitFor('POST', request);
    h.invoke(h.button('Add booking note')); await h.settle(); assert.equal(h.posts().length, 1);
    h.state.user = { id: 42, role: 'PHARMACIST' }; h.state.session++;
    h.state.dto = { can_write: false, bookings: [], notes: [] }; await h.settle();
    request.resolve({ can_write: true, bookings: [booked()], notes: [note()] }); await h.settle();
    assert.doesNotMatch(h.display(), /Booked Worker|Booking manager|Booking note added/); h.unmount();
  });
  test(`${platform}: blurred handlers cannot write and a resumed dialog rechecks authority`, async () => {
    const h = app(platform); await h.open(); await h.draft(); const save = h.button('Add booking note');
    h.blur(); h.invoke(save); await h.settle(); assert.equal(h.posts().length, 0);
    const count = h.state.calls.length; await h.focus(); assert.equal(h.state.calls.length, count + 1);
    h.invoke(save); await h.settle(); assert.equal(h.posts().length, 0);
    await h.press('Add booking note'); assert.equal(h.posts().length, 1); h.unmount();
  });
  test(`${platform}: several closed card controls register no navigation guards or private reads`, async () => {
    const h = app(platform, { instances: 2 }); await h.mount();
    assert.equal(h.state.guards, 0); assert.equal(h.state.calls.length, 0);
    await h.press('Booking notes'); assert.equal(h.state.guards, 1);
    await h.press('Close'); assert.equal(h.state.guards, 0);
    await h.press('Booking notes', 1); assert.equal(h.state.guards, 1); h.unmount(); assert.equal(h.state.guards, 0);
  });
  test(`${platform}: actual confirmed and history worker cards mount the authorized notes reader beside agreed terms`, async () => {
    for (const workerParent of ['confirmed', 'history']) {
      const h = app(platform, { readOnly: true, workerParent }); h.state.dto.notes = [note()];
      // The actual worker parent forces read-only, independently of the server management flag.
      h.state.dto.can_write = true;
      await h.mount(); assert.equal(h.render().filter(node => node.type === 'BookingAgreements').length, 1);
      if (platform === 'mobile') {
        await h.press('Review cancellations and incidents');
        assert.deepEqual(h.state.routes, ['/booking-cancellations']);
      }
      await h.press('Booking notes');
      assert.match(h.display(), /Booking manager/); assert.match(h.display(), /read-only/);
      assert.doesNotMatch(h.display(), /Add a note|Add booking note/);
      assert.ok(h.state.calls.length); assert.equal(h.posts().length, 0); h.unmount();
    }
  });
}
