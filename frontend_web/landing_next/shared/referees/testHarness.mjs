import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx } = require('../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export const text = value => value == null || typeof value === 'boolean' ? '' : typeof value === 'string' || typeof value === 'number' ? String(value)
  : Array.isArray(value) ? value.map(text).join(' ') : text(value.props?.children);
export const signed = 'referee-v2:826ec7d7-c83f-4d48-a048-ac820087e226:1vTest:synthetic_signature';
export const uuid = '826ec7d7-c83f-4d48-a048-ac820087e226';
export const context = values => ({ state: 'OPEN', candidate_name: 'Synthetic Candidate', position_applied_for: 'Pharmacist', referee_name: 'Invited Referee', ...values });

// Actual Vite/Next wrappers, common TSX, canonical browser operation, HTTP engine
// and finite context parser execute. UI rendering, HTTP and session are ports.
export function harness(platform = 'vite', options = {}) {
  const engine = createHookScheduler(), cache = new Map(), listeners = new Map(), sessionListeners = new Set(), timers = new Map();
  const scope = { user: { id: 10, email: 'invited@example.test' }, generation: 1, token: signed, mode: 'questionnaire', online: true, isLoading: false, logoutCalls: 0, ...options };
  const calls = [], navigations = []; let timerId = 0, nodes = [], shared = {};
  const events = { addEventListener(name, callback) { const set = listeners.get(name) || new Set(); set.add(callback); listeners.set(name, set); },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); } };
  const navigator = { get onLine() { return scope.online; } };
  const network = (url, init = {}) => { const waiting = deferred(); calls.push({ path: String(url), request: init, ...waiting }); return waiting.promise; };
  const ui = new Proxy({ FormControlLabel: props => jsx('FormControlLabel', { ...props, children: [props.control, props.label] }) }, { get: (target, key) => target[key] || String(key) });
  const navigation = { useParams: () => ({ token: scope.token }), useLocation: () => ({ search: '?candidate_name=Untrusted+URL+name&position_applied_for=Forged+role' }),
    useNavigate: () => value => navigations.push(value) };
  const auth = { useAuth: () => ({ user: scope.user, isLoading: scope.isLoading, logout: async () => { scope.logoutCalls++; scope.user = null; scope.generation++; for (const cb of sessionListeners) cb('logout', false); } }) };
  function load(relative) {
    const file = path.resolve(root, relative); if (cache.has(file)) return cache.get(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const exports = {}; cache.set(file, exports);
    const resolve = name => {
      if (name === 'react') return engine.react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
      if (name === '@mui/material') return ui;
      if (name === 'react-router-dom' || name === '@/public/navigation') return navigation;
      if (name.endsWith('/AuthContext')) return auth;
      if (name.endsWith('/AuthLayout')) return { __esModule: true, default: props => jsx('AuthLayout', props) };
      if (name.endsWith('/constants/api')) return { API_BASE_URL: 'https://synthetic.example.test/api/v1' };
      if (name === '@chemisttasker/shared-core') return shared;
      if (name.endsWith('/browser-session')) {
        const real = load('frontend_web/landing_next/shared/browser-session.ts');
        return { ...real, getSessionGeneration: () => scope.generation, fetchWithBrowserSession: network,
          watchSession(callback) { sessionListeners.add(callback); return () => sessionListeners.delete(callback); } };
      }
      // Unrelated browser identity operations cannot accidentally call another API.
      if (file.endsWith('/domains/auth/browserOperations.ts') && name === './api') return { logoutSession() { throw new Error('Unrelated logout transport'); } };
      if (file.endsWith('/domains/auth/browserOperations.ts') && name === './browserSession') return { browserSessionIsSignedOut: () => false,
        createBrowserLogoutQueue: () => ({}), withBrowserSessionLock: work => work() };
      if (name.startsWith('.')) {
        const base = path.resolve(path.dirname(file), name);
        for (const suffix of ['', '.ts', '.tsx']) if (existsSync(base + suffix) && /\.[cm]?[jt]sx?$/.test(base + suffix)) return load(path.relative(root, base + suffix));
      }
      throw new Error(`Unmocked ${name} in ${file}`);
    };
    new Function('require', 'exports', 'window', 'navigator', 'fetch', 'Headers', 'Response', 'Request', 'AbortSignal', 'setTimeout', 'clearTimeout', code)(
      resolve, exports, events, navigator, network, Headers, Response, Request, AbortSignal,
      callback => { const id = ++timerId; timers.set(id, callback); return id; }, id => timers.delete(id));
    return exports;
  }
  shared = { ...load('shared-core/src/domains/auth/browserOperations.ts'), ...load('shared-core/src/domains/onboarding/referees.ts'),
    ...load('shared-core/src/domains/onboarding/refereeDraft.ts') };
  const folder = platform === 'vite' ? 'frontend_web/src' : 'frontend_web/landing_next/migrated';
  const Question = load(`${folder}/pages/onboarding/RefereeQuestionnairePage.tsx`).default;
  const Decline = load(`${folder}/pages/onboarding/RefereeRejectPage.tsx`).default;
  const Root = () => jsx(scope.mode === 'decline' ? Decline : Question, {});
  const settle = async () => (nodes = await engine.settle(Root));
  const find = (type, predicate) => { const node = nodes.find(value => value.type === type && predicate(value.props)); assert.ok(node, `Missing ${type}; ${nodes.map(text).join(' ')}`); return node; };
  const button = label => find('Button', props => text(props.children).replace(/\s+/g, ' ').trim() === label);
  return { scope, calls, navigations, engine, settle, button, shared,
    get nodes() { return nodes; }, get text() { return nodes.map(text).join(' '); },
    async click(label) { const node = button(label); assert.equal(Boolean(node.props.disabled), false, `${label} disabled`); node.props.onClick(); return settle(); },
    async input(label, value) { const node = find('TextField', props => props.label === label); assert.equal(Boolean(node.props.disabled), false); node.props.onChange({ target: { value } }); return settle(); },
    async choose(title, value) { find('RadioGroup', props => props['aria-label'] === title).props.onChange({}, value); return settle(); },
    async check(label) { const node = find('FormControlLabel', props => props.label === label); const control = node.props.control.props;
      assert.equal(Boolean(control.disabled), false); control.onChange({}, !control.checked); return settle(); },
    async resolve(index, value, status = 200) { assert.ok(calls[index], `Missing request ${index}`); calls[index].resolve(new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })); return settle(); },
    async reject(index, error = new TypeError('Response interrupted')) { assert.ok(calls[index], `Missing request ${index}`); calls[index].reject(error); return settle(); },
    async event(name) { for (const fn of listeners.get(name) || []) fn(); return settle(); },
    async network(online) { scope.online = online; for (const fn of listeners.get(online ? 'online' : 'offline') || []) fn(); return settle(); },
    async session() { scope.generation++; for (const fn of sessionListeners) fn('login', true); return settle(); },
    async slow() { for (const fn of [...timers.values()]) fn(); return settle(); },
  };
}
