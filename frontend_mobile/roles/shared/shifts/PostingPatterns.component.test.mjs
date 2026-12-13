import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { deferred, flush, hooks } from './submissionReplay.test-support.mjs';

const summary = { id: '2b3dce50-4693-4857-bcc2-b5f8fc05abe9', name: 'Night shift', pharmacyId: 7, revision: 1 };
const form = { roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: 'Synthetic role', rateType: 'FIXED', rateWeekday: '70',
  visibility: 'FULL_PART_TIME', workloadTags: [], supportOnShift: [], mustHave: [], niceToHave: [], singleUserOnly: false,
  flexibleTiming: false, slots: [{ date: '2026-12-03', startTime: '21:00', endTime: '05:00', rate: '99' }] };

function harness(initialRows = []) {
  const h = hooks(), state = { session: 1, rows: initialRows, apiCalls: [] };
  const jsx = (kind, props, ...children) => ({ kind, props: props ?? {}, children });
  const Dialog = Object.assign('Dialog', { Title: 'DialogTitle', Actions: 'DialogActions', Content: 'DialogContent', ScrollArea: 'DialogScroll' });
  const api = {
    list: async site => { state.apiCalls.push(['list', site]); return state.list ? state.list() : state.rows; },
    create: async (site, input) => {
      state.apiCalls.push(['create', site, JSON.parse(JSON.stringify(input))]);
      if (state.writeFailure) throw state.writeFailure;
      state.rows = [{ ...summary, name: input.name }];
      return state.rows[0];
    },
    rename: async (site, id, name, revision) => {
      state.apiCalls.push(['rename', site, id, name, revision]);
      if (state.writeFailure) throw state.writeFailure;
      state.rows = [{ ...summary, revision: revision + 1, name }];
      return state.rows[0];
    },
    remove: async (site, id, revision) => {
      state.apiCalls.push(['remove', site, id, revision]); state.rows = [];
    },
  };
  function load(url, imports = {}) {
    const source = fs.readFileSync(new URL(url, import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { fileName: url, compilerOptions: {
      jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    } }).outputText;
    const result = {};
    vm.runInNewContext(code, { exports: result, require: name => {
      assert.ok(name in imports, `Unstubbed module: ${name}`); return imports[name];
    } });
    return result;
  }
  const { captureNamedPostingPattern } = load('../../../../shared-core/src/domains/shifts/namedPatterns.ts');
  const { default: Component } = load('./PostingPatterns.tsx', {
    react: { __esModule: true, ...h.react, default: { ...h.react, createElement: jsx } },
    'react-native': { FlatList: 'FlatList', View: 'View' },
    '@/components/ui/Dialog': { Dialog },
    'react-native-paper': { Button: 'Button', Dialog, HelperText: 'HelperText', Portal: 'Portal', Text: 'Text', TextInput: 'TextInput', useTheme: () => ({ colors: { error: 'theme error' } }) },
    '@chemisttasker/shared-core': { captureNamedPostingPattern, shiftPostingPatterns: api },
    '@/constants/tokens': { space: { xs: 4, sm: 8 } },
    '@/utils/authSession': { getSessionGeneration: () => state.session },
  });
  const props = { pharmacyId: 7, pharmacyName: 'Test Pharmacy', canSave: false, disabled: false, draft: () => form,
    automatic: { everyHours: 24 }, onApply: async row => { state.applied = row; return null; } };
  function render() {
    h.begin(); const root = Component(props);
    const result = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (node == null || typeof node === 'boolean') return;
      if (typeof node === 'string') { result.push(node); return; }
      result.push(node);
      if (node.kind === 'FlatList') node.props.data.forEach(item => visit(node.props.renderItem({ item })));
      if (String(node.kind).startsWith('Dialog') && node.props.visible === false) return;
      node.children.forEach(visit);
    }
    visit(root); return result;
  }
  const button = label => render().find(node => node.kind === 'Button' && node.children.join('') === label);
  function click(label) {
    const element = button(label); assert.ok(element, `Missing button ${label}`);
    assert.ok(!element.props.disabled, `Disabled button ${label}`); return element.props.onPress();
  }
  const fill = value => render().find(node => node.kind === 'TextInput').props.onChangeText(value);
  const strings = () => render().filter(value => typeof value === 'string').join('');
  render(); const mounted = h.effects();
  return { state, props, button, click, fill, strings, mounted, unmount: h.unmount };
}

