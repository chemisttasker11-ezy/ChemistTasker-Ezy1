import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';

const root = new URL('../../', import.meta.url);
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const jsx = (type, props) => ({ type, props });
const nodes = (tree, kind) => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, kind))
  : [...(tree.type === kind ? [tree.props] : []), ...nodes(tree.props?.children, kind)];
function hooks() {
  const values = [], effects = [], cleanup = [];
  let cursor = 0;
  return {
    react: {
      useState(initial) { const index = cursor++; if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial; return [values[index], value => { values[index] = typeof value === 'function' ? value(values[index]) : value; }]; },
      useRef(initial) { return values[cursor++] ??= { current: initial }; },
      useEffect(fn, deps) { const index = cursor++, old = values[index]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); values[index] = deps; },
    },
    render(component, props, flush = true) { cursor = 0; const value = component(props); if (flush) this.flushEffects(); return value; },
    flushEffects() { while (effects.length) effects.shift()(); },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}
function load(path, mocks, globals = {}, named = false) {
  const source = fs.readFileSync(new URL(path, root), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, Date, AbortController, console, ...globals, require(id) {
    if (!(id in mocks)) throw new Error(`Unmocked dependency ${id}`);
    return mocks[id];
  } }, { filename: path });
  return named ? module.exports : module.exports.default;
}
const pendingStatus = (version = '2026.1') => ({ current_versions: { 'terms-of-service': version, 'privacy-policy': version }, requires_acceptance: true, agreements: [] });
function panel(native) {
  const h = hooks(), loads = [], saves = [], links = [], listeners = new Map();
  let accountId = 1, generation = 1, focused = true, online = true, visible = true;
  const globals = { navigator: { get onLine() { return online; } },
    window: { addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name, callback) => { if (listeners.get(name) === callback) listeners.delete(name); } },
  };
  const core = {
    getApiConfig: () => ({ getSessionGeneration: () => generation }),
    getLegalAgreements: signal => { const pending = deferred(); loads.push({ ...pending, signal }); return pending.promise; },
    acceptLegalAgreements: versions => { const pending = deferred(); saves.push({ ...pending, versions }); return pending.promise; },
    legalDocumentPath: (key, version) => `/${key}?version=${version}`,
  };
  const components = load(native ? 'frontend_mobile/components/LegalAgreementsPanel.tsx' : 'frontend_web/src/components/LegalAgreementsPanel.tsx', {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': new Proxy({}, { get: (_, key) => key }),
    'react-native': { View: 'View' }, 'expo-router': { useIsFocused: () => focused },
    '@react-native-community/netinfo': { useNetInfo: () => ({ isConnected: online, isInternetReachable: online }) },
    'react-native-paper': { Button: 'Button', Text: 'Text', Checkbox: { Item: 'Checkbox.Item' }, List: { Item: 'List.Item', Icon: 'List.Icon' } },
    '@chemisttasker/shared-core': core,
    '@/features/explore/webLinks': { openWebPage: path => { links.push(path); return Promise.resolve(); } },
  }, globals, true);
  const render = (flush = true) => h.render(components.default, { accountId }, flush);
  const prompt = (flush = true) => h.render(() => components.useLegalAgreementPrompt(accountId, visible), {}, flush);
  const act = (button) => button[native ? 'onPress' : 'onClick']();
  const consent = tree => native ? nodes(tree, 'Checkbox.Item')[0].onPress()
    : nodes(tree, 'FormControlLabel')[0].control.props.onChange({ target: { checked: true } });
  const record = tree => nodes(tree, 'Button').find(row => String(row.children).includes('Record'));
  return { ...h, loads, saves, links, render, prompt, act, consent, record,
    setAccount(value) { accountId = value; },
    switchAccount(value) { accountId = value; render(); return render(); },
    renew() { generation++; }, active(value) { focused = value; visible = value; },
    online(value) { online = value; listeners.get(value ? 'online' : 'offline')?.(); },
  };
}
for (const native of [false, true]) {
  const platform = native ? 'Expo' : 'web';
  test(`${platform} actual agreement panel requires deliberate consent and submits displayed versions once`, async () => {
    const p = panel(native);
    p.render(); assert.equal(p.saves.length, 0);
    p.loads[0].resolve(pendingStatus()); await tick();
    let tree = p.render();
    assert.equal(p.record(tree).disabled, true);
    p.act(p.record(tree)); assert.equal(p.saves.length, 0);
    if (native) {
      p.act(nodes(tree, 'List.Item').find(row => row.title === 'Terms of Service'));
      assert.deepEqual(p.links, ['/terms-of-service?version=2026.1']);
    } else assert.equal(nodes(tree, 'Link')[0].href, '/terms-of-service?version=2026.1');
    p.consent(tree); tree = p.render();
    p.act(p.record(tree)); p.act(p.record(tree));
    assert.equal(p.saves.length, 1);
    assert.deepEqual(p.saves[0].versions, pendingStatus().current_versions);
    p.saves[0].resolve({ ...pendingStatus(), requires_acceptance: false, agreements: [{ document: 'terms-of-service', version: '2026.1', accepted_at: '2026-11-30T00:00:00Z' }] });
    await tick(); tree = p.render();
    assert.equal(p.record(tree), undefined);
    assert.match(JSON.stringify(tree), /Your agreement to the current documents is recorded/);
    p.unmount();
  });
  test(`${platform} failed consent keeps failure visible and reload requires a new explicit choice`, async () => {
    const p = panel(native); p.render(); p.loads[0].resolve(pendingStatus()); await tick();
    p.consent(p.render()); p.act(p.record(p.render()));
    p.saves[0].reject(new Error('Documents updated')); await tick();
    let tree = p.render();
    assert.match(JSON.stringify(tree), /couldn’t confirm that your agreement was recorded/);
    const reload = native ? nodes(tree, 'Button').find(row => row.children === 'Reload agreements')
      : nodes(tree, 'Alert').find(row => row.severity === 'error').action.props;
    p.act(reload); p.render();
    p.loads[1].resolve(pendingStatus('2027.1')); await tick();
    tree = p.render(); assert.equal(p.record(tree).disabled, true);
    p.act(p.record(tree)); assert.equal(p.saves.length, 1);
    p.consent(tree); p.act(p.record(p.render()));
    assert.deepEqual(p.saves[1].versions, pendingStatus('2027.1').current_versions);
    p.unmount(); p.saves[1].resolve(pendingStatus()); await tick();
  });
  test(`${platform} delayed responses cannot overwrite a later account or release its in-flight save`, async () => {
    const p = panel(native); p.render();
    p.switchAccount(2); p.loads[0].resolve({ ...pendingStatus(), requires_acceptance: false });
    await tick(); assert.equal(p.record(p.render()), undefined, 'old account history is ignored');
    p.loads[1].resolve(pendingStatus()); await tick();
    p.consent(p.render()); p.act(p.record(p.render()));
    p.switchAccount(3); p.loads[2].resolve(pendingStatus('2028.1')); await tick();
    p.consent(p.render()); let tree = p.render();
    assert.equal(p.record(tree).disabled, false);
    p.act(p.record(tree)); assert.equal(p.saves.length, 2);
    p.saves[0].reject(new Error('Old account failure')); await tick();
    tree = p.render(); assert.doesNotMatch(JSON.stringify(tree), /couldn’t confirm that your agreement was recorded/);
    p.act(p.record(tree)); assert.equal(p.saves.length, 2, 'old completion must not release the new session fence');
    p.saves[1].resolve({ ...pendingStatus('2028.1'), requires_acceptance: false }); await tick();
    assert.match(JSON.stringify(p.render()), /Your agreement to the current documents is recorded/);
    p.unmount();
  });
}

