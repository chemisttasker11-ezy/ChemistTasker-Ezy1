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

for (const method of ['covered_days', 'posting_purchase', 'internal_recruitment']) {
  test(`approved ${method} keeps Vite explicit confirmation and the exact selection without a provider redirect`, async () => {
    const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
    const engine = createHookScheduler();
    const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
    const calls = [], location = { href: '' };
    let actions, reloads = 0;
    const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
      react: engine.react,
      '@chemisttasker/shared-core': { postedBookingSelection,
        chargeShiftFulfillment: async (...args) => { calls.push(args); return { free: true }; } },
    }, { window: { location } });
    const reload = async () => { reloads++; };
    function Host() { actions = useShiftPaymentActions(reload, () => {}, 'owner:1'); return jsx('div', {}); }
    const shift = { id: 5, paymentOptions: [{ offerId: 12, confirmationMethod: method,
      occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
    await engine.settle(Host);
    await actions.handlePayWithStripe(shift, [12]);
    await engine.settle(Host);
    assert.equal(calls.length, 0);
    actions.cancelBookingConfirmation();
    await engine.settle(Host);
    assert.equal(calls.length, 0, 'cancel is inert');
    await actions.handlePayWithStripe(shift, [12]);
    await engine.settle(Host);
    await Promise.all([actions.confirmBooking(), actions.confirmBooking()]);
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), [5, { offerIds: [12],
      occurrenceIds: { 12: ['4:2026-12-09'] }, confirmationMethod: method, mixed: false }]);
    assert.equal(location.href, '');
    assert.equal(reloads, 1);
    engine.unmount();
  });
}

for (const method of ['card', 'pills', 'trial']) {
  test(`Vite sends the reviewed cancellation version only after explicit ${method} acknowledgement`, async () => {
    const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
    const engine = createHookScheduler();
    const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
    const calls = [];
    let actions;
    const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
      react: engine.react,
      '@chemisttasker/shared-core': {
        postedBookingSelection,
        fetchPillBalanceService: async () => ({ balance: 400, shift_post_cost: 200 }),
        previewShiftFulfillment: async () => ({ free: false, amountCents: 3000 }),
        chargeShiftFulfillment: async (_shift, payload) => { calls.push(payload.cancellationPolicyVersions); return { free: true }; },
        payShiftWithPills: async (_shift, _offers, _occurrences, versions) => { calls.push(versions); return {}; },
      },
    });
    function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, 'owner:1'); return jsx('div', {}); }
    const shift = { id: 5, paymentOptions: [{ offerId: 12,
      confirmationMethod: method === 'trial' ? 'trial' : null,
      cancellationPolicy: { version: 'reviewed-cancellation-policy', bands: [] },
      occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
    await engine.settle(Host);
    if (method === 'pills') await actions.handlePayWithPills(shift, [12]);
    else await actions.handlePayWithStripe(shift, [12]);
    await engine.settle(Host);
    assert.ok(actions.bookingConfirmation);
    await actions.confirmBooking();
    assert.deepEqual(calls, []);
    await Promise.all([actions.confirmBooking(true), actions.confirmBooking(true)]);
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ 12: 'reviewed-cancellation-policy' }]);
    engine.unmount();
  });
}

test('M6 Vite reviews the server fee before charging, then requires confirmation again after a price change', async () => {
  const { createHookScheduler, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  const previews = [], charges = [], location = { href: '' };
  let cents = 5000, actions;
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react,
    '@chemisttasker/shared-core': {
      postedBookingSelection,
      previewShiftFulfillment: async (...args) => {
        previews.push(args); return { free: false, currency: 'AUD', amountCents: cents, confirmationMethod: null };
      },
      chargeShiftFulfillment: async (...args) => {
        charges.push(args);
        if (charges.length === 1) { cents = 3000; throw { status: 409, payload: { code: 'booking_fee_changed' } }; }
        return { url: 'https://checkout.stripe.com/reviewed' };
      },
    },
  }, { window: { location } });
  function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, 'owner:1'); return jsx('div', {}); }
  const shift = { id: 5, paymentOptions: [{ offerId: 12, occurrences: [{ occurrenceId: '4:2026-12-09' }] }] };
  await engine.settle(Host);
  await Promise.all([actions.handlePayWithStripe(shift, [12]), actions.handlePayWithStripe(shift, [12])]);
  await engine.settle(Host);
  assert.equal(previews.length, 1); assert.equal(charges.length, 0);
  assert.equal(actions.bookingConfirmation.quote.amountCents, 5000);
  await actions.confirmBooking(); await engine.settle(Host);
  assert.equal(charges.length, 1); assert.equal(location.href, '');
  assert.equal(charges[0][1].quotedAmountCents, 5000);
  assert.equal(actions.bookingConfirmation.quote.amountCents, 3000, 'changed quote remains open for a new user decision');
  await actions.confirmBooking(); await engine.settle(Host);
  assert.equal(charges.length, 2); assert.equal(charges[1][1].quotedAmountCents, 3000);
  assert.equal(location.href, 'https://checkout.stripe.com/reviewed');
  engine.unmount();
});

test('M6 Vite ignores a fee preview returned after account change', async () => {
  const { createHookScheduler, deferred, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');
  const engine = createHookScheduler(), reply = deferred();
  const { postedBookingSelection } = transpile('../../../../../../../shared-core/src/domains/shifts/bookingSelection.ts', {});
  let actions, scope = 'owner:1';
  const { useShiftPaymentActions } = transpile('../hooks/useShiftPaymentActions.ts', {
    react: engine.react, '@chemisttasker/shared-core': { postedBookingSelection, previewShiftFulfillment: () => reply.promise },
  }, { window: { location: {} } });
  function Host() { actions = useShiftPaymentActions(async () => {}, () => {}, scope); return jsx('div', {}); }
  await engine.settle(Host);
  const pending = actions.handlePayWithStripe({ id: 1, paymentOptions: [{ offerId: 1, occurrences: [] }] }, [1]);
  scope = 'owner:2'; await engine.settle(Host);
  reply.resolve({ free: false, currency: 'AUD', amountCents: 3000, confirmationMethod: null });
  await pending; await engine.settle(Host);
  assert.equal(actions.bookingConfirmation, null);
  engine.unmount();
});
