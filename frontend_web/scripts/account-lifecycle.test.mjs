import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const jsx = (type, props) => ({ type, props });
const nodes = (tree, kind) => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, kind))
  : [...(tree.type === kind ? [tree.props] : []), ...nodes(tree.props?.children, kind), ...nodes(tree.props?.action, kind)];
function hooks() {
  const values = [], effects = [], cleanup = []; let cursor = 0;
  return {
    react: {
      useState(initial) { const index = cursor++; if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial; return [values[index], value => { values[index] = typeof value === 'function' ? value(values[index]) : value; }]; },
      useRef(initial) { return values[cursor++] ??= { current: initial }; },
      useCallback(fn, deps) { const index = cursor++, old = values[index]; if (!old || deps.some((value, i) => value !== old.deps[i])) values[index] = { fn, deps }; return values[index].fn; },
      useEffect(fn, deps) { const index = cursor++, old = values[index]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); values[index] = deps; },
    },
    render(component) { cursor = 0; const tree = component(); while (effects.length) effects.shift()(); return tree; },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}
const active = { state: 'ACTIVE', can_participate: true, waiting_days: 30, financial_retention_years: 7,
  paused_at: null, requested_at: null, deletion_due_at: null, erased_at: null, cleanup_pending: false,
  booking_obligations: [], cancellation_path: '/dashboard/booking-cancellations', detail: 'Own account' };
const pending = { ...active, state: 'DELETION_PENDING', can_participate: false,
  requested_at: '2026-11-30T10:00:00Z', deletion_due_at: '2026-12-30T10:00:00Z' };
function panel(native) {
  const h = hooks(), loads = [], saves = [], logouts = [], notices = [], routes = [], alerts = [];
  let user = { id: 1 }, sessionGeneration = 1, storedUser = user, delayedLogout = null;
  const core = {
    getAccountLifecycle: () => { const request = deferred(); loads.push(request); return request.promise; },
    updateAccountLifecycle: action => { const request = deferred(); saves.push({ ...request, action }); return request.promise; },
    deleteAccount: data => { const request = deferred(); saves.push({ ...request, action: 'delete', data }); return request.promise; },
  };
  const props = () => ({ accountId: user.id, onSignedOut: async notice => { notices.push(notice); logouts.push(user.id); }, onCancellations: () => routes.push('/dashboard/booking-cancellations') });
  const mui = new Proxy({}, { get: (_, name) => name });
  const mocks = {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': mui, '@chemisttasker/shared-core': core,
    'react-native': { Alert: { alert: (...args) => alerts.push(args) }, View: 'View', Text: 'Text',
      Platform: { OS: 'ios' }, AccessibilityInfo: {}, StyleSheet: { create: value => value } },
    'react-native-paper': { Button: 'Button', Card: { Content: 'Card.Content' }, Divider: 'Divider', Text: 'Text', TextInput: 'TextInput', useTheme: () => ({ colors: { error: 'red' } }) },
    '@/components/ui/Button': { Button: 'Button' },
    '@/components/ui/BrandActivityIndicator': { BrandActivityIndicator: 'Spinner' },
    '@/constants/tokens': {
      colors: { textPrimary: 'navy', textSecondary: 'slate', surfaceBg: 'white', border: 'grey', subtleBg: 'white',
        tone: { violet: { bg: 'lightviolet', fg: 'purple' } },
        status: { green: { bg: 'lightgreen', fg: 'green' }, amber: { bg: 'amber' }, red: { bg: 'pink' } } },
      font: { inter: { semiBold: 'Inter600' }, outfit: { medium: 'Outfit500', semiBold: 'Outfit600' } }, radius: { card: 20, nested: 14, pill: 999 },
      type: { titleSmall: { fontSize: 14 } },
      space: { xs: 4, sm: 8, md: 12, lg: 16 },
    },
    'expo-router': { useRouter: () => ({ replace: path => routes.push(path), push: path => routes.push(path) }) },
    '@/context/AuthContext': { useAuth: () => ({ user, logout: async () => { logouts.push(user.id); if (delayedLogout) return delayedLogout.promise; storedUser = null; sessionGeneration++; } }) },
    '@/utils/authSession': { getSessionGeneration: () => sessionGeneration, readStoredSession: async () => ({ user: storedUser }) },
  };
  const path = native ? 'frontend_mobile/roles/shared/AccountLifecyclePanel.tsx' : 'frontend_web/shared/AccountLifecyclePanel.tsx';
  const source = fs.readFileSync(new URL(path, root), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, Date, console, require(name) { if (!(name in mocks)) throw new Error(name); return mocks[name]; } }, { filename: path });
  const render = () => h.render(() => module.exports.default(props()));
  const button = label => nodes(render(), 'Button').find(row => String(native ? row.label : row.children).trim() === label);
  const click = label => { const target = button(label); assert.ok(target, `missing button ${label}`); return target[native ? 'onPress' : 'onClick'](); };
  const input = (label, value) => { const target = nodes(render(), native ? 'TextInput' : 'TextField').find(row => row.label === label); assert.ok(target, `missing input ${label}`); return target[native ? 'onChangeText' : 'onChange'](native ? value : { target: { value } }); };
  const fillDeletion = () => { click('I prefer to delete my account'); input('Reason for leaving', 'Moving on'); input('Type DELETE to request deletion', 'DELETE'); };
  return { ...h, render, button, click, input, fillDeletion, loads, saves, logouts, notices, routes, alerts,
    async start(value = active) { render(); loads[0].resolve(value); await tick(); return render(); },
    switchAccount() { user = { id: 2 }; storedUser = user; sessionGeneration++; render(); return render(); },
    delayLogout() { delayedLogout = deferred(); return delayedLogout; },
  };
}

