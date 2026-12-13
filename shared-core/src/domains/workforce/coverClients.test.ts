import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

function hookHarness() {
  const state: any[] = [], cleanup: Array<undefined | (() => void)> = [], effects: Array<() => void> = [];
  let cursor = 0;
  const react = {
    useState(initial: unknown) { const index = cursor++; if (!(index in state)) state[index] = initial; return [state[index], (next: any) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }]; },
    useRef(initial: unknown) { return state[cursor++] ??= { current: initial }; },
    useEffect(fn: () => () => void, deps: unknown[]) { const index = cursor++, old = state[index]; if (!old || deps.some((value, i) => value !== old[i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); state[index] = deps; },
  };
  return { react, render(component: (props: any) => any, props: any) { cursor = 0; const tree = component(props); while (effects.length) effects.shift()!(); return tree; }, unmount() { cleanup.forEach(fn => fn?.()); } };
}
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

describe('same-slot outside cover client parity', () => {
  it.each(['web', 'mobile'])('%s requires explicit audience/rate, prevents duplicate writes and preserves failed drafts', async platform => {
    const file = platform === 'web' ? '../../../../frontend_web/src/features/workforce/LeaveCoverActions.tsx' : '../../../../frontend_mobile/features/workforce/LeaveCoverActions.tsx';
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const hooks = hookHarness(), calls: unknown[] = [];
    let rejectSave: (error: Error) => void = () => {};
    const exports: any = {};
    const require = (name: string) => {
      if (name === 'react') return hooks.react;
      if (name === 'react/jsx-runtime') return { jsx: (type: unknown, props: unknown) => ({ type, props }), jsxs: (type: unknown, props: unknown) => ({ type, props }) };
      if (name === 'react-router-dom') return { Link: 'Link' };
      if (name === '@mui/material') return new Proxy({}, { get: (_, key) => key });
      if (name === 'react-native') return { View: 'View', ScrollView: 'ScrollView' };
      if (name === 'react-native-paper' || name === '@/components/ui/Dialog') return { Button: 'Button', Text: 'Text', Portal: 'Portal', Dialog: Object.assign('Dialog', { Title: 'DialogTitle', ScrollArea: 'DialogScrollArea', Actions: 'DialogActions' }) };
      if (name === '@/features/parity/ParityUI') return { ChoiceChips: 'ChoiceChips', Field: 'Field', InfoNote: 'InfoNote' };
      if (name === '@/features/parity/utils') return { errorMessage: (e: Error) => e.message };
      if (name === '@chemisttasker/shared-core') return { rosterV2: { openCover: (body: unknown) => { calls.push(body); return new Promise((_, reject) => { rejectSave = reject; }); } } };
      throw new Error('Unmocked dependency ' + name);
    };
    new Function('exports', 'require', 'navigator', compiled)(exports, require, { onLine: true });
    const occurrence = { assignment_id: 42, start_at: '2026-12-03T09:00:00+10:00', end_at: '2026-12-03T17:00:00+10:00', timezone: 'Australia/Perth', role: 'PHARMACIST', can_request_cover: true, cover_audiences: ['LOCUM_CASUAL', 'PLATFORM'] };
    const props = { row: { id: 7, status: 'APPROVED', staffing_decisions: [{ assignment_id: 42, action: 'NEEDS_COVER' }], affected_assignments: [occurrence] }, onSaved: async () => {} };
    const render = () => hooks.render(platform === 'web' ? exports.default : exports.LeaveCoverActions, props);
    const press = (button: any) => (button.onClick || button.onPress)();
    let tree = render();
    press(nodes(tree, 'Button').find(button => button.children === 'Open outside cover'));
    tree = render();
    const labels = JSON.stringify(nodes(tree, platform === 'web' ? 'Typography' : 'Text'));
    if (platform === 'web') {
      expect(labels).toContain('AWST');
      expect(labels).toContain(new Intl.DateTimeFormat('en-AU', {
        timeZone: occurrence.timezone, hour: 'numeric', minute: '2-digit',
      }).format(new Date(occurrence.start_at)));
    } else {
      expect(labels).toContain('Australia/Perth');
      expect(labels).toContain(new Date(occurrence.start_at).toLocaleString(undefined, { timeZone: occurrence.timezone }));
    }
    let save = nodes(tree, 'Button').find(button => button.children === 'Open cover');
    expect(save.disabled).toBe(true);
    press(save);
    expect(calls).toHaveLength(0);
    if (platform === 'web') {
      nodes(tree, 'Select')[0].onChange({ target: { value: 'PLATFORM' } });
      nodes(tree, 'TextField')[0].onChange({ target: { value: '72.50' } });
    } else {
      nodes(tree, 'ChoiceChips')[0].onChange('PLATFORM');
      nodes(tree, 'Field')[0].onChangeText('72.50');
    }
    tree = render();
    save = nodes(tree, 'Button').find(button => button.children === 'Open cover');
    expect(save.disabled).toBe(false);
    press(save); press(save);
    expect(calls).toEqual([{ assignment_id: 42, expected_start_at: occurrence.start_at, expected_end_at: occurrence.end_at, visibility: 'PLATFORM', fixed_rate: '72.50' }]);
    rejectSave(Object.assign(new Error('Review changed roster'), { status: 400 }));
    await tick();
    tree = render();
    expect(nodes(tree, platform === 'web' ? 'Select' : 'ChoiceChips')[0].value).toBe('PLATFORM');
    expect(nodes(tree, platform === 'web' ? 'TextField' : 'Field')[0].value).toBe('72.50');
    save = nodes(tree, 'Button').find(button => button.children === 'Open cover');
    expect(save.disabled).toBe(false);
    press(save);
    if (platform === 'web') {
      rejectSave(new Error('Unconfirmed response'));
      await tick();
      tree = render();
      const blocked = nodes(tree, 'Button').find(button => button.children === 'Open cover');
      expect(blocked.disabled).toBe(true);
      expect(nodes(tree, 'Alert').some(alert => alert.action?.props.children === 'Refresh shift details')).toBe(true);
      press(blocked);
    } else {
      hooks.unmount(); rejectSave(new Error('Stale completion')); await tick();
    }
    expect(calls).toHaveLength(2);
  });
});