test('actual legal document hook blocks missing documents and ignores superseded responses', async () => {
  const h = hooks(), calls = [];
  const component = load('frontend_web/shared/useLegalDocuments.tsx', {
    react: h.react,
    '@chemisttasker/shared-core': {
      getLegalDocuments: transport => { const pending = deferred(); calls.push({ ...pending, transport }); return pending.promise; },
      versionsFromLegalDocuments: value => { if (!value.complete) throw new Error('Incomplete documents'); return value.versions; },
    },
  });
  const render = baseUrl => h.render(component, baseUrl);
  render('https://api.example.test/v1');
  assert.equal(render('https://api.example.test/v1').versions, null);
  calls[0].resolve({ complete: false }); await tick();
  let result = render('https://api.example.test/v1');
  assert.match(result.error, /could not be loaded/); assert.equal(result.versions, null);
  result.retry(); render('https://api.example.test/v1');
  render('https://new-api.example.test/v1');
  calls[1].resolve({ complete: true, versions: { old: 'old' } }); await tick();
  assert.equal(render('https://new-api.example.test/v1').versions, null);
  calls[2].resolve({ complete: true, versions: { current: 'current' } }); await tick();
  assert.deepEqual(render('https://new-api.example.test/v1').versions, { current: 'current' });
  h.unmount();
});