for (const native of [false, true]) {
  const label = native ? 'Expo' : 'Vite';
  const pauseLabel = native ? 'Pause account' : 'Pause my account';
  const deleteLabel = native ? 'Request deletion' : 'Request deletion in 30 days';
  test(`${label} actual panel offers pause first, requires deletion reason and explicit confirmation, and fences duplicate taps`, async () => {
    const p = panel(native); await p.start();
    assert.ok(p.button(pauseLabel)); assert.equal(p.button(deleteLabel), undefined);
    p.click('I prefer to delete my account');
    assert.equal(p.button(deleteLabel).disabled, true);
    p.input('Reason for leaving', 'Moving on'); assert.equal(p.button(deleteLabel).disabled, true);
    p.input('Type DELETE to request deletion', 'DELETE'); assert.equal(p.button(deleteLabel).disabled, false);
    p.click(deleteLabel); p.click(deleteLabel); assert.equal(p.saves.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(p.saves[0].data)), { reason: 'Moving on', pauseOffered: true });
    p.saves[0].resolve(pending); await tick();
    assert.deepEqual(p.logouts, [1]);
    assert.match(JSON.stringify(native ? p.alerts : p.notices), /30-day|DELETION_PENDING/);
    p.unmount();
  });
  test(`${label} interrupted deletion requires a read-only status check before any deliberate retry`, async () => {
    const statusError = /We couldn't check your account status\. Check it again before making a change\./;
    const p = panel(native); p.render(); p.loads[0].reject(new Error('Offline')); await tick();
    assert.match(JSON.stringify(p.render()), native ? /Offline/ : statusError);
    assert.equal(p.button('Try again'), undefined);
    p.click('Check account status'); p.loads[1].resolve(active); await tick();
    p.fillDeletion();
    const retainedDelete = p.button(deleteLabel)[native ? 'onPress' : 'onClick'];
    p.click(deleteLabel); p.saves[0].reject(new Error('Connection interrupted')); await tick();
    assert.equal(p.logouts.length, 0); assert.match(JSON.stringify(p.render()), native ? /Connection interrupted/ : statusError);
    assert.equal(p.button(deleteLabel), undefined);
    retainedDelete(); assert.equal(p.saves.length, 1);
    p.click('Check account status'); p.loads[2].reject(new Error('Still offline')); await tick();
    assert.equal(p.button(deleteLabel), undefined); assert.equal(p.saves.length, 1);
    p.click('Check account status'); p.loads[3].resolve(active); await tick();
    assert.equal(p.saves.length, 1); assert.match(JSON.stringify(p.render()), /Moving on/);
    retainedDelete(); assert.equal(p.saves.length, 1);
    p.click(deleteLabel); assert.equal(p.saves.length, 2);
    p.saves[1].resolve(pending); await tick(); assert.equal(p.logouts.length, 1); p.unmount();
  });
  test(`${label} checking an interrupted deletion shows an already recorded request without sending it again`, async () => {
    const p = panel(native); await p.start(); p.fillDeletion(); p.click(deleteLabel);
    p.saves[0].reject(new Error('Connection interrupted')); await tick();
    p.click('Check account status'); p.loads[1].resolve(pending); await tick();
    assert.match(JSON.stringify(p.render()), /deletion request is saved/);
    assert.ok(p.button(native ? 'Cancel deletion' : 'Cancel deletion and keep my account'));
    assert.equal(p.button(deleteLabel), undefined); assert.equal(p.saves.length, 1);
    assert.equal(p.logouts.length, 0); p.unmount();
  });
  test(`${label} a validated booking rejection still leads straight to cancellation review`, async () => {
    const p = panel(native); await p.start(); p.fillDeletion(); p.click(deleteLabel);
    p.saves[0].reject({ status: 409, payload: { code: 'account_bookings_outstanding', detail: 'Resolve confirmed work first.',
      booking_obligations: [{ kind: 'BOOKING', assignment_id: 1, shift_id: 2, pharmacy_id: 3 }] } });
    await tick();
    assert.equal(p.button(deleteLabel), undefined);
    p.click('Review cancellations');
    assert.deepEqual(p.routes, [native ? '/booking-cancellations' : '/dashboard/booking-cancellations']);
    assert.equal(p.loads.length, 1); p.unmount();
  });
  test(`${label} a verified deleted account is shown as closed with no lifecycle choices`, async () => {
    const p = panel(native); await p.start({ ...active, state: 'DELETED', can_participate: false, erased_at: '2026-12-03T10:00:00Z' });
    assert.match(JSON.stringify(p.render()), /This account has been deleted/);
    assert.equal(p.button(pauseLabel), undefined);
    assert.equal(p.button('I prefer to delete my account'), undefined); p.unmount();
  });
  test(`${label} canonical booking obligations keep deletion disabled and lead to cancellation review`, async () => {
    const p = panel(native); await p.start({ ...active, booking_obligations: [{ kind: 'BOOKING', assignment_id: 1, shift_id: 2, pharmacy_id: 3 }] });
    assert.equal(p.button('I prefer to delete my account'), undefined);
    assert.equal(p.button(deleteLabel), undefined);
    p.click('Review cancellations'); assert.deepEqual(p.routes, [native ? '/booking-cancellations' : '/dashboard/booking-cancellations']);
    assert.equal(p.saves.length, 0); p.unmount();
  });
  test(`${label} saved cleanup failure acknowledges the waiting period and exits the revoked session`, async () => {
    const p = panel(native); await p.start(); p.fillDeletion(); p.click(deleteLabel);
    p.saves[0].resolve({ ...pending, cleanup_pending: true });
    await tick(); assert.deepEqual(p.logouts, [1]);
    assert.match(JSON.stringify(native ? p.alerts : p.notices), /still pending|"cleanup_pending":true/); p.unmount();
  });
  test(`${label} pending cleanup and cancellation are explicit, with success acknowledgment`, async () => {
    const p = panel(native); await p.start({ ...pending, cleanup_pending: true });
    p.click('Retry closing interests and offers'); assert.equal(p.saves[0].action, 'retry_cleanup');
    p.saves[0].resolve(pending); await tick();
    assert.match(JSON.stringify(p.render()), /interests and offers (have been|are) closed/);
    p.click(native ? 'Cancel deletion' : 'Cancel deletion and keep my account'); assert.equal(p.saves[1].action, 'cancel_deletion');
    p.saves[1].resolve(active); await tick(); assert.match(JSON.stringify(p.render()), /Your account is active again/);
    assert.equal(p.logouts.length, 0); p.unmount();
  });
  test(`${label} old account loads and saves cannot reveal data or log out a replacement account`, async () => {
    const p = panel(native); await p.start(); p.fillDeletion(); p.click(deleteLabel);
    p.switchAccount(); p.loads[1].resolve(active); await tick();
    p.saves[0].resolve(pending); await tick();
    assert.equal(p.logouts.length, 0); assert.doesNotMatch(JSON.stringify(p.render()), /Moving on|DELETION_PENDING/); p.unmount();
    const oldLoad = panel(native); oldLoad.render(); oldLoad.switchAccount();
    oldLoad.loads[1].resolve(active); await tick(); oldLoad.loads[0].resolve(pending); await tick();
    assert.ok(oldLoad.button(pauseLabel)); assert.doesNotMatch(JSON.stringify(oldLoad.render()), /deletion request is saved/); oldLoad.unmount();
  });
  test(`${label} paused accounts resume through the existing authenticated endpoint`, async () => {
    const p = panel(native); await p.start({ ...active, state: 'PAUSED', can_participate: false });
    p.click(native ? 'Resume account' : 'Resume my account'); assert.equal(p.saves[0].action, 'resume');
    p.saves[0].resolve(active); await tick(); assert.equal(p.logouts.length, 0);
    assert.match(JSON.stringify(p.render()), /Your account is active again/); p.unmount();
  });
}
test('Expo delayed canonical logout never replaces the new account navigation', async () => {
  const p = panel(true); await p.start(); const logout = p.delayLogout();
  p.click('Pause account'); p.saves[0].resolve({ ...active, state: 'PAUSED', can_participate: false }); await tick();
  assert.equal(p.logouts.length, 1); p.switchAccount(); logout.resolve(); await tick();
  assert.deepEqual(p.routes, []); p.unmount();
});


