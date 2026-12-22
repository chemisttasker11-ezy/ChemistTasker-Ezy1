import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement, Fragment } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import dayjs from 'dayjs';
import ts from 'typescript';
import vm from 'node:vm';

const ui = new Proxy({
  Button: ({ children }) => createElement('button', null, children),
  Chip: ({ label }) => createElement('span', null, label),
}, { get: (target, name) => target[name] ?? (({ children }) => children) });
const empty = () => null;
const icons = new Proxy({}, { get: () => empty });
const propsFor = shift => ({
  processedShifts: [shift], expandedCards: {}, selectedSlotIds: {},
  appliedShiftIds: new Set(), appliedSlotIds: new Set(), rejectedShiftIds: new Set(), rejectedSlotIds: new Set(),
  savedShiftIds: new Set(), counterOffers: {}, pharmacyRatings: {}, disableSlotActions: true, disableActionGuards: true,
});

function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, require(name) {
    assert.ok(name in modules, `${file.pathname}: unexpected import ${name}`);
    return modules[name];
  } }, { filename: file.pathname });
  return module.exports;
}

const core = load(new URL('../../../../../../../shared-core/src/domains/shifts/visibility.ts', import.meta.url), { './context': {} });
const display = load(new URL('../../../../../../../shared-core/src/utils/slotDisplay.ts', import.meta.url), {});
const shiftListFor = file => {
  const utils = Object.fromEntries(['date', 'rates', 'shift'].map(name => [
    `../utils/${name}`, load(new URL(`../utils/${name}.ts`, file), { dayjs }),
  ]));
  const requirements = { ShiftRequirementDetails: empty, ShiftRequirementSummary: empty };
  const pharmacy = { PharmacyContextDetails: empty };
  return load(file, {
    ...utils, 'react/jsx-runtime': jsxRuntime, react: { Fragment }, dayjs, '@chemisttasker/shared-core': { ...core, ...display },
    '@mui/material': ui, '@mui/material/Grid': ({ children }) => children, '@mui/icons-material': icons,
    '@chemisttasker/shared-ui/ReportButton': { ReportButton: empty },
    '@/public/skill-icon': { __esModule: true, default: empty, skillLabel: String },
    '../../../../../components/dashboard/DashboardContentState': empty,
    '../../../../../../shared/ShiftRequirements': requirements, '@chemisttasker/shared-ui/ShiftRequirements': requirements,
    '../../../../../../shared/PharmacyContext': pharmacy, '@chemisttasker/shared-ui/PharmacyContext': pharmacy,
  }).default;
};

const future = dayjs().add(10, 'day');
const slot = (id, date = future) => ({ id, date: date.format('YYYY-MM-DD'), startTime: '09:00:00', endTime: '17:00:00' });
const shift = (slots, uiAllowPartial = false) => ({
  id: 8, visibility: 'PLATFORM', roleNeeded: 'PHARMACIST', roleLabel: 'Pharmacist', employmentType: 'LOCUM',
  pharmacyDetail: { id: 17, name: 'Example Pharmacy' }, uiAllowPartial, slots,
});

for (const [app, file] of [
  ['Vite worker public board', './ShiftList.tsx'],
  ['Next public presentation', '../../../../../../landing_next/migrated/pages/dashboard/sidebar/ShiftsBoard/components/ShiftList.tsx'],
]) {
  test(`${app}: the unopened card discloses only mandatory multi-date bookings`, () => {
    const ShiftList = shiftListFor(new URL(file, import.meta.url));
    const render = booking => renderToStaticMarkup(createElement(ShiftList, {
      ...propsFor(booking), publicPresentation: app.startsWith('Next'),
    }));
    const mandatory = render(shift([slot(81), slot(82, future.add(1, 'day'))]));
    assert.match(mandatory, /Example Pharmacy/);
    assert.match(mandatory, />All dates required</);
    assert.doesNotMatch(mandatory, />Shift Breakdown</);

    // A single template represents two future dates, not a single booking day.
    const recurring = { ...slot(81), isRecurring: true, recurringDays: [future.day()],
      recurringEndDate: future.add(7, 'day').format('YYYY-MM-DD') };
    assert.match(render(shift([recurring])), />All dates required</);

    for (const booking of [
      shift([slot(81), slot(82, future.add(1, 'day'))], true),
      shift([slot(81)]),
      shift([slot(81, dayjs().subtract(1, 'day')), slot(82)]),
    ]) {
      const card = render(booking);
      assert.match(card, /Example Pharmacy/);
      assert.doesNotMatch(card, /All dates required/);
    }
  });
}