test('archived document body follows a query-only version change without remounting', () => {
  const old = { effective_date: '2025-01-01', sections: [{ heading: 'Archive', blocks: [{ kind: 'paragraph', text: 'Original wording' }] }] };
  const current = { effective_date: '2026-01-01', sections: [{ heading: 'Current', blocks: [{ kind: 'paragraph', text: 'Current wording' }] }] };
  const component = load('frontend_web/shared/LegalDocumentBody.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@mui/material': new Proxy({}, { get: (_, key) => key }),
    './useLegalDocuments': { __esModule: true, default: () => ({ documents: { 'terms-of-service': { versions: { old, current } } }, versions: { 'terms-of-service': 'current' } }) },
  });
  const render = requestedVersion => component({ documentKey: 'terms-of-service', baseUrl: '/api/v1', requestedVersion });
  assert.match(JSON.stringify(render('old')), /Original wording/);
  assert.match(JSON.stringify(render('current')), /Current wording/);
  assert.doesNotMatch(JSON.stringify(render('current')), /Original wording/);
  assert.match(JSON.stringify(render('missing')), /version is unavailable/);
  assert.match(JSON.stringify(render(null)), /Current wording/);
});

const InformationVisibility = load('frontend_web/shared/InformationVisibility.tsx', {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  '@mui/material': new Proxy({}, { get: (_, key) => key }),
});

for (const next of [false, true]) for (const name of ['TermsOfServicePage', 'PrivacyPolicyPage']) {
  test(`${next ? 'Next' : 'Vite'} ${name} passes the router's current archived version`, () => {
    let query = new URLSearchParams('version=old');
    const prefix = next ? 'frontend_web/landing_next/migrated/pages/' : 'frontend_web/src/pages/';
    const page = load(prefix + name + '.tsx', {
      react: { useEffect() {}, Suspense: 'Suspense' }, 'react/jsx-runtime': { jsx, jsxs: jsx },
      '@mui/material': new Proxy({}, { get: (_, key) => key }),
      'next/navigation': { useSearchParams: () => query },
      'react-router-dom': { useSearchParams: () => [query] },
      '../constants/api': { API_BASE_URL: '/api/v1' },
      '../components/LegalDocumentShell': { __esModule: true, default: 'Shell' },
      '../components/PublicLogoTopBar': { __esModule: true, default: 'Logo' },
      '../utils/seo': {},
      '@chemisttasker/shared-ui/LegalDocumentBody': { __esModule: true, default: 'Body' },
      '@chemisttasker/shared-ui/InformationVisibility': { __esModule: true, default: InformationVisibility },
    });
    const render = () => { const tree = page(); return next ? tree.props.children.type() : tree; };
    assert.equal(nodes(render(), 'Body')[0].requestedVersion, 'old');
    query = new URLSearchParams('version=current');
    assert.equal(nodes(render(), 'Body')[0].requestedVersion, 'current');
    if (name === 'PrivacyPolicyPage') {
      assert.equal(nodes(render(), InformationVisibility).length, 1);
      assert.match(JSON.stringify(InformationVisibility()), /Who can see your information/);
    }
  });
}

