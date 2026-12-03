import test from 'node:test';
import assert from 'node:assert/strict';
import { world, postScreen, savedIntents, deferred } from './submissionReplay.test-support.mjs';

const patternId = 'd3fe18d9-51ee-4733-b369-e4b0154ced52';
const summary = { id: patternId, pharmacyId: 7, name: 'Weekday locum', revision: 1 };
const newSlot = { date: '2026-12-02', startTime: '10:00', endTime: '18:00', isRecurring: false };
const source = {
  ...summary,
  job: { description: 'Retained job context', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
    workloadTags: [], supportOnShift: [], mustHave: [], niceToHave: [], singleUserOnly: false, flexibleTiming: false },
  clockWindows: [{ startTime: '08:00', endTime: '16:00' }],
  eligibleAudience: ['FULL_PART_TIME', 'LOCUM_CASUAL'],
  settings: { pay: { rateType: 'FIXED', rateWeekday: '70', paymentPreference: 'ABN' },
    audience: { visibility: 'FULL_PART_TIME' }, automaticEscalation: { everyHours: 12 } },
};

async function scenario(overrides = {}) {
  const w = world();
  w.env.pharmacies = [{ id: 7, name: 'Replay Pharmacy', timezone: 'Australia/Brisbane', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'] }];
  w.env.patternSeed = source;
  Object.assign(w.env, overrides);
  const screen = await postScreen(w, { fill: true });
  return { w, screen };
}

const reviewPharmacy = ({ resolvedTimezone, timezone = 'Australia/Brisbane' } = {}) => ({
  id: 7, name: 'Replay Pharmacy', timezone, resolvedTimezone, allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'],
});
const reviewText = node => typeof node === 'string' ? node : Array.isArray(node)
  ? node.map(reviewText).join('') : node?.children ? reviewText(node.children) : '';
const reviewNode = (node, type, label) => Array.isArray(node)
  ? node.map(child => reviewNode(child, type, label)).find(Boolean)
  : node?.type === type && reviewText(node) === label ? node : node?.children ? reviewNode(node.children, type, label) : undefined;

async function openRenderedReview(pharmacy, reviewNow) {
  const context = await scenario({ renderReview: true, reviewNow, pharmacies: [pharmacy] });
  const { screen } = context;
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  screen.current.setSlots([newSlot]); screen.current.setActiveStep('review');
  screen.render(); await screen.settle();
  return context;
}

test('named Expo Review renders the pharmacy’s civil date, clock and short zone, independent of device timezone', async () => {
  const originalTZ = process.env.TZ;
  try {
    for (const deviceZone of ['Pacific/Honolulu', 'Europe/London']) {
      process.env.TZ = deviceZone;
      for (const [pharmacy, reviewNow, instant, expected] of [
        [reviewPharmacy(), '2026-11-13T01:30:00Z', '2026-11-13T13:30:00.000Z', /13 Nov 2026.*11:30 pm AEST/],
        [reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' }), '2026-11-13T01:30:00Z', '2026-11-13T13:30:00.000Z', /14 Nov 2026.*12:30 am AEDT/],
        [reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' }), '2026-10-03T03:30:00Z', '2026-10-03T15:30:00.000Z', /4 Oct 2026.*1:30 am AEST/],
        [reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' }), '2026-10-03T04:30:00Z', '2026-10-03T16:30:00.000Z', /4 Oct 2026.*3:30 am AEDT/],
      ]) {
        const { w, screen } = await openRenderedReview(pharmacy, reviewNow);
        const tree = screen.current.review(), text = reviewText(tree).replace(/\s+/g, ' ');
        assert.match(text, /pharmacy’s local time/);
        assert.match(text, expected);
        assert.doesNotMatch(text, /UTC/);
        assert.equal(screen.current.postingDraft().escalationDates.LOCUM_CASUAL, instant);
        assert.deepEqual(w.calls, []);
        const confirm = reviewNode(tree, 'Button', 'Confirm widening times'); assert.ok(confirm);
        confirm.props.onPress(); screen.render(); await screen.settle();
        assert.ok(reviewNode(screen.current.review(), 'Button', 'Widening times confirmed'));
      }
    }
  } finally {
    if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ;
  }
});

test('an unresolved pharmacy timezone cannot confirm or keep earlier Review assent', async () => {
  const { w, screen } = await openRenderedReview(reviewPharmacy(), '2026-11-13T01:30:00Z');
  const previous = reviewNode(screen.current.review(), 'Button', 'Confirm widening times');
  previous.props.onPress(); screen.render(); await screen.settle();
  const earlierSubmit = screen.current.handleSubmit;
  const utc = screen.current.patternDates.LOCUM_CASUAL;
  screen.current.setPharmacies([reviewPharmacy({ timezone: 'not/a/zone' })]); screen.render(); await screen.settle();
  const tree = screen.current.review(), text = reviewText(tree);
  assert.match(text, /Go back and check the pharmacy’s timezone/);
  assert.doesNotMatch(text, /UTC/);
  assert.equal(reviewNode(tree, 'Button', 'Confirm widening times'), undefined);
  previous.props.onPress(); screen.render(); await screen.settle();
  await earlierSubmit(); assert.equal(w.calls.length, 0);
  await screen.current.handleSubmit(); assert.equal(w.calls.length, 0);
  assert.equal(screen.current.patternDates.LOCUM_CASUAL, utc);
  screen.current.setPharmacies([reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' })]); screen.render(); await screen.settle();
  assert.ok(reviewNode(screen.current.review(), 'Button', 'Confirm widening times'));
  assert.equal(screen.current.patternDates.LOCUM_CASUAL, utc);
});

test('a changed pharmacy timezone during a named post preflight requires reviewing the new labels', async () => {
  const { w, screen } = await openRenderedReview(reviewPharmacy(), '2026-11-13T01:30:00Z');
  reviewNode(screen.current.review(), 'Button', 'Confirm widening times').props.onPress();
  screen.render(); await screen.settle();
  const submit = screen.current.handleSubmit();
  screen.current.setPharmacies([reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' })]); screen.render();
  await submit; await screen.settle();
  assert.deepEqual(w.calls, []);
  assert.deepEqual(savedIntents([...w.data]), []);
  const updated = screen.current.review();
  assert.match(reviewText(updated).replace(/\s+/g, ' '), /14 Nov 2026.*12:30 am AEDT/);
  reviewNode(updated, 'Button', 'Confirm widening times').props.onPress();
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.escalate_to_locum_casual, '2026-11-13T13:30:00.000Z');
});

test('returning to the same pharmacy timezone does not restore assent to a held or in-flight approval', async () => {
  const a = reviewPharmacy(), b = reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' });
  const { w, screen } = await openRenderedReview(a, '2026-11-13T01:30:00Z');
  const expected = screen.current.patternDates.LOCUM_CASUAL;
  const keyA = screen.current.patternReviewKey;
  reviewNode(screen.current.review(), 'Button', 'Confirm widening times').props.onPress();
  screen.render(); await screen.settle();
  const held = screen.current.handleSubmit;
  w.env.recoveryReadGate = deferred();
  w.env.recoveryReadStarted = deferred();
  const pending = held();
  await w.env.recoveryReadStarted.promise;
  for (const pharmacy of [b, a]) {
    screen.current.setPharmacies([pharmacy]); screen.render(); await screen.settle();
  }
  assert.equal(screen.current.patternReviewKey, keyA, 'the same label key alone is not live consent');
  assert.equal(screen.current.patternDates.LOCUM_CASUAL, expected);
  const confirm = reviewNode(screen.current.review(), 'Button', 'Confirm widening times'); assert.ok(confirm);
  w.env.recoveryReadGate.resolve(); await pending; await screen.settle();
  assert.deepEqual(w.calls, []); assert.deepEqual(savedIntents([...w.data]), []);
  const reads = w.env.recoveryReads;
  await held(); assert.equal(w.env.recoveryReads, reads, 'stale handler cannot begin a new preflight');
  assert.deepEqual(w.calls, []);
  confirm.props.onPress(); screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.escalate_to_locum_casual, expected);
});

test('opening a pattern creates only a fresh form and relative timing requires Review and confirmation', async () => {
  const { w, screen } = await scenario();
  w.data.set('unrelated-private-draft', JSON.stringify({ description: 'Keep this draft' }));
  const before = [...w.data];
  assert.equal(screen.current.canUsePatterns, true);
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  const { namedPattern, patternDates, postingDraft } = screen.current;
  assert.notEqual(namedPattern.draftId, patternId);
  assert.equal(w.env.lastFreshDraft, namedPattern.draftId);
  assert.equal(namedPattern.seed.clockWindows[0].startTime, '08:00');
  assert.equal(postingDraft().slots.length, 0);
  assert.equal(postingDraft().expandedSlots.length, 0);
  assert.equal(postingDraft().dedicatedUserId, null);
  assert.equal(postingDraft().rateWeekday, '70');
  assert.equal(postingDraft().description, 'Retained job context');
  assert.equal(patternDates, null);
  assert.equal(Object.keys(postingDraft().escalationDates).length, 0);
  assert.deepEqual([...w.data], before);
  assert.equal(w.calls.length, 0);

  screen.current.setSlots([newSlot]); screen.current.setActiveStep('review');
  screen.render(); await screen.settle();
  assert.equal(screen.current.patternDates.LOCUM_CASUAL, '2026-11-13T14:00:00.000Z');
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 0);
  screen.current.setPatternApproval(screen.current.patternReviewKey); screen.render();
  // Replacing slots invalidates the reviewed identity, even when the clock times stay the same.
  screen.current.setSlots([{ ...newSlot, date: '2026-12-03' }]);
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 0);
  screen.current.setPatternApproval(screen.current.patternReviewKey); screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].key, namedPattern.draftId);
  assert.equal(w.calls[0].payload.slots[0].date, '2026-12-03');
  assert.equal(w.calls[0].payload.escalate_to_locum_casual, '2026-11-13T14:00:00.000Z');
});

test('initial and deferred recovery, corrupt storage, invalid return and changed session all keep the form', async () => {
  for (const overrides of [{ retainedPurchase: { draftWrite: {} } }, { purchaseReadError: true }, { locator: 'invalid' }]) {
    const { w, screen } = await scenario(overrides);
    const apply = screen.current.applyPostingPattern(summary, () => true);
    if (overrides.purchaseReadError) await assert.rejects(apply, /Unreadable/);
    else assert.match(await apply, /earlier|existing/);
    assert.equal(w.env.patternReads, undefined); assert.equal(w.calls.length, 0);
    screen.render(); assert.equal(screen.current.postingDraft().description, 'Original');
  }
  for (const changed of ['purchase', 'session', 'pharmacy']) {
    const { w, screen } = await scenario({ patternGate: deferred(), patternReadStarted: deferred() });
    const applying = screen.current.applyPostingPattern(summary, () => true);
    await w.env.patternReadStarted.promise;
    if (changed === 'purchase') w.env.retainedPurchase = { purchaseId: patternId };
    else if (changed === 'session') w.env.session = 20;
    else screen.current.setPharmacyId(8);
    screen.render();
    w.env.patternGate.resolve();
    assert.match(await applying, /existing/);
    screen.render(); assert.equal(screen.current.namedPattern, null); assert.equal(w.calls.length, 0);
    assert.equal(screen.current.postingDraft().description, 'Original');
  }
});

test('an unavailable saved tier never silently widens or restores a relative interval', async () => {
  const { w, screen } = await scenario({ patternSeed: {
    ...source, eligibleAudience: ['FULL_PART_TIME'],
    settings: { ...source.settings, audience: { visibility: 'PLATFORM', postAnonymously: true } },
  } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.effects(); screen.render();
  assert.equal(screen.current.postingDraft().visibility, '');
  assert.equal(screen.current.postingDraft().postAnonymously, false);
  assert.match(screen.current.namedPattern.notice, /not restored/);
  assert.match(screen.current.patternReviewProblem, /who sees/);
  screen.current.setActiveStep('review'); screen.current.setSlots([newSlot]); screen.render();
  await screen.current.handleSubmit(); assert.equal(w.calls.length, 0);
});

test('an FT/PT pattern reviews a fresh purchase and cannot leave behind an unresolved saved write', async () => {
  const { w, screen } = await scenario({ purchaseCapability: true, patternSeed: {
    ...source,
    job: { ...source.job, employmentType: 'FULL_TIME' },
    clockWindows: [],
    settings: { pay: { ftptPayMode: 'HOURLY', minHourly: '55', maxHourly: '66' },
      audience: { visibility: 'FULL_PART_TIME' }, automaticEscalation: { everyHours: 12 } },
  } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); screen.current.setActiveStep('review'); screen.render(); await screen.settle();
  await screen.current.reviewPurchase();
  assert.equal(w.env.purchaseReviews, undefined);
  screen.current.setPatternApproval(screen.current.patternReviewKey); screen.render(); await screen.settle();
  await screen.current.reviewPurchase();
  assert.equal(w.env.lastFreshDraft, screen.current.namedPattern.draftId);
  assert.equal(w.env.purchaseReviews[0][1].employment_type, 'FULL_TIME');
  assert.equal(w.env.purchaseReviews[0][1].min_hourly_rate, '55');
  assert.equal(w.env.purchaseReviews[0][3], null);
  const [, openingPayload, openingQuote] = w.env.purchaseReviews[0];
  assert.equal(w.env.purchaseFormSignature, openingQuote);
  screen.current.setPharmacies([reviewPharmacy({ resolvedTimezone: 'Australia/Sydney' })]);
  screen.render(); await screen.settle();
  assert.equal(w.env.purchaseFormSignature, 'widening-times-need-review');
  await screen.current.reviewPurchase();
  assert.equal(w.env.purchaseReviews.length, 1);
  screen.current.setPatternApproval(screen.current.patternReviewKey); screen.render(); await screen.settle();
  assert.notEqual(w.env.purchaseFormSignature, openingQuote);
  await screen.current.reviewPurchase();
  assert.equal(w.env.purchaseReviews.length, 2);
  const [, repeatedPayload, repeatedQuote] = w.env.purchaseReviews[1];
  assert.equal(repeatedQuote, w.env.purchaseFormSignature);
  assert.equal(repeatedPayload.escalate_to_locum_casual, openingPayload.escalate_to_locum_casual);
  assert.equal(w.calls.length, 0);
  w.env.retainedPurchase = { draftWrite: {} };
  await screen.current.resetNamedPatternToBlank(); screen.render();
  assert.match(screen.current.error, /existing posting request/);
  assert.equal(screen.current.postingDraft().description, 'Retained job context');
  w.env.retainedPurchase = { savedDraft: { id: patternId } };
  await screen.current.resetNamedPatternToBlank(); screen.render(); await screen.settle();
  assert.equal(screen.current.namedPattern, null);
  assert.equal(screen.current.postingDraft().description, '');
  assert.equal(w.env.retainedPurchase.savedDraft.id, patternId);
});

test('embedded, dedicated-worker and edit entries do not offer named drafts', async () => {
  for (const params of [{ embedded: '1' }, { dedicated_user_id: '99' }, { edit: '15' }]) {
    const { w, screen } = await scenario({ params });
    assert.equal(screen.current.canUsePatterns, false);
    assert.match(await screen.current.applyPostingPattern(summary, () => true), /no longer available/);
    assert.equal(w.env.patternReads, undefined);
  }
});

test('named draft never dispatches a different legacy posting intent but can retry its own exact request', async () => {
  const { w, screen } = await scenario({ patternSeed: { ...source, settings: { ...source.settings, automaticEscalation: null } } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); screen.current.setSlots([newSlot]); screen.current.setActiveStep('review');
  screen.render(); await screen.effects(); screen.render();
  const owned = screen.current.namedPattern.draftId;
  const key = 'shift.create:v1:["","1"]';
  const genuineStorageRead = w.storage.getItem;
  let reads = 0;
  // The foreign command arrives exactly when the existing mobile store's locked acquire re-reads.
  w.storage.getItem = async storageKey => {
    if (storageKey === key && ++reads === 2) w.data.set(key, JSON.stringify({
      version: 1, key: patternId, createdAt: '2026-11-13T00:00:00.000Z', exactPayload: { description: 'Foreign command' },
    }));
    return genuineStorageRead(storageKey);
  };
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 0);
  assert.equal(savedIntents([...w.data])[0].key, patternId);
  w.data.delete(key); w.storage.getItem = genuineStorageRead;
  screen.render();
  await screen.current.handleSubmit(); // deliberately lost response after commit
  assert.equal(w.calls.length, 1);
  assert.equal(savedIntents([...w.data])[0].key, owned);
  screen.render();
  await screen.current.handleSubmit();
  assert.equal(w.rows.length, 1);
  assert.equal(w.calls[1].key, owned);
});

test('a delayed private-draft load or Post another cannot overwrite a newer named draft', async () => {
  for (const action of ['restore', 'another']) {
    const { w, screen } = await scenario();
    const heldRead = deferred(), started = deferred(), storeRead = w.storage.getItem;
    let first = true;
    w.storage.getItem = async (...args) => {
      if (first) { first = false; started.resolve(); await heldRead.promise; }
      return storeRead(...args);
    };
    const previousAction = action === 'restore'
      ? screen.current.restoreSavedDraft({ id: patternId, pharmacy_id: 7, revision: 1,
          payload: { roleNeeded: 'PHARMACIST', description: 'Existing private draft' } })
      : screen.current.explicitActions.anotherPost();
    await started.promise;
    assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
    screen.render(); await screen.settle();
    const draftId = screen.current.namedPattern.draftId;
    heldRead.resolve(); await previousAction; screen.render(); await screen.settle();
    assert.equal(screen.current.namedPattern.draftId, draftId);
    assert.equal(screen.current.postingDraft().description, 'Retained job context');
    assert.equal(w.calls.length, 0);
  }
});

test('Start blank releases only the same named draft’s terminal rejection', async () => {
  const { w, screen } = await scenario({ patternSeed: { ...source, settings: { ...source.settings, automaticEscalation: null } } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); screen.current.setSlots([newSlot]); screen.current.setActiveStep('review');
  screen.render(); await screen.settle();
  w.env.status = 400;
  await screen.current.handleSubmit();
  const currentDraftId = screen.current.namedPattern.draftId;
  const [key, original] = [...w.data].find(([, value]) => JSON.parse(value)?.exactPayload);
  const rejected = JSON.parse(original);
  assert.equal(rejected.key, currentDraftId); assert.equal(rejected.rejected, true);
  for (const retained of [{ ...rejected, rejected: false }, { ...rejected, key: patternId }]) {
    w.data.set(key, JSON.stringify(retained)); screen.render();
    await screen.current.resetNamedPatternToBlank(); screen.render();
    assert.equal(screen.current.namedPattern.draftId, currentDraftId);
    assert.equal(w.data.get(key), JSON.stringify(retained));
  }
  w.data.set(key, original); screen.render();
  await screen.current.resetNamedPatternToBlank(); screen.render(); await screen.settle();
  assert.equal(w.data.has(key), false);
  assert.equal(screen.current.namedPattern, null);
  assert.equal(w.calls.length, 1);
});

test('Start blank preserves a same-key result settled before its locked reread', async () => {
  const { w, screen } = await scenario({ patternSeed: { ...source, settings: { ...source.settings, automaticEscalation: null } } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  const draftId = screen.current.namedPattern.draftId;
  const store = screen.intentStore('', w.env.userId, 'shift.create');
  w.data.set(store.scope, JSON.stringify({ version: 1, key: draftId, exactPayload: { description: 'owned' },
    createdAt: '2026-11-13T00:00:00.000Z', rejected: true }));
  const firstReadReached = deferred(), unblock = deferred(), read = w.storage.getItem;
  let first = true;
  w.storage.getItem = async storageKey => {
    const value = await read(storageKey);
    if (storageKey === store.scope && first) {
      first = false; firstReadReached.resolve(); await unblock.promise;
    }
    return value;
  };
  const discarding = screen.current.resetNamedPatternToBlank();
  await firstReadReached.promise;
  await store.settle(draftId, 91); // uses the actual mobile intent lock
  const settled = w.data.get(store.scope);
  assert.equal(JSON.parse(settled).resultId, 91);
  unblock.resolve(); await discarding; screen.render();
  assert.equal(w.data.get(store.scope), settled);
  assert.equal(screen.current.namedPattern.draftId, draftId);
  assert.match(screen.current.error, /existing posting request/);
});

test('Start blank does not remove a rejected receipt if the session changes during the locked read', async () => {
  const { w, screen } = await scenario();
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  const draftId = screen.current.namedPattern.draftId;
  const store = screen.intentStore('', w.env.userId, 'shift.create');
  const rejected = JSON.stringify({ version: 1, key: draftId, exactPayload: { description: 'owned' },
    createdAt: '2026-11-13T00:00:00.000Z', rejected: true });
  w.data.set(store.scope, rejected);
  const lockedReadReached = deferred(), unblock = deferred(), read = w.storage.getItem;
  let reads = 0;
  w.storage.getItem = async storageKey => {
    const value = await read(storageKey);
    if (storageKey === store.scope && ++reads === 2) { lockedReadReached.resolve(); await unblock.promise; }
    return value;
  };
  const discarding = screen.current.resetNamedPatternToBlank();
  await lockedReadReached.promise;
  w.env.session = 19;
  unblock.resolve(); await discarding;
  assert.equal(w.data.get(store.scope), rejected);
  assert.equal(screen.current.namedPattern.draftId, draftId);
});

test('missing pay fields take current pharmacy defaults; explicit empty and false stay explicit', async () => {
  const pharmacies = [{ id: 7, name: 'Replay Pharmacy', allowed_escalation_levels: ['FULL_PART_TIME', 'LOCUM_CASUAL'],
    default_rate_type: 'FIXED', rate_weekday: '82', rate_saturday: '96' }];
  for (const pay of [undefined, { rateSaturday: '', locumSuperIncluded: false }]) {
    const { screen } = await scenario({ pharmacies, patternSeed: { ...source, settings: { ...source.settings, pay } } });
    screen.current.setRateWeekday('999'); screen.render();
    assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
    screen.render(); await screen.settle();
    const draft = screen.current.postingDraft();
    assert.equal(draft.rateType, 'FIXED');
    assert.equal(draft.rateWeekday, '82');
    assert.equal(draft.rateSaturday, pay ? '' : '96');
    assert.equal(draft.locumSuperIncluded, !pay);
  }
});

test('a restored widening plan at the widest tier is blocked until explicitly turned off', async () => {
  const { w, screen } = await scenario();
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  screen.current.setSlots([newSlot]); screen.current.setInitialAudience('LOCUM_CASUAL'); screen.current.setActiveStep('review');
  screen.render(); await screen.settle();
  assert.match(screen.current.patternReviewProblem, /turn automatic widening off/);
  await screen.current.handleSubmit(); assert.equal(w.calls.length, 0);
  screen.current.setEscalationPlan(previous => ({ ...previous, mode: 'off' }));
  screen.render(); await screen.settle();
  assert.equal(screen.current.patternReviewProblem, '');
  await screen.current.handleSubmit(); assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.escalate_to_locum_casual, null);
});

test('named-pattern private save blocks dispatch and reset until the exact write is settled', async () => {
  const { w, screen } = await scenario({ purchaseCapability: true, patternSeed: {
    ...source,
    job: { ...source.job, employmentType: 'FULL_TIME' },
    clockWindows: [],
    settings: { pay: { ftptPayMode: 'HOURLY', minHourly: '55', maxHourly: '66' },
      audience: { visibility: 'FULL_PART_TIME' }, automaticEscalation: null },
  } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  screen.current.setActiveStep('review'); screen.render(); await screen.settle();
  const draftId = screen.current.namedPattern.draftId;
  assert.equal(await screen.current.canSaveNamedDraft(), true);
  screen.current.trackNamedWrite('pending');
  // Verify synchronous guards even before React has rendered the pending flag.
  assert.equal(screen.current.namedWriteBlocked(), true);
  await screen.current.handleSubmit();
  await screen.current.reviewPurchase();
  await screen.current.resetNamedPatternToBlank();
  assert.match(await screen.current.applyPostingPattern(summary, () => true), /pending private draft/);
  screen.render();
  assert.equal(screen.current.namedPattern.draftId, draftId);
  assert.equal(w.calls.length, 0);
  assert.equal(w.env.purchaseReviews, undefined);
  screen.current.trackNamedDraft({ id: patternId, pharmacy_id: 7, revision: 99, payload: {} });
  const saved = { id: draftId, pharmacy_id: 7, revision: 1, payload: { description: 'Retained job context' } };
  screen.current.trackNamedDraft(saved);
  screen.current.trackNamedWrite('idle');
  screen.render(); await screen.settle();
  assert.equal(screen.current.namedWriteBlocked(), false);
  await screen.current.reviewPurchase();
  assert.deepEqual(w.env.purchaseReviews[0][3], saved);
  assert.equal(w.calls.length, 0);
});

test('definitive named draft conflict blocks posting but permits an explicit fresh copy', async () => {
  const { w, screen } = await scenario({ patternSeed: { ...source, settings: { ...source.settings, automaticEscalation: null } } });
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  screen.current.setSlots([newSlot]); screen.current.setActiveStep('review');
  screen.render(); await screen.settle();
  const previousId = screen.current.namedPattern.draftId;
  const staleWrite = screen.current.trackNamedWrite;
  screen.current.trackNamedWrite('conflict');
  assert.equal(screen.current.namedWriteBlocked(), true);
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 0);
  await screen.current.resetNamedPatternToBlank();
  screen.render(); await screen.settle();
  assert.equal(screen.current.namedPattern, null);
  assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
  screen.render(); await screen.settle();
  assert.notEqual(screen.current.namedPattern.draftId, previousId);
  staleWrite('pending');
  assert.equal(screen.current.namedWriteBlocked(), false);
});
