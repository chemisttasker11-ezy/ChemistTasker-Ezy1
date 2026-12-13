import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { capturePrivatePostingDraft, privatePostingAutomaticWidening, restorePrivatePostingDraft } from './privateDrafts';
import { postingPurchaseDraftSignature } from '../billing/postingPurchaseController';

function hooks() {
  const state: any[] = [], cleanup: Array<undefined | (() => void)> = [], effects: Array<() => void> = [];
  let index = 0;
  const react = {
    useState(initial: any) { const id = index++; if (!(id in state)) state[id] = initial; return [state[id], (value: any) => { state[id] = typeof value === 'function' ? value(state[id]) : value; }]; },
    useRef(initial: any) { return state[index++] ??= { current: initial }; },
    useEffect(fn: () => any, deps: any[]) { const id = index++, old = state[id]; if (!old || deps.some((v, i) => v !== old[i])) effects.push(() => { cleanup[id]?.(); cleanup[id] = fn(); }); state[id] = deps; },
  };
  // The component now establishes its session guard in a layout effect.
  const lifecycleReact = { ...react, useLayoutEffect: react.useEffect };
  return { react: lifecycleReact, render(component: any, props: any) { index = 0; const tree = component(props); while (effects.length) effects.shift()!(); return tree; }, unmount() { cleanup.forEach(fn => fn?.()); } };
}
const nodes = (tree: any, name: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(item => nodes(item, name)) : [...(tree.type === name ? [tree.props] : []), ...nodes(tree.props?.children, name)];
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function client(platform: string, api: any, confirmImmediately = true) {
  const hook = hooks(), restored: any[] = [];
  let session = 1, description = 'First saved copy';
  let confirm: (() => void) | undefined;
  const exports: any = {};
  const file = platform === 'web' ? '../../../../frontend_web/shared/postShift/PrivatePostingDrafts.tsx' : '../../../../frontend_mobile/roles/shared/shifts/PrivatePostingDrafts.tsx';
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const ui = new Proxy({}, { get: (_target, property) => property === 'Dialog' ? Object.assign(() => null, { Title: 'Title', ScrollArea: 'ScrollArea', Actions: 'Actions' }) : property });
  const require = (name: string) => {
    if (name === 'react') return hook.react;
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name === '@mui/material' || name === 'react-native-paper' || name === '@/components/ui/Dialog') return ui;
    if (name === 'react-native') return { View: 'View', ScrollView: 'ScrollView', Alert: { alert: (_title: string, _body: string, choices: any[]) => { confirm = choices.at(-1).onPress; if (confirmImmediately) confirm?.(); } } };
    if (name === '@chemisttasker/shared-core') return { capturePrivatePostingDraft, privatePostingAutomaticWidening, postingPurchaseDraftSignature, privatePostingDrafts: api, getApiConfig: () => ({ getSessionGeneration: () => session }) };
    if (name === '@/features/parity/utils') return { idempotencyKey: () => '11111111-1111-4111-8111-111111111111' };
    if (name === '@/utils/authSession') return { getSessionGeneration: () => session };
    throw new Error(name);
  };
  new Function('exports', 'require', 'window', 'crypto', code)(exports, require, { confirm: () => true }, { randomUUID: () => '11111111-1111-4111-8111-111111111111' });
  const props = { pharmacyId: 5, onRestore: (row: any) => restored.push(row), disabled: false };
  const render = () => { const renderedText = description; return hook.render(exports.default, { ...props, draft: () => ({ pharmacyId: 5, description: renderedText, slotRateRows: [] }) }); };
  return { render, restored, confirm: () => confirm?.(), edit(value: string) { description = value; }, switchSession() { session++; },
    press(label: string) { const button = nodes(render(), 'Button').find(row => row.children === label); if (!button) throw new Error(label); (button.onClick || button.onPress)(); }, unmount: hook.unmount };
}