const reviewCopy = 'Please review your Terms of Service and Privacy Policy.';
for (const native of [false, true]) {
  const platform = native ? 'Expo' : 'Vite';
  test(`${platform} menu cue is fresh, current-account only, quiet when unavailable and read-only`, async () => {
    const p = panel(native);
    p.active(false); assert.equal(p.prompt(), false); assert.equal(p.loads.length, 0);
    p.active(true); assert.equal(p.prompt(), false); assert.equal(p.loads.length, 1);
    p.renew();
    p.loads[0].resolve(pendingStatus()); await tick();
    assert.equal(p.prompt(), false);
    p.loads[1].resolve(pendingStatus()); await tick(); assert.equal(p.prompt(), true);
    p.active(false); assert.equal(p.prompt(), false);
    assert.equal(p.loads[1].signal.aborted, true);
    p.active(true); assert.equal(p.prompt(), false);
    p.setAccount(2); assert.equal(p.prompt(), false);
    p.loads[2].resolve(pendingStatus()); await tick(); assert.equal(p.prompt(), false);
    p.loads[3].reject(Object.assign(Error('Private backend error'), { status: 403 }));
    await tick(); assert.equal(p.prompt(), false);
    p.online(false); assert.equal(p.prompt(), false); assert.equal(p.loads.length, 4);
    p.online(true); assert.equal(p.prompt(), false);
    p.loads[4].resolve({ requires_acceptance: false }); await tick(); assert.equal(p.prompt(), false);
    assert.equal(p.saves.length, 0);
    p.unmount();
  });
  test(`${platform} an old session or denied agreement cannot replay a held affirmative button`, async () => {
    const p = panel(native);
    p.render(); p.loads[0].resolve(pendingStatus()); await tick();
    let tree = p.render();
    assert.ok(JSON.stringify(tree).includes(reviewCopy));
    p.consent(tree); tree = p.render();
    const previous = p.record(tree);
    p.renew(); p.act(previous);
    assert.equal(p.saves.length, 0);
    assert.equal(p.record(p.render()), undefined);
    p.loads[1].resolve(pendingStatus('2028.2')); await tick();
    p.consent(p.render()); tree = p.render();
    const held = p.record(tree);
    p.act(held);
    p.saves[0].reject(Object.assign(Error('PRIVATE_PAYLOAD'), { status: 403 }));
    await tick();
    tree = p.render();
    assert.equal(p.record(tree), undefined);
    assert.doesNotMatch(JSON.stringify(tree), /PRIVATE_PAYLOAD|Please review your Terms/);
    p.act(held);
    assert.equal(p.saves.length, 1, 'same-ID stale callback cannot send after denial');
    p.unmount();
  });
}

test('Expo removes old consent and document status on blur and reloads only on return', async () => {
  const p = panel(true);
  p.render(); p.loads[0].resolve(pendingStatus()); await tick();
  p.consent(p.render()); const tree = p.render(), previous = p.record(tree);
  p.active(false); assert.equal(p.record(p.render()), undefined);
  p.act(previous); assert.equal(p.saves.length, 0);
  p.active(true); assert.equal(p.record(p.render()), undefined);
  p.loads[1].resolve(pendingStatus('2028.2')); await tick();
  const current = p.render();
  assert.equal(p.record(current).disabled, true);
  p.act(nodes(current, 'List.Item').find(row => row.title === 'Privacy Policy'));
  assert.deepEqual(p.links, ['/privacy-policy?version=2028.2']);
  p.unmount();
});

