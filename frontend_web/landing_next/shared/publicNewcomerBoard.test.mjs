import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx } = require('../../../frontend_mobile/scripts/m4-notification-harness.cjs');
const root = new URL('../../../', import.meta.url);
function compile(relative, mocks, environment = {}) {
  const source = readFileSync(new URL(relative, root), 'utf8');
  const code = ts.transpileModule(source, { fileName: relative, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  new Function('require', 'exports', 'window', 'setTimeout', 'clearTimeout', 'console', code)(id => {
    if (!(id in mocks)) throw new Error(`Unexpected import ${id} in ${relative}`);
    return mocks[id];
  }, exports, { location: { origin: 'https://synthetic.example.test' } }, environment.setTimeout, environment.clearTimeout,
  { error() {}, warn() {} });
  return exports;
}
const roles = compile('shared-core/src/domains/shifts/publicJobRoles.ts', {});
class ApiError extends Error {}
function harness(platform, options = {}) {
  const engine = createHookScheduler(), timers = new Map(), calls = [], privateReads = [], writes = [];
  const user = options.user ?? null, params = new URLSearchParams(options.search ?? '?organization=19');
  let timer = 0, nodes = [];
  const auth = { useAuth: () => ({ user }) };
  const core = { ...roles, ApiError,
    getPublicJobBoard(payload) { const pending = deferred(); calls.push({ payload, ...pending }); return pending.promise; },
    fetchShiftInterests: async args => { privateReads.push(args); return []; },
    getOnboardingDetail: async () => ({ verified: true }),
    expressInterestInPublicShiftService: async args => { writes.push(args); },
    submitShiftCounterOfferService: async args => { writes.push(args); },
  };
  const router = { Link: 'Link', useSearchParams: () => [params] };
  const folder = platform === 'vite' ? 'frontend_web/src' : 'frontend_web/landing_next/migrated';
  const Root = compile(`${folder}/pages/PublicJobBoardPage.tsx`, {
    react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-router-dom': router, '@/public/navigation': router,
    '@mui/material': Object.fromEntries(['Alert', 'Box', 'Button', 'Dialog', 'DialogActions', 'DialogContent', 'DialogTitle', 'Snackbar', 'Stack', 'Typography'].map(name => [name, name])),
    './dashboard/sidebar/ShiftsBoard': { __esModule: true, default: 'ShiftsBoard' },
    '../components/PublicLogoTopBar': { __esModule: true, default: 'PublicLogoTopBar' },
    '../layouts/AuthLayout': { __esModule: true, default: props => jsx('AuthLayout', props) },
    '../utils/seo': { setCanonical() {}, setPageMeta() {}, setSocialMeta() {} },
    '../contexts/AuthContext': auth, '@chemisttasker/shared-core': core,
  }, { setTimeout: callback => { const id = ++timer; timers.set(id, callback); return id; }, clearTimeout: id => timers.delete(id) }).default;
  const settle = async () => { nodes = await engine.settle(Root); };
  const board = () => { const node = nodes.find(node => node.type === 'ShiftsBoard'); assert.ok(node); return node.props; };
  const debounce = async () => { const work = [...timers.values()]; timers.clear(); work.forEach(fn => fn()); await settle(); };
  return { engine, calls, privateReads, writes, settle, board, debounce,
    async resolve(index, result = { count: 0, results: [] }) { calls[index].resolve(result); await settle(); },
    async reject(index) { calls[index].reject(new Error('Synthetic connection interruption')); await settle(); },
    async filters(patch) { board().onFiltersChange({ ...board().filters, ...patch }); await settle(); await debounce(); },
  };
}
for (const platform of ['vite', 'next']) {
  test(`${platform}: anonymous empty public board offers every role including New to pharmacy`, async () => {
    const h = harness(platform); await h.settle(); await h.resolve(0);
    assert.deepEqual(h.board().roleOptionsOverride, ['Pharmacist', 'Intern', 'Assistant', 'Technician', 'Student', 'New to pharmacy']);
    assert.equal(h.board().readOnlyActions, true); assert.equal(h.privateReads.length, 0); assert.equal(h.writes.length, 0);
    assert.deepEqual(h.calls[0].payload.roles, []); h.engine.unmount();
  });
  test(`${platform}: newcomer label sends EXPLORER and preserves the selected label`, async () => {
    const h = harness(platform); await h.settle(); await h.resolve(0); await h.filters({ roles: ['New to pharmacy'] });
    assert.deepEqual(h.calls.at(-1).payload.roles, ['EXPLORER']); assert.deepEqual(h.board().filters.roles, ['New to pharmacy']);
    h.engine.unmount();
  });
  test(`${platform}: every clinical and newcomer role keeps its canonical repeated filter`, async () => {
    const h = harness(platform); await h.settle(); await h.resolve(0);
    await h.filters({ roles: ['Pharmacist', 'Intern', 'Assistant', 'Technician', 'Student', 'New to pharmacy'] });
    assert.deepEqual(h.calls.at(-1).payload.roles, ['PHARMACIST', 'INTERN', 'ASSISTANT', 'TECHNICIAN', 'STUDENT', 'EXPLORER']); h.engine.unmount();
  });
  test(`${platform}: newcomer pagination retains role and organization and a changed filter returns to page one`, async () => {
    const h = harness(platform); await h.settle(); await h.resolve(0); await h.filters({ roles: ['New to pharmacy'] });
    await h.resolve(1, { results: [], count: 24 }); h.board().onPageChange(2); await h.settle();
    assert.equal(h.calls.at(-1).payload.page, 2); assert.equal(h.calls.at(-1).payload.organization, '19');
    assert.deepEqual(h.calls.at(-1).payload.roles, ['EXPLORER']); await h.filters({ roles: ['Pharmacist'] });
    assert.equal(h.calls.at(-1).payload.page, 1); assert.deepEqual(h.calls.at(-1).payload.roles, ['PHARMACIST']); h.engine.unmount();
  });
  test(`${platform}: an earlier broad response cannot replace filtered newcomer results`, async () => {
    const h = harness(platform); await h.settle(); await h.filters({ roles: ['New to pharmacy'] });
    await h.resolve(1, { count: 1, results: [{ id: 8, role_needed: 'EXPLORER', slots: [] }] });
    await h.resolve(0, { count: 1, results: [{ id: 9, role_needed: 'PHARMACIST', slots: [] }] });
    assert.deepEqual(h.board().shifts.map(row => row.id), [8]); assert.equal(h.board().shifts[0].roleNeeded, 'EXPLORER'); h.engine.unmount();
  });
  test(`${platform}: signed-in Explorer can browse a clinical post while preserving the server application refusal`, async () => {
    const h = harness(platform, { user: { id: 7, role: 'EXPLORER' } }); await h.settle();
    await h.resolve(0, { count: 1, results: [{ id: 10, role_needed: 'PHARMACIST', can_apply: false, slots: [] }] });
    assert.deepEqual(h.calls[0].payload.roles, []); assert.equal(h.board().shifts[0].canApply, false);
    assert.equal(h.board().shifts[0].roleNeeded, 'PHARMACIST'); assert.equal(h.writes.length, 0); h.engine.unmount();
  });
  test(`${platform}: failed newcomer load can retry the selected filters without resetting to all roles`, async () => {
    const h = harness(platform); await h.settle(); await h.resolve(0); await h.filters({ roles: ['New to pharmacy'] });
    await h.reject(1); const retry = h.board().onRefresh(); await h.settle();
    assert.deepEqual(h.calls.at(-1).payload.roles, ['EXPLORER']); await h.resolve(2); await retry;
    assert.equal(h.board().loading, false); h.engine.unmount();
  });
}
