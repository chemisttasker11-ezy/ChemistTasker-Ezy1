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

const staffOnly = ['FULL_PART_TIME'];
const staffAndChain = ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN'];
const noticeSite = allowed_escalation_levels => ({ ...reviewPharmacy(), allowed_escalation_levels });

test('a new Expo shift starting with the pharmacy team can explicitly opt into future favourites and chain notices', async () => {
  const { w, screen } = await scenario({ renderReview: true, realPostingNoticePolicy: true, pharmacies: [noticeSite(staffAndChain)] });
  screen.current.setInitialAudience('FULL_PART_TIME'); screen.render(); await screen.settle();
  const { props } = screen.current.visibility();
  assert.equal(props.showNotifyFavoriteStaff, true);
  assert.equal(props.showNotifyChainMembers, true);
  assert.equal(props.notifyFavoriteStaff, false);
  assert.equal(props.notifyChainMembers, false);
  props.setNotifyFavoriteStaff(true);
  props.setNotifyChainMembers(true);
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.visibility, 'FULL_PART_TIME');
  assert.equal(w.calls[0].payload.notify_favorite_staff, true);
  assert.equal(w.calls[0].payload.notify_chain_members, true);
  assert.equal(w.calls[0].payload.notify_pharmacy_staff, false, 'opt-in to later audiences did not enable another group');
});

test('restored pattern keeps future notice opt-ins only where the selected pharmacy is eligible', async () => {
  for (const [tiers, expected] of [[staffAndChain, true], [staffOnly, false]]) {
    const { w, screen } = await scenario({ renderReview: true, realPostingNoticePolicy: true, pharmacies: [noticeSite(tiers)],
      patternSeed: { ...source, eligibleAudience: staffAndChain,
        settings: { ...source.settings, automaticEscalation: null, audience: { visibility: 'FULL_PART_TIME', notifyFavoriteStaff: true, notifyChainMembers: true } } } });
    assert.equal(await screen.current.applyPostingPattern(summary, () => true), null);
    screen.render(); await screen.settle();
    const { props } = screen.current.visibility();
    assert.equal(props.showNotifyFavoriteStaff, expected);
    assert.equal(props.showNotifyChainMembers, expected);
    assert.equal(props.notifyFavoriteStaff, expected);
    assert.equal(props.notifyChainMembers, expected);
    assert.deepEqual(w.calls, [], 'pattern restore itself does not post or notify');
    screen.current.setSlots([newSlot]); screen.current.setActiveStep('review');
    screen.render(); await screen.settle();
    await screen.current.handleSubmit();
    assert.equal(w.calls.length, 1);
    assert.equal(w.calls[0].payload.notify_favorite_staff, expected);
    assert.equal(w.calls[0].payload.notify_chain_members, expected);
  }
});

test('dedicated Expo posting never exposes or submits wider notices even when the pharmacy could ordinarily widen', async () => {
  const { w, screen } = await scenario({ renderReview: true, realPostingNoticePolicy: true,
    params: { embedded: '1', dedicated_user: '22' }, pharmacies: [noticeSite(staffAndChain)] });
  screen.current.setInitialAudience('FULL_PART_TIME'); screen.render(); await screen.settle();
  const { props } = screen.current.visibility();
  assert.equal(props.showNotifyPharmacyStaff, false);
  assert.equal(props.showNotifyFavoriteStaff, false);
  assert.equal(props.showNotifyChainMembers, false);
  // A stale control should not be able to bypass the private booking payload gate.
  props.setNotifyFavoriteStaff(true); props.setNotifyChainMembers(true);
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.dedicated_user, 22);
  assert.equal(w.calls[0].payload.notify_favorite_staff, false);
  assert.equal(w.calls[0].payload.notify_chain_members, false);
});

const editableNoticeShift = {
  id: 75, pharmacy: 7, roleNeeded: 'PHARMACIST', employmentType: 'LOCUM', visibility: 'FULL_PART_TIME',
  description: 'An already posted shift', slots: [newSlot],
  wideningNoticeChoices: { notifyPharmacyStaff: true, notifyFavoriteStaff: true },
};

async function editNotices(overrides = {}) {
  return scenario({ renderReview: true, realPostingNoticePolicy: true, pharmacies: [noticeSite(staffAndChain)],
    params: { edit: '75' }, shiftForEdit: editableNoticeShift, ...overrides });
}

