import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const icons = Object.fromEntries(['Building2','Heart','Network','Sparkles','Store'].map(name => [name, { name }]));

function transpile(path, imports, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, ...globals,
    require(name) {
      if (Object.prototype.hasOwnProperty.call(imports, name)) return imports[name];
      throw new Error('Unmocked import: ' + name);
    },
  }, { filename: path });
  return module.exports;
}
test('C web audience levels retain existing labels, reach, scope, order, icons and lookup', () => {
  // The web production module must execute; the shared contract is imported from production source.
  const sharedPath = new URL('../../../../../../../shared-core/src/domains/shifts/audience.ts', import.meta.url);
  const shared = existsSync(sharedPath) ? transpile('../../../../../../../shared-core/src/domains/shifts/audience.ts', {}) : {};
  const web = transpile('./audience.ts', {
    'lucide-react': icons, '@chemisttasker/shared-core': shared,
  });
  const expected = [
    ['FULL_PART_TIME','My Pharmacy','your full-time and part-time team','internal','Building2'],
    ['LOCUM_CASUAL','Favourites','your favourite locums and casuals','internal','Heart'],
    ['OWNER_CHAIN','Chain','staff across your other pharmacies','internal','Store'],
    ['ORG_CHAIN','Organization','members of your organisation','internal','Network'],
    ['PLATFORM','ChemistTasker','verified professionals across ChemistTasker','platform','Sparkles'],
  ];
  assert.deepEqual(Array.from(web.AUDIENCE_LEVELS, level => [
    level.key,level.label,level.reach,level.scope,level.icon.name,
  ]), expected);
  assert.equal(web.getAudienceLevel('ORG_CHAIN').requiresOrganization, true);
  assert.equal(web.getAudienceLevel('NO_SUCH_LEVEL'), undefined);
});

test('M1 Vite no-fee booking requires explicit confirmation, keeps exact dates, and fences old scope', async () => {
  const { createHookScheduler, deferred, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  const calls = [], notices = [], location = { href: '' };
  const response = deferred();
  let scope = 'owner:1', reloads = 0;
  const loadShifts = async () => { reloads++; }, show = m => notices.push(m);
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react,
    '@chemisttasker/shared-core': {
      postedBookingSelection,
      chargeShiftFulfillment: async (...args) => { calls.push(args); return response.promise; },
    },
  }, { window: { location } });
  let actions;
  function Host() { actions = useShiftPaymentActions(loadShifts, show, scope); return jsx('div', {}); }
  const shift = { id: 5, paymentOptions: [{ offerId: 12, confirmationMethod: 'trial',
    occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
  await engine.settle(Host);
  await actions.handlePayWithStripe(shift, [12]);
  await engine.settle(Host);
  assert.equal(calls.length, 0);
  assert.ok(actions.bookingConfirmation);
  actions.cancelBookingConfirmation();
  await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  assert.equal(calls.length, 0);
  await actions.handlePayWithStripe(shift, [12]);
  await engine.settle(Host);
  const first = actions.confirmBooking(), duplicate = actions.confirmBooking();
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), [5, { offerIds: [12],
    occurrenceIds: { 12: ['4:2026-12-09'] }, confirmationMethod: 'trial', mixed: false }]);
  scope = 'owner:2';
  await engine.settle(Host);
  response.resolve({ free: true });
  await Promise.all([first, duplicate]);
  await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  assert.equal(reloads, 0, 'old account completion must not refresh the new account');
  assert.equal(notices.length, 0);
  engine.unmount();
});
