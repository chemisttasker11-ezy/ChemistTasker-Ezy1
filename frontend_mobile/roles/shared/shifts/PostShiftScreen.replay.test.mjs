// Replay contract: optional Idempotency-Key; unique (user, operation, key) receipt;
// 409 payload mismatch includes existing shift_id; replay rechecks current authorization.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, postScreen, savedIntents, deferred, flush } from './submissionReplay.test-support.mjs';

async function fullTimeScreen(w) {
  const screen=await postScreen(w,{fill:true});screen.current.setEmploymentType('FULL_TIME');
  screen.current.setMinHourly('50');screen.current.setMaxHourly('60');screen.render();return screen;
}
test('new FTPT with enabled purchase capability reviews the exact posting without a legacy create or intent',async()=>{
  const w=world();w.env.purchaseCapability=true;const screen=await fullTimeScreen(w);await screen.current.handleSubmit();
  assert.equal(w.calls.length,0);assert.equal(savedIntents([...w.data]).length,0);assert.equal(w.env.purchaseReviews.length,1);
  assert.equal(w.env.purchaseReviews[0][1].employment_type,'FULL_TIME');assert.equal(w.env.purchaseReviews[0][1].min_hourly_rate,'50');
});
test('new FTPT keeps the existing create path only for explicitly disabled capability',async()=>{
  const w=world();w.env.purchaseCapability=false;const screen=await fullTimeScreen(w);await screen.current.handleSubmit();
  assert.equal(w.calls.length,1);assert.equal(w.calls[0].payload.employment_type,'FULL_TIME');assert.ok(w.calls[0].key);assert.equal(w.env.purchaseChecks,1);
});
test('failed capability cannot fall through to a legacy FTPT create',async()=>{
  const w=world();w.env.purchaseCapability='error';const screen=await fullTimeScreen(w);await screen.current.handleSubmit();
  assert.equal(w.calls.length,0);assert.equal(w.env.purchaseReviews,undefined);assert.equal(savedIntents([...w.data]).length,0);
});
test('an account switch during the fresh capability read cannot submit the previous FTPT draft',async()=>{
  const w=world();w.env.purchaseCapability=false;w.env.purchaseGate=deferred();const screen=await fullTimeScreen(w);
  const pending=screen.current.handleSubmit();await flush();w.env.userId=2;screen.render();w.env.purchaseGate.resolve();await pending;
  assert.equal(w.calls.length,0);assert.equal(w.env.purchaseReviews,undefined);
});
test('a retained legacy FTPT receipt remains its exact recovery request after purchase capability turns on',async()=>{
  const w=world();const first=await fullTimeScreen(w);await first.current.handleSubmit();first.unmount();
  w.env.purchaseCapability=true;const second=await fullTimeScreen(w);await second.current.handleSubmit();
  assert.equal(w.rows.length,1);assert.equal(w.calls[1].key,w.calls[0].key);assert.deepEqual(w.calls[1].payload,w.calls[0].payload);
  assert.equal(w.env.purchaseReviews,undefined);
});

async function recoveryWithDefaults() {
  const w = world();
  w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', rate_weekday: '70', software: ['software'], allowed_escalation_levels: ['LOCUM_CASUAL', 'PLATFORM'] }];
  const first = await postScreen(w, { fill: true });
  first.current.setRateWeekday('50'); first.current.setNiceToHave([]);
  first.current.setEscalationDates({ platform: '2026-11-20T09:00:00+10:00' }); first.render();
  await first.current.handleSubmit(); first.unmount();
  const [key, raw] = [...w.data].find(([, value]) => JSON.parse(value)?.exactPayload);
  w.data.set(key, JSON.stringify({ ...JSON.parse(raw), resultId: w.rows[0].id, recovery: true, pendingEdit: { description: 'Saved correction' } }));
  return w;
}

test('recovery keeps posted rates after pharmacy effects', async () => {
  const w = await recoveryWithDefaults();
  assert.equal(w.calls[0].payload.rate_weekday, '50');
  const restarted = await postScreen(w, { fill: true });
  await restarted.current.handleSubmit();
  assert.equal('rate_weekday' in w.edits.at(-1).payload, false);
});

test('recovery does not replace a cleared rate with a pharmacy default', async () => {
  const w = await recoveryWithDefaults();
  const [key, raw] = [...w.data].find(([, value]) => JSON.parse(value)?.exactPayload);
  const intent = JSON.parse(raw);
  intent.exactPayload.rate_weekday = null;
  intent.pendingEdit.rate_weekday = null;
  w.data.set(key, JSON.stringify(intent));
  const restarted = await postScreen(w, { fill: true });
  await restarted.current.handleSubmit();
  assert.notEqual(w.edits.at(-1).payload.rate_weekday, '70');
});