test('Expo Visibility states when each notice is sent instead of implying all are sent at launch', async () => {
  const { screen } = await scenario({ renderReview: true, renderNoticeCopy: true, realPostingNoticePolicy: true,
    pharmacies: [noticeSite(staffAndChain)] });
  screen.current.setInitialAudience('FULL_PART_TIME'); screen.render(); await screen.settle();
  const element = screen.current.visibility();
  const tree = element.type(element.props);
  assert.match(reviewText(tree), /Who to notify/);
  assert.doesNotMatch(reviewText(tree), /When it goes live/);
  const favorite = reviewNode(tree, 'Pressable', 'Email and notify your favourite staffWhen this group can first see the shift.');
  assert.equal(favorite?.props.accessibilityRole, 'switch');
});

test('Expo edit keeps current manager choices visible but submits only an explicitly touched legal field', async () => {
  const untouched = await editNotices();
  const view = untouched.screen.current.visibility().props;
  assert.equal(view.notifyPharmacyStaff, true);
  assert.equal(view.notifyFavoriteStaff, true);
  assert.equal(view.notifyChainMembers, false);
  assert.equal(view.showNotifyChainMembers, true, 'chain is eligible later even when the initial tier is the pharmacy team');
  assert.deepEqual(untouched.w.env.shiftReads, [75]);
  await untouched.screen.current.handleSubmit();
  assert.equal(untouched.w.edits.length, 1);
  for (const field of ['notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'])
    assert.equal(Object.hasOwn(untouched.w.edits[0].payload, field), false);

  const touched = await editNotices();
  touched.screen.current.visibility().props.setNotifyFavoriteStaff(false);
  touched.screen.render(); await touched.screen.settle();
  await touched.screen.current.handleSubmit();
  assert.equal(touched.w.edits.length, 1);
  const actual = touched.w.edits[0].payload;
  assert.equal(actual.notify_favorite_staff, false, 'explicit disable survives a partial update');
  assert.equal(Object.hasOwn(actual, 'notify_chain_members'), false);
  assert.equal(Object.hasOwn(actual, 'notify_pharmacy_staff'), false);
});

test('empty manager projection permits opt-in but missing, dedicated, or revoked projections do not expose or write notices', async () => {
  const permitted = await editNotices({ shiftForEdit: { ...editableNoticeShift, wideningNoticeChoices: {} } });
  const current = permitted.screen.current.visibility().props;
  assert.equal(current.showNotifyChainMembers, true);
  assert.equal(current.notifyChainMembers, false);
  current.setNotifyChainMembers(true);
  permitted.screen.render(); await permitted.screen.settle();
  permitted.w.env.manageSites = [];
  permitted.screen.render(); await permitted.screen.settle();
  const revoked = permitted.screen.current.visibility().props;
  assert.equal(revoked.showNotifyChainMembers, false);
  current.setNotifyChainMembers(true); // the captured old control no longer owns the scope
  permitted.screen.render(); await permitted.screen.settle();
  await permitted.screen.current.handleSubmit();
  assert.equal(Object.hasOwn(permitted.w.edits[0].payload, 'notify_chain_members'), false);

  for (const shiftForEdit of [{ ...editableNoticeShift, wideningNoticeChoices: undefined },
    { ...editableNoticeShift, dedicatedUser: 22 }, { ...editableNoticeShift, id: 76 }]) {
    const { w, screen } = await editNotices({ shiftForEdit });
    const view = screen.current.visibility().props;
    assert.equal(view.showNotifyPharmacyStaff, false);
    assert.equal(view.showNotifyFavoriteStaff, false);
    assert.equal(view.showNotifyChainMembers, false);
    view.setNotifyFavoriteStaff(true);
    screen.render(); await screen.settle();
    await screen.current.handleSubmit();
    assert.equal(Object.hasOwn(w.edits[0].payload, 'notify_favorite_staff'), false);
  }
});

const pharmacyMoveNotice = 'Saving this shift at another pharmacy clears its saved notice choices. Edit it again to review choices for the new pharmacy.';
const twoNoticePharmacies = () => [noticeSite(staffAndChain), { ...noticeSite(staffAndChain), id: 8 }];
const renderedVisibility = screen => {
  const { type, props } = screen.current.visibility();
  return type(props);
};
const selectEditPharmacy = async (screen, id) => {
  screen.current.details().props.setPharmacyId(id);
  screen.render(); await screen.settle();
};

const freshPharmacyMoveNotice = 'Notification choices from the previous pharmacy were cleared. Review who to notify for this pharmacy.';

