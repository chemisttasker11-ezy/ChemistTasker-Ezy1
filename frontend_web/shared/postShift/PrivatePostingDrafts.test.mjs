import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';

const compile = (path, jsx = ts.JsxEmit.ReactJSX) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx },
  }).outputText;
const codec = {};
runInNewContext(compile('../../../shared-core/src/domains/shifts/privateDrafts.ts'), { exports: codec, require(key) { assert.equal(key, '../../transport/operational'); return {}; } });
const component = compile('./PrivatePostingDrafts.tsx');
const draftId = 'd3fe18d9-51ee-4733-b369-e4b0154ced52';
const flush = () => new Promise(setImmediate);
const nodes = (value, type) => !value || typeof value !== 'object' ? [] : Array.isArray(value)
  ? value.flatMap(item => nodes(item, type))
  : [...(value.type === type ? [value.props] : []), ...nodes(value.props?.children, type)];

function harness() {
  let cursor = 0, draft = { description: 'Existing edits', escalationDates: {} }, resolve, reject;
  let origin = 'https://one.invalid', session = 1, cleanup;
  const state = [], writes = [], blocked = [], saved = [], restored = [], reads = [], deletions = [];
  const existing = { id: 'existing', pharmacy_id: 7, revision: 2, payload: { description: 'Saved draft' } };
  const react = {
    useState(initial) {
      const i = cursor++; if (!(i in state)) state[i] = initial;
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
    },
    useRef(initial) { return state[cursor++] ??= { current: initial }; },
    useEffect(effect) { const i = cursor++; if (!(i in state)) state[i] = cleanup = effect(); },
  };
  react.useLayoutEffect = react.useEffect;
  const exports = {};
  const ui = new Proxy({}, { get: (_target, key) => key });
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, '@mui/material': ui,
    '@chemisttasker/shared-core': {
      ...codec, getApiConfig: () => ({ baseURL: origin, getSessionGeneration: () => session }),
      postingPurchaseDraftSignature: value => JSON.stringify(value),
      privatePostingDrafts: {
        list: async () => [existing],
        get: async id => { reads.push(id); return existing; },
        remove: async id => { deletions.push(id); },
        save(body) {
          writes.push(JSON.parse(JSON.stringify(body)));
          return new Promise((done, fail) => { resolve = done; reject = fail; });
        },
      },
    },
  };
  runInNewContext(component, { exports, window: { confirm: () => true }, require(key) { assert.ok(key in imports, key); return imports[key]; } });
  const props = { pharmacyId: 7, freshDraftId: draftId, onRestore: row => restored.push(row),
    canSaveFresh: () => true, onFreshDraftSaved: row => saved.push(row),
    onFreshWriteBlocked: value => blocked.push(value), disabled: false };
  const render = () => { cursor = 0; const current = draft; return exports.default({ ...props, draft: () => ({ slotRateRows: [], ...current }) }); };
  const button = () => nodes(render(), 'Button').find(row => row.children === 'Save private draft');
  return { writes, blocked, saved, restored, reads, deletions, props, render, button, edit: value => { draft = value; },
    changeOrigin: () => { origin = 'https://two.invalid'; }, changeSession: () => { session++; }, unmount: () => cleanup(),
    succeed() { const body = writes.at(-1); resolve({ ...body, revision: body.expected_revision + 1 }); },
    fail(error = new Error('Connection lost')) { reject(error); },
  };
}

test('named automatic widening saves only its relative cadence and no calculated dates', async () => {
  for (const escalationDates of [{}, { LOCUM_CASUAL: '2030-07-02T12:00:00Z' }]) {
    const app = harness();
    app.edit({ description: 'Keep this form', escalationDates });
    app.props.automaticWideningHours = 12;
    const control = app.button();
    assert.equal(control.disabled, false);
    control.onClick(); await flush();
    assert.deepEqual(app.writes[0].payload, {
      description: 'Keep this form', escalationDates: {}, slotRateRows: [], automaticWidening: { everyHours: 12 },
    });
    app.succeed(); await flush();
    assert.equal(app.saved.length, 1);
    assert.equal(app.blocked.at(-1), false);
  }
});

