const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, routes, model } = require('./testHarness.cjs');

const uuid = '826ec7d7-c83f-4d48-a048-ac820087e226';
const signed = `referee-v2:${uuid}:1vTest:synthetic_signature`;
const context = values => ({ state: 'OPEN', candidate_name: 'Synthetic Candidate', position_applied_for: 'Pharmacist', referee_name: 'Invited Referee', ...values });
const recommendation = 'Would you re-employ or recommend this candidate? (required)';
const error = (status, payload) => Object.assign(new Error('private diagnostic that must not be shown'), { status, payload });
async function open(options) { const h = harness(options); await h.settle(); await h.resolve(0, context()); return h; }

test('native observation exposes only the exact account UUID and never a signed bearer capability', async () => {
  for (const mode of ['questionnaire', 'decline']) {
    const h = harness({ token: uuid, mode }); await h.settle();
    assert.equal(h.nodes.filter(node => node.props.testID === `referee-${mode}-${uuid}`).length, 1);
    h.engine.unmount();
    const anonymous = harness({ user: null, token: signed, mode }); await anonymous.settle();
    assert.equal(anonymous.nodes.some(node => typeof node.props.testID === 'string' && node.props.testID.includes(signed)), false);
    assert.equal(anonymous.nodes.some(node => node.props.testID?.startsWith('referee-')), false);
    anonymous.engine.unmount();
  }
});

test('a late decline uses the canonical already-submitted state instead of claiming it was declined', async () => {
  const h = await open({ mode: 'decline' }); await h.click('Decline to provide a reference'); await h.click('Confirm decline');
  await h.resolve(1, context({ state: 'SUBMITTED' }));
  assert.match(h.text, /Reference submitted/); assert.match(h.text, /already been answered/);
  assert.doesNotMatch(h.text, /Reference declined|Your response has been recorded|candidate will be notified/);
  assert.equal(h.calls.length, 2); h.engine.unmount();
});

test('an incomplete or OPEN acknowledgement preserves the exact unresolved response', async () => {
  for (const acknowledgement of [{}, context(), context({ state: 'UNKNOWN' })]) {
    const h = await open(); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
    await h.resolve(1, acknowledgement); assert.match(h.text, /could not be confirmed/); assert.doesNotMatch(h.text, /Your response has been recorded/);
    await h.click('Retry same response'); assert.equal(h.calls[2].request.body, h.calls[1].request.body);
    await h.resolve(2, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); h.engine.unmount();
  }
});

test('emailed capability opens anonymously and loads canonical context without native credentials or URL hints', async () => {
  const h = await open({ user: null, token: signed });
  assert.equal(h.calls[0].path, `/onboarding/submit-reference/${encodeURIComponent(signed)}/`);
  assert.equal(h.calls[0].request.skipAuth, true); assert.equal(h.calls[0].request.credentials, 'omit');
  assert.equal(h.calls[0].request.cache, 'no-store'); assert.match(h.text, /Synthetic Candidate/);
  assert.doesNotMatch(h.text, /Untrusted URL name|Untrusted role/);
  assert.equal(h.calls.length, 1); h.engine.unmount();
});

test('account request needs sign-in and preserves only its exact validated destination', async () => {
  const h = harness({ user: null, token: uuid }); await h.settle(); assert.equal(h.calls.length, 0);
  await h.click('Sign in to continue'); assert.deepEqual(JSON.parse(JSON.stringify(h.navigations)), [{ pathname: '/login', params: { returnTo: `/referee/questionnaire/${uuid}` } }]);
  h.scope.user = { id: 12, role: 'EXPLORER', email: 'invited@example.test' }; h.scope.generation++; await h.settle();
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].request.skipAuth, false); assert.equal(h.calls[0].request.credentials, undefined);
  await h.reject(0, error(403)); assert.match(h.text, /unavailable for the current account/); assert.equal(h.nodes.some(node => node.type === 'TextInput'), false); h.engine.unmount();
});

test('wrong-account recovery uses canonical logout instead of routing an authenticated user back to a guarded login page', async () => {
  const h = harness({ token: uuid }); await h.settle(); await h.reject(0, error(403));
  const captured = h.button('Sign out and use invited account').props.onPress;
  await h.click('Sign out and use invited account'); captured(); await h.settle();
  assert.equal(h.scope.logoutCalls, 1); assert.equal(h.calls.length, 1);
  assert.match(h.text, /Sign in with the account/); await h.click('Sign in to continue');
  assert.equal(h.navigations[0].params.returnTo, `/referee/questionnaire/${uuid}`); h.engine.unmount();
});

test('missing, repeated or escaped token cannot trigger a request', async () => {
  for (const token of [undefined, ['one', 'two'], '', '../../private', 'x%2fy', 'space token', 'a'.repeat(257)]) {
    const h = harness({ token }); await h.settle(); assert.equal(h.calls.length, 0); assert.match(h.text, /No reference request selected|link is invalid/); h.engine.unmount();
  }
});