test('the account menu points to the registered protected dashboard page; Expo reuses settings', () => {
  const source = path => fs.readFileSync(new URL(path, root), 'utf8');
  assert.match(source('frontend_web/src/main.tsx'), /<ProtectedRoute>\s*<SharedDashboardWrapper\s*\/>\s*<\/ProtectedRoute>\s*\),\s*children:\s*\[\s*\{ path: 'dashboard\/legal-agreements', element: <LegalAgreementsPage \/> \}/);
  assert.match(source('frontend_web/src/layouts/TopBarActions.tsx'), /navigate\('\/dashboard\/legal-agreements'\)[\s\S]*primary="Legal agreements"/);
  assert.match(source('frontend_web/landing_next/next.config.ts'), /viteDashboardPrefixes=\[[\s\S]*'legal-agreements',/);
  assert.match(source('frontend_mobile/app/settings/mobile.tsx'), /<LegalAgreementsPanel[^>]*accountId=\{userId\}/);
});

test('the actual Expo More account entry navigates to settings without writing acceptance', async () => {
  const require = createRequire(import.meta.url);
  const { createHookScheduler, jsx: createNode } = require('../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const h = createHookScheduler(), routes = [], reads = [], footerOrigins = [];
  const generic = new Proxy({}, { get: (_, key) => String(key) });
  const hookImports = {
    react: h.react, 'react/jsx-runtime': { jsx: createNode, jsxs: createNode, Fragment: 'Fragment' },
    'react-native': { ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: value => value } },
    'expo-router': { useIsFocused: () => true, useRouter: () => ({}) },
    'react-native-paper': generic, '@react-native-community/netinfo': { useNetInfo: () => ({ isConnected: true }) },
    '@chemisttasker/shared-core': {
      getApiConfig: () => ({ getSessionGeneration: () => 1 }),
      getLegalAgreements: signal => { const request = { ...deferred(), signal }; reads.push(request); return request.promise; },
    },
    '@/features/explore/webLinks': {},
  };
  const legal = load('frontend_mobile/components/LegalAgreementsPanel.tsx', hookImports, {AbortController}, true);
  const { MoreScreen } = load('frontend_mobile/components/shell/MoreScreen.tsx', {
    ...hookImports, 'lucide-react-native': generic, '@/components/ui': generic,
    '@/components/ui/DestinationSpot': { __esModule: true, default: 'DestinationSpot',
      ...load('frontend_mobile/components/ui/destinationSpots.generated.ts', {}, {}, true) },
    expo: { reloadAppAsync: async () => {} }, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }, './ShellTabBar': { HERO_BAR: 0 },
    '@/components/ParityToolsCard': { usePlatformTools: () => [] },
    '@/config/api': { chemistTaskerApi: { contentManagement: { getMe: async () => ({}) } } },
    '@/context/AuthContext': { useAuth: () => ({ user: { id: 1, role: 'OWNER' } }) },
    '@/components/LegalAgreementsPanel': legal,
    '@/constants/tokens': { colorScheme: 'light', saveColorScheme() {}, colors: { status: { red: {} } }, font: { inter: {}, outfit: {} }, radius: {}, space: {}, type: { bodyLarge: {}, headlineMedium: {}, titleMedium: {}, bodyMedium: {}, labelLarge: {} } },
    './SharedMoreFooter': { useRegisterMoreOrigin: () => (path, tabs) => footerOrigins.push({ path, tabs }) },
    './ShellContext': { useShell: () => ({ more: [], account: [], tabs: ['owner-tabs'], navigate: path => routes.push(path) }) },
  }, {}, true);
  const first = await h.settle(MoreScreen);
  assert.equal(reads.length, 1);
  assert.doesNotMatch(JSON.stringify(first), /Please review your Terms/);
  reads[0].resolve(pendingStatus()); const current = await h.settle(MoreScreen);
  assert.match(JSON.stringify(current), /Please review your Terms/);
  const legalRow = current.find(node => node.type === 'ScalePressable' && node.props.accessibilityLabel === 'Legal agreements');
  assert.ok(legalRow);
  legalRow.props.onPress();
  assert.deepEqual(routes, ['/settings/mobile']);
  assert.deepEqual(footerOrigins, [{ path: '/settings/mobile', tabs: ['owner-tabs'] }]);
  h.unmount();
  assert.equal(reads[0].signal.aborted, true);
});

for (const native of [false, true]) {
  const platform = native ? 'Expo' : 'Vite';
  for (const entry of ['panel', 'prompt']) {
    test(`${platform} stale ${entry} render cannot send the read after same-ID session renewal before effects`, async () => {
      const p = panel(native);
      const show = entry === 'panel' ? p.render : p.prompt;
      show(false);
      p.renew();
      p.flushEffects();
      assert.equal(p.loads.length, 0, 'prior session must not dispatch a consent read with the new credentials');
      show(); assert.equal(p.loads.length, 1);
      p.loads[0].resolve(pendingStatus()); await tick();
      assert.equal(p.saves.length, 0);
      p.unmount();
    });
  }
  test(`${platform} unknown acceptance result prompts a fresh read without inventing a rejection or replaying consent`, async () => {
    const p = panel(native);
    p.render(); p.loads[0].resolve(pendingStatus()); await tick();
    p.consent(p.render()); const held = p.record(p.render());
    p.act(held); p.saves[0].reject(new Error('simulated interrupted transport'));
    await tick();
    const unresolved = p.render();
    assert.match(JSON.stringify(unresolved), /couldn’t confirm that your agreement was recorded/);
    assert.doesNotMatch(JSON.stringify(unresolved), /was not recorded|simulated interrupted transport/);
    assert.equal(p.record(unresolved), undefined);
    p.act(held); assert.equal(p.saves.length, 1);
    const reload = native ? nodes(unresolved, 'Button').find(row => row.children === 'Reload agreements')
      : nodes(unresolved, 'Alert').find(row => row.severity === 'error').action.props;
    p.act(reload); p.render();
    p.loads[1].resolve({ ...pendingStatus(), requires_acceptance: false });
    await tick();
    assert.match(JSON.stringify(p.render()), /Your agreement to the current documents is recorded/);
    assert.equal(p.saves.length, 1);
    p.unmount();
  });
}