test('off and manual retain the exact current snapshot even when the earlier callback is held', async () => {
  for (const escalationDates of [{}, { LOCUM_CASUAL: '2030-07-02T12:00:00Z' }]) {
    const app = harness();
    app.props.automaticWideningHours = 24;
    app.edit({ description: 'Old automatic fields', escalationDates: { LOCUM_CASUAL: '2030-07-01T12:00:00Z' } });
    const held = app.button().onClick;
    app.props.automaticWideningHours = undefined;
    app.edit({ description: 'Deliberately changed settings', escalationDates });
    assert.equal(app.button().disabled, false);
    held(); await flush();
    assert.deepEqual(app.writes, [{ id: draftId, pharmacy_id: 7, expected_revision: 0, payload: {
      description: 'Deliberately changed settings', escalationDates, slotRateRows: [],
    } }]);
    app.succeed(); await flush();
    assert.equal(app.blocked.at(-1), false);
  }
});

test('an unresolved earlier write can only retry its exact payload when current settings have changed to automatic', async () => {
  const app = harness();
  app.button().onClick(); await flush(); app.fail(); await flush();
  assert.equal(app.blocked.at(-1), true);
  const earlierRetry = app.button().onClick;
  app.props.disabled = true; app.render();
  earlierRetry(); await flush(); assert.equal(app.writes.length, 1);
  app.props.disabled = false;
  app.props.automaticWideningHours = 24;
  assert.equal(app.button().disabled, false);
  app.button().onClick(); await flush();
  assert.deepEqual(app.writes[1], app.writes[0]);
  app.succeed(); await flush();
  assert.equal(app.blocked.at(-1), false);
  assert.equal(app.button().disabled, false);
  assert.ok(nodes(app.render(), 'Alert').some(row => String(row.children).includes('newer edits are still unsaved')));
  app.button().onClick(); await flush();
  assert.equal(app.writes.length, 3);
  assert.equal(app.writes[2].expected_revision, 1);
  assert.deepEqual(app.writes[2].payload.automaticWidening, { everyHours: 24 });
  assert.deepEqual(app.writes[2].payload.escalationDates, {});
  app.succeed(); await flush();
  assert.equal(app.blocked.at(-1), false);
});

test('a pending ordinary save protects its selected draft until the exact replay is acknowledged', async () => {
  const app = harness();
  app.props.freshDraftId = undefined;
  const control = label => nodes(app.render(), 'Button').find(row => row.children === label);
  control('My saved drafts').onClick(); await flush();
  control('Load draft').onClick(); await flush();
  const heldLoad = control('Load draft').onClick;
  const heldDelete = control('Delete draft').onClick;

  app.button().onClick(); await flush(); app.fail(); await flush();
  control('My saved drafts').onClick(); await flush();
  assert.equal(control('Load draft').disabled, true);
  assert.equal(control('Delete draft').disabled, true);
  heldLoad(); heldDelete(); await flush();
  assert.deepEqual(app.reads, ['existing']);
  assert.deepEqual(app.deletions, []);
  assert.equal(app.restored.length, 1);

  app.edit({ description: 'Newer input' });
  app.button().onClick(); await flush();
  assert.deepEqual(app.writes[1], app.writes[0]);
  app.succeed(); await flush();
  assert.equal(control('Load draft').disabled, false);
  assert.equal(control('Delete draft').disabled, false);
  app.button().onClick(); await flush();
  assert.equal(app.writes[2].expected_revision, 3);
  app.fail({ status: 409, payload: { code: 'DRAFT_CHANGED' } }); await flush();
  assert.equal(control('Load draft').disabled, false);
});

test('a held enabled callback cannot start while submission is busy or the newest preflight denies it', async () => {
  const app = harness();
  const held = app.button().onClick;
  app.props.disabled = true; app.render();
  held(); await flush(); assert.deepEqual(app.writes, []); assert.deepEqual(app.blocked, []);
  app.props.disabled = false; app.props.canSaveFresh = () => false; app.render();
  held(); await flush(); assert.deepEqual(app.writes, []); assert.deepEqual(app.blocked, []);
  app.props.canSaveFresh = () => true; app.render();
  held(); await flush(); assert.equal(app.writes.length, 1);
  app.succeed(); await flush(); assert.equal(app.saved.length, 1);
});