test('the real canonical parser refuses malformed or unknown request contexts before form display', async () => {
  for (const value of [null, {}, context({ state: 'UNKNOWN' }), context({ candidate_name: 42 }), context({ referee_name: 'x'.repeat(256) })]) {
    const h = harness(); await h.settle(); await h.resolve(0, value);
    assert.match(h.text, /could not be loaded/); assert.equal(h.nodes.some(node => node.type === 'TextInput'), false);
    await h.click('Retry request'); await h.resolve(1, context()); assert.match(h.text, /Synthetic Candidate/); h.engine.unmount();
  }
});

test('already submitted and declined requests have explicit terminal states and no mutation controls', async () => {
  for (const state of ['SUBMITTED', 'DECLINED']) {
    const h = harness(); await h.settle(); await h.resolve(0, context({ state }));
    assert.match(h.text, /already been answered/); assert.equal(h.nodes.some(node => node.type === 'TextInput'), false);
    assert.equal(h.calls.length, 1); assert.equal(h.nodes.some(node => node.type === 'Button' && /Send reference|Confirm decline/.test(String(node.props.children))), false); h.engine.unmount();
  }
});

test('questionnaire validates and explicitly confirms the exact nineteen canonical response fields', async () => {
  const h = await open(); await h.click('Review response'); assert.match(h.text, /Choose whether/); assert.equal(h.calls.length, 1);
  for (const field of model.refereeFields.filter(field => field.key !== 'conduct_explanation')) await h.input(field.label, `Synthetic ${field.key}`);
  await h.choose('Reliability and punctuality', 'Good'); await h.choose('Technical knowledge and skills', 'Excellent');
  await h.check('I have conduct concerns to explain'); await h.input('Explanation of conduct concerns', 'Synthetic explanation');
  await h.choose('Safety and regulatory adherence', 'Yes'); await h.choose(recommendation, 'with reservations');
  await h.click('Review response'); assert.equal(h.calls.length, 1); assert.match(h.text, /Recommendation: with reservations/);
  await h.click('Send reference'); const call = h.calls[1], body = JSON.parse(call.request.body);
  assert.deepEqual(Object.keys(body).sort(), Object.keys(model.emptyRefereeDraft()).sort()); assert.equal(Object.keys(body).length, 19);
  assert.equal(body.would_rehire, 'with reservations'); assert.equal(body.conduct_concerns, true);
  assert.equal(body.role_and_responsibilities, 'Synthetic role_and_responsibilities');
  assert.equal(call.request.credentials, 'omit'); assert.equal(call.request.method, 'POST');
  await h.resolve(1, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); assert.equal(h.nodes.some(node => node.type === 'TextInput'), false); h.engine.unmount();
});

test('decline route never mutates on mount and requires explicit review and confirmation', async () => {
  const h = await open({ mode: 'decline', token: uuid }); assert.equal(h.calls.length, 1); assert.equal(h.nodes.some(node => node.type === 'TextInput'), false);
  await h.click('Decline to provide a reference'); assert.equal(h.calls.length, 1); assert.match(h.text, /candidate will be notified/);
  await h.click('Keep reviewing'); assert.equal(h.calls.length, 1);
  await h.click('Decline to provide a reference'); await h.click('Confirm decline');
  assert.equal(h.calls[1].path, `/onboarding/referee-reject/${uuid}/`); assert.equal(h.calls[1].request.skipAuth, false);
  assert.equal(h.calls[1].request.body, undefined); await h.resolve(1, context({ state: 'DECLINED' })); assert.match(h.text, /Reference declined/); h.engine.unmount();
});

test('an uncertain acknowledgement retains the draft and replays the identical response without parallel submissions', async () => {
  const h = await open(); await h.input('Professionalism and work ethic', 'Retained confidential explanation'); await h.choose(recommendation, 'yes'); await h.click('Review response');
  const send = h.button('Send reference').props.onPress; send(); send(); await h.settle(); assert.equal(h.calls.length, 2);
  await h.slow(); assert.match(h.text, /taking longer than expected/); await h.reject(1, new Error('interrupted'));
  assert.match(h.text, /could not be confirmed/); assert.equal(h.nodes.find(node => node.type === 'TextInput' && node.props.label === 'Professionalism and work ethic').props.value, 'Retained confidential explanation');
  assert.equal(h.nodes.filter(node => node.type === 'TextInput').every(node => node.props.disabled), true);
  await h.click('Retry same response'); assert.equal(h.calls[2].request.body, h.calls[1].request.body);
  await h.resolve(2, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); assert.doesNotMatch(h.text, /Retained confidential explanation/); h.engine.unmount();
});