const expoBooking = { kind: 'BOOKING', assignment_id: 1, shift_id: 2, pharmacy_id: 3 };

test('Expo leads with booking review and only a read-only check can reveal the form', async () => {
  const p = panel(true);
  await p.start({ ...active, booking_obligations: [expoBooking] });
  const actual = p.render();
  const headings = nodes(actual, 'Text').filter(item => item.accessibilityRole === 'header').map(item => item.children);
  assert.deepEqual(headings, ['Pause or delete your account', 'Resolve confirmed bookings first', 'Take a break']);
  const buttons = nodes(actual, 'Button');
  assert.deepEqual(buttons.slice(0, 2).map(({ label }) => label), ['Review cancellations', 'Check if I can request deletion']);
  assert.equal(buttons[0].variant ?? 'primary', 'primary');
  assert.equal(p.button('Pause account').variant, 'outlined');
  assert.deepEqual(nodes(actual, 'TextInput'), []);
  assert.match(JSON.stringify(actual), /30-day waiting period.*seven years/);
  p.click('Check if I can request deletion');
  assert.equal(p.loads.length, 2);
  p.loads[1].resolve(active); await tick();
  assert.ok(p.button('I prefer to delete my account'));
  assert.equal(p.saves.length, 0); p.unmount();
});

test('Expo discards consent and fences an old submit after a new booking rejection', async () => {
  const p = panel(true); await p.start(); p.fillDeletion();
  const oldSubmit = p.button('Request deletion').onPress;
  oldSubmit();
  p.saves[0].reject({ status: 409, payload: { code: 'account_bookings_outstanding', booking_obligations: [expoBooking] } });
  await tick();
  assert.equal(p.button('Request deletion'), undefined);
  oldSubmit(); assert.equal(p.saves.length, 1);
  p.click('Check if I can request deletion');
  p.loads[1].resolve(active); await tick();
  assert.equal(p.saves.length, 1);
  const inputs = nodes(p.render(), 'TextInput');
  assert.equal(inputs.find(input => input.label === 'Reason for leaving').value, 'Moving on');
  assert.equal(inputs.find(input => input.label === 'Type DELETE to request deletion').value, '');
  assert.equal(p.button('Request deletion').disabled, true);
  oldSubmit(); assert.equal(p.saves.length, 1); p.unmount();
});