test('moving an ordinary Expo draft clears all opt-ins even when both pharmacies allow the same audiences', async () => {
  const { w, screen } = await scenario({ renderReview: true, renderNoticeCopy: true, realPostingNoticePolicy: true, pharmacies: twoNoticePharmacies() });
  assert.equal(reviewNode(renderedVisibility(screen), 'Text', freshPharmacyMoveNotice), undefined);
  const old = screen.current.visibility().props;
  old.setNotifyPharmacyStaff(true); old.setNotifyFavoriteStaff(true); old.setNotifyChainMembers(true);
  screen.render(); await screen.settle();
  await selectEditPharmacy(screen, 7);
  assert.equal(screen.current.visibility().props.notifyChainMembers, true, 'reselecting the same site does not clear choices');
  assert.equal(reviewNode(renderedVisibility(screen), 'Text', freshPharmacyMoveNotice), undefined);

  await selectEditPharmacy(screen, 8);
  const view = screen.current.visibility().props;
  assert.equal(view.showNotifyPharmacyStaff, true);
  assert.equal(view.showNotifyFavoriteStaff, true);
  assert.equal(view.showNotifyChainMembers, true);
  const warning = reviewNode(renderedVisibility(screen), 'Text', freshPharmacyMoveNotice);
  assert.equal(warning?.props.accessibilityLiveRegion, 'polite');
  old.setNotifyPharmacyStaff(true); old.setNotifyFavoriteStaff(true); old.setNotifyChainMembers(true);
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.pharmacy, 8);
  for (const field of ['notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'])
    assert.equal(w.calls[0].payload[field], false);
});

test('an authorized same-pharmacy draft restore keeps explicit Expo choices for review without a reset message', async () => {
  const { w, screen } = await scenario({ renderReview: true, renderNoticeCopy: true, realPostingNoticePolicy: true, pharmacies: twoNoticePharmacies() });
  await screen.current.restoreSavedDraft(savedRelativeDraft({ notifyPharmacyStaff: true, notifyFavoriteStaff: true, notifyChainMembers: true }));
  screen.render(); await screen.settle();
  const view = screen.current.visibility().props;
  assert.equal(view.notifyPharmacyStaff, true);
  assert.equal(view.notifyFavoriteStaff, true);
  assert.equal(view.notifyChainMembers, true);
  assert.equal(reviewNode(renderedVisibility(screen), 'Text', freshPharmacyMoveNotice), undefined);
  assert.deepEqual(w.calls, []);
});

test('Expo explains that saving a pharmacy move clears notices and sends no old site choice', async () => {
  const { w, screen } = await editNotices({ renderNoticeCopy: true, pharmacies: twoNoticePharmacies() });
  assert.equal(reviewNode(renderedVisibility(screen), 'Text', pharmacyMoveNotice), undefined);
  const old = screen.current.visibility().props;
  old.setNotifyChainMembers(true);
  screen.render(); await screen.settle();
  await selectEditPharmacy(screen, 8);
  assert.equal(screen.current.pharmacyId, 8);
  assert.equal(screen.current.visibility().props.showNotifyChainMembers, false);
  const warning = reviewNode(renderedVisibility(screen), 'Text', pharmacyMoveNotice);
  assert.equal(warning?.props.accessibilityLiveRegion, 'polite');
  assert.doesNotMatch(reviewText(renderedVisibility(screen)), /Email and notify/);
  old.setNotifyChainMembers(true);
  screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.edits.length, 1);
  assert.equal(w.edits[0].payload.pharmacy, 8);
  assert.equal(Object.hasOwn(w.edits[0].payload, 'notify_chain_members'), false);
});

test('Expo removes the warning when the move is reversed and restores only saved choices', async () => {
  const { w, screen } = await editNotices({ renderNoticeCopy: true, pharmacies: twoNoticePharmacies() });
  screen.current.visibility().props.setNotifyFavoriteStaff(false);
  screen.render(); await screen.settle();
  assert.equal(screen.current.visibility().props.notifyFavoriteStaff, false);
  await selectEditPharmacy(screen, 8);
  assert.ok(reviewNode(renderedVisibility(screen), 'Text', pharmacyMoveNotice));
  await selectEditPharmacy(screen, 7);
  assert.equal(reviewNode(renderedVisibility(screen), 'Text', pharmacyMoveNotice), undefined);
  assert.equal(screen.current.visibility().props.showNotifyFavoriteStaff, true);
  assert.equal(screen.current.visibility().props.notifyFavoriteStaff, true);
  await screen.current.handleSubmit();
  assert.equal(w.edits.length, 1);
  for (const field of ['notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'])
    assert.equal(Object.hasOwn(w.edits[0].payload, field), false);
});

test('Expo does not infer saved choices on a site move for an unprojected, dedicated, or unauthorized editor', async () => {
  for (const overrides of [
    { shiftForEdit: { ...editableNoticeShift, wideningNoticeChoices: undefined } },
    { shiftForEdit: { ...editableNoticeShift, dedicatedUser: 22 } },
    { manageSites: [7] },
  ]) {
    const { screen } = await editNotices({ renderNoticeCopy: true, pharmacies: twoNoticePharmacies(), ...overrides });
    await selectEditPharmacy(screen, 8);
    assert.equal(screen.current.pharmacyId, 8);
    assert.equal(reviewNode(renderedVisibility(screen), 'Text', pharmacyMoveNotice), undefined);
  }
});

