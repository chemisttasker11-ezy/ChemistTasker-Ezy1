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
const detailPath = '/shift-offers/18/requirements/';
const choice = { code: 'vaccination', mode: 'PROFILE', label: 'Vaccination', profile_section: 'skills', met: false, state: 'missing' };
const fixture = (manager = true) => ({
  offer_id: 18, shift_id: 4, worker_name: 'Private Worker', worker_role: 'PHARMACIST', status: 'PENDING', version: 0,
  requirements: [], options: [
    { code: 'gov_id', label: 'Photo ID', modes: ['VERIFIED'], profile_section: 'identity' },
    { code: 'vaccination', label: 'Vaccination', modes: ['PROFILE', 'VERIFIED'], profile_section: 'skills' },
    { code: 'indemnity', label: 'Indemnity cover', modes: ['SHOWN'], profile_section: 'regulatory' },
  ], created_at: null, reviewed_at: null, declined_at: null, can_manage: manager, can_edit: manager,
  can_review: !manager, can_decline: !manager, edit_blocked_reason: null,
});

function app(platform, { manager = true, detail = false, terms = false } = {}) {
  const engine = createHookScheduler(), listeners = new Map(), cache = new Map();
  const state = { user: { id: 7, role: manager ? 'OWNER' : 'PHARMACIST' }, session: 1, dto: fixture(manager), calls: [], routes: [], changes: 0, guardCalls: 0,
    accepted: [], offers: [{ id: 17, engagementTermsPreview: null }, { id: 82, engagementTermsPreview: {
      acceptanceRequired: true, blocked: false, engagementKind: 'EMPLOYEE', requirementsVersion: 3,
      requirements: [{ code: 'vaccination', mode: 'PROFILE', label: 'Vaccination' }], occurrences: [],
    } }] };
  const replies = new Map();
  const waitFor = (method, url, reply) => { const key = `${method} ${url}`; replies.set(key, [...(replies.get(key) || []), reply]); };
  const fetchApi = async (url, options = {}) => {
    const method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : null;
    state.calls.push({ method, url, body });
    const queue = replies.get(`${method} ${url}`);
    if (queue?.length) {
      const result = queue.shift(); if (result instanceof Error) throw result;
      return result?.promise ? result.promise : typeof result === 'function' ? result(body) : copy(result);
    }
    if (method === 'GET') return url === detailPath ? copy(state.dto) : [copy(state.dto)];
    if (url === detailPath) {
      state.dto = { ...state.dto, version: state.dto.version + 1, requirements: body.requirements.map(item => ({ ...choice, ...item })) };
      return copy(state.dto);
    }
    if (url.endsWith('/review-requirements/')) { state.dto = { ...state.dto, reviewed_at: '2026-11-30T12:00:00Z', can_review: false }; return copy(state.dto); }
    return { detail: 'Offer declined.' };
  };
  const events = {
    addEventListener: (name, callback) => { const set = listeners.get(name) || new Set(); set.add(callback); listeners.set(name, set); return { remove: () => set.delete(callback) }; },
    removeEventListener: (name, callback) => listeners.get(name)?.delete(callback),
  };
  const document = { ...events, visibilityState: 'visible' };
  const Dialog = Object.assign(function Dialog(props) { return props.open === false || props.visible === false ? null : jsx('Dialog', props); }, { Title: 'DialogTitle', ScrollArea: 'DialogContent', Actions: 'DialogActions' });
  const Card = Object.assign(function Card(props) { return jsx('Card', props); }, { Content: 'CardContent' });
  const Checkbox = Object.assign(function Checkbox(props) { return jsx('Checkbox', props); }, { Item: 'CheckboxItem' });
  const ui = new Proxy({ Dialog, Card, Checkbox, RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' },
    FormControlLabel: props => jsx('FormControlLabel', { ...props, children: [props.control, props.label] }) }, { get: (obj, key) => obj[key] || key });
  const guard = { markClean() {}, confirmDiscard(fn) { fn?.(); return Promise.resolve(true); } };
  const folder = platform === 'web' ? 'frontend_web/src/features/offers' : 'frontend_mobile/features/offers';
  function load(relative) {
    const filename = path.resolve(root, relative);
    if (cache.has(filename)) return cache.get(filename);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const exports = {}; cache.set(filename, exports);
    const modules = {
      react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      '@mui/material': ui, 'react-native-paper': ui, '@/components/ui/Dialog': ui,
      'react-native': { ...ui, View: 'View', Text: 'Text', ScrollView: 'ScrollView', AppState: events, StyleSheet: { create: value => value } },
      'react-router-dom': { useNavigate: () => value => state.routes.push(value), useParams: () => ({ id: '18' }) },
      'expo-router': { useRouter: () => ({ push: value => state.routes.push(value) }), useFocusEffect: engine.useFocusEffect },
      '@/components/ui/ContentState': {
        ContentState: ({ kind, title, description, actionLabel = kind === 'error' || kind === 'offline' ? 'Try again' : undefined, onAction }) =>
          jsx('ContentState', { kind, children: [
            title, description, actionLabel && onAction ? jsx('Button', { label: actionLabel, onPress: onAction }) : null,
          ] }),
      },
      '@/features/parity/ParityUI': { InfoNote: 'InfoNote' },
      '@/features/parity/utils': { idempotencyKey: randomUUID },
      '@/components/ui/ContentState': {
        ContentState: ({ kind, title, description, actionLabel, onAction }) => jsx('ContentState', {
          kind, children: [title, description,
            onAction ? jsx('Button', { children: actionLabel ?? 'Try again', onPress: onAction }) : null],
        }),
      },
      '@/components/ui': { Button: 'Button', Pill: 'Pill', ScalePressable: 'ScalePressable', BottomSheet: props => jsx('BottomSheet', { children: [props.children, props.footer] }) },
      'lucide-react-native': { Square: 'Square', SquareCheck: 'SquareCheck' },
      '@/constants/tokens': { colors: { status: { amber: {}, red: {} } }, font: { inter: {}, outfit: {} },
        radius: {}, space: {}, touch: {}, type: { titleSmall: {}, bodyMedium: {}, bodySmall: {} } },
    };
    vm.runInNewContext(compiled, { exports, module: { exports }, console, Date, URL, URLSearchParams,
      window: events, document, crypto: { randomUUID },
      require(name) {
        if (name in modules) return modules[name];
        if (name === '@chemisttasker/shared-core') return {
          ...load('shared-core/src/utils/slotDisplay.ts'),
          offerRequirements: load('shared-core/src/domains/shifts/offerRequirements.ts').offerRequirements,
          getApiConfig: () => ({ getSessionGeneration: () => state.session }),
        };
        if (name === '../../transport/application') return { fetchApi };
        if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: state.user }) };
        if (name.endsWith('useUnsavedChangesGuard')) return { useUnsavedChangesGuard: () => { state.guardCalls++; return guard; } };
        if (name === '@/features/offers/requirementPresentation') return load('frontend_mobile/features/offers/requirementPresentation.ts');
        if (name === '../../cancellation-policy-review') return load('frontend_mobile/roles/shared/shifts/cancellation-policy-review.tsx');
        if (name.startsWith('.')) {
          const target = path.resolve(path.dirname(filename), name);
          return load(path.relative(root, fs.existsSync(`${target}.ts`) ? `${target}.ts` : `${target}.tsx`));
        }
        throw new Error(`Unmocked ${name} in ${filename}`);
      },
    }, { filename });
    return exports;
  }
  const screen = load(`${folder}/OfferRequirements.tsx`);
  const termsComponent = terms ? load(platform === 'web'
    ? 'frontend_web/src/pages/dashboard/sidebar/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx'
    : 'frontend_mobile/roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog.tsx').default : null;
  const component = () => terms ? jsx(termsComponent, { open: true, visible: true, offers: state.offers,
    onConfirm: value => state.accepted.push(value), onClose() {}, onDismiss() {}, status: 'fresh' })
    : jsx(detail ? (platform === 'web' ? screen.default : screen.OfferRequirementsDetail)
    : manager ? screen.ManagerOfferRequirements : screen.WorkerOfferRequirementsInbox, { shiftId: 4, offerId: 18, onChanged: () => { state.changes++; } });
  const render = () => engine.render(component), settle = () => engine.settle(component);
  const button = prefix => {
    const found = render().find(node => node.type === 'Button' && text(node).replace(/\s+/g, ' ').startsWith(prefix));
    assert.ok(found, `Missing button ${prefix}: ${render().map(text).join(' | ')}`); return found.props;
  };
  const press = async prefix => { const node = button(prefix); assert.equal(Boolean(node.disabled), false, `${prefix} disabled`); (node.onClick || node.onPress)(); await settle(); };
  const toggle = label => {
    const node = render().find(node => node.type === (platform === 'web' ? 'FormControlLabel' : 'CheckboxItem') && node.props.label === label);
    assert.ok(node, `Missing choice ${label}`);
    if (platform === 'web') { const control = node.props.control.props; assert.equal(control.disabled, false); control.onChange({}, !control.checked); }
    else { assert.equal(node.props.disabled, false); node.props.onPress(); }
  };
  const mount = async () => { await settle(); engine.focus(); await settle(); };
  const blur = () => { if (platform === 'web') for (const fn of listeners.get('blur') || []) fn(); else engine.blur(); };
  const focus = async () => { if (platform === 'web') for (const fn of listeners.get('focus') || []) fn(); else engine.focus(); await settle(); };
  return { state, waitFor, render, settle, button, press, toggle, mount, blur, focus, unmount: engine.unmount,
    async open() { await mount(); if (!detail) { await press(manager ? 'Booking requirements' : 'Review requested'); await press('Private Worker'); } },
    async mode(value) { const node = render().find(node => node.type === (platform === 'web' ? 'TextField' : 'RadioGroup'));
      assert.ok(node); if (platform === 'web') node.props.onChange({ target: { value } }); else node.props.onValueChange(value); await settle(); },
    posts: () => state.calls.filter(call => call.method === 'POST'),
    display: () => render().map(text).join(' '),
  };
}