test('recovery keeps posted software preferences after pharmacy effects', async () => {
  const w = await recoveryWithDefaults();
  const restarted = await postScreen(w, { fill: true });
  await restarted.current.handleSubmit();
  assert.equal('nice_to_have' in w.edits.at(-1).payload, false);
});

test('recovery preserves escalation dates but a later audience change clears them', async () => {
  const w = await recoveryWithDefaults();
  assert.ok(w.calls[0].payload.escalate_to_platform);
  const restarted = await postScreen(w, { fill: true });
  await restarted.current.handleSubmit();
  assert.equal('escalate_to_platform' in w.edits.at(-1).payload, false);
  const next = await recoveryWithDefaults();
  const screen = await postScreen(next, { fill: true });
  screen.current.setInitialAudience('PLATFORM'); screen.render();
  await screen.effects(); screen.render();
  await screen.current.handleSubmit();
  assert.equal(next.edits.at(-1).payload.escalate_to_platform, null);
});

test('restart after committed lost response replays one shift with exact key and slots', async () => {
  const w = world();
  const first = await postScreen(w, { fill: true });
  await first.current.handleSubmit();
  assert.equal(w.rows.length, 1, 'first request really committed');
  first.unmount();
  const restarted = await postScreen(w, { fill: true });
  await restarted.current.handleSubmit();
  assert.equal(w.rows.length, 1, 'restart created a second shift');
  assert.equal(w.calls[1].key, w.calls[0].key);
  assert.ok(w.calls[0].key);
  assert.deepEqual(w.calls[1].payload, w.calls[0].payload);
});

test('key and exact payload are durable per account BEFORE create dispatch', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  const intents = savedIntents(w.calls[0].stored);
  assert.equal(intents.length, 1, 'create dispatched before its intent was saved');
  assert.equal(intents[0].key, w.calls[0].key);
  assert.deepEqual(intents[0].exactPayload, w.calls[0].payload);
  screen.unmount();
  w.env.userId = 2;
  const other = await postScreen(w, { fill: true });
  await other.current.handleSubmit();
  assert.notEqual(w.calls[1].key, w.calls[0].key);
});

test('ambiguous post is recovered before edited draft uses existing shift edit path', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const restarted = await postScreen(w, { fill: true });
  restarted.current.setDescription('Edited after timeout'); restarted.render();
  await restarted.current.handleSubmit();
  assert.equal(w.rows.length, 1, 'ambiguous edit created a second shift');
  assert.deepEqual(w.calls[1].payload, w.calls[0].payload, 'recover the frozen payload first');
  // A later save is an edit, even though this route originally had no edit ID.
  restarted.current.dismissToast();
  restarted.current.setDescription('Later correction'); restarted.render();
  await restarted.current.handleSubmit();
  assert.equal(w.rows.length, 1);
  assert.equal(w.edits.at(-1)?.id, w.rows[0].id);
  assert.equal(w.edits.at(-1)?.payload.description, 'Later correction');
});

// intentional (orchestrator D135): an acknowledged success clears the intent
test('fresh form after an acknowledged success creates a second shift', async () => {
  const w = world(); w.env.lost = false;
  const first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const next = await postScreen(w, { fill: true });
  next.current.setSlots([{ date: '2026-12-09', startTime: '10:00', endTime: '14:00', isRecurring: false }]);
  next.current.setDescription('A different shift next week'); next.render();
  await next.current.handleSubmit();
  assert.equal(w.rows.length, 2, 'new form silently PATCHed the previous shift');
});

test('same-render duplicate taps retain the existing synchronous lock', async () => {
  const w = world(); w.env.gate = deferred(); w.env.lost = false;
  const screen = await postScreen(w, { fill: true }), submit = screen.current.handleSubmit;
  const a = submit(), b = submit(); await flush();
  assert.equal(w.calls.length, 1);
  w.env.gate.resolve(); await Promise.all([a, b]);
});

test('explicit post-another starts a new key after recovery', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const screen = await postScreen(w, { fill: true });
  await screen.current.handleSubmit(); screen.render();
  const action = Object.values(screen.current.explicitActions).find(value => typeof value === 'function');
  assert.ok(action, 'no explicit post-another action is available after recovery');
  await action(); screen.render();
  screen.current.setPharmacyId(7);
  screen.current.setSlots([{ date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false }]);
  screen.current.setDescription('Deliberately another shift'); screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.rows.length, 2);
  assert.notEqual(w.calls.at(-1).key, w.calls[0].key);
});

