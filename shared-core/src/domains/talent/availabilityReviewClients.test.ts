import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const initial = { account_id: 7, count: 1, version: 0, fingerprint: 'a'.repeat(64), last_changed_at: '2026-11-29T10:00:00Z', confirmed_at: null, remind_at: null, is_current: false };
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];

function screen(platform: string, api: any) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<() => void> = [];
  let index = 0, session = 1;
  const react: any = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = typeof initial === 'function' ? initial() : initial; return [state[id], (value: any) => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useCallback(fn: any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old.deps[i])) state[id] = { fn, deps }; return state[id].fn; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const file = platform === 'web' ? '../../../../frontend_web/src/features/talent/AvailabilityReviewPanel.tsx' : '../../../../frontend_mobile/roles/shared/availability/AvailabilityReviewPanel.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
  } }).outputText;
  const ui = new Proxy({ RadioButton: { Group: 'RadioGroup', Item: 'RadioItem' } }, { get: (target: any, key) => target[key] ?? key });
  const exports: any = {};
  const crypto = { randomUUID: () => 'd0bd89bc-9cc6-4c1a-9429-a2e391fdac52' };
  new Function('exports', 'require', 'window', 'crypto', code)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (['@mui/material', 'react-native', 'react-native-paper'].includes(name)) return ui;
    if (name === 'expo-router') return { useFocusEffect: (fn: any) => react.useEffect(fn, [fn]) };
    if (name === '@/features/parity/utils') return { idempotencyKey: crypto.randomUUID };
    if (name.includes('AuthContext')) return { useAuth: () => ({ user: { id: 7 } }) };
    if (name.includes('browser-session') || name.includes('authSession')) return { getSessionGeneration: () => session };
    if (name === '@chemisttasker/shared-core') return api;
    throw new Error(`Unmocked component import: ${name}`);
  }, { addEventListener() {}, removeEventListener() {} }, crypto);
  const render = () => { index = 0; const parent = exports.default({ revision: 'one' }); const tree = parent.type(parent.props); while (effects.length) effects.shift()!(); return tree; };
  const button = (label: string) => { const node = nodes(render(), 'Button').find(row => row.children === label); if (!node) throw new Error(label); return node; };
  const press = (node: any) => (node.onClick || node.onPress)();
  return { render, button, press, open() { render(); press(button('Last updated and reminders')); render(); },
    reminder(value: number) { const node = nodes(render(), platform === 'web' ? 'Select' : 'RadioGroup')[0]; node.onChange ? node.onChange({ target: { value } }) : node.onValueChange(String(value)); },
    logout() { session++; }, unmount() { cleanups.forEach(fn => fn?.()); },
  };
}

describe('actual optional availability review controls', () => {
  it.each(['web', 'mobile'])('%s makes no read until opened and sends only the reviewed version and selected reminder', async platform => {
    const calls: any[] = [];
    const ui = screen(platform, { getAvailabilityReview: async () => { calls.push('read'); return initial; },
      confirmAvailabilityReview: async (payload: any) => { calls.push(payload); return { ...initial, version: 1, is_current: true }; } });
    ui.render(); expect(calls).toEqual([]); ui.open(); await tick(); ui.reminder(7);
    const save = ui.button('Confirm my availability is current'); ui.press(save); ui.press(save); await tick();
    expect(calls).toEqual(['read', { version: 0, fingerprint: initial.fingerprint, remind_after_days: 7, client_request_id: 'd0bd89bc-9cc6-4c1a-9429-a2e391fdac52' }]);
  });
  it.each(['web', 'mobile'])('%s retries an uncertain response with identical payload and keeps later confirmation fenced by session', async platform => {
    const calls: any[] = [];
    const ui = screen(platform, { getAvailabilityReview: async () => initial,
      confirmAvailabilityReview: async (payload: any) => { calls.push(payload); throw { status: 503 }; } });
    ui.open(); await tick(); ui.reminder(30); ui.press(ui.button('Confirm my availability is current')); await tick();
    ui.press(ui.button('Confirm my availability is current')); await tick(); expect(calls).toHaveLength(2); expect(calls[1]).toEqual(calls[0]);
    const stale = ui.button('Confirm my availability is current'); ui.logout(); ui.press(stale); expect(calls).toHaveLength(2);
  });
  it.each(['web', 'mobile'])('%s clears a stale reviewed schedule and refuses retained handlers after unmount', async platform => {
    let writes = 0;
    const ui = screen(platform, { getAvailabilityReview: async () => initial,
      confirmAvailabilityReview: async () => { writes++; throw { status: 409 }; } });
    ui.open(); await tick(); ui.press(ui.button('Confirm my availability is current')); await tick();
    expect(JSON.stringify(ui.render())).toContain('Refresh before confirming');
    expect(nodes(ui.render(), 'Button').some(row => row.children === 'Confirm my availability is current')).toBe(false);
    ui.press(ui.button('Refresh review')); await tick(); const retained = ui.button('Confirm my availability is current');
    ui.unmount(); ui.press(retained); expect(writes).toBe(1);
  });
});
