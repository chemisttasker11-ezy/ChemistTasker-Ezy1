import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, signed, uuid, context } from './testHarness.mjs';
const recommendation = 'Would you re-employ or recommend this candidate? (required)';
async function open(platform, options) { const h = harness(platform, options); await h.settle(); await h.resolve(0, context()); return h; }
const posts = h => h.calls.filter(row => row.request.method === 'POST');
for (const platform of ['vite', 'next']) {
  for (const mode of ['questionnaire', 'decline']) {
    test(`${platform}: ${mode} effect replay loads a fresh request and ignores the cleaned-up read`, async () => {
      const h = harness(platform, { mode, user: null });
      await h.settle(); assert.equal(h.calls.length, 1);
      h.engine.replayEffects(); await h.settle();
      assert.equal(h.calls.length, 2);
      assert.equal(h.calls[1].path, h.calls[0].path);
      assert.equal(h.calls[1].request.credentials, 'omit');
      await h.resolve(0, context({ candidate_name: 'Stale private candidate' }));
      assert.doesNotMatch(h.text, /Stale private candidate/);
      assert.match(h.text, /Loading the current request/);
      await h.resolve(1, context());
      assert.match(h.text, /Synthetic Candidate/);
      assert.doesNotMatch(h.text, /Loading the current request|Stale private candidate/);
      assert.equal(Boolean(h.button(mode === 'decline' ? 'Decline to provide a reference' : 'Review response').props.disabled), false);
      assert.equal(posts(h).length, 0); h.engine.unmount();
    });
  }
  test(`${platform}: a late decline acknowledges an already-submitted reference without claiming it was declined`, async () => {
    const h = await open(platform, { mode: 'decline' });
    await h.click('Decline to provide a reference'); await h.click('Confirm decline');
    await h.resolve(1, context({ state: 'SUBMITTED' }));
    assert.match(h.text, /Reference submitted/); assert.match(h.text, /already been answered/);
    assert.doesNotMatch(h.text, /Reference declined|Your response has been recorded|candidate will be notified/);
    assert.equal(posts(h).length, 1); h.engine.unmount();
  });
  test(`${platform}: an incomplete or OPEN acknowledgement preserves the exact unresolved response`, async () => {
    for (const acknowledgement of [{}, context(), context({ state: 'UNKNOWN' })]) {
      const h = await open(platform); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
      await h.resolve(1, acknowledgement); assert.match(h.text, /could not be confirmed/);
      assert.doesNotMatch(h.text, /Your response has been recorded/);
      await h.click('Retry same response'); assert.equal(h.calls[2].request.body, h.calls[1].request.body);
      await h.resolve(2, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); h.engine.unmount();
    }
  });
  test(`${platform}: actual public wrapper loads canonical context and ignores forged URL identity`, async () => {
    const h = await open(platform, { user: null });
    assert.equal(h.calls[0].path, `https://synthetic.example.test/api/v1/onboarding/submit-reference/${encodeURIComponent(signed)}/`);
    assert.equal(h.calls[0].request.credentials, 'omit'); assert.equal(h.calls[0].request.cache, 'no-store');
    assert.match(h.text, /Synthetic Candidate/); assert.doesNotMatch(h.text, /Untrusted URL name|Forged role/);
    assert.equal(posts(h).length, 0); h.engine.unmount();
  });
  test(`${platform}: UUID requires the invited account and exact validated login return`, async () => {
    const h = harness(platform, { user: null, token: uuid }); await h.settle(); assert.equal(h.calls.length, 0);
    await h.click('Sign in to continue'); assert.deepEqual(h.navigations, [`/login?next=${encodeURIComponent(`/referee/questionnaire/${uuid}`)}`]);
    h.scope.user = { id: 22, email: 'wrong@example.test' }; await h.session(); assert.equal(h.calls[0].request.credentials, 'include');
    await h.resolve(0, { detail: 'private diagnostic' }, 403); assert.doesNotMatch(h.text, /private diagnostic/);
    const stale = h.button('Sign out and use invited account').props.onClick;
    await h.click('Sign out and use invited account'); stale(); await h.settle();
    assert.equal(h.scope.logoutCalls, 1); assert.match(h.text, /Sign in with the account/); assert.equal(h.nodes.some(node => node.type === 'TextField'), false); h.engine.unmount();
  });
  test(`${platform}: missing, repeated, escaped and line-terminated token never sends a request`, async () => {
    for (const token of [undefined, '', ['a', 'b'], '../private', 'a%2fb', 'x\n', 'x\r', 'x\u2028', 'x\u2029', 'x'.repeat(257)]) {
      const h = harness(platform, { token }); await h.settle(); assert.equal(h.calls.length, 0, String(token));
      assert.match(h.text, /No reference request selected|link is invalid/); h.engine.unmount();
    }
  });
  test(`${platform}: decline GET is safe and requires two explicit decisions before CSRF-protected POST`, async () => {
    const h = await open(platform, { token: uuid, mode: 'decline' }); assert.equal(posts(h).length, 0);
    await h.click('Decline to provide a reference'); assert.equal(h.calls.length, 1); await h.click('Keep reviewing');
    await h.click('Decline to provide a reference'); await h.click('Confirm decline');
    assert.equal(h.calls[1].path, 'https://synthetic.example.test/api/v1/users/csrf/'); assert.equal(posts(h).length, 0);
    await h.resolve(1, { csrfToken: 'synthetic-csrf' }); assert.equal(posts(h).length, 1);
    assert.equal(h.calls[2].path, `https://synthetic.example.test/api/v1/onboarding/referee-reject/${uuid}/`);
    assert.equal(new Headers(h.calls[2].request.headers).get('X-CSRFToken'), 'synthetic-csrf');
    await h.resolve(2, context({ state: 'DECLINED' })); assert.match(h.text, /Reference declined/); h.engine.unmount();
  });
  test(`${platform}: review validates and confirms all nineteen canonical response fields exactly once`, async () => {
    const h = await open(platform); await h.click('Review response'); assert.match(h.text, /Choose whether/); assert.equal(posts(h).length, 0);
    for (const field of h.shared.refereeFields.filter(field => field.key !== 'conduct_explanation')) await h.input(field.label, `Synthetic ${field.key}`);
    await h.check('I have conduct concerns to explain'); await h.input('Explanation of conduct concerns', 'Synthetic explanation');
    await h.choose('Reliability and punctuality', 'Good'); await h.choose('Technical knowledge and skills', 'Excellent');
    await h.choose('Safety and regulatory adherence', 'Yes'); await h.choose(recommendation, 'with reservations'); await h.click('Review response');
    assert.equal(posts(h).length, 0); const send = h.button('Send reference').props.onClick; send(); send(); await h.settle();
    assert.equal(posts(h).length, 1); const body = JSON.parse(posts(h)[0].request.body);
    assert.deepEqual(Object.keys(body).sort(), Object.keys(h.shared.emptyRefereeDraft()).sort()); assert.equal(Object.keys(body).length, 19);
    assert.equal(body.conduct_concerns, true); assert.equal(body.would_rehire, 'with reservations'); assert.equal(posts(h)[0].request.credentials, 'omit');
    await h.resolve(1, context({ state: 'SUBMITTED' })); assert.match(h.text, /Your response has been recorded/); assert.equal(h.nodes.some(node => node.type === 'TextField'), false); h.engine.unmount();
  });
  test(`${platform}: uncertain response and OPEN read freeze exact payload until replay or terminal read`, async () => {
    const h = await open(platform); await h.input('Your position', 'Original confidential draft'); await h.choose(recommendation, 'yes');
    const edit = h.nodes.find(node => node.type === 'TextField' && node.props.label === 'Your position').props.onChange;
    await h.click('Review response'); await h.click('Send reference'); await h.slow(); assert.match(h.text, /taking longer than expected/);
    await h.reject(1); await h.click('Refresh request status'); await h.resolve(2, context());
    edit({ target: { value: 'different draft' } }); await h.settle();
    assert.equal(h.nodes.find(node => node.type === 'TextField' && node.props.label === 'Your position').props.value, 'Original confidential draft');
    assert.equal(h.nodes.filter(node => node.type === 'TextField').every(node => node.props.disabled), true);
    await h.click('Retry same response'); assert.equal(h.calls[3].request.body, h.calls[1].request.body); await h.reject(3);
    await h.click('Refresh request status'); await h.resolve(4, context({ state: 'SUBMITTED' }));
    assert.equal(posts(h).length, 2); assert.match(h.text, /already been answered/); assert.doesNotMatch(h.text, /Original confidential draft/); h.engine.unmount();
  });
  test(`${platform}: terminal and invalid context cannot display a writable questionnaire`, async () => {
    for (const value of [context({ state: 'SUBMITTED' }), context({ state: 'DECLINED' }), null, {}, context({ state: 'UNKNOWN' }), context({ candidate_name: 42 })]) {
      const h = harness(platform); await h.settle(); await h.resolve(0, value);
      assert.equal(h.nodes.some(node => node.type === 'TextField'), false); assert.equal(posts(h).length, 0);
      assert.match(h.text, /already been answered|could not be loaded/); h.engine.unmount();
    }
  });
  test(`${platform}: validation refusal permits correction while permission refusal erases protected answers`, async () => {
    const h = await open(platform); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
    await h.resolve(1, { referee_name: ['Use your own name.'] }, 400);
    assert.ok(h.nodes.some(node => node.type === 'TextField' && node.props.label === 'Your name' && node.props.helperText === 'Use your own name.'));
    await h.input('Your name', 'Corrected referee'); await h.click('Review response'); await h.click('Send reference');
    await h.resolve(2, { detail: 'private denial' }, 403); assert.equal(h.nodes.some(node => node.type === 'TextField'), false);
    assert.doesNotMatch(h.text, /Corrected referee|private denial|Synthetic Candidate/); h.engine.unmount();
  });
  test(`${platform}: account replacement during CSRF cannot issue the prior account submission`, async () => {
    const h = await open(platform, { token: uuid }); await h.choose(recommendation, 'yes'); await h.click('Review response'); await h.click('Send reference');
    assert.equal(h.calls[1].path, 'https://synthetic.example.test/api/v1/users/csrf/');
    h.scope.user = { id: 44, email: 'different@example.test' }; await h.session();
    await h.resolve(1, { csrfToken: 'old-csrf' }); assert.equal(posts(h).length, 0);
    await h.resolve(2, context({ candidate_name: 'New account candidate' })); assert.match(h.text, /New account candidate/);
    assert.doesNotMatch(h.text, /Your response has been recorded/); h.engine.unmount();
  });
  test(`${platform}: old session reads and retained controls cannot restore a prior candidate`, async () => {
    const h = harness(platform); await h.settle(); h.scope.user = { id: 10, email: 'changed@example.test' }; await h.settle();
    await h.resolve(1, context({ candidate_name: 'Current candidate' })); await h.resolve(0, context({ candidate_name: 'Previous private candidate' }));
    assert.match(h.text, /Current candidate/); assert.doesNotMatch(h.text, /Previous private candidate/);
    await h.choose(recommendation, 'yes'); await h.click('Review response'); const send = h.button('Send reference').props.onClick;
    await h.session(); send(); await h.settle(); assert.equal(posts(h).length, 0); h.engine.unmount();
  });
  test(`${platform}: offline and focus recovery retain draft without automatic submission`, async () => {
    const h = harness(platform, { online: false }); await h.settle(); assert.equal(h.calls.length, 0); assert.match(h.text, /offline/);
    await h.network(true); await h.click('Retry request'); await h.resolve(0, context()); await h.input('Your position', 'Retained supervisor');
    await h.network(false); await h.network(true); assert.equal(posts(h).length, 0);
    await h.event('blur'); await h.event('focus'); await h.resolve(1, context());
    assert.equal(h.nodes.find(node => node.type === 'TextField' && node.props.label === 'Your position').props.value, 'Retained supervisor'); h.engine.unmount();
  });
  test(`${platform}: uncertain decline cannot navigate into a competing questionnaire`, async () => {
    const h = await open(platform, { mode: 'decline' }); const navigate = h.button('Open questionnaire instead').props.onClick;
    await h.click('Decline to provide a reference'); await h.click('Confirm decline'); await h.reject(1);
    await h.click('Refresh request status'); await h.resolve(2, context()); navigate(); await h.settle(); assert.equal(h.navigations.length, 0);
    await h.click('Retry same response'); assert.equal(h.calls[3].path, h.calls[1].path); assert.equal(h.calls[3].request.body, h.calls[1].request.body); h.engine.unmount();
  });
}