test('account switch during pending request cannot replay old account intent after restart', async () => {
  const w = world(); w.env.gate = deferred();
  const old = await postScreen(w, { fill: true });
  const request = old.current.handleSubmit(); await flush();
  assert.equal(w.rows.length, 1);
  old.unmount(); w.env.userId = 2;
  w.env.gate.resolve(); await request;
  const other = await postScreen(w, { fill: true });
  other.current.setDescription('Other account'); other.render();
  await other.current.handleSubmit();
  assert.equal(w.calls[1].userId, 2);
  assert.notEqual(w.calls[1].key, w.calls[0].key, 'accounts shared an unscoped/missing create key');
  other.unmount(); w.env.userId = 1;
  const restored = await postScreen(w, { fill: true });
  await restored.current.handleSubmit();
  assert.equal(w.rows.filter(row => row.userId === 1).length, 1);
  assert.equal(w.calls.at(-1).key, w.calls[0].key);
});

test('a queued submit callback from the previous account cannot send under the new account', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  const oldSubmit = screen.current.handleSubmit;
  w.env.userId = 2; screen.render();
  await oldSubmit();
  assert.equal(w.calls.length, 0, 'previous account draft was sent using the new account');
});

test('recovery saves the edits made after the lost response before success', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('Changed during recovery'); retry.render();
  await retry.current.handleSubmit();
  assert.equal(w.edits.at(-1)?.payload.description, 'Changed during recovery');
});

test('failed recovered edit survives restart and patches the same shift', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('Durable recovery edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.unmount();
  w.env.editFailure = false;
  const restarted = await postScreen(w, { fill: true });
  await restarted.current.handleSubmit();
  assert.equal(w.rows.length, 1);
  assert.equal(w.edits.at(-1)?.id, w.rows[0].id);
  assert.equal(w.edits.at(-1)?.payload.description, 'Durable recovery edit');
});

test('later corrections replace a failed recovered edit before retry', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('First edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit();
  retry.current.setDescription('Corrected edit'); retry.render();
  w.env.editFailure = false; await retry.current.handleSubmit();
  assert.equal(w.edits.at(-1)?.payload.description, 'Corrected edit');
  assert.equal(savedIntents(w.edits.at(-1).stored)[0].pendingEdit.description, 'Corrected edit');
});

test('correction after restart is persisted before recovery PATCH', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('First edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.unmount();
  const restarted = await postScreen(w, { fill: true });
  restarted.current.markTouched(); restarted.current.setDescription('After restart'); restarted.render();
  w.env.editFailure = false; await restarted.current.handleSubmit();
  assert.equal(w.edits.at(-1).payload.description, 'After restart');
  assert.equal(savedIntents(w.edits.at(-1).stored)[0].pendingEdit.description, 'After restart');
});

test('post another can discard an unsaved recovered edit after confirmation', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.render();
  await retry.current.explicitActions.anotherPost();
  assert.ok(w.env.alertButtons?.some(button => button.text === 'Discard'));
  w.env.alertButtons.find(button => button.text === 'Discard').onPress(); await flush();
  assert.equal(savedIntents([...w.data]).length, 0);
});

for (const status of [400, 403, 404]) test(`terminal recovery PATCH ${status} releases the saved intent`, async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('edit'); retry.render();
  w.env.editFailure = status; await retry.current.handleSubmit(); retry.render();
  assert.equal(savedIntents([...w.data]).length, 0);
  await retry.current.explicitActions.anotherPost(); retry.render();
  assert.notEqual(retry.current.error, 'Recover the previous shift before posting another.');
});

test('retry after terminal recovery refusal does not create a duplicate shift', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.unmount();
  const restarted = await postScreen(w, { fill: true });
  w.env.editFailure = 403; await restarted.current.handleSubmit(); restarted.render();
  w.env.editFailure = false; await restarted.current.handleSubmit();
  assert.equal(w.rows.length, 1);
});

test('reverting a possibly committed recovery edit sends the original before clearing', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('First edit'); retry.render();
  w.env.editCommitThenFail = true; w.env.editFailure = true; await retry.current.handleSubmit();
  assert.equal(w.rows[0].payload.description, 'First edit');
  retry.unmount();
  const restarted = await postScreen(w, { fill: true });
  restarted.current.markTouched(); restarted.current.setDescription('Original'); restarted.render();
  w.env.editCommitThenFail = false;
  w.env.editFailure = true; await restarted.current.handleSubmit();
  assert.equal(w.edits.at(-1).payload.description, 'Original');
  assert.equal(savedIntents([...w.data]).length, 1);
  w.env.editFailure = false; await restarted.current.handleSubmit();
  assert.equal(w.edits.at(-1).payload.description, 'Original');
  assert.equal(savedIntents([...w.data]).length, 0);
});