test('a session or API origin change cannot submit a prior notice control or its edits', async () => {
  for (const field of ['session', 'baseURL']) {
    const { w, screen } = await editNotices();
    const old = screen.current.visibility().props;
    old.setNotifyFavoriteStaff(false);
    screen.render(); await screen.settle();
    const oldSubmit = screen.current.handleSubmit;
    w.env[field] = field === 'session' ? 99 : 'https://changed.invalid';
    screen.render(); await screen.settle();
    assert.equal(screen.current.visibility().props.showNotifyFavoriteStaff, false);
    old.setNotifyFavoriteStaff(true);
    await oldSubmit();
    assert.deepEqual(w.edits, []);
    await screen.current.handleSubmit();
    assert.equal(w.edits.length, 1);
    assert.equal(Object.hasOwn(w.edits[0].payload, 'notify_favorite_staff'), false);
  }
});

function savedRelativeDraft(payload = {}) {
  return {
    id: '0d472ab9-8370-49bd-ab94-899490dee2cb', pharmacy_id: 7, revision: 2,
    payload: { description: 'Saved relative plan', roleNeeded: 'PHARMACIST', employmentType: 'LOCUM',
      visibility: 'FULL_PART_TIME', slots: [newSlot], escalationDates: {},
      automaticWidening: { everyHours: 24 }, ...payload },
  };
}

test('restoring a relative private draft recalculates in pharmacy-local Review and requires fresh confirmation', async () => {
  const { w, screen } = await scenario({ renderReview: true, reviewNow: '2026-11-13T01:30:00Z' });
  const earlier = screen.current.handleSubmit;
  await screen.current.restoreSavedDraft(savedRelativeDraft());
  screen.render(); await screen.settle();
  assert.equal(screen.current.activeStep, 'details');
  assert.equal(screen.current.postingDraft().description, 'Saved relative plan');
  assert.equal(screen.current.patternDates, null);
  assert.deepEqual(Object.keys(screen.current.postingDraft().escalationDates), []);
  assert.deepEqual(w.calls, []);
  await earlier();
  assert.deepEqual(w.calls, [], 'previous form callback cannot post after restore');

  screen.current.setActiveStep('review'); screen.render(); await screen.settle();
  assert.equal(screen.current.patternDates.LOCUM_CASUAL, '2026-11-14T01:30:00.000Z');
  assert.match(reviewText(screen.current.review()), /11:30\s*am AEST/);
  await screen.current.handleSubmit();
  assert.deepEqual(w.calls, []);
  const confirm = reviewNode(screen.current.review(), 'Button', 'Confirm widening times');
  assert.ok(confirm); confirm.props.onPress(); screen.render(); await screen.settle();
  await screen.current.handleSubmit();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].payload.escalate_to_locum_casual, '2026-11-14T01:30:00.000Z');
  assert.equal('automaticWidening' in w.calls[0].payload, false);
});

test('restoring old fixed dates stays exact; malformed or mixed relative drafts leave the form intact', async () => {
  const { screen } = await scenario();
  for (const payload of [
    { automaticWidening: { everyHours: 36 } },
    { escalationDates: { LOCUM_CASUAL: '2026-11-29T12:00:00+10:00' } },
  ]) {
    await assert.rejects(screen.current.restoreSavedDraft(savedRelativeDraft(payload)), /invalid widening/);
    screen.render(); assert.equal(screen.current.postingDraft().description, 'Original');
  }
  const fixed = '2026-11-29T12:00:00+10:00';
  await screen.current.restoreSavedDraft(savedRelativeDraft({ automaticWidening: undefined, escalationDates: { LOCUM_CASUAL: fixed } }));
  screen.render(); await screen.settle();
  assert.equal(screen.current.patternDates, null);
  assert.equal(screen.current.postingDraft().escalationDates.LOCUM_CASUAL, fixed);
});

test('a restored relative draft with an unavailable starting audience links back to widening controls', async () => {
  const { w, screen } = await scenario({ renderReview: true });
  await screen.current.restoreSavedDraft(savedRelativeDraft({ visibility: 'PLATFORM' }));
  screen.render(); await screen.settle();
  screen.current.setActiveStep('review'); screen.render(); await screen.settle();
  assert.match(screen.current.patternReviewProblem, /Choose who sees/);
  const back = reviewNode(screen.current.review(), 'Button', 'Review audience settings');
  assert.ok(back); back.props.onPress(); screen.render(); await screen.settle();
  assert.equal(screen.current.activeStep, 'visibility');
  assert.deepEqual(w.calls, []);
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