test('an uncertain response can be reconciled by the current server state without submitting twice', async () => {
  const h = await open(); await h.choose(recommendation, 'no'); await h.click('Review response'); await h.click('Send reference');
  await h.reject(1, new Error('lost acknowledgement')); await h.click('Refresh request status'); await h.resolve(2, context({ state: 'SUBMITTED' }));
  assert.equal(h.calls.filter(call => call.request.method === 'POST').length, 1); assert.match(h.text, /already been answered/); h.engine.unmount();
});

test('an OPEN refresh after a lost acknowledgement cannot replace the original nineteen-field response', async () => {
  const h = await open(); await h.input('Your position', 'Original position'); await h.choose(recommendation, 'yes');
  const oldEditor = h.nodes.find(node => node.type === 'TextInput' && node.props.label === 'Your position').props.onChangeText;
  await h.click('Review response'); await h.click('Send reference');
  const original = h.calls[1].request.body; assert.equal(Object.keys(JSON.parse(original)).length, 19);
  await h.reject(1, new Error('lost acknowledgement')); await h.click('Refresh request status'); await h.resolve(2, context());
  assert.match(h.text, /previous response may still be arriving/); assert.equal(h.nodes.filter(node => node.type === 'TextInput').every(node => node.props.disabled), true);
  oldEditor('A different answer must not race'); await h.settle();
  assert.equal(h.nodes.find(node => node.type === 'TextInput' && node.props.label === 'Your position').props.value, 'Original position');
  assert.equal(h.nodes.some(node => node.type === 'Button' && /Keep reviewing|Decline to provide/.test(String(node.props.children))), false);
  await h.click('Retry same response'); assert.equal(h.calls[3].request.body, original);
  await h.resolve(3, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); h.engine.unmount();
});

test('refocus during an unacknowledged write preserves that write even when the original reply arrives late', async () => {
  const h = await open(); await h.choose(recommendation, 'no'); await h.click('Review response'); await h.click('Send reference');
  const original = h.calls[1].request.body;
  await h.refocus(); await h.resolve(2, context()); assert.equal(h.nodes.filter(node => node.type === 'TextInput').every(node => node.props.disabled), true);
  await h.resolve(1, context({ state: 'SUBMITTED' })); assert.doesNotMatch(h.text, /Your response has been recorded/);
  await h.click('Retry same response'); assert.equal(h.calls[3].request.body, original);
  await h.resolve(3, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); h.engine.unmount();
});

test('an uncertain decline stays the same action after OPEN refresh and cannot navigate into a competing questionnaire', async () => {
  const h = await open({ mode: 'decline', token: uuid });
  const openQuestionnaire = h.button('Open questionnaire instead').props.onPress;
  await h.click('Decline to provide a reference'); await h.click('Confirm decline'); await h.reject(1, new Error('lost acknowledgement'));
  await h.click('Refresh request status'); await h.resolve(2, context());
  assert.equal(h.button('Open questionnaire instead').props.disabled, true); openQuestionnaire(); await h.settle(); assert.equal(h.navigations.length, 0);
  await h.click('Retry same response'); assert.equal(h.calls[3].path, h.calls[1].path); assert.equal(h.calls[3].request.body, undefined);
  await h.resolve(3, context({ state: 'DECLINED' })); assert.match(h.text, /Reference declined/); h.engine.unmount();
});

test('offline, slow-loading and reconnected states retain a manually entered draft without an automatic send', async () => {
  const h = harness({ online: false }); await h.settle(); assert.equal(h.calls.length, 0); assert.match(h.text, /offline/);
  await h.network(true); await h.click('Retry request'); await h.slow(); assert.match(h.text, /taking longer than expected/);
  await h.resolve(0, context()); await h.input('Your position', 'Synthetic supervisor'); await h.choose(recommendation, 'yes');
  const review = h.button('Review response').props.onPress; await h.network(false); review(); await h.settle(); assert.equal(h.calls.length, 1);
  await h.network(true); assert.equal(h.calls.length, 1); await h.refocus(); await h.resolve(1, context());
  assert.equal(h.nodes.find(node => node.type === 'TextInput' && node.props.label === 'Your position').props.value, 'Synthetic supervisor'); h.engine.unmount();
});

test('leaving during a request and returning offline releases the spinner and allows a fresh authorized retry', async () => {
  const h = harness(); await h.settle(); h.engine.blur(); await h.network(false); h.engine.focus(); await h.settle();
  assert.equal(h.button('Retry request').props.disabled, true); await h.network(true); assert.equal(h.button('Retry request').props.disabled, false);
  await h.click('Retry request'); await h.resolve(1, context()); await h.resolve(0, context({ candidate_name: 'Stale private candidate' }));
  assert.match(h.text, /Synthetic Candidate/); assert.doesNotMatch(h.text, /Stale private candidate/); h.engine.unmount();
});

