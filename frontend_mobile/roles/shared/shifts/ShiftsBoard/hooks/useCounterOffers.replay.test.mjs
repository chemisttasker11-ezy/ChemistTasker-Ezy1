// Replay contract: optional Idempotency-Key; unique (user, operation, key) receipt;
// 409 payload mismatch includes existing shift_id; replay rechecks current authorization.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { world, offerHook, boardHandler, savedIntents, deferred, flush } from '../../submissionReplay.test-support.mjs';

for (const file of ['PublicShiftsView.tsx', 'CommunityShiftsView.tsx']) test(`${file} preserves refusal status through the board handler`, async () => {
  const w=world(); w.env.status=409;
  const hook=await offerHook(w, 1, boardHandler(w,file)); await hook.open();
  await hook.current.handleSubmitCounterOffer(); hook.render();
  await hook.current.anotherCounterOffer();
  w.env.status=null; w.env.lost=false;
  await hook.open(); await hook.current.handleSubmitCounterOffer();
  assert.notEqual(w.calls[0].key,w.calls.at(-1).key);
});

test('unverified public board does not save an unsent offer', async () => {
  const w=world(), hook=await offerHook(w,1,boardHandler(w,'PublicShiftsView.tsx',false));
  hook.params.counterOfferGuard=()=>false; hook.render(); await hook.open();
  await hook.current.handleSubmitCounterOffer();
  assert.equal(w.calls.length,0);
  assert.equal(savedIntents([...w.data.entries()]).length,0);
});

test('restart reconciles independent pending offers for two shifts with their own keys', async () => {
  const w = world(), first = await offerHook(w);
  await first.open(42, 17); await first.current.handleSubmitCounterOffer();
  w.env.lost = true;
  await first.open(43, 18); await first.current.handleSubmitCounterOffer();
  assert.equal(w.calls.length, 2);
  assert.notEqual(w.calls[0].key, w.calls[1].key);
  first.unmount();
  const restarted = await offerHook(w);
  await restarted.open(42, 17); await restarted.current.handleSubmitCounterOffer();
  await restarted.open(43, 18); await restarted.current.handleSubmitCounterOffer();
  assert.equal(w.rows.length, 2);
  assert.equal(w.calls.length, 4);
  assert.equal(w.calls[2].key, w.calls[0].key);
  assert.equal(w.calls[3].key, w.calls[1].key);
  assert.deepEqual(w.calls[2].payload, w.calls[0].payload);
  assert.deepEqual(w.calls[3].payload, w.calls[1].payload);
});

test('restart after committed lost response resends exact target and slots without second offer', async () => {
  const w = world(), first = await offerHook(w);
  await first.open(); await first.current.handleSubmitCounterOffer();
  assert.equal(w.rows.length, 1, 'first offer committed'); first.unmount();
  const restarted = await offerHook(w);
  await restarted.open(); await restarted.current.handleSubmitCounterOffer();
  assert.equal(w.rows.length, 1, 'restart created a second counter-offer');
  assert.ok(w.calls[0].key);
  assert.equal(w.calls[1].key, w.calls[0].key);
  assert.deepEqual(w.calls[1].payload, w.calls[0].payload);
});

test('counter-offer key, target shift and exact slots persist BEFORE callback dispatch', async () => {
  const w = world(), hook = await offerHook(w);
  await hook.open(); await hook.current.handleSubmitCounterOffer();
  const [intent] = savedIntents(w.calls[0].stored);
  assert.ok(intent, 'offer callback ran before durable intent acquisition');
  assert.equal(intent.key, w.calls[0].key);
  assert.deepEqual(intent.exactPayload, w.calls[0].payload);
  assert.equal(intent.exactPayload.shiftId, 42);
  assert.equal(intent.exactPayload.slots[0].slotId, 17);
});

test('an edited form after restart first reconciles the ambiguous original offer', async () => {
  const w = world(), first = await offerHook(w);
  await first.open(); await first.current.handleSubmitCounterOffer(); first.unmount();
  const restarted = await offerHook(w);
  await restarted.open(42, 18);
  await restarted.current.handleSubmitCounterOffer();
  assert.equal(w.rows.length, 1, 'edited slot silently started a second offer while original was ambiguous');
  assert.deepEqual(w.calls[1].payload, w.calls[0].payload);
});

test('same-render taps retain the current in-memory offer lock', async () => {
  const w = world(); w.env.gate = deferred(); w.env.lost = false;
  const hook = await offerHook(w), board = await hook.open();
  const a = board.handleSubmitCounterOffer(), b = board.handleSubmitCounterOffer(); await flush();
  assert.equal(w.calls.length, 1);
  w.env.gate.resolve(); await Promise.all([a, b]);
});

test('explicit another-offer path permits another slot and intentional offer after recovery', async () => {
  const w = world(), first = await offerHook(w);
  await first.open(); await first.current.handleSubmitCounterOffer(); first.unmount();
  const hook = await offerHook(w);
  await hook.open(); await hook.current.handleSubmitCounterOffer(); hook.render();
  const action = Object.entries(hook.current).find(([name, fn]) => /another/i.test(name) && typeof fn === 'function')?.[1];
  assert.ok(action, 'no explicit another-counter-offer path is available after recovery');
  await action(); await hook.open(42, 18); await hook.current.handleSubmitCounterOffer();
  assert.equal(w.rows.length, 2);
  assert.notEqual(w.calls.at(-1).key, w.calls[0].key);
  assert.equal(w.calls.at(-1).payload.slots[0].slotId, 18);
});