test('restart prefills recovery and preserves the saved description when only slots change', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('Saved correction'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.unmount();
  const restarted = await postScreen(w, { fill: true });
  assert.equal(restarted.current.description, 'Saved correction');
  assert.equal(restarted.current.toast, 'Your last shift was posted but your changes did not save. Post saves them to that shift; Start over discards them.');
  restarted.current.markTouched();
  restarted.current.setSlots([{ date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false }]); restarted.render();
  w.env.editFailure = false; await restarted.current.handleSubmit();
  assert.equal(w.edits.at(-1).payload.description, 'Saved correction');
  assert.ok(w.edits.at(-1).payload.slots);
});

test('terminal PATCH after restart releases the stored recovery edit', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.unmount();
  assert.equal(savedIntents([...w.data]).length, 1);
  const restarted = await postScreen(w, { fill: true });
  w.env.editFailure = 403; await restarted.current.handleSubmit();
  assert.equal(savedIntents([...w.data]).length, 0);
});

test('a stale stored edit sent during a newer user edit does not mark the form clean', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('Saved correction'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.unmount();
  const restarted = await postScreen(w, { fill: true });
  w.env.editFailure = false; w.env.editGate = deferred();
  const before = w.env.cleanCalls.length;
  const saving = restarted.current.handleSubmit(); await flush();
  restarted.current.markTouched(); restarted.current.setDescription('Newer correction'); restarted.render();
  w.env.editGate.resolve(); await saving;
  assert.equal(w.edits.at(-1).payload.description, 'Saved correction');
  assert.equal(w.env.cleanCalls.length, before);
});

test('terminal PATCH without pendingEdit releases recovery intent', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const s = await postScreen(w, { fill: true });
  s.current.setSlots([]); s.current.setDescription('x'); s.render();
  await s.current.handleSubmit(); s.render();
  assert.equal(savedIntents([...w.data]).length, 1);
  s.current.setSlots([{ date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false }]); s.render();
  w.env.editFailure = 404; await s.current.handleSubmit();
  assert.equal(w.edits.length, 1);
  assert.equal(savedIntents([...w.data]).length, 0);
});

test('description-only edit after recovery does not replace slots', async () => {
  // intentional (orchestrator D136): recovery path, not an acknowledged success
  const w = world(); const first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('Only description changed'); retry.render();
  await retry.current.handleSubmit();
  assert.ok(w.edits.length);
  assert.equal('slots' in w.edits.at(-1).payload, false, 'unchanged slots would be deleted and recreated');
});

test('description-only recovery keeps existing slot ids and counter-offers', async () => {
  // intentional (orchestrator D136): recovery path, not an acknowledged success
  const w = world(); const first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  w.rows[0].slotIds = [17]; w.rows[0].counterOffers = [{ id: 23, slotId: 17 }];
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('Only the description'); retry.render();
  await retry.current.handleSubmit();
  assert.deepEqual(w.rows[0].slotIds, [17]);
  assert.deepEqual(w.rows[0].counterOffers, [{ id: 23, slotId: 17 }]);
});

for (const status of [400, 403, 404, 409, 410]) test(`post another unblocks after ${status}`, async () => {
  const w = world(); w.env.status = status;
  const screen = await postScreen(w, { fill: true });
  await screen.current.handleSubmit(); screen.render();
  await screen.current.explicitActions.anotherPost(); screen.render();
  w.env.status = null; w.env.lost = false;
  screen.current.setPharmacyId(7);
  screen.current.setSlots([{ date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false }]);
  screen.current.setDescription('Another shift'); screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.rows.length, 1);
  assert.notEqual(w.calls.at(-1).key, w.calls[0].key);
});

test('invalid visible form is never sent as a recovery edit', async () => {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const screen = await postScreen(w, { fill: true });
  screen.current.setSlots([]); screen.current.setDescription('Invalid edit'); screen.render();
  await screen.current.handleSubmit(); screen.render();
  assert.equal(w.edits.length, 0);
  assert.match(screen.current.error, /date|slot/i);
  screen.current.setSlots([{ date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false }]); screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.edits.at(-1)?.id, w.rows[0].id);
  assert.equal(w.edits.at(-1)?.payload.description, 'Invalid edit');
});

