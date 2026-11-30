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
    render(component, props) { cursor = 0; const value = component(props); while (effects.length) effects.shift()(); return value; },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}
function load(path, mocks) {
  const source = fs.readFileSync(new URL(path, root), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, Date, console, require(id) {
    if (!(id in mocks)) throw new Error(`Unmocked dependency ${id}`);
    return mocks[id];
  } }, { filename: path });
  return module.exports.default;
}
const pendingStatus = (version = '2026.1') => ({ current_versions: { 'terms-of-service': version, 'privacy-policy': version }, requires_acceptance: true, agreements: [] });
function panel(native) {
  const h = hooks(), loads = [], saves = [], links = [];
  const core = {
    getLegalAgreements: () => { const pending = deferred(); loads.push(pending); return pending.promise; },
    acceptLegalAgreements: versions => { const pending = deferred(); saves.push({ ...pending, versions }); return pending.promise; },
    legalDocumentPath: (key, version) => `/${key}?version=${version}`,
  };
  const component = load(native ? 'frontend_mobile/components/LegalAgreementsPanel.tsx' : 'frontend_web/src/components/LegalAgreementsPanel.tsx', {
    react: h.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': new Proxy({}, { get: (_, key) => key }),
    'react-native': { View: 'View' },
    'react-native-paper': { Button: 'Button', Text: 'Text', Checkbox: { Item: 'Checkbox.Item' } },
    '@chemisttasker/shared-core': core,
    '@/features/explore/webLinks': { openWebPage: path => { links.push(path); return Promise.resolve(); } },
  });
  let accountId = 1;
  const render = () => h.render(component, { accountId });
  const act = (button) => button[native ? 'onPress' : 'onClick']();
  const consent = tree => native ? nodes(tree, 'Checkbox.Item')[0].onPress()
    : nodes(tree, 'FormControlLabel')[0].control.props.onChange({ target: { checked: true } });
  const record = tree => nodes(tree, 'Button').find(row => String(row.children).includes('Record'));
  return { ...h, loads, saves, links, render, act, consent, record, switchAccount(value) { accountId = value; render(); return render(); } };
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
      p.act(nodes(tree, 'Button').find(row => row.children === 'Terms of Service'));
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
    assert.match(JSON.stringify(tree), /agreement was not recorded/);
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
    tree = p.render(); assert.doesNotMatch(JSON.stringify(tree), /agreement was not recorded/);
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