test('account switch mid-request isolates durable retries after both remounts', async () => {
  const w = world(); w.env.gate = deferred();
  const first = await offerHook(w); await first.open();
  const pending = first.current.handleSubmitCounterOffer(); await flush();
  first.unmount(); w.env.userId = 2; w.env.gate.resolve(); await pending;
  const other = await offerHook(w); await other.open(99, 88);
  await other.current.handleSubmitCounterOffer();
  assert.equal(w.calls[1].userId, 2);
  assert.equal(w.calls[1].payload.shiftId, 99);
  assert.notEqual(w.calls[1].key, w.calls[0].key, 'account switch reused an unscoped/missing offer key');
  other.unmount(); w.env.userId = 1;
  const restored = await offerHook(w); await restored.open();
  await restored.current.handleSubmitCounterOffer();
  assert.equal(w.rows.filter(row => row.userId === 1).length, 1);
});

test('a queued offer callback cannot dispatch previous-account payload after a scope change', async () => {
  const w = world(), hook = await offerHook(w);
  await hook.open();
  const oldSubmit = hook.current.handleSubmitCounterOffer;
  w.env.userId = 2; hook.params.currentUserId = 2; hook.params.scopeKey = 'worker:2'; hook.render();
  await oldSubmit();
  assert.equal(w.calls.length, 0, 'previous account offer was sent using the new account');
});

test('an invalid form still reconciles the pending original offer', async () => {
  const w = world(), first = await offerHook(w);
  await first.open(); await first.current.handleSubmitCounterOffer(); first.unmount();
  const restarted = await offerHook(w);
  await restarted.open();
  restarted.current.handleCounterSlotChange(0, 'startTime', ''); restarted.render();
  await restarted.current.handleSubmitCounterOffer();
  assert.equal(w.calls.length, 2);
  assert.deepEqual(w.calls[1].payload, w.calls[0].payload);
  assert.equal(w.rows.length, 1);
});

for (const status of [400, 403, 404, 409, 410]) test(`another offer unblocks after ${status}`, async () => {
  const w = world(); w.env.status = status;
  const hook = await offerHook(w); await hook.open();
  await hook.current.handleSubmitCounterOffer(); hook.render();
  await hook.current.anotherCounterOffer();
  w.env.status = null; w.env.lost = false;
  await hook.open(); await hook.current.handleSubmitCounterOffer();
  assert.equal(w.rows.length, 1);
  assert.notEqual(w.calls.at(-1).key, w.calls[0].key);
});

test('user can clear a corrupt offer intent after review', async () => {
  const w = world(), hook = await offerHook(w); await hook.open();
  await hook.current.handleSubmitCounterOffer(); hook.render();
  const key = [...w.data.keys()].find(k => k.startsWith('shift.counter_offer.create:'));
  w.data.set(key, '{bad');
  await hook.current.anotherCounterOffer();
  w.env.alertButtons.find(button => button.text === 'Confirm').onPress(); await flush();
  assert.equal(w.data.has(key), false);
});
// Inspect the complete JSX attributes: a self-closing component nested inside
// a footer prop must not terminate the outer ShiftsBoard opening element.
function publicBoardGuards(source) {
  const parsed = ts.createSourceFile('PublicShiftsView.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(parsed.parseDiagnostics.length, 0);
  const boards = [];
  function visit(node) {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
        node.tagName.getText(parsed) === 'ShiftsBoard') boards.push(node);
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return boards.map(board => board.attributes.properties.some(prop =>
    ts.isJsxAttribute(prop) && prop.name.getText(parsed) === 'counterOfferGuard' &&
    prop.initializer && ts.isJsxExpression(prop.initializer) &&
    prop.initializer.expression?.getText(parsed) === 'guardVerified'));
}

test('nested JSX does not hide the guard, and an absent guard is still detected', () => {
  const source = '<><ShiftsBoard footer={<Review />} counterOfferGuard={guardVerified}/><ShiftsBoard counterOfferGuard={guardVerified}/></>';
  assert.deepEqual(publicBoardGuards(source), [true, true]);
  assert.deepEqual(publicBoardGuards(source.replace(' counterOfferGuard={guardVerified}', '')), [false, true]);
});

test('both public shift boards pass the verified counter-offer guard', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../PublicShiftsView.tsx', import.meta.url), 'utf8');
  assert.deepEqual(publicBoardGuards(source), [true, true]);
});


test('an explicit role mismatch prevents opening a counter offer and stops a stale open form before saving a request', async () => {
  const w = world(), hook = await offerHook(w);
  const reason = 'Your account is not eligible for this role.';
  let blocked = true;
  hook.params.applicationUnavailableReason = () => blocked ? reason : undefined;
  hook.render();
  await hook.open();
  assert.equal(hook.current.counterOfferOpen, false);
  blocked = false;
  await hook.open();
  assert.equal(hook.current.counterOfferOpen, true);
  blocked = true;
  await hook.current.handleSubmitCounterOffer();
  hook.render();
  assert.equal(hook.current.counterOfferError, reason);
  assert.equal(w.calls.length, 0);
  assert.equal(savedIntents([...w.data.entries()]).length, 0);
  hook.unmount();
});
