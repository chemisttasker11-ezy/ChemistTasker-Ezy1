import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const tick = () => new Promise(resolve => setImmediate(resolve));

// Execute the shipped web and native handlers; only their platform renderers and transport are replaced.
function recovery(platform, overrides = {}, link = false) {
  const state = [], cleanup = [], pendingEffects = [];
  let cursor = 0, tree;
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
    },
    useRef(initial) { const i = cursor++; return state[i] ??= { current: initial }; },
    useEffect(effect, deps) {
      const i = cursor++, before = state[i];
      if (!before || deps.some((value, index) => value !== before[index])) {
        state[i] = deps;
        pendingEffects.push(() => { cleanup[i]?.(); cleanup[i] = effect(); });
      }
    },
  };
  const runtime = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
  const names = ['Alert', 'Button', 'Checkbox', 'Dialog', 'DialogActions', 'DialogContent', 'DialogTitle', 'FormControlLabel', 'Stack', 'TextField', 'Typography'];
  const requests = [], saved = [];
  let refreshes = 0;
  const useRosteredTimes = (id, body) => new Promise((resolve, reject) => requests.push({ id, body, resolve, reject }));
  const imports = {
    react: hooks, 'react/jsx-runtime': runtime,
    '@mui/material': Object.fromEntries(names.map(name => [name, name])),
    './api': { useRosteredTimes },
    '@chemisttasker/shared-core': { workforce: { useRosteredTimes } },
    'react-native': { View: 'View', StyleSheet: { create: value => value } },
    'react-native-paper': { Button: 'Button', Checkbox: { Item: 'CheckboxItem' }, Text: 'Text', TextInput: 'TextInput' },
    '@/components/ui/BottomSheet': { BottomSheet: 'BottomSheet' },
    '@/constants/tokens': { colors: { status: { red: { fg: 'red' } } }, space: { md: 12, sm: 8 } },
  };
  const source = platform === 'web' ? './TimesheetRosteredRecoveryDialog.tsx' : '../../../../frontend_mobile/roles/shared/timesheets/TimesheetRosteredRecoverySheet.tsx';
  const output = ts.transpileModule(readFileSync(new URL(source, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', output)(name => imports[name] ?? require(name), exports);
  let props = {
    timesheet: { id: 11, revision_number: 3, period_status: 'OPEN', status: 'NEEDS_REVIEW', needs_rebuild: false, period_timezone: 'Australia/Brisbane', worker: { id: 71, name: 'Test Worker' }, ...overrides },
    day: { date: '2026-11-24', assignment_id: 23, session_id: null, rostered_start: '2026-11-24T08:00:00+10:00', rostered_end: '2026-11-24T16:00:00+10:00' },
    onClose() {}, onSaved(next) { saved.push(next); }, onRefresh() { refreshes++; },
  };
  if (link) {
    props.linkOnly = true;
    props.day = { ...props.day, assignment_id: null, session_id: 42,
      actual_start: '2026-11-24T08:15:00+10:00', actual_end: '2026-11-24T15:55:00+10:00',
      attendance_link_options: [{ assignment_id: 23, start: props.day.rostered_start, end: props.day.rostered_end }] };
  }
  function render() {
    cursor = 0; tree = exports.default(props);
    while (pendingEffects.length) pendingEffects.shift()();
  }
  function nodes(type) {
    const visit = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(visit) : [
      ...(node.type === type ? [node.props] : []),
      ...visit(node.props?.children), ...visit(node.props?.footer), ...visit(node.props?.control),
    ];
    return visit(tree);
  }
  render(); render();
  return {
    requests, saved, nodes, render,
    refreshCount: () => refreshes,
    refreshButton: () => nodes('Button').find(item => item.children === 'Refresh timesheet'),
    saveButton: () => nodes('Button').find(item => item.children === (link ? 'Link attendance' : 'Save rostered hours')),
    press(button) { (button.onClick || button.onPress)(); },
    reason(text) {
      const field = nodes(platform === 'web' ? 'TextField' : 'TextInput').find(item => item.label === 'Reason for recovery');
      platform === 'web' ? field.onChange({ target: { value: text } }) : field.onChangeText(text);
      render();
    },
    confirm() {
      if (platform === 'web') nodes('Checkbox')[0].onChange({}, true);
      else nodes('CheckboxItem')[0].onPress();
      render();
    },
    changeRevision() { props = { ...props, timesheet: { ...props.timesheet, revision_number: 4 } }; render(); render(); },
    unmount() { cleanup.forEach(fn => fn?.()); },
  };
}

for (const platform of ['web', 'native']) {
  test(`${platform}: link only submits the reviewed session and assignment with a reason`, async () => {
    const ui = recovery(platform, {}, true);
    assert.equal(ui.saveButton().disabled, true);
    ui.reason('  Worker confirmed the link  ');
    assert.equal(ui.saveButton().disabled, false);
    ui.press(ui.saveButton());
    assert.deepEqual(ui.requests[0].body, { assignment_id: 23, session_id: 42, revision_number: 3, reason: 'Worker confirmed the link', mode: 'link_only' });
    ui.requests[0].resolve({ id: 11, revision_number: 4 });
    await tick();
    assert.deepEqual(ui.saved, [{ id: 11, revision_number: 4 }]);
  });

  test(`${platform}: missing-session recovery requires explicit worked confirmation and a reason`, async () => {
    const ui = recovery(platform);
    assert.equal(ui.saveButton().disabled, true);
    ui.press(ui.saveButton());
    ui.reason('  Confirmed by phone  ');
    assert.equal(ui.saveButton().disabled, true);
    ui.press(ui.saveButton());
    assert.equal(ui.requests.length, 0);
    ui.confirm();
    assert.equal(ui.saveButton().disabled, false);
    const button = ui.saveButton();
    ui.press(button); ui.press(button);
    assert.equal(ui.requests.length, 1, 'Double activation must make one mutation');
    assert.deepEqual(ui.requests[0].body, { assignment_id: 23, session_id: null, revision_number: 3, reason: 'Confirmed by phone', confirmed_worked: true });
    assert.equal(ui.requests[0].id, 11);
    ui.requests[0].resolve({ id: 11, revision_number: 4 });
    await tick();
    assert.deepEqual(ui.saved, [{ id: 11, revision_number: 4 }]);
  });

  test(`${platform}: locked, approved and dirty revisions refuse recovery even through retained handlers`, () => {
    for (const overrides of [{ period_status: 'LOCKED' }, { status: 'APPROVED' }, { needs_rebuild: true }, { revision_number: null }]) {
      const ui = recovery(platform, overrides);
      ui.reason('Reviewed'); ui.confirm();
      assert.equal(ui.saveButton().disabled, true);
      ui.press(ui.saveButton());
      assert.equal(ui.requests.length, 0);
    }
  });

  test(`${platform}: a superseded revision resets consent and ignores the old completion`, async () => {
    const ui = recovery(platform);
    ui.reason('Reviewed'); ui.confirm();
    const retained = ui.saveButton(); ui.press(retained);
    ui.changeRevision();
    assert.equal(ui.saveButton().disabled, true);
    ui.requests[0].resolve({ id: 11, revision_number: 4 });
    await tick();
    assert.equal(ui.saved.length, 0);
    ui.press(retained);
    assert.equal(ui.requests.length, 1);
  });

  test(`${platform}: an unmounted account or timesheet cannot accept a pending recovery`, async () => {
    const ui = recovery(platform);
    ui.reason('Reviewed'); ui.confirm();
    const retained = ui.saveButton(); ui.press(retained);
    ui.unmount();
    ui.requests[0].resolve({ id: 11 });
    await tick();
    ui.press(retained);
    assert.equal(ui.saved.length, 0);
    assert.equal(ui.requests.length, 1);
  });

  test(`${platform}: stale or busy recovery offers a read-only refresh and requires fresh confirmation`, async () => {
    for (const [status, code, error] of [
      [409, 'ROSTERED_RECOVERY_CONFLICT', 'Timesheet changed. Recalculate and review.'],
      [409, 'ROSTERED_RECOVERY_BUSY', 'Attendance is changing. Refresh and retry.'],
    ]) {
      const ui = recovery(platform);
      ui.reason('Reviewed with worker'); ui.confirm();
      const retained = ui.saveButton();
      ui.press(retained);
      ui.requests[0].reject({ status, payload: { code, error } });
      await tick(); ui.render();
      assert.equal(ui.saved.length, 0);
      const field = ui.nodes(platform === 'web' ? 'TextField' : 'TextInput')[0];
      assert.equal(field.value, 'Reviewed with worker');
      assert.equal(field.disabled, true);
      assert.ok(ui.nodes(platform === 'web' ? 'Alert' : 'Text').some(item => item.children?.[0] === error));
      assert.equal(ui.saveButton(), undefined);
      ui.press(retained);
      assert.equal(ui.requests.length, 1, 'Stale handlers cannot submit again');
      const refresh = ui.refreshButton();
      assert.ok(refresh, 'The error exposes the requested next step');
      ui.press(refresh);
      ui.press(refresh);
      assert.equal(ui.refreshCount(), 1);
      assert.equal(ui.requests.length, 1, 'Refresh never replays the write');
      ui.changeRevision();
      assert.equal(ui.saveButton().disabled, true);
      assert.equal(ui.nodes(platform === 'web' ? 'TextField' : 'TextInput')[0].value, '');
      ui.confirm();
      assert.equal(ui.saveButton().disabled, true);
      ui.reason('Confirmed on the new revision');
      ui.press(ui.saveButton());
      assert.equal(ui.requests[1].body.revision_number, 4);
    }
  });
  test(`${platform}: a stale link-only recovery locks its inputs and refreshes once without replaying the link`, async () => {
    const ui = recovery(platform, {}, true);
    ui.reason('Worker confirmed the link');
    const retained = ui.saveButton();
    ui.press(retained);
    ui.requests[0].reject({ status: 409, payload: { code: 'ROSTERED_RECOVERY_CONFLICT', error: 'Timesheet changed. Recalculate and review.' } });
    await tick(); ui.render();
    assert.equal(ui.saved.length, 0);
    assert.equal(ui.nodes(platform === 'web' ? 'TextField' : 'TextInput')[0].disabled, true);
    assert.equal(ui.saveButton(), undefined);
    ui.press(retained);
    assert.equal(ui.requests.length, 1, 'A stale link cannot be sent again');
    const refresh = ui.refreshButton();
    assert.ok(refresh);
    ui.press(refresh); ui.press(refresh);
    assert.equal(ui.refreshCount(), 1);
    assert.equal(ui.requests.length, 1, 'Refresh never replays the link');
  });
  test(`${platform}: ordinary validation errors remain editable without forcing a refresh`, async () => {
    const ui = recovery(platform);
    ui.reason('Needs clarification'); ui.confirm(); ui.press(ui.saveButton());
    ui.requests[0].reject({ status: 400, payload: { error: 'Explain how the hours were checked.' } });
    await tick(); ui.render();
    assert.equal(ui.refreshButton(), undefined);
    assert.equal(ui.saveButton().disabled, false);
    assert.equal(ui.nodes(platform === 'web' ? 'TextField' : 'TextInput')[0].value, 'Needs clarification');
  });
}