test('Paper controls distinguish loading, empty and scoped error and capture only approved reusable fields', async () => {
  const view = harness(); await view.mounted;
  assert.equal(view.button('Save as a shift pattern'), undefined);
  const loading = deferred(); view.state.list = () => loading.promise;
  view.click('My shift patterns');
  assert.match(view.strings(), /Loading shift patterns/);
  loading.resolve([]); await flush();
  assert.match(view.strings(), /No shift patterns yet/);
  view.click('Close');
  view.state.list = async () => { throw Error('raw server body'); };
  view.click('My shift patterns'); await flush();
  assert.match(view.strings(), /Could not load shift patterns/);
  assert.doesNotMatch(view.strings(), /raw server body|No shift patterns yet/);
  view.click('Close'); view.props.canSave = true;
  view.click('Save as a shift pattern'); view.click('Save pattern');
  assert.match(view.strings(), /Enter a name/);
  view.fill('  Night shift  '); view.click('Save pattern'); await flush();
  assert.match(view.strings(), /saved privately/);
  const [, site, submitted] = view.state.apiCalls.at(-1);
  assert.equal(site, 7); assert.equal(submitted.name, 'Night shift');
  assert.deepEqual(submitted.clockWindows, [{ startTime: '21:00', endTime: '05:00' }]);
  assert.equal(submitted.settings.pay.rateWeekday, '70');
  assert.deepEqual(submitted.settings.automaticEscalation, { everyHours: 24 });
  assert.doesNotMatch(JSON.stringify(submitted), /2026-12-03|slotRates|escalationDates|draftId/);
});

test('apply and delete require confirmation, mutations use exact site/revision, and conflicts require reload', async () => {
  const view = harness([summary]); await view.mounted;
  view.click('My shift patterns'); await flush();
  assert.equal(view.button('Use pattern').props.accessibilityLabel, 'Use Night shift');
  view.click('Use pattern'); assert.equal(view.state.applied, undefined);
  assert.match(view.strings(), /replaces the form on screen/);
  view.click('Start new draft'); await flush(); assert.equal(view.state.applied.id, summary.id);
  view.click('My shift patterns'); await flush();
  view.click('Rename'); view.fill('Later shift');
  view.state.writeFailure = { status: 409, payload: { code: 'PATTERN_CHANGED' } };
  view.click('Save pattern'); await flush();
  assert.match(view.strings(), /changed or is no longer available/);
  assert.equal(view.button('Rename'), undefined);
  view.state.writeFailure = null;
  view.click('Reload'); await flush();
  view.click('Rename'); view.fill('Later shift'); view.click('Save pattern'); await flush();
  assert.match(view.strings(), /shift pattern renamed/i);
  view.click('Delete'); assert.equal(view.state.apiCalls.at(-1)[0], 'rename');
  view.click('Delete pattern'); await flush();
  assert.deepEqual(view.state.apiCalls.at(-1), ['remove', 7, summary.id, 2]);
  assert.match(view.strings(), /No shift patterns yet/);
});

test('an ambiguous save has no blind retries; a stale list response cannot show an earlier account', async () => {
  const view = harness(); await view.mounted; view.props.canSave = true;
  view.click('Save as a shift pattern'); view.fill('Uncertain pattern');
  view.state.writeFailure = Error('disconnected after server change');
  view.click('Save pattern'); await flush();
  assert.match(view.strings(), /Could not confirm the change/);
  view.click('Close');
  assert.equal(view.button('Save as a shift pattern').props.disabled, true);
  const late = deferred(); view.state.list = () => late.promise;
  view.click('My shift patterns'); view.state.session++;
  late.resolve([summary]); await flush();
  assert.doesNotMatch(view.strings(), /Night shift/);
  assert.equal(view.state.apiCalls.filter(([kind]) => kind === 'create').length, 1);
});