test('user can clear a corrupt post intent after review', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  await screen.current.handleSubmit(); screen.render();
  const key = [...w.data.keys()].find(k => k.startsWith('shift.create:'));
  w.data.set(key, '{bad');
  await screen.current.explicitActions.anotherPost();
  w.env.alertButtons.find(button => button.text === 'Confirm').onPress(); await flush();
  assert.equal(w.data.has(key), false);
});

test('settled intent left by an interrupted settle does not turn a fresh form into an edit', async () => {
  const w = world(); w.env.lost = false;
  const first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  assert.equal(w.rows.length, 1);
  // Re-create the state a kill/account switch right after store.settle leaves behind.
  const stored = savedIntents(w.calls[0].stored)[0];
  const key = [...w.calls[0].stored].find(([k]) => k.startsWith('shift.create:'))[0];
  w.data.set(key, JSON.stringify({ ...stored, resultId: w.rows[0].id }));
  const next = await postScreen(w, { fill: true });
  next.current.setSlots([{ date: '2026-12-09', startTime: '10:00', endTime: '14:00', isRecurring: false }]);
  next.current.setDescription('A different shift next week'); next.render();
  await next.current.handleSubmit();
  assert.equal(w.edits.length, 0, `fresh form PATCHed shift ${w.edits[0]?.id} with ${JSON.stringify(Object.keys(w.edits[0]?.payload ?? {}))}`);
  assert.equal(w.rows.length, 2);
});

async function failedRecoveryEdit() {
  const w = world(), first = await postScreen(w, { fill: true });
  await first.current.handleSubmit(); first.unmount();
  const retry = await postScreen(w, { fill: true });
  retry.current.setDescription('edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit(); retry.render();
  return { w, retry, committed: w.calls[0].payload };
}

test('failed recovery PATCH leaves the server row as committed until a later correction succeeds', async () => {
  const { w, retry, committed } = await failedRecoveryEdit();
  assert.equal(w.rows.length, 1);
  assert.deepEqual(w.rows[0].payload, committed);
  retry.current.setDescription('Corrected edit'); retry.render();
  w.env.editFailure = true; await retry.current.handleSubmit();
  assert.deepEqual(w.rows[0].payload, committed, 'a second failed PATCH changed the row');
  w.env.editFailure = false; await retry.current.handleSubmit();
  assert.deepEqual(w.rows[0].payload, { ...committed, description: 'Corrected edit' });
});

test('post another then Cancel keeps the saved recovery intent and the edited form', async () => {
  const { w, retry } = await failedRecoveryEdit();
  const before = JSON.stringify(savedIntents([...w.data]));
  await retry.current.explicitActions.anotherPost(); retry.render();
  const cancel = w.env.alertButtons?.find(button => button.text === 'Cancel');
  assert.ok(cancel, 'no Cancel choice in the discard dialog');
  cancel.onPress?.(); await flush(); await retry.effects(); retry.render();
  assert.equal(JSON.stringify(savedIntents([...w.data])), before);
  assert.equal(savedIntents([...w.data])[0].pendingEdit.description, 'edit');
  assert.equal(retry.current.description, 'edit');
  assert.equal(retry.current.pharmacyId, 7);
  w.env.editFailure = false; await retry.current.handleSubmit();
  assert.equal(w.edits.at(-1).id, w.rows[0].id);
  assert.equal(w.edits.at(-1).payload.description, 'edit');
});

test('confirmed Discard resets the visible form and writes nothing to the server', async () => {
  const { w, retry, committed } = await failedRecoveryEdit();
  const calls = w.calls.length, edits = w.edits.length;
  await retry.current.explicitActions.anotherPost(); retry.render();
  w.env.alertButtons.find(button => button.text === 'Discard').onPress(); await flush();
  await retry.effects(); retry.render();
  assert.equal(retry.current.description, '');
  assert.equal(retry.current.pharmacyId, '');
  assert.equal(retry.current.slots.length, 0);
  assert.equal(retry.current.error, '');
  assert.equal(retry.current.toast, '');
  assert.equal(w.calls.length, calls, 'Discard sent a create');
  assert.equal(w.edits.length, edits, 'Discard sent a PATCH');
  assert.deepEqual(w.rows[0].payload, committed);
});

test('post another is blocked while a create outcome is unresolved and unblocks after reconciliation', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  await screen.current.handleSubmit(); screen.render();
  const [unresolved] = savedIntents([...w.data]);
  assert.ok(unresolved && !unresolved.resultId, 'lost response left no unresolved intent');
  await screen.current.explicitActions.anotherPost(); screen.render();
  assert.equal(screen.current.error, 'Recover the previous shift before posting another.');
  assert.equal(w.calls.length, 1, 'blocked post-another sent a request');
  assert.deepEqual(savedIntents([...w.data]).map(intent => intent.key), [unresolved.key], 'blocked post-another minted a new key');
  await screen.current.handleSubmit(); screen.render();
  assert.equal(w.rows.length, 1);
  assert.equal(w.calls[1].key, unresolved.key);
  await screen.current.explicitActions.anotherPost(); screen.render();
  assert.notEqual(screen.current.error, 'Recover the previous shift before posting another.');
  screen.current.setPharmacyId(7);
  screen.current.setSlots([{ date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false }]);
  screen.current.setDescription('Another shift'); screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.rows.length, 2);
  assert.notEqual(w.calls.at(-1).key, unresolved.key);
});