test('old site, origin, session and disposed callbacks cannot write or acknowledge a pending save', async () => {
  for (const change of ['site', 'origin', 'session', 'unmount']) {
    const transition = app => {
      if (change === 'site') { app.props.pharmacyId = 8; app.render(); }
      else if (change === 'origin') app.changeOrigin(); // before a new render
      else if (change === 'session') app.changeSession();
      else app.unmount();
    };
    const old = harness(); const heldOld = old.button().onClick;
    transition(old);
    heldOld(); await flush(); assert.deepEqual(old.writes, [], change);

    const pending = harness(); const heldPending = pending.button().onClick;
    heldPending(); await flush(); assert.equal(pending.writes.length, 1);
    transition(pending);
    pending.succeed(); await flush(); assert.deepEqual(pending.saved, [], change);
    heldPending(); await flush(); assert.equal(pending.writes.length, 1, change);
  }
  const reopened = harness(); reopened.props.pharmacyId = 8;
  reopened.button().onClick(); await flush();
  assert.equal(reopened.writes[0].pharmacy_id, 8);
  reopened.succeed(); await flush(); assert.equal(reopened.saved.length, 1);
});


test('ordinary restored identity belongs to the parent and saves the original revision', async () => {
  const app = harness();
  app.props.freshDraftId = undefined;
  app.props.selectedDraftRef = { current: { id: draftId, pharmacy_id: 7, revision: 5, payload: {} } };
  app.button().onClick(); await flush();
  assert.equal(app.writes[0].id, draftId);
  assert.equal(app.writes[0].expected_revision, 5);
  app.succeed(); await flush();
  assert.equal(app.props.selectedDraftRef.current.revision, 6);
  app.props.onRestore = () => false;
  const control = label => nodes(app.render(), 'Button').find(row => row.children === label);
  control('My saved drafts').onClick(); await flush();
  control('Load draft').onClick(); await flush();
  assert.equal(app.props.selectedDraftRef.current.id, draftId);
});

test('an interrupted ordinary save retries the exact command after the component remounts', async () => {
  const original = harness();
  original.props.freshDraftId = undefined;
  original.props.selectedDraftRef = { current: { id: draftId, pharmacy_id: 7, revision: 2, payload: {} } };
  original.props.pendingWriteRef = { current: null };
  original.button().onClick(); await flush();
  original.fail(); await flush();
  const command = JSON.parse(JSON.stringify(original.props.pendingWriteRef.current));
  original.unmount();
  const reopened = harness();
  reopened.props.freshDraftId = undefined;
  reopened.props.selectedDraftRef = original.props.selectedDraftRef;
  reopened.props.pendingWriteRef = { current: command };
  reopened.edit({ description: 'Newer edits', escalationDates: {} });
  assert.equal(nodes(reopened.render(), 'Button').find(row => row.children === 'Save as new draft').disabled, true);
  reopened.button().onClick(); await flush();
  assert.deepEqual(reopened.writes[0], command);
  reopened.succeed(); await flush();
  assert.equal(reopened.props.selectedDraftRef.current.revision, 3);
  assert.equal(reopened.props.pendingWriteRef.current, null);
});

test('an exact ordinary retry acknowledges only the earlier snapshot and gives the open edit a direct action', async () => {
  const app = harness();
  app.props.freshDraftId = undefined;
  app.props.selectedDraftRef = { current: { id: draftId, pharmacy_id: 7, revision: 2, payload: {} } };
  app.props.pendingWriteRef = { current: null };
  app.button().onClick(); await flush(); app.fail(); await flush();
  const held = app.button().onClick;
  let reviews = 0;
  app.props.dateEditRecovery = { actionLabel: 'Go to date editor', onReview: () => { reviews++; } };
  app.render();
  held(); await flush();
  assert.deepEqual(app.writes[1], app.writes[0]);
  app.succeed(); await flush();
  assert.equal(app.props.selectedDraftRef.current.revision, 3);
  let tree = app.render();
  const notices = nodes(tree, 'Alert');
  assert.ok(notices.some(row => row.severity === 'warning' && row.children === 'The earlier draft was saved. Your open date edit is still unsaved.'));
  const recovery = notices.find(row => row.action?.props.children === 'Go to date editor');
  assert.ok(recovery);
  recovery.action.props.onClick();
  assert.equal(reviews, 1);

  held(); await flush(); // A held callback still cannot start a new revision while the date editor is open.
  assert.equal(app.writes.length, 2);
  app.props.dateEditRecovery = undefined;
  app.edit({ description: 'Date edit added', escalationDates: {} });
  tree = app.render();
  assert.equal(nodes(tree, 'Alert').some(row => row.action?.props.children === 'Go to date editor'), false);
  app.button().onClick(); await flush();
  assert.equal(app.writes[2].id, draftId);
  assert.equal(app.writes[2].expected_revision, 3);
  assert.equal(app.writes[2].payload.description, 'Date edit added');
  app.succeed(); await flush();
});
