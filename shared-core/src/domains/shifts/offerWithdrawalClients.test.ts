import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { withdrawalReasonValid } from './offerWithdrawals';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const nodes = (tree: any, name: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, name))
  : [...(tree.type === name ? [tree.props] : []), ...nodes(tree.props?.children, name)];
const offer = { id: 18, worker_name: 'Private Worker', status: 'PENDING', date: '2026-12-11', created_at: '2026-11-30T00:00:00Z' };

function app(platform: string, api: any) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<(() => void) | undefined> = [];
  let index = 0, account = 1, session = 1, refreshes = 0;
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = initial; return [state[id], (value: any) => { state[id] = value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const path = platform === 'web' ? '../../../../frontend_web/src/pages/dashboard/shiftCenter/OfferWithdrawals.tsx' : '../../../../frontend_mobile/roles/shared/shifts/OfferWithdrawals.tsx';
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const ui = new Proxy({}, { get: (_target, key) => key === 'Dialog' ? Object.assign(() => {}, { Title: 'Title', ScrollArea: 'ScrollArea', Actions: 'Actions' }) : key });
  const exports: any = {};
  new Function('exports', 'require', compiled)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name === '@mui/material' || name === 'react-native-paper' || name === '@/components/ui/Dialog' || name === 'react-native') return ui;
    if (name === '@chemisttasker/shared-core') return { offerWithdrawals: api, withdrawalReasonValid, getApiConfig: () => ({ getSessionGeneration: () => session }) };
    if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: { id: account } }) };
    if (name.endsWith('authSession')) return { getSessionGeneration: () => session };
    throw new Error(name);
  });
  const render = () => { index = 0; const result = exports.OfferWithdrawals({ shiftId: 4, onChanged: () => { refreshes++; } }); while (effects.length) effects.shift()!(); return result; };
  const button = (prefix: string) => { const node = nodes(render(), 'Button').find(row => [row.children].flat().join('').startsWith(prefix)); if (!node) throw new Error(prefix); return node; };
  return { render, button, refreshes: () => refreshes, changeAccount() { account++; session++; return render(); },
    press(prefix: string) { const node = button(prefix); if (!node.disabled) (node.onClick || node.onPress)(); },
    input() { return nodes(render(), platform === 'web' ? 'TextField' : 'TextInput')[0]; },
    type(reason: string) { const field = this.input(); if (field.onChange) field.onChange({ target: { value: reason } }); else field.onChangeText(reason); },
  };
}

describe('real offer withdrawal controls', () => {
  it.each(['web', 'mobile'])('%s requires a reason and withdraws only the selected offer', async platform => {
    const calls: unknown[] = [];
    const screen = app(platform, { list: async () => [offer], withdraw: async (...args: unknown[]) => { calls.push(args); } });
    screen.press('Withdraw an offer'); await tick(); screen.press('Review Private');
    expect(screen.button('Withdraw offer').disabled).toBe(true);
    screen.type('Our roster changed.'); screen.press('Withdraw offer'); await tick();
    expect(calls).toEqual([[18, 'Our roster changed.']]);
    expect(screen.refreshes()).toBe(1);
    expect(JSON.stringify(screen.render())).toContain('Offer withdrawn.');
  });
  it.each(['web', 'mobile'])('%s preserves an unknown-outcome reason through close and exact retry', async platform => {
    const calls: unknown[] = [];
    const screen = app(platform, { list: async () => [offer], withdraw: async (...args: unknown[]) => {
      calls.push(args); if (calls.length === 1) throw new TypeError('Connection lost');
    } });
    screen.press('Withdraw an offer'); await tick(); screen.press('Review Private');
    screen.type('Original reason.'); screen.press('Withdraw offer'); await tick();
    expect(screen.input().disabled).toBe(true);
    screen.type('A later input event must not change the captured request.');
    screen.press('Close'); screen.press('Review pending withdrawal'); await tick(); screen.press('Retry withdrawal'); await tick();
    expect(calls).toEqual([[18, 'Original reason.'], [18, 'Original reason.']]);
    expect(screen.refreshes()).toBe(1);
  });
  it.each(['web', 'mobile'])('%s rejects stale controls and hides previous-account details immediately', async platform => {
    const calls: unknown[] = [];
    const screen = app(platform, { list: async () => [offer], withdraw: async (...args: unknown[]) => { calls.push(args); } });
    screen.press('Withdraw an offer'); await tick(); screen.press('Review Private'); screen.type('Private reason.');
    const stale = screen.button('Withdraw offer');
    expect(JSON.stringify(screen.changeAccount())).not.toContain('Private Worker');
    (stale.onClick || stale.onPress)(); await tick();
    expect(calls).toEqual([]);
    expect(screen.refreshes()).toBe(0);
  });
  it.each(['web', 'mobile'])('%s does not refresh or report success from a late previous-account mutation', async platform => {
    let complete: () => void = () => {};
    const screen = app(platform, { list: async () => [offer], withdraw: () => new Promise<void>(resolve => { complete = resolve; }) });
    screen.press('Withdraw an offer'); await tick(); screen.press('Review Private'); screen.type('Changed roster.');
    screen.press('Withdraw offer'); await tick(); screen.changeAccount(); complete(); await tick();
    expect(screen.refreshes()).toBe(0);
    expect(JSON.stringify(screen.render())).not.toContain('Offer withdrawn.');
    expect(screen.button('Withdraw an offer').disabled).toBe(false);
  });
  it.each(['web', 'mobile'])('%s clears private rows after authority is revoked', async platform => {
    const screen = app(platform, { list: async () => [offer], withdraw: async () => { throw Object.assign(new Error('No longer available'), { status: 404 }); } });
    screen.press('Withdraw an offer'); await tick(); screen.press('Review Private'); screen.type('Changed roster.'); screen.press('Withdraw offer'); await tick();
    expect(JSON.stringify(screen.render())).not.toContain('Private Worker');
    expect(screen.refreshes()).toBe(0);
  });
});