for (const status of [400, 403, 404]) {
  test(`terminal recovery PATCH ${status} shows the refusal to the user`, async () => {
    const w = world(), first = await postScreen(w, { fill: true });
    await first.current.handleSubmit(); first.unmount();
    const retry = await postScreen(w, { fill: true });
    retry.current.setDescription('edit'); retry.render();
    w.env.editFailure = status; await retry.current.handleSubmit(); await retry.effects(); retry.render();
    assert.equal(retry.current.error, 'PATCH failed');
    assert.doesNotMatch(retry.current.toast, /successfully/);
  });
  test(`terminal create ${status} shows the refusal to the user`, async () => {
    const w = world(); w.env.status = status;
    const screen = await postScreen(w, { fill: true });
    await screen.current.handleSubmit(); await screen.effects(); screen.render();
    assert.equal(screen.current.error, 'Rejected');
    assert.doesNotMatch(screen.current.toast, /successfully/);
  });
}

test('ordinary unfinished form requires explicit discard and keeps its values on Cancel', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  screen.current.markTouched();
  screen.current.setDescription('Keep these details');
  screen.current.setActiveStep('review');
  screen.render();
  const originalSlots = JSON.stringify(screen.current.slots);
  await screen.current.explicitActions.anotherPost();
  const cancel = w.env.alertButtons?.find(button => button.text === 'Cancel');
  assert.ok(cancel, 'ordinary draft did not ask before destructive reset');
  cancel.onPress?.();
  await flush(); screen.render();
  assert.equal(screen.current.description, 'Keep these details');
  assert.equal(JSON.stringify(screen.current.slots), originalSlots);
  assert.equal(screen.current.activeStep, 'review');
  await screen.current.explicitActions.anotherPost();
  w.env.alertButtons.find(button => button.text === 'Discard').onPress();
  await flush(); screen.render();
  assert.equal(screen.current.description, '');
  assert.equal(screen.current.activeStep, 'details');
  assert.equal(w.calls.length, 0);
  assert.equal(w.edits.length, 0);
});

test('a stale discard confirmation cannot clear an edited draft', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  screen.current.markTouched();
  await screen.current.explicitActions.anotherPost();
  const discard = w.env.alertButtons.find(button => button.text === 'Discard');
  screen.current.setDescription('Edited after confirmation opened');
  screen.render();
  discard.onPress();
  await flush(); screen.render();
  assert.equal(screen.current.description, 'Edited after confirmation opened');
  assert.equal(w.calls.length, 0);
});

test('a stale discard confirmation cannot reset a subsequent account', async () => {
  const w = world(), screen = await postScreen(w, { fill: true });
  screen.current.markTouched();
  await screen.current.explicitActions.anotherPost();
  const discard = w.env.alertButtons.find(button => button.text === 'Discard');
  w.env.userId = 2; screen.render();
  screen.current.setDescription('Another account draft'); screen.render();
  discard.onPress();
  await flush(); screen.render();
  assert.equal(screen.current.description, 'Another account draft');
  assert.equal(w.calls.length, 0);
});

test('a successful acknowledged post can start a new form without a destructive prompt', async () => {
  const w = world(); w.env.lost = false;
  const screen = await postScreen(w, { fill: true });
  screen.current.markTouched();
  await screen.current.handleSubmit(); screen.render();
  assert.equal(screen.current.toast, 'Shift posted successfully!');
  await screen.current.explicitActions.anotherPost(); screen.render();
  assert.equal(screen.current.description, '');
  assert.equal(screen.current.activeStep, 'details');
  assert.equal(w.env.alertButtons, undefined);
  assert.equal(w.rows.length, 1);
});