for (const platform of ['web', 'mobile']) {
  test(`${platform}: actual manager controls send selected canonical modes and a UUID after a current authorized read`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle(); await h.mode('VERIFIED');
    const before = h.state.calls.length; await h.press('Save requirements');
    assert.deepEqual(h.state.calls.slice(before).map(row => [row.method, row.url]), [['GET', detailPath], ['POST', detailPath]]);
    assert.deepEqual(h.posts()[0].body.requirements, [{ code: 'vaccination', mode: 'VERIFIED' }]);
    assert.equal(h.posts()[0].body.expected_version, 0);
    assert.match(h.posts()[0].body.request_id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    assert.equal(h.state.changes, 1); assert.match(h.display(), /Requirements saved/); h.unmount();
  });
  test(`${platform}: removing every selected condition sends an explicit empty revision`, async () => {
    const h = app(platform); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
    h.toggle('Vaccination'); await h.settle(); await h.press('Save requirements');
    assert.deepEqual(h.posts()[0].body.requirements, []); assert.equal(h.posts()[0].body.expected_version, 3); h.unmount();
  });
  test(`${platform}: a lost save response preserves UUID, version and choices across close and retry`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    h.waitFor('POST', detailPath, new TypeError('Lost response')); await h.press('Save requirements');
    const first = copy(h.posts()[0].body); await h.press('Close'); await h.press('Booking requirements');
    await h.press('Retry saving requirements');
    assert.deepEqual(h.posts().map(row => row.body), [first, first]); assert.equal(h.state.changes, 1); h.unmount();
  });
  test(`${platform}: double taps send one mutation and a changed server version sends none`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    const pending = deferred(); h.waitFor('GET', detailPath, pending);
    const save = h.button('Save requirements'); (save.onClick || save.onPress)(); (save.onClick || save.onPress)();
    assert.equal(h.posts().length, 0); pending.resolve({ ...h.state.dto, version: 2, requirements: [choice] }); await h.settle();
    assert.equal(h.posts().length, 0); assert.match(h.display(), /changed these requirements/); h.unmount();
  });
  test(`${platform}: focus denial clears private details and rejects a retained save handler`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    const save = h.button('Save requirements'); h.blur();
    h.waitFor('GET', detailPath, Object.assign(new Error('No longer available'), { status: 403 })); await h.focus();
    assert.doesNotMatch(h.display(), /Private Worker/); (save.onClick || save.onPress)(); await h.settle();
    assert.equal(h.posts().length, 0); h.unmount();
  });
  test(`${platform}: logout during the fresh read prevents the mutation`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    const pending = deferred(); h.waitFor('GET', detailPath, pending);
    const save = h.button('Save requirements'); (save.onClick || save.onPress)();
    h.state.session++; pending.resolve(copy(h.state.dto)); await h.settle();
    assert.equal(h.posts().length, 0); assert.equal(h.state.changes, 0); h.unmount();
  });
  test(`${platform}: a late write after account replacement cannot report success or refresh the prior account`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    const pending = deferred(); h.waitFor('POST', detailPath, pending); await h.press('Save requirements');
    h.state.user = { id: 99, role: 'OWNER' }; h.state.session++; h.state.dto = { ...h.state.dto, worker_name: 'Current account worker' };
    await h.settle(); pending.resolve({ ...fixture(), version: 1, requirements: [choice] }); await h.settle();
    assert.doesNotMatch(h.display(), /Private Worker|Requirements saved/); assert.equal(h.state.changes, 0); h.unmount();
  });
  test(`${platform}: workers can review unmet evidence through the real versioned endpoint`, async () => {
    const h = app(platform, { manager: false, detail: true }); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
    assert.match(h.display(), /Needs attention/); await h.press('I have reviewed');
    assert.deepEqual(h.posts().map(row => [row.url, row.body]), [['/shift-offers/18/review-requirements/', { version: 3 }]]);
    assert.match(h.display(), /Requirements reviewed/); h.unmount();
  });
  test(`${platform}: worker decline requires the visible confirmation and retries the same version`, async () => {
    const h = app(platform, { manager: false, detail: true }); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
    await h.press('Decline offer'); assert.equal(h.posts().length, 0);
    h.waitFor('POST', '/shift-offers/18/decline/', new TypeError('Lost response')); await h.press('Confirm decline offer');
    await h.press('Retry decline');
    assert.deepEqual(h.posts().map(row => row.body), [{ requirements_version: 3 }, { requirements_version: 3 }]);
    assert.match(h.display(), /Offer declined/); h.unmount();
  });
  test(`${platform}: profile remediation rechecks the current offer and opens the existing skills editor`, async () => {
    const h = app(platform, { manager: false, detail: true }); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
    await h.press('Update Vaccination');
    assert.deepEqual(h.state.routes, [platform === 'web' ? '/onboarding/pharmacist?step=skills' : '/pharmacist/profile-skills']);
    assert.equal(h.posts().length, 0); h.unmount();
  });
  test(`${platform}: a successful lost decline is resolved from its own current receipt without repeating the mutation`, async () => {
    const h = app(platform, { manager: false, detail: true }); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
    await h.press('Decline offer');
    h.waitFor('POST', '/shift-offers/18/decline/', () => {
      h.state.dto = { ...h.state.dto, declined_at: '2026-11-30T12:00:00Z', status: 'DECLINED', can_decline: false };
      throw new TypeError('Response lost after commit');
    });
    await h.press('Confirm decline offer'); await h.press('Retry decline');
    assert.equal(h.posts().length, 1); assert.match(h.display(), /Offer declined/); h.unmount();
  });
  test(`${platform}: a checkout that becomes active before the fresh read prevents manager edits`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    h.state.dto = { ...h.state.dto, can_edit: false, edit_blocked_reason: 'The pharmacy is confirming this offer.' };
    await h.press('Save requirements'); assert.equal(h.posts().length, 0);
    assert.match(h.display(), /pharmacy is confirming/); h.unmount();
  });
  test(`${platform}: a newer worker revision must be shown before review or decline`, async () => {
    for (const action of ['review', 'decline']) {
      const h = app(platform, { manager: false, detail: true }); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
      if (action === 'decline') await h.press('Decline offer');
      h.state.dto = { ...h.state.dto, version: 4 };
      await h.press(action === 'review' ? 'I have reviewed' : 'Confirm decline offer');
      assert.equal(h.posts().length, 0); assert.match(h.display(), /Requirements version 4/); h.unmount();
    }
  });
  test(`${platform}: current profile navigation cannot complete after logout`, async () => {
    const h = app(platform, { manager: false, detail: true }); h.state.dto = { ...h.state.dto, version: 3, requirements: [choice] }; await h.open();
    const pending = deferred(); h.waitFor('GET', detailPath, pending);
    const control = h.button('Update Vaccination'); (control.onClick || control.onPress)();
    h.state.session++; pending.resolve(copy(h.state.dto)); await h.settle();
    assert.deepEqual(h.state.routes, []); h.unmount();
  });
  test(`${platform}: the actual acceptance dialog shows the exact offer and requirements version without introducing an evidence gate`, async () => {
    const h = app(platform, { terms: true }); await h.mount();
    assert.match(h.display(), /Offer #\s*82\s*· Booking requirements version\s*3/);
    assert.doesNotMatch(h.display(), /Offer #\s*17/);
    assert.match(h.display(), /Vaccination/); assert.match(h.display(), /Shown in profile/);
    assert.equal(h.button('Accept & confirm').disabled, true);
    const control = h.render().find(node => platform === 'web' ? node.type === 'Checkbox' : node.type === 'ScalePressable' && node.props.accessibilityRole === 'checkbox');
    assert.ok(control);
    if (platform === 'web') control.props.onChange({}, true); else control.props.onPress();
    await h.settle(); await h.press('Accept & confirm');
    assert.equal(h.state.accepted.length, 1); assert.equal(h.state.accepted[0].engagementTermsAccepted, true); h.unmount();
  });
  test(`${platform}: same-account scope replacement fences an older permission read`, async () => {
    const h = app(platform); await h.open(); h.toggle('Vaccination'); await h.settle();
    const pending = deferred(); h.waitFor('GET', detailPath, pending);
    const old = h.button('Save requirements'); (old.onClick || old.onPress)();
    h.state.user = { ...h.state.user, memberships: [] };
    h.waitFor('GET', '/shifts/4/offer-requirements/', Object.assign(new Error('Revoked'), { status: 403 }));
    await h.settle(); pending.resolve(fixture()); await h.settle();
    assert.equal(h.posts().length, 0); assert.doesNotMatch(h.display(), /Private Worker/); h.unmount();
  });
  test(`${platform}: unrevealed candidate evidence has a neutral display without claiming it is missing`, async () => {
    const h = app(platform); h.state.dto = { ...h.state.dto, worker_name: 'Candidate', version: 2,
      requirements: [{ ...choice, profile_section: null, state: 'profile_not_revealed', met: false }] };
    await h.mount(); await h.press('Booking requirements'); await h.press('Candidate');
    assert.match(h.display(), /Profile not revealed/); assert.doesNotMatch(h.display(), /Needs attention|Private Worker/);
    assert.equal(h.posts().length, 0); h.unmount();
  });
}

// useBlocker is owned by the open form; inactive cards must not compete for it.
test('GM15-47 Vite worker separately agrees to a required current cancellation policy, but legacy advice is not consent', async () => {
  const h = app('web', { terms: true });
  const policy = { policyVersion:'reviewed-a', noticeBands:[{minimumNoticeHours:24, percent:10}],
    beforeStartPercent:15, atOrAfterStartPercent:20 };
  function setReview(required, version) {
    h.state.offers = h.state.offers.map(offer => offer.id !== 82 ? offer : ({ ...offer,
      engagementTermsPreview: { ...offer.engagementTermsPreview, termsVersion: version,
        cancellationPolicyConsentRequired: required, cancellationCompensation: policy } }));
  }
  setReview(true, 'v1');
  await h.mount();
  const approve = 'I have reviewed and agree to the cancellation policy above.';
  const existing = 'I have reviewed and accept the shift engagement terms, dates and agreed rates above.';
  const checkTerms = async () => {
    const node = h.render().find(value => value.type === 'FormControlLabel' && value.props.label === existing);
    assert.ok(node);
    node.props.control.props.onChange({}, true);
    await h.settle();
  };
  await checkTerms();
  assert.match(h.display(), /The pharmacy still needs to confirm your booking\./);
  assert.doesNotMatch(h.display(), /Accept & confirm shift/);
  assert.equal(h.button('Accept offer').disabled, true);
  assert.match(h.display(), /separate from platform booking fees/);
  h.toggle(approve); await h.settle();
  assert.equal(h.button('Accept offer').disabled, false);
  setReview(true, 'v2'); await h.settle();
  await checkTerms();
  assert.equal(h.button('Accept offer').disabled, true, 'new terms never inherit the checkbox');
  h.toggle(approve); await h.settle();
  await h.press('Accept offer');
  assert.equal(h.state.accepted[0].cancellationPolicyAccepted, true);
  setReview(undefined, 'legacy'); await h.settle();
  assert.doesNotMatch(h.display(), /I have reviewed and agree to the cancellation policy/);
  assert.doesNotMatch(h.display(), /The pharmacy still needs to confirm your booking/);
  assert.match(h.display(), /Accept & confirm shift/);
  await checkTerms(); await h.press('Accept & confirm');
  assert.ok(!Object.hasOwn(h.state.accepted[1], 'cancellationPolicyAccepted'));
  h.unmount();
});

test('closed Vite requirement controls do not register an unsaved form blocker', async () => {
  const h = app('web'); await h.mount();
  assert.equal(h.state.guardCalls, 0);
  await h.press('Booking requirements'); assert.ok(h.state.guardCalls > 0);
  await h.press('Close'); const calls = h.state.guardCalls;
  await h.settle(); assert.equal(h.state.guardCalls, calls); h.unmount();
});

for (const platform of ['web', 'mobile']) {
  test(`${platform}: an exact dated external offer shows existing cancellation pay without a new acceptance gate`, async () => {
    const h = app(platform, { terms: true });
    h.state.offers[1].engagementTermsPreview.cancellationCompensation = {
      policyVersion: 'grill-cancellation-20261130-nopen-r04d',
      noticeBands: [
        { minimumNoticeHours: 72, percent: 0 }, { minimumNoticeHours: 48, percent: 5 },
        { minimumNoticeHours: 24, percent: 10 },
      ],
      beforeStartPercent: 15, atOrAfterStartPercent: 20,
    };
    await h.mount();
    const shown = h.display().replace(/\s+/g, ' ');
    assert.match(shown, /Offer #82 · Cancellation pay/);
    assert.match(shown, /confirmed shift.*agreed pay for the cancelled work.*separate from platform booking fees/i);
    for (const expected of [/72 hours or more before start: 0%/, /48 to under 72 hours before start: 5%/,
      /24 to under 48 hours before start: 10%/, /Under 24 hours before start: 15%/, /At or after start: 20%/]) {
      assert.match(shown, expected);
    }
    assert.doesNotMatch(shown, /Offer #17 · Cancellation pay|grill-cancellation/);
    assert.equal(h.button('Accept & confirm').disabled, true);
    const control = h.render().find(node => platform === 'web' ? node.type === 'Checkbox' : node.type === 'ScalePressable' && node.props.accessibilityRole === 'checkbox');
    if (platform === 'web') control.props.onChange({}, true); else control.props.onPress();
    await h.settle(); await h.press('Accept & confirm');
    assert.equal(h.state.accepted.length, 1);
    assert.equal(h.state.accepted[0].engagementTermsAccepted, true);
    h.unmount();
  });
  test(`${platform}: pre-acceptance pay summaries distinguish estimated base from unconfirmed GST and super`, async () => {
    const h = app(platform, { terms: true });
    h.state.offers[1].engagementTermsPreview.incomeEstimate = {
      currency: 'AUD', scheduledBaseCents: 68508, gstStatus: 'UNCONFIRMED', superStatus: 'UNCONFIRMED', status: 'ESTIMATED',
    };
    h.state.offers[0].engagementTermsPreview = { incomeEstimate: {
      currency: 'AUD', scheduledBaseCents: null, gstStatus: 'NOT_APPLICABLE', superStatus: 'UNCONFIRMED', status: 'UNAVAILABLE',
    } };
    await h.mount();
    const shown = h.display().replace(/\s+/g, ' ');
    assert.match(shown, /Offer #17 · Pay summary.*Estimated scheduled base pay is unavailable.*GST: Not applicable/);
    assert.match(shown, /Offer #82 · Pay summary.*Estimated scheduled base pay \(AUD\): \$685\.08.*GST: Not confirmed.*Super: Amount not confirmed/);
    assert.doesNotMatch(shown, /\$0\.00|12%/);
    assert.equal(h.button('Accept & confirm').disabled, true);
    h.unmount();
  });
  test(`${platform}: agreed pay shows GST in the shift total and super on top`, async () => {
    const h = app(platform, { terms: true });
    h.state.offers[1].engagementTermsPreview.incomeEstimate = {
      currency: 'AUD', scheduledBaseCents: 64000, gstStatus: 'INCLUDED_IN_TOTAL', gstCents: 6400,
      scheduledPaymentCents: 70400, superStatus: 'AGREED_ON_TOP', superCents: 7680,
      agreedSuperPercent: '12.00', status: 'ESTIMATED',
    };
    await h.mount();
    const shown = h.display().replace(/\s+/g, ' ');
    assert.match(shown, /Estimated scheduled base pay \(AUD\): \$640\.00.*GST: \$64\.00.*Estimated shift payment: \$704\.00.*Super: \$76\.80 on top \(12\.00%\)/);
    h.unmount();
  });
  test(`${platform}: permanent vacancy terms show employment and advertised pay before explicit consent`, async () => {
    const h = app(platform, { terms: true });
    h.state.offers[1].engagementTermsPreview = {
      acceptanceRequired: true, engagementKind: 'SHIFT_EMPLOYMENT', employmentType: 'PART_TIME',
      payBasis: 'ANNUAL', recruitmentTerms: { version: 1, currency: 'AUD', laterHireFeeCents: 0, superPercent: '11.50' },
      incomeEstimate: {
        currency: 'AUD', scheduledBaseCents: null, gstStatus: 'NOT_APPLICABLE', superStatus: 'ADVERTISED_RATE', status: 'NOT_SCHEDULED',
      },
      relationshipNotice: 'Part-time employment vacancy. Advertised annual salary: AUD90000.00–AUD110000.00/year. No additional successful-hire platform fee applies to this purchased vacancy. Employment and payroll setup are separate.',
      occurrences: [],
    };
    await h.mount();
    assert.match(h.display(), /Vacancy details/);
    assert.match(h.display(), /Part-time employment vacancy/);
    assert.match(h.display(), /AUD90000.00–AUD110000.00\/year/);
    assert.match(h.display(), /No additional successful-hire platform fee/);
    assert.match(h.display(), /No shift total: this vacancy has no scheduled shift/);
    assert.match(h.display().replace(/\s+/g, ' '), /Super: 11\.50% advertised/);
    assert.match(h.display(), /reviewed and accept.*vacancy.*advertised pay/);
    assert.doesNotMatch(h.display(), /casual employee|independent-services arrangement/);
    assert.equal(h.button('Accept & confirm').disabled, true);
    const control = h.render().find(node => platform === 'web' ? node.type === 'Checkbox'
      : node.type === 'ScalePressable' && node.props.accessibilityRole === 'checkbox');
    if (platform === 'web') control.props.onChange({}, true); else control.props.onPress();
    await h.settle(); await h.press('Accept & confirm');
    assert.equal(h.state.accepted.length, 1);
    assert.equal(h.state.accepted[0].engagementTermsAccepted, true);
    assert.equal(h.state.accepted[0].independentContractorStatusConfirmed, undefined);
    h.unmount();
  });
  test(`${platform}: accepted terms disclose each frozen unpaid break including explicit zero`, async () => {
    const h = app(platform, { terms: true });
    h.state.offers[1].engagementTermsPreview.occurrences = [
      { slotId: 1, date: '2030-01-03', startTime: '11:15', endTime: '17:00', unpaidBreakMinutes: 0 },
      { slotId: 2, date: '2030-01-04', startTime: '09:00', endTime: '17:00', unpaidBreakMinutes: 30 },
      { slotId: 3, date: '2025-01-03', startTime: '09:00', endTime: '17:00' },
    ];
    await h.mount(); const shown = h.display().replace(/\s+/g, ' ');
    assert.match(shown, /Thu, 3 Jan 2030.*11:15 AM.*5:00 PM.*Unpaid break: 0 minutes/);
    assert.match(shown, /Fri, 4 Jan 2030.*9:00 AM.*5:00 PM.*Unpaid break: 30 minutes/);
    const rows = h.render().filter(node => node.type === (platform === 'web' ? 'Typography' : 'Text'))
      .map(node => text(node).replace(/\s+/g, ' '));
    const historical = rows.find(value => value.includes('Fri, 3 Jan 2025'));
    assert.ok(historical); assert.doesNotMatch(historical, /Unpaid break/);
    h.unmount();
  });
}
