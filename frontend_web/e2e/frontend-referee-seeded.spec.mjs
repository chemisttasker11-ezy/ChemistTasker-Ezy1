import { readFileSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';

const next = () => process.env.CT_SEEDED_NEXT_ORIGIN;
const vite = () => process.env.CT_SEEDED_VITE_ORIGIN;
const recommendation = 'Would you re-employ or recommend this candidate? (required)';
const candidate = 'Referee Browser Candidate';
const expectedContext = (name, state = 'OPEN') => ({ state, candidate_name: candidate,
  position_applied_for: 'Pharmacist', referee_name: name });

test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable real Next/Django stack.');
test.beforeEach(() => {
  test.setTimeout(180_000);
  expect(process.env.E2E_SEEDED_REFEREES).toBe('1');
});

function capturedRequest(action) {
  const run = process.env.E2E_AUTH_RUN_ID;
  expect(run).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const file = resolve('.e2e/authenticated', `run-${run}`, '.env.referee-links.json');
  const stat = lstatSync(file);
  expect(stat.isFile() && !stat.isSymbolicLink()).toBe(true);
  if (process.platform !== 'win32') expect(stat.mode & 0o077).toBe(0);
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  expect(Object.keys(manifest).sort()).toEqual(['candidate_name', 'next_origin', 'requests', 'run_id', 'schema_version']);
  expect(manifest).toMatchObject({ schema_version: 1, run_id: run, next_origin: next(), candidate_name: candidate });
  expect(Object.keys(manifest.requests).sort()).toEqual(['decline', 'submit']);
  const row = manifest.requests[action];
  expect(Object.keys(row).sort()).toEqual(['decline_url', 'questionnaire_url', 'recipient', 'referee_name', 'request_id']);
  expect(row.request_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(row.recipient).toBe(`referee-${action}@browser-acceptance.example.test`);
  const questionnaire = new URL(row.questionnaire_url), decline = new URL(row.decline_url);
  expect(questionnaire.origin).toBe(next()); expect(decline.origin).toBe(next());
  expect(questionnaire.search + questionnaire.hash + decline.search + decline.hash).toBe('');
  const token = questionnaire.pathname.slice('/referee/questionnaire/'.length);
  expect(questionnaire.pathname).toBe(`/referee/questionnaire/${token}`);
  expect(decline.pathname).toBe(`/onboarding/referee-reject/${token}`);
  expect(token).toMatch(new RegExp(`^${row.request_id}:[A-Za-z0-9]+:[A-Za-z0-9_-]+$`));
  const contextPath = `/onboarding/submit-reference/${encodeURIComponent(token)}/`;
  const declinePath = `/onboarding/referee-reject/${encodeURIComponent(token)}/`;
  return { ...row, manifestPath: file, contextPath: `/api/platform${contextPath}`, declinePath: `/api/platform${declinePath}`,
    viteContextPath: `/api/v1${contextPath}`, viteDeclinePath: `/api/v1${declinePath}` };
}

const responseFor = (page, path, method = 'GET', origin = next()) => page.waitForResponse(response =>
  new URL(response.url()).origin === origin && new URL(response.url()).pathname === path && response.request().method() === method);
async function noSessionHeaders(response) {
  const headers = await response.request().allHeaders();
  expect(headers).not.toHaveProperty('authorization');
  expect(headers).not.toHaveProperty('cookie');
}
// All controls reach the real local backend; no route interception or direct DB writes.
async function realRequest(page, path, { body, method = 'GET', credentials = 'omit' } = {}) {
  return page.evaluate(async ({ path, body, method, credentials }) => {
    const response = await fetch(path, { method, credentials,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }, { path, body, method, credentials });
}

test('captured signed mail submits the real questionnaire without ambient account credentials and keeps the terminal receipt', async ({ page }, info) => {
  const invitation = capturedRequest('submit');
  expect(invitation.referee_name).toBe('Browser Submission Referee');
  const privatePath = '/@fs/' + invitation.manifestPath.replaceAll('\\', '/').replace(/^\//, '');
  const privateResponse = await page.request.get(new URL(privatePath, process.env.CT_SEEDED_VITE_ORIGIN).href);
  expect(privateResponse.status()).toBe(403);
  expect((await privateResponse.text()).includes(invitation.questionnaire_url)).toBe(false);
  // Retain an unrelated real login in this browser so omission of its cookies is meaningful.
  await page.goto(`${next()}/login?next=${encodeURIComponent('/marketplace')}`);
  await page.getByLabel('Email', { exact: true }).fill(process.env.CT_SEEDED_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
  const login = responseFor(page, '/api/platform/users/login/', 'POST');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  expect((await login).status()).toBe(200);
  await page.waitForURL(url => url.origin === next() && url.pathname === '/marketplace');
  expect((await page.context().cookies()).find(cookie => cookie.name === 'ct_refresh')?.httpOnly).toBe(true);

  const unsigned = await realRequest(page, `/api/platform/onboarding/submit-reference/${invitation.request_id}/`, { credentials: 'include' });
  expect(unsigned.status).toBe(403);
  expect(unsigned.body.detail).toBe('This request belongs to a different account.');
  expect(unsigned.body).not.toHaveProperty('candidate_name');

  const context = responseFor(page, invitation.contextPath);
  await page.goto(invitation.questionnaire_url + '?candidate_name=Forged&position_applied_for=Forged');
  await page.waitForURL(url => url.origin === next()
    && decodeURIComponent(url.pathname) === decodeURIComponent(new URL(invitation.questionnaire_url).pathname));
  const loaded = await context;
  expect(loaded.status()).toBe(200);
  expect(await loaded.json()).toEqual(expectedContext('Browser Submission Referee'));
  expect(loaded.headers()['cache-control']).toBe('private, no-store');
  await noSessionHeaders(loaded);
  // The existing auth shell and questionnaire both carry this title.
  await expect(page.getByRole('heading', { name: 'Reference questionnaire', exact: true }).last()).toBeVisible();
  await expect(page.getByRole('heading', { name: candidate, exact: true })).toBeVisible();
  await expect(page.getByLabel('Your name', { exact: true })).toHaveValue('Browser Submission Referee');

  const submissions = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === invitation.contextPath && request.method() === 'POST') submissions.push(request);
  });
  await page.getByRole('button', { name: 'Review response', exact: true }).click();
  await expect(page.getByText('Choose whether you would re-employ or recommend this candidate.', { exact: true })).toBeVisible();
  expect(submissions).toHaveLength(0);

  const fields = {
    'Your position': 'Supervising pharmacist', 'Relationship to candidate': 'Manager',
    'Period of association': 'Two synthetic training sessions', 'Contact phone (optional)': '0400000000',
    'Role and main responsibilities': 'Synthetic dispensary training',
    'Professionalism and work ethic': 'Synthetic professional conduct',
    'Strengths and areas for development': 'Synthetic training assessment',
    'Teamwork and communication': 'Synthetic teamwork assessment',
    'Response to feedback or conflict': 'Synthetic feedback assessment',
    'Safety or compliance incidents': 'No real incidents; synthetic acceptance data',
    'Explanation of recommendation': 'Synthetic recommendation with training reservations',
    'Additional comments': 'Synthetic browser acceptance only',
  };
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('radiogroup', { name: 'Reliability and punctuality', exact: true }).getByRole('radio', { name: 'Good', exact: true }).check();
  await page.getByRole('radiogroup', { name: 'Technical knowledge and skills', exact: true }).getByRole('radio', { name: 'Good', exact: true }).check();
  await page.getByLabel('I have conduct concerns to explain', { exact: true }).check();
  await page.getByLabel('Explanation of conduct concerns', { exact: true }).fill('Synthetic scenario only');
  await page.getByRole('radiogroup', { name: 'Safety and regulatory adherence', exact: true }).getByRole('radio', { name: 'Yes', exact: true }).check();
  await page.getByRole('radiogroup', { name: recommendation, exact: true }).getByRole('radio', { name: 'With reservations', exact: true }).check();
  await page.getByRole('button', { name: 'Review response', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your reference', exact: true })).toBeVisible();
  const pending = responseFor(page, invitation.contextPath, 'POST');
  await page.getByRole('button', { name: 'Send reference', exact: true }).click();
  const sent = await pending;
  expect(sent.status()).toBe(201);
  await noSessionHeaders(sent);
  const payload = sent.request().postDataJSON();
  expect(payload).toEqual({
    referee_name: 'Browser Submission Referee', referee_position: fields['Your position'],
    relationship_to_candidate: fields['Relationship to candidate'], association_period: fields['Period of association'],
    contact_details: '0400000000', role_and_responsibilities: fields['Role and main responsibilities'],
    reliability_rating: 'Good', professionalism_notes: fields['Professionalism and work ethic'], skills_rating: 'Good',
    skills_strengths_weaknesses: fields['Strengths and areas for development'], teamwork_communication_notes: fields['Teamwork and communication'],
    feedback_conflict_notes: fields['Response to feedback or conflict'], conduct_concerns: true, conduct_explanation: 'Synthetic scenario only',
    compliance_adherence: 'Yes', compliance_incidents: fields['Safety or compliance incidents'], would_rehire: 'with reservations',
    rehire_explanation: fields['Explanation of recommendation'], additional_comments: fields['Additional comments'],
  });
  expect(await sent.json()).toEqual(expectedContext('Browser Submission Referee', 'SUBMITTED'));
  await expect(page.getByRole('heading', { name: 'Reference submitted', exact: true })).toBeVisible();
  expect(submissions).toHaveLength(1);
  const replay = await realRequest(page, invitation.contextPath, { method: 'POST', body: payload });
  expect(replay).toEqual({ status: 200, body: expectedContext('Browser Submission Referee', 'SUBMITTED') });
  const changed = await realRequest(page, invitation.contextPath, { method: 'POST', body: { ...payload, would_rehire: 'no' } });
  expect(changed.status).toBe(400);
  expect(changed.body.detail).toBe('This reference request has already been answered.');
  const lateDecline = await realRequest(page, invitation.declinePath, { method: 'POST' });
  expect(lateDecline.status).toBe(200); expect(lateDecline.body.state).toBe('SUBMITTED');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reference submitted', exact: true })).toBeVisible();
  await expect(page.getByRole('alert').filter({ has: page.getByRole('heading', { name: 'Reference submitted', exact: true }) }))
    .toContainText('This request has already been answered. No further response is needed.');
  await expect(page.getByRole('button', { name: 'Send reference', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Your name', { exact: true })).toHaveCount(0);
  await info.attach('signed-submission-proof', { contentType: 'application/json', body: JSON.stringify({
    context: expectedContext('Browser Submission Referee', 'SUBMITTED'), response_fields: Object.keys(payload).sort(),
    first_status: 201, identical_replay_status: replay.status, changed_response_status: changed.status,
    unsigned_other_account_status: unsigned.status, ambient_cookie_omitted: true, private_manifest_http_status: privateResponse.status(),
  }) });
});

test('captured signed decline mail records one terminal decision and refuses a later questionnaire answer on phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const invitation = capturedRequest('decline');
  expect(invitation.referee_name).toBe('Browser Decline Referee');
  const context = responseFor(page, invitation.viteContextPath, 'GET', vite());
  await page.goto(invitation.decline_url);
  await page.waitForURL(url => url.origin === vite()
    && decodeURIComponent(url.pathname) === decodeURIComponent(new URL(invitation.decline_url).pathname));
  const loaded = await context;
  expect(loaded.status()).toBe(200);
  expect(await loaded.json()).toEqual(expectedContext('Browser Decline Referee'));
  await noSessionHeaders(loaded);
  await expect(page.getByRole('heading', { name: 'Decline reference request', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: candidate, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Decline to provide a reference', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your decision', exact: true })).toBeVisible();
  const pending = responseFor(page, invitation.viteDeclinePath, 'POST', vite());
  await page.getByRole('button', { name: 'Confirm decline', exact: true }).click();
  const declined = await pending;
  expect(declined.status()).toBe(200);
  await noSessionHeaders(declined);
  expect((await declined.json()).state).toBe('DECLINED');
  await expect(page.getByRole('heading', { name: 'Reference declined', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reference declined', exact: true })).toBeVisible();
  await expect(page.getByRole('alert').filter({ has: page.getByRole('heading', { name: 'Reference declined', exact: true }) }))
    .toContainText('This request has already been answered. No further response is needed.');
  await expect(page.getByRole('button', { name: 'Confirm decline', exact: true })).toHaveCount(0);
  await page.goto(invitation.questionnaire_url);
  await page.waitForURL(url => url.origin === next()
    && decodeURIComponent(url.pathname) === decodeURIComponent(new URL(invitation.questionnaire_url).pathname));
  await expect(page.getByRole('heading', { name: 'Reference declined', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review response', exact: true })).toHaveCount(0);
  const late = await realRequest(page, invitation.contextPath, { method: 'POST', body: { would_rehire: 'yes' } });
  expect(late.status).toBe(400);
  expect(late.body.detail).toBe('This reference request has already been answered.');
  const replay = await realRequest(page, invitation.declinePath, { method: 'POST' });
  expect(replay.status).toBe(200); expect(replay.body.state).toBe('DECLINED');
  expect(await realRequest(page, invitation.contextPath)).toEqual({ status: 200, body: expectedContext('Browser Decline Referee', 'DECLINED') });
  await info.attach('signed-decline-proof', { contentType: 'application/json', body: JSON.stringify({
    context: expectedContext('Browser Decline Referee', 'DECLINED'), identical_replay_status: replay.status,
    late_questionnaire_status: late.status, viewport: { width: 390, height: 844 },
  }) });
});