for (const mode of ['questionnaire', 'decline']) {
  test(`next: ${mode} decodes one signed route segment before canonical transport`, async () => {
    const h = harness('next', { mode, user: null, token: encodeURIComponent(signed) });
    await h.settle(); assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].path, `https://synthetic.example.test/api/v1/onboarding/submit-reference/${encodeURIComponent(signed)}/`);
    assert.equal(h.calls[0].request.credentials, 'omit');
    await h.resolve(0, context()); assert.match(h.text, /Synthetic Candidate/);
    assert.doesNotMatch(h.text, /link is invalid/);
    assert.equal(posts(h).length, 0); h.engine.unmount();
  });
}

test('next: route normalization keeps malformed, escaped-delimiter and double-encoded tokens unavailable', async () => {
  for (const token of [encodeURIComponent(encodeURIComponent(signed)), 'a%2fb', 'a%5cb', 'a%00b', '%ZZ', '%', 'a'.repeat(769)]) {
    const h = harness('next', { token, user: null }); await h.settle();
    assert.equal(h.calls.length, 0, token); assert.match(h.text, /link is invalid/); h.engine.unmount();
  }
});

test('next: an encoded UUID still requires the invited account before any request', async () => {
  const h = harness('next', { token: uuid.replaceAll('-', '%2D'), user: null }); await h.settle();
  assert.equal(h.calls.length, 0); assert.match(h.text, /Sign in with the account/);
  await h.click('Sign in to continue');
  assert.deepEqual(h.navigations, [`/login?next=${encodeURIComponent(`/referee/questionnaire/${uuid}`)}`]);
  h.engine.unmount();
});

