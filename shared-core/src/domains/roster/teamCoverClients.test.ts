import * as slotDisplay from '../../utils/slotDisplay';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createAsyncScope } from '../../utils/asyncScope';
import { teamCoverTerms } from './teamCover';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const request = { id: 8, requester_name: 'Original Worker', own: false, kind: 'COVER', date: '2026-12-10',
  start_time: '09:00:00', end_time: '17:00:00', timezone: 'Australia/Brisbane', role: 'PHARMACIST',
  can_invite: false, can_respond: true, team_visible: true, note: null, candidates: [], invitations: [] };
const board = (overrides = {}) => ({ pharmacy_id: 7, pharmacy_name: 'Current Pharmacy', can_manage: false,
  worker_publication_enabled: true, requests: [request], ...overrides });
const preview = { request_id: 8, version: 'a'.repeat(64), snapshot: { pharmacy_id: 7, pharmacy_name: 'Current Pharmacy',
  date: '2026-12-11', start_time: '10:00:00', end_time: '18:00:00', timezone: 'Australia/Brisbane',
  terms: { employment_type: 'PART_TIME', rates: { weekday: '72.00' } } } };
const api = (overrides = {}) => ({ list: async () => board(), preview: async () => preview,
  publish: async () => ({}), invite: async () => ({}), respond: async () => ({}), approve: async () => ({}), ...overrides });

function app(platform: string, transport: any, online = true) {
  const state: any[] = [], effects: Array<() => void> = [], cleanups: Array<() => void> = [];
  let index = 0, refreshes = 0, generation = 0;
  const sessionListeners = new Set<() => void>();
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = typeof initial === 'function' ? initial() : initial; return [state[id], (value: any) => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanups[id]?.(); cleanups[id] = fn(); }); state[id] = deps; },
  };
  const file = platform === 'web' ? '../../../../frontend_web/src/features/workforce/TeamCover.tsx' : '../../../../frontend_mobile/features/workforce/TeamCover.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const ui = new Proxy({}, { get: (_target, key) => key === 'Card' ? Object.assign(() => {}, { Content: 'CardContent' }) : key });
  const native = { View: 'View', useWindowDimensions: () => platform === 'mobile-compact'
    ? { width: 320, fontScale: 1.4 } : { width: 390, fontScale: 1 } };
  const exports: any = {};
  new Function('exports', 'require', 'navigator', code)(exports, (name: string) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name === 'react-native') return native;
    if (name === '@/components/ui') return { Button: 'KitButton', ContentState: 'ContentState' };
    if (['@mui/material', 'react-native-paper', '@/features/parity/ParityUI'].includes(name)) return ui;
    if (name === '@react-native-community/netinfo') return { default: { fetch: async () => ({ isConnected: online }) } };
    if (name === 'react-router-dom') return { Link: 'Link' };
    if (name === '../../utils/dashboardPath') return { resolveDashboardPath: () => '/dashboard' };
    if (name.endsWith('/browser-session')) return {
      getSessionGeneration: () => generation,
      watchSession: (listener: () => void) => { sessionListeners.add(listener); return () => sessionListeners.delete(listener); },
    };
    if (name === '@chemisttasker/shared-core') return { ...slotDisplay, createAsyncScope, teamCover: transport, teamCoverTerms };
    if (name.endsWith('AuthContext')) return { useAuth: () => ({ user: { id: 5 } }) };
    throw new Error(`Unmocked component import: ${name}`);
  }, { onLine: online });
  const render = () => { index = 0; const tree = exports.TeamCoverPanel({ pharmacyId: 7, onChanged: () => { refreshes++; } }); while (effects.length) effects.shift()!(); return tree; };
  const buttons = (label: string) => {
    const tree = render();
    return [...nodes(tree, 'Button').filter(row => row.children === label),
      ...nodes(tree, 'KitButton').filter(row => row.label === label)];
  };
  const button = (label: string) => { const row = buttons(label)[0]; if (!row) throw new Error(label); return row; };
  return { render, buttons, button, refreshes: () => refreshes, changeSession() { generation++; sessionListeners.forEach(listener => listener()); }, unmount() { cleanups.forEach(fn => fn?.()); },
    press(label: string) { const row = button(label); if (!row.disabled) (row.onClick || row.onPress)(); },
  };
}