test('an unsent widening intent invalidated during durable acquire cannot replay on the next press', async () => {
  const w = world();
  w.env.lost = false;
  w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', resolvedTimezone: 'Australia/Brisbane',
    allowed_escalation_levels: ['LOCUM_CASUAL', 'PLATFORM'] }];
  const screen = await postScreen(w, { fill: true });
  const oldTime = '2026-12-01T00:30:00Z';
  const reviewedTime = '2026-12-01T03:45:00Z';
  screen.current.setEscalationPlan({ mode: 'custom', everyHours: 24 });
  screen.current.setEscalationDates({ platform: oldTime }); screen.render();
  const started = deferred(), finishStorage = deferred();
  const setItem = w.storage.setItem;
  let deferFirst = true;
  w.storage.setItem = async (key, value) => {
    if (deferFirst && key.startsWith('shift.create:')) {
      deferFirst = false; started.resolve(); await finishStorage.promise;
    }
    return setItem(key, value);
  };
  const first = screen.current.handleSubmit();
  await started.promise;
  screen.current.setEscalationDates({ platform: reviewedTime }); screen.render();
  finishStorage.resolve(); await first;
  assert.equal(w.calls.length, 0, 'the obsolete selection was never attempted');
  const persistedAfterAbort = savedIntents([...w.data]).length;
  screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.escalate_to_platform, reviewedTime);
  assert.equal(persistedAfterAbort, 0, 'a provably unsent obsolete request must not become an issued retry');
  assert.equal(w.edits.length, 0, 'never publish the obsolete schedule then patch it');
});

test('an issued create can replay exactly without overwriting a widening correction made while replay waits', async () => {
  const w = world();
  w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', resolvedTimezone: 'Australia/Brisbane',
    allowed_escalation_levels: ['LOCUM_CASUAL', 'PLATFORM'] }];
  const screen = await postScreen(w, { fill: true });
  const issued = '2026-12-01T00:30:00Z', beforeReplay = '2026-12-01T03:45:00Z', duringReplay = '2026-12-01T06:45:00Z';
  screen.current.setEscalationPlan({ mode: 'custom', everyHours: 24 });
  screen.current.setEscalationDates({ platform: issued }); screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.escalate_to_platform, issued);
  screen.current.setEscalationDates({ platform: beforeReplay }); screen.render();
  w.env.gate = deferred();
  const replay = screen.current.handleSubmit();
  await flush();
  assert.equal(w.calls.length, 2);
  assert.equal(w.calls[1].key, w.calls[0].key);
  assert.deepEqual(w.calls[1].payload, w.calls[0].payload);
  screen.current.setEscalationDates({ platform: duringReplay }); screen.render();
  w.env.gate.resolve(); await replay;
  assert.equal(w.rows.length, 1);
  assert.equal(w.edits.length, 0, 'do not apply an obsolete follow-on edit after an exact replay');
  screen.render(); await screen.current.handleSubmit();
  assert.equal(w.calls.length, 2, 'the result is known, so retry must not issue another create');
  assert.equal(w.edits.at(-1).payload.escalate_to_platform, duringReplay);
});

test('fresh Expo acquisition checks live session and origin even before React sees either change', async () => {
  for (const switchContext of [w => { w.env.session = 2; }, w => { w.env.baseURL = 'https://other.example.test'; }]) {
    const w = world();
    const screen = await postScreen(w, { fill: true });
    const started = deferred(), finishStorage = deferred();
    const setItem = w.storage.setItem;
    w.storage.setItem = async (key, value) => {
      if (key.startsWith('shift.create:')) {
        started.resolve(); await finishStorage.promise;
      }
      return setItem(key, value);
    };
    const first = screen.current.handleSubmit();
    await started.promise;
    switchContext(w); // intentionally do not render
    finishStorage.resolve(); await first;
    assert.equal(w.calls.length, 0);
    assert.equal(savedIntents([...w.data]).length, 0, 'discard only the freshly acquired unsent persistence');
  }
});

test('a different intent appearing between initial read and locked acquire is not replayed or patched', async () => {
  const w = world();
  w.env.lost = false;
  const screen = await postScreen(w, { fill: true });
  const storage = screen.intentStore('', 1, 'shift.create');
  const other = await storage.acquire({ pharmacy: 7, description: 'Another screen’s shift' });
  const getItem = w.storage.getItem;
  let unseen = true;
  w.storage.getItem = async key => {
    if (unseen && key === storage.scope) { unseen = false; return null; }
    return getItem(key);
  };
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 0);
  assert.equal(w.edits.length, 0);
  assert.deepEqual(await storage.load(), other);
});