test('Next public referee recovery offers a fresh invitation or token-free contact for unavailable links', async () => {
  for (const [mode, status] of [['decline', 403], ['questionnaire', 403], ['decline', 404], ['questionnaire', 404]]) {
    const h = harness('next', { mode, user: null });
    await h.settle();
    assert.equal(h.calls.length, 1);
    await h.resolve(0, {detail:'Private server diagnostic'}, status);
    assert.match(h.text, /Ask the person who invited you to send a fresh link/);
    assert.doesNotMatch(h.text, /Private server diagnostic|Retry request|Confirm decline|Send reference|Synthetic Candidate/);
    const contact = h.button('Contact support');
    assert.equal(contact.props.href, '/contact');
    assert.equal(contact.props.referrerPolicy, 'no-referrer');
    assert.equal(posts(h).length, 0);
    h.engine.unmount();
  }
});

test('Next account-bound refusal keeps account recovery; Vite does not adopt the Next-only CTA', async () => {
  const next = harness('next', { token: uuid });
  await next.settle();
  await next.resolve(0, { detail: 'Private server diagnostic' }, 403);
  assert.match(next.text, /Sign out and use invited account/);
  assert.doesNotMatch(next.text, /Contact support|Private server diagnostic/);
  next.engine.unmount();

  const vite = harness('vite', { user: null });
  await vite.settle();
  await vite.resolve(0, { detail: 'Private server diagnostic' }, 403);
  assert.match(vite.text, /Retry request/);
  assert.doesNotMatch(vite.text, /Contact support|Private server diagnostic/);
  vite.engine.unmount();
});

test('Next malformed and missing links offer token-free help during session lookup in both modes', async () => {
  for (const mode of ['questionnaire', 'decline']) {
    for (const token of [undefined, '', 'a%2fb']) {
      const h = harness('next', { mode, token, user: null, isLoading: true });
      await h.settle();
      assert.match(h.text, /No reference request selected|link is invalid/);
      assert.match(h.text, /ask the person who invited you for a fresh link/);
      assert.doesNotMatch(h.text, /Checking the current account|Retry request|Sign in|Synthetic Candidate/);
      const contact = h.button('Contact support');
      assert.equal(contact.props.href, '/contact');
      assert.equal(contact.props.referrerPolicy, 'no-referrer');
      assert.equal(h.calls.length, 0);
      h.engine.unmount();
    }
  }
});