describe('private saved posting drafts', () => {
  it('captures only input data and never restores pharmacy, editing or permission authority', () => {
    const input: any = { pharmacyId: 5, editingShiftId: 99, canPostAnonymously: true, expandedSlots: ['derived'], description: '', slotRateRows: [{ rate: '85', dirty: true, status: 'error' }] };
    const saved = capturePrivatePostingDraft(input);
    expect(saved).toEqual({ description: '', slotRateRows: [{ rate: '85', dirty: true }] });
    const result: any = {};
    restorePrivatePostingDraft({ ...saved, pharmacyId: 999, editingShiftId: 888 } as any, new Proxy({}, { get: (_target, key) => (value: any) => { result[key] = value; } }));
    expect(result).toEqual(saved);
  });
  it.each(['web', 'mobile'])('%s retries an unknown save with its exact original payload and preserves later typing', async platform => {
    const requests: any[] = [];
    const api = { save: async (body: any) => { requests.push(structuredClone(body)); if (requests.length === 1) throw new Error('Network interrupted'); return { id: body.id, revision: body.expected_revision + 1, pharmacy_id: 5, payload: body.payload }; } };
    const app = client(platform, api);
    app.press('Save private draft'); await tick();
    app.edit('New unsaved typing');
    app.press('Save private draft'); await tick();
    expect(requests[1]).toEqual(requests[0]);
    expect(nodes(app.render(), platform === 'web' ? 'Alert' : 'Text').some(row => String(row.children).includes('newer edits are still unsaved'))).toBe(true);
    app.press('Save private draft'); await tick();
    expect(requests[2].payload.description).toBe('New unsaved typing');
    expect(requests[2].expected_revision).toBe(1);
    expect(nodes(app.render(), platform === 'web' ? 'Alert' : 'Text').some(row => String(row.children).includes('newer edits are still unsaved'))).toBe(false);
  });
  it('native late load confirmation cannot replace a newer draft operation', async () => {
    const row = { id: 'private-id', pharmacy_id: 5, revision: 3, payload: { description: 'Saved' }, updated_at: '2026-11-30T01:00:00Z' };
    const app = client('mobile', { list: async () => [row], get: async () => row, save: async (body: any) => ({ ...row, payload: body.payload }) }, false);
    app.press('My saved drafts'); await tick(); app.press('Load draft'); await tick();
    app.press('Save private draft'); await tick(); app.confirm(); await tick();
    expect(app.restored).toEqual([]);
  });
  it.each(['web', 'mobile'])('%s labels newer typing while the original save is in flight', async platform => {
    let complete: () => void = () => {};
    const app = client(platform, { save: (body: any) => new Promise(resolve => { complete = () => resolve({ id: body.id, pharmacy_id: body.pharmacy_id, revision: body.expected_revision + 1, payload: body.payload }); }) });
    app.press('Save private draft'); app.edit('Typed while saving'); app.render(); complete(); await tick();
    expect(nodes(app.render(), platform === 'web' ? 'Alert' : 'Text').some(row => String(row.children).includes('newer edits are still unsaved'))).toBe(true);
  });
  it.each(['web', 'mobile'])('%s rejects late private loads after an account session change', async platform => {
    let finish: (row: any) => void = () => {};
    const row = { id: 'private-id', pharmacy_id: 5, revision: 1, payload: { description: 'Private', roleNeeded: 'PHARMACIST' }, updated_at: '2026-11-30T01:00:00Z' };
    const app = client(platform, { list: async () => [row], get: () => new Promise(resolve => { finish = resolve; }) });
    app.press('My saved drafts'); await tick();
    app.press('Load draft');
    app.switchSession(); finish(row); await tick();
    expect(app.restored).toEqual([]);
  });
  it.each(['web', 'mobile'])('%s loads an explicitly selected current private draft', async platform => {
    const row = { id: 'private-id', pharmacy_id: 5, revision: 3, payload: { description: 'Saved', roleNeeded: 'PHARMACIST' }, updated_at: '2026-11-30T01:00:00Z' };
    const app = client(platform, { list: async () => [row], get: async () => row });
    app.press('My saved drafts'); await tick(); app.press('Load draft'); await tick();
    expect(app.restored).toEqual([row]);
  });
});
