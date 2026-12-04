import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { workerRequestTimingState } from './workerRequestTiming';

const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
const timing = (state: 'OPEN' | 'LATE' | 'CLOSED') => ({ state, canSubmit: state !== 'CLOSED', message: '',
  timezone: 'Australia/Sydney', lateAt: '2099-10-03T14:00:00Z', closesAt: '2099-10-05T06:00:00Z' });

function dialog(state: 'OPEN' | 'LATE' | 'CLOSED', editing = false) {
  const exports: any = {};
  const source = readFileSync(new URL('../../../../frontend_web/src/pages/dashboard/sidebar/RosterWorkerDialogs.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
  new Function('exports', 'require', code)(exports, (name: string) => {
    if (name === 'react') return { useState: (value: unknown) => [value, () => {}], useEffect: () => {} };
    if (name === 'react/jsx-runtime') return { jsx: (type: string, props: any) => ({ type, props }), jsxs: (type: string, props: any) => ({ type, props }), Fragment: 'Fragment' };
    if (name === '@mui/material') return new Proxy({}, { get: (_target, key) => key });
    if (name === '@chemisttasker/shared-core') return { workerRequestTimingState };
    if (name === 'moment') return { default: () => ({ format: () => 'fixture date' }) };
    if (name === './RosterWorkerPage.model') return { LEAVE_TYPES: [] };
    throw new Error(`Unmocked dependency ${name}`);
  });
  const submit = vi.fn(), cancel = vi.fn();
  const tree = exports.default({ pharmacies: [], selectedAssignment: { request_timing: timing(state),
      shift_detail: { role_needed: 'PHARMACIST' },
      slot_detail: { start_time: '09:00:00', end_time: '17:00:00' },
      swap_request: editing ? { status: 'PENDING' } : undefined },
    isSwapDialogOpen: true, isEditingSwapRequest: editing, canModifySwapRequest: true,
    handleSubmitSwapRequest: submit, handleCancelSwapRequest: cancel, isSubmitting: false });
  const active = nodes(tree, 'Dialog').find(item => item.open === true);
  return { tree: active, submit, cancel, buttons: nodes(active.children, 'Button') };
}

describe('actual worker cover dialog deadline controls', () => {
  it('allows same-day requests while prominently telling the worker to contact the manager', () => {
    const screen = dialog('LATE');
    expect(JSON.stringify(screen.tree)).toContain('Contact your pharmacy manager directly');
    const send = screen.buttons.find(row => row.children === 'Submit Request');
    expect(send.disabled).toBe(false);
    send.onClick();
    expect(screen.submit).toHaveBeenCalledOnce();
  });
  it('disables creation and editing after cutoff while leaving cancellation available', () => {
    const create = dialog('CLOSED');
    expect(create.buttons.find(row => row.children === 'Submit Request').disabled).toBe(true);
    const existing = dialog('CLOSED', true);
    expect(existing.buttons.find(row => row.children === 'Save Changes').disabled).toBe(true);
    const cancel = existing.buttons.find(row => row.children === 'Cancel Request');
    expect(cancel.disabled).toBe(false);
    cancel.onClick();
    expect(existing.cancel).toHaveBeenCalledOnce();
  });
});