test('Expo never substitutes an internal roster assignment for a definitive booking rejection', async () => {
  const p = panel(true); await p.start(); p.fillDeletion(); p.click('Request deletion');
  p.saves[0].reject({ status: 409, payload: { code: 'account_bookings_outstanding',
    booking_obligations: [{ ...expoBooking, kind: 'INTERNAL_ROSTER' }] } });
  await tick();
  assert.equal(p.button('Review cancellations'), undefined);
  assert.ok(p.button('Check account status'));
  assert.equal(p.button('Request deletion'), undefined);
  assert.equal(p.saves.length, 1); p.unmount();
});

test('Expo announces read and write progress and hides the status badge until the account is verified', async () => {
  const p = panel(true);
  const live = tree => nodes(tree, 'Text').filter(item => item.accessibilityLiveRegion === 'polite').map(item => item.children);
  let tree = p.render();
  assert.deepEqual(live(tree), ['Checking account options…']);
  assert.doesNotMatch(JSON.stringify(tree), /Account active/);
  p.loads[0].resolve(active); await tick();
  tree = p.render();
  assert.deepEqual(live(tree), []);
  assert.match(JSON.stringify(tree), /Account active/);
  p.click('Pause account');
  tree = p.render();
  assert.deepEqual(live(tree), ['Saving your account choice…']);
  assert.equal(p.button('Pause account').disabled, true);
  p.saves[0].reject(new Error('Connection interrupted')); await tick();
  tree = p.render();
  assert.deepEqual(live(tree), []);
  assert.doesNotMatch(JSON.stringify(tree), /Account active/);
  assert.ok(p.button('Check account status'));
  assert.equal(p.button('Pause account'), undefined); p.unmount();
});