describe('real Vite and Expo team-cover interactions', () => {
  const surfaces = ['web', 'mobile', 'mobile-compact'];
  it.each(surfaces)('%s requires explicit own-terms review and acceptance, without manager approval', async platform => {
    const decisions: unknown[] = [], approvals: unknown[] = [];
    const screen = app(platform, api({ respond: async (...args: unknown[]) => decisions.push(args), approve: async (...args: unknown[]) => approvals.push(args) }));
    screen.render(); await tick(); expect(screen.buttons('Accept cover and my terms')).toHaveLength(0);
    screen.press('Review my cover terms'); await tick();
    const shown = JSON.stringify(screen.render());
    expect(shown).toContain('Current Pharmacy'); expect(shown).toContain('Fri, 11 Dec 2026'); expect(shown).toContain('10:00'); expect(shown).toContain('$72.00/hour');
    screen.press('Accept cover and my terms'); await tick();
    expect(decisions).toEqual([[8, 'ACCEPTED', preview.version]]); expect(approvals).toEqual([]);
    expect(screen.refreshes()).toBe(1);
  });
  it.each(surfaces)('%s requires accepted current consent and explicit manager confirmation, with one write', async platform => {
    let complete: () => void = () => {}; const calls: unknown[] = [];
    const accepted = { id: 2, target_id: 31, target_name: 'Replacement', status: 'ACCEPTED', consent_current: true };
    const screen = app(platform, api({ list: async () => board({ can_manage: true, requests: [{ ...request, can_respond: false, invitations: [accepted] }] }),
      approve: (...args: unknown[]) => { calls.push(args); return new Promise<void>(resolve => { complete = resolve; }); } }));
    screen.render(); await tick(); expect(screen.buttons('Confirm replacement approval')).toHaveLength(0);
    screen.press('Review approval'); expect(calls).toEqual([]);
    const confirm = screen.button('Confirm replacement approval'); (confirm.onClick || confirm.onPress)(); (confirm.onClick || confirm.onPress)(); await tick();
    expect(calls).toEqual([[8, 31]]); complete(); await tick(); expect(screen.refreshes()).toBe(1);
    for (const status of ['INVITED', 'DECLINED']) {
      const other = app(platform, api({ list: async () => board({ can_manage: true, requests: [{ ...request, invitations: [{ ...accepted, status }] }] }) }));
      other.render(); await tick(); expect(other.buttons('Review approval')).toHaveLength(0);
    }
    const stale = app(platform, api({ list: async () => board({ can_manage: true, requests: [{ ...request, invitations: [{ ...accepted, consent_current: false }] }] }) }));
    stale.render(); await tick(); expect(stale.buttons('Review approval')).toHaveLength(0);
  });
  it.each(surfaces)('%s clears revoked data and requires review again after a failed acceptance', async platform => {
    const screen = app(platform, api({ respond: async () => { throw Object.assign(new Error('No longer a team member'), { status: 403 }); } }));
    screen.render(); await tick(); screen.press('Review my cover terms'); await tick(); screen.press('Accept cover and my terms'); await tick();
    expect(JSON.stringify(screen.render())).not.toContain('Original Worker');
    expect(screen.buttons('Accept cover and my terms')).toHaveLength(0); expect(screen.refreshes()).toBe(0);
  });
  it.each(surfaces)('%s refuses offline or unmounted callbacks and suppresses late success', async platform => {
    const calls: unknown[] = [];
    const offline = app(platform, api({ respond: async (...args: unknown[]) => calls.push(args) }), false);
    offline.render(); await tick(); offline.press('Decline cover'); await tick(); expect(calls).toEqual([]);
    const screen = app(platform, api({ respond: async (...args: unknown[]) => calls.push(args) }));
    screen.render(); await tick(); screen.press('Review my cover terms'); await tick();
    const stale = screen.button('Accept cover and my terms'); screen.unmount(); (stale.onClick || stale.onPress)(); await tick(); expect(calls).toEqual([]);
    let finish: () => void = () => {};
    const late = app(platform, api({ respond: () => new Promise<void>(resolve => { finish = resolve; }) }));
    late.render(); await tick(); late.press('Decline cover'); await tick(); late.unmount(); finish(); await tick(); expect(late.refreshes()).toBe(0);
  });
  it.each(surfaces)('%s cancels an older review on refresh and rejects mismatched pharmacy responses', async platform => {
    let resolve: (value: unknown) => void = () => {};
    const screen = app(platform, api({ preview: () => new Promise(done => { resolve = done; }) }));
    screen.render(); await tick();
    const reloadBeforeReview = screen.button('Refresh team cover');
    screen.press('Review my cover terms');
    // Replay the earlier callback to model a refresh dispatched before the disabled render.
    (reloadBeforeReview.onClick || reloadBeforeReview.onPress)();
    await tick(); resolve(preview); await tick();
    expect(screen.buttons('Accept cover and my terms')).toHaveLength(0);
    const wrong = app(platform, api({ preview: async () => ({ ...preview, snapshot: { ...preview.snapshot, pharmacy_id: 99 } }) }));
    wrong.render(); await tick(); wrong.press('Review my cover terms'); await tick(); expect(wrong.buttons('Accept cover and my terms')).toHaveLength(0);
    expect(JSON.stringify(wrong.render())).toContain(platform === 'web'
      ? 'Reload team cover and open the request again.' : 'changed pharmacies');
  });
  it('web invalidates a held review on session change and never renders its late result', async () => {
    let finish: (value: unknown) => void = () => {};
    const decisions: unknown[] = [];
    const screen = app('web', api({ preview: () => new Promise(resolve => { finish = resolve; }),
      respond: async (...args: unknown[]) => decisions.push(args) }));
    screen.render(); await tick(); screen.press('Review my cover terms'); await tick();
    screen.changeSession();
    finish(preview); await tick();
    const shown = JSON.stringify(screen.render());
    expect(shown).toContain('Your session changed.');
    expect(shown).not.toContain('Original Worker');
    expect(screen.buttons('Accept cover and my terms')).toHaveLength(0);
    expect(decisions).toEqual([]);
    screen.unmount();
  });
});