test('account and email changes clear the form and cannot restore a late previous request', async () => {
  for (const replacement of [{ id: 99, email: 'other@example.test', role: 'OWNER' }, { id: 10, email: 'changed@example.test', role: 'PHARMACIST' }]) {
    const h = harness({ token: uuid }); await h.settle(); h.scope.user = replacement; await h.settle();
    await h.resolve(0, context({ candidate_name: 'Previous private candidate' })); assert.doesNotMatch(h.text, /Previous private candidate/);
    await h.resolve(1, context({ candidate_name: 'Current candidate' })); assert.match(h.text, /Current candidate/); h.engine.unmount();
  }
});

test('a contended or changed terminal request remains explicitly unresolved until its current state is refreshed', async () => {
  const h = await open(); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
  await h.reject(1, error(409)); assert.match(h.text, /request changed or is busy/); assert.doesNotMatch(h.text, /Your response has been recorded/);
  await h.click('Refresh request status'); await h.resolve(2, context({ state: 'DECLINED' }));
  assert.match(h.text, /Reference declined/); assert.match(h.text, /already been answered/); h.engine.unmount();
});

test('logout fences captured submit handlers and clears a submitted-but-unacknowledged private draft', async () => {
  const h = await open({ token: uuid }); await h.input('Professionalism and work ethic', 'Private old account notes'); await h.choose(recommendation, 'yes'); await h.click('Review response');
  const send = h.button('Send reference').props.onPress; await h.click('Send reference');
  h.scope.user = null; h.scope.generation++; await h.settle(); send(); await h.resolve(1, context({ state: 'SUBMITTED' }));
  assert.equal(h.calls.length, 2); assert.doesNotMatch(h.text, /Private old account notes|Your response has been recorded/);
  assert.match(h.text, /Sign in with the account/); h.engine.unmount();
});

test('session expiry, permission denial and unavailable requests remove previously loaded private fields', async () => {
  for (const status of [401, 403, 404]) {
    const h = await open({ token: uuid }); await h.input('Additional comments', 'Private draft'); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
    await h.reject(1, error(status)); assert.equal(h.nodes.some(node => node.type === 'TextInput'), false); assert.doesNotMatch(h.text, /Synthetic Candidate|Private draft|private diagnostic/);
    assert.match(h.text, status === 401 ? /Sign in again/ : status === 404 ? /No available reference request/ : /unavailable for the current account/);
    h.engine.unmount();
  }
});

test('server validation displays only supported response fields and allows correction without losing the draft', async () => {
  const h = await open(); await h.input('Your position', 'Original position'); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
  await h.reject(1, error(400, { referee_position: ['Correct this position.'], debug_sql: ['private internal detail'] }));
  assert.match(h.text, /Correct this position/); assert.doesNotMatch(h.text, /private internal detail/);
  await h.input('Your position', 'Corrected position'); await h.click('Review response'); await h.click('Send reference');
  assert.equal(JSON.parse(h.calls[2].request.body).referee_position, 'Corrected position'); h.engine.unmount();
});

test('turning conduct concerns off removes the hidden explanation from the canonical payload', async () => {
  const h = await open(); await h.check('I have conduct concerns to explain'); await h.input('Explanation of conduct concerns', 'Removed explanation');
  await h.check('I have conduct concerns to explain'); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
  const body = JSON.parse(h.calls[1].request.body); assert.equal(body.conduct_concerns, false); assert.equal(body.conduct_explanation, ''); h.engine.unmount();
});

test('native referral return paths permit only bounded capabilities and ignore untrusted display hints', () => {
  for (const prefix of ['/referee/questionnaire/', '/onboarding/referee-reject/']) {
    for (const token of [uuid, signed, 'pharmacistonboarding:19:1:1vTest:synthetic_signature']) {
      const expected = prefix + encodeURIComponent(token);
      assert.equal(routes.sanitizeReturnTo(prefix + token), expected);
      assert.equal(routes.sanitizeReturnTo(expected + '?candidate_name=Untrusted&next=https%3A%2F%2Fevil.test'), expected);
      assert.equal(routes.sanitizeReturnTo(expected, 'session'), expected);
    }
    for (const token of ['%2Fprivate', '%252Fprivate', '..', 'bad%5Ctoken', 'x%00y', 'a'.repeat(257)]) assert.equal(routes.sanitizeReturnTo(prefix + token), null);
  }
  for (const value of ['//evil.test/referee/questionnaire/' + uuid, 'https://evil.test/referee/questionnaire/' + uuid,
    '/referee/admin/' + uuid, '/onboarding/admin/' + uuid]) assert.equal(routes.sanitizeReturnTo(value), null);
});
