import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { createHookScheduler, deferred, jsx } = require('../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
const { outputText } = ts.transpileModule(readFileSync(new URL('./ShiftHistoryOutcomes.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
});

function mount({ id, side, pharmacyId, cases, offers }) {
  const engine = createHookScheduler();
  const state = { id, side, pharmacyId, session: 1 };
  const requests = [];
  const exports = {};
  const dependencies = {
    react: engine.react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': { Alert: 'Alert', Paper: 'Paper', Stack: 'Stack', Typography: 'Typography' },
    '../../../../landing_next/shared/browser-session': { getSessionGeneration: () => state.session },
    '../../../contexts/AuthContext': { useAuth: () => ({ user: { id: state.id }, activePersona: state.side,
      hasCapability: (_capability, site) => site === 8 }) },
    '../sidebar/ShiftsBoard/utils/shift': { getExpandedSlotsForDisplay: slots => slots },
    '@chemisttasker/shared-core': {
      bookingCancellations: { list: filters => { requests.push(filters); return cases(filters); } },
      fetchShiftOffersService: filters => {
        assert.equal(filters.status, 'EXPIRED');
        assert.equal(filters.allPages, true);
        return offers();
      },
    },
  };
  vm.runInNewContext(outputText, { exports, require: name => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  } });
  const History = () => jsx(exports.default, { side: state.side, pharmacyId: state.pharmacyId });
  return { state, requests, async text() {
    const nodes = await engine.settle(History);
    return JSON.stringify(nodes.filter(node => node.type === 'Typography'));
  } };
}

function cancellation(id, worker, site, reason, extra = {}) {
  return { id, worker_id: worker, pharmacy_id: site, kind: 'cancel', cancelled_at: '2026-12-02T00:00:00Z',
    pharmacy_name: `Pharmacy ${site}`, worker_name: `Worker ${worker}`, reason,
    snapshot: { occurrences: [{ assignment_id: 12, date: '2026-12-03' }, { assignment_id: 13, date: '2026-12-04' }] }, ...extra };
}

const expired = (id, worker, site, date) => ({ id, user: worker, status: 'EXPIRED', offeredSlotDate: date,
  shiftDetail: { pharmacyDetail: { id: site, name: `Pharmacy ${site}` } } });

test('History shows per-date cancellation, no-show and expired-offer statuses within the manager’s selected pharmacy', async () => {
  const ui = mount({ id: 1, side: 'manager', pharmacyId: 8,
    cases: async () => ({ cases: [cancellation('visible', 2, 8, 'Agreed reason'), cancellation('foreign', 3, 9, 'Private reason'),
      cancellation('pending', 2, 8, 'Under review', { kind: 'no_show', incident_state: 'pending', cancelled_at: null })] }),
    offers: async () => [expired(31, 2, 8, '2026-12-05'), expired(32, 3, 9, '2026-12-06')],
  });
  const shown = await ui.text();
  assert.deepEqual(JSON.parse(JSON.stringify(ui.requests)), [{ pharmacy_id: 8 }]);
  assert.match(shown, /Cancelled.*2026-12-03/);
  assert.match(shown, /Cancelled.*2026-12-04/);
  assert.match(shown, /Agreed reason/);
  assert.match(shown, /No-show reported/);
  assert.match(shown, /Offer expired.*2026-12-05/);
  assert.doesNotMatch(shown, /Private reason|2026-12-06/);
});

test('Worker History hides another worker’s reason and ignores a late response after a session change', async () => {
  const old = deferred();
  const ui = mount({ id: 2, side: 'worker',
    cases: filters => filters.worker_id === 2 ? old.promise : Promise.resolve({ cases: [
      cancellation('current', 3, 9, 'My case'), cancellation('foreign', 4, 9, 'Another worker’s reason'),
    ] }),
    offers: async () => [expired(33, 2, 8, '2026-12-07'), expired(34, 3, 9, '2026-12-08')],
  });
  await ui.text();
  ui.state.id = 3;
  ui.state.session += 1;
  await ui.text();
  old.resolve({ cases: [cancellation('old', 2, 8, 'Previous session reason')] });
  const shown = await ui.text();
  assert.deepEqual(JSON.parse(JSON.stringify(ui.requests)), [{ worker_id: 2 }, { worker_id: 3 }]);
  assert.match(shown, /My case/);
  assert.match(shown, /2026-12-08/);
  assert.doesNotMatch(shown, /Previous session reason|Another worker’s reason|2026-12-07/);
});