for (const persona of ['admin', 'organization']) {
  test(`GM01-Q08 Expo restores unsaved ${persona} posting only after renewed roster authorization`, async () => {
    const w = world();
    w.env.surface = { persona, scopeKey: `${persona}:7` };
    w.env.capturePostingExpiry = true;
    w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', allowed_escalation_levels: ['LOCUM_CASUAL'] }];
    const first = await postScreen(w, { fill: true });
    first.current.markTouched();
    first.current.setDescription('Unsaved delegated description');
    first.current.setActiveStep('skills');
    first.render();
    w.env.captureExpiry();
    assert.equal(w.env.expiredForm.inputs.payload.description, 'Unsaved delegated description');
    assert.equal(w.env.expiredForm.returnTo, persona === 'admin' ? '/admin/7/post-shift' : '/organization/post-shift');
    first.unmount();
    w.env.session = 2;
    w.env.manageSites = [];
    const revoked = await postScreen(w, { fill: true });
    assert.equal(revoked.current.expiredPosting, undefined);
    revoked.unmount();
    w.env.manageSites = [7];
    const reopened = await postScreen(w, { fill: true });
    assert.ok(reopened.current.expiredPosting);
    await reopened.current.resumeExpiredPosting();
    reopened.render();
    assert.equal(reopened.current.postingDraft().description, 'Unsaved delegated description');
    assert.equal(reopened.current.activeStep, 'skills');
    assert.equal(reopened.current.expiredPosting, undefined);
    assert.equal(w.calls.length, 0);
  });
}

test('GM01-Q08 Expo resumes an unchanged live edit and holds it when the fetched shift changed', async () => {
  for (const changed of [false, true]) {
    const w = world();
    w.env.capturePostingExpiry = true;
    w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', allowed_escalation_levels: ['LOCUM_CASUAL'] }];
    w.env.params = { edit: '51' };
    w.env.shiftForEdit = { id: 51, pharmacy: 7, roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
      visibility: 'LOCUM_CASUAL', slots: [], description: 'Committed' };
    const first = await postScreen(w);
    first.current.markTouched();
    first.current.setDescription('Unsaved live edits');
    first.render();
    w.env.captureExpiry();
    assert.equal(w.env.expiredForm.inputs.payload.description, 'Unsaved live edits');
    first.unmount();
    w.env.session = 2;
    if (changed) w.env.shiftForEdit.description = 'Updated on server';
    const next = await postScreen(w);
    await next.current.resumeExpiredPosting();
    next.render();
    assert.equal(next.current.description, changed ? 'Updated on server' : 'Unsaved live edits');
    assert.equal(Boolean(next.current.expiredPosting), changed);
    assert.equal(w.edits.length, 0);
  }
});

const recoveryJob = { roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', description: 'Seed description', workloadTags: [],
  supportOnShift: [], mustHave: [], niceToHave: [], singleUserOnly: false, flexibleTiming: false };
const recoverySeed = { pharmacyId: 7, job: recoveryJob, clockWindows: [{ startTime: '09:00', endTime: '17:00' }] };

for (const kind of ['history', 'pattern']) {
  test(`GM01-Q08 Expo revalidates the ${kind} seed before resuming unsaved inputs`, async () => {
    for (const changed of [false, true]) {
      const w = world();
      w.env.capturePostingExpiry = true;
      w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', allowed_escalation_levels: ['LOCUM_CASUAL'] }];
      const pattern = { id: '3e00a4cf-254a-4207-b39c-9d35d2b6dc09', pharmacyId: 7, name: 'Pattern', revision: 1 };
      if (kind === 'history') {
        w.env.params = { copyFromShiftId: '51', pharmacyId: '7' };
        w.env.historySeed = recoverySeed;
      } else {
        w.env.patternSeed = { ...recoverySeed, ...pattern };
      }
      const first = await postScreen(w);
      if (kind === 'pattern') {
        assert.equal(await first.current.applyPostingPattern(pattern, () => true), null);
        await first.settle();
        first.render();
      }
      first.current.markTouched();
      first.current.setDescription('Unsaved seeded inputs');
      first.render();
      w.env.captureExpiry();
      assert.equal(w.env.expiredForm.inputs.payload.description, 'Unsaved seeded inputs');
      first.unmount();
      w.env.session = 2;
      if (changed) {
        if (kind === 'history') w.env.historySeed = { ...recoverySeed, job: { ...recoveryJob, description: 'Updated seed' } };
        else w.env.patternSeed = { ...w.env.patternSeed, revision: 2 };
      }
      const next = await postScreen(w);
      await next.current.resumeExpiredPosting();
      next.render();
      assert.equal(next.current.description === 'Unsaved seeded inputs', !changed);
      assert.equal(Boolean(next.current.expiredPosting), changed);
      assert.equal(w.calls.length, 0);
    }
  });
}
