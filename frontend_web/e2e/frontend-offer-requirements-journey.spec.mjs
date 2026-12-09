import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const offer = 18;
const target = '/dashboard/offer-requirements/' + offer;
const detail = '/api/v1/shift-offers/' + offer + '/requirements/';
const review = '/api/v1/shift-offers/' + offer + '/review-requirements/';
const reviewedAt = '2026-12-03T10:11:00Z';
const privateWorker = 'Fixture authorised worker';
const unrelatedWorker = 'Fixture unrelated private worker';
const baseRow = {
  offer_id: offer, shift_id: 4, worker_name: privateWorker, worker_role: 'PHARMACIST',
  status: 'PENDING', version: 3, created_at: '2026-12-02T10:11:00Z', reviewed_at: null, declined_at: null,
  requirements: [{ code: 'vaccination', mode: 'PROFILE', label: 'Vaccination', profile_section: 'skills', met: false, state: 'missing' }],
  options: [], can_manage: false, can_edit: false, can_review: true, can_decline: true, edit_blocked_reason: null,
};
const initialReview = page => page.getByRole('button', { name: 'I have reviewed these requirements', exact: true });

async function mock(page, baseURL, { scenario, user = roleUsers.pharmacist }) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Synthetic offer requirements require loopback.');
  const reads = [], posts = [], unexpected = [];
  let saved = null;
  let deny = false;
  let evidenceUpdated = false;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  await installApiFixture(page, user, async (route, { method, path }) => {
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (path.endsWith('/users/csrf/')) return json(route, { csrfToken: 'ct-offer-fixture-only' });
    if (path.endsWith('/users/token/refresh/')) return json(route, { access: 'ct-offer-fixture-only' });
    if (!['GET', 'HEAD'].includes(method) && (method !== 'POST' || path !== review)) {
      unexpected.push([method, path]);
      return json(route, { detail: 'Only the exact synthetic review action is enabled.' }, 405);
    }
    if (method === 'GET' && path === detail) {
      reads.push(path);
      if (scenario === 'initial-unavailable' && reads.length === 1) return json(route, { detail: 'Booking requirements could not be loaded. Try again.' }, 503);
      if (deny) return json(route, { detail: 'You do not have access to these booking requirements.' }, 403);
      if (scenario === 'mismatched-detail') return json(route, { ...baseRow, offer_id: 72, shift_id: 90, worker_name: unrelatedWorker });
      const version = scenario === 'stale-version' && reads.length > 1 ? 4 : 3;
      return json(route, saved || {
        ...baseRow, version, requirements: evidenceUpdated
          ? baseRow.requirements.map(item => ({ ...item, met: true, state: 'met' }))
          : baseRow.requirements,
      });
    }
    if (method === 'POST' && path === review) {
      const body = route.request().postDataJSON();
      posts.push(body);
      const expectedVersion = scenario === 'stale-version' ? 4 : 3;
      if (body.version !== expectedVersion || saved) return json(route, { detail: 'Wrong version or repeated review.' }, 409);
      saved = { ...baseRow, version: expectedVersion, reviewed_at: reviewedAt, can_review: false };
      return scenario === 'lost-review-response'
        ? json(route, { detail: 'Synthetic response unavailable after saved review.' }, 503)
        : json(route, saved);
    }
    if (path.startsWith('/api/v1/shift-offers/')) {
      unexpected.push([method, path]);
      return json(route, { detail: 'Unexpected offer identity.' }, 404);
    }
  });
  return {
    reads, posts, unexpected,
    revoke: () => { deny = true; },
    updateEvidenceFixture: () => { evidenceUpdated = true; },
  };
}

test('worker retries an unavailable exact offer, reviews the current requirements, and sees the saved version after reload', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const events = await mock(page, baseURL, { scenario: 'initial-unavailable' });
  await page.goto(target);
  await expect(page.getByRole('heading', { name: 'Booking requirements', exact: true })).toBeVisible();
  await expect(page.getByText('Booking requirements could not be loaded. Try again.', { exact: true })).toBeVisible();
  await expect(page.getByText(/status 503/i)).toHaveCount(0);
  await expect(initialReview(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Refresh requirements', exact: true }).press('Enter');
  await expect(page.getByText('Offer #18 · ' + privateWorker, { exact: true })).toBeVisible();
  await expect(page.getByText('Needs attention', { exact: true })).toBeVisible();
  await initialReview(page).press('Enter');
  await expect(page.getByText('Requirements reviewed. Any missing evidence must be completed before final confirmation.', { exact: true })).toBeVisible();
  await expect(initialReview(page)).toBeDisabled();
  expect(events.posts).toEqual([{ version: 3 }]);
  await page.reload();
  await expect(page.getByText('Requirements version 3 · Worker has reviewed this version.', { exact: true })).toBeVisible();
  await expect(page.getByText('Needs attention', { exact: true })).toBeVisible();
  await expect(initialReview(page)).toBeDisabled();
  await expect(page).toHaveURL(new RegExp(target + '$'));
  expect(events.posts).toEqual([{ version: 3 }]);
  expect(events.reads.length).toBeGreaterThanOrEqual(4);
  expect(events.unexpected).toEqual([]);
});

test('a changed private offer version requires a fresh explicit review without silently writing the stale version', async ({ page, baseURL }) => {
  const events = await mock(page, baseURL, { scenario: 'stale-version' });
  await page.goto(target);
  await expect(page.getByText('Requirements version 3 · Worker review pending.', { exact: true })).toBeVisible();
  await initialReview(page).click();
  await expect(page.getByText('The pharmacy changed these requirements. Review the latest version before continuing.', { exact: true })).toBeVisible();
  await expect(page.getByText('Requirements version 4 · Worker review pending.', { exact: true })).toBeVisible();
  expect(events.posts).toEqual([]);
  await initialReview(page).click();
  await expect(page.getByText('Requirements version 4 · Worker has reviewed this version.', { exact: true })).toBeVisible();
  expect(events.posts).toEqual([{ version: 4 }]);
  expect(events.unexpected).toEqual([]);
});

test('retry after an uncertain successful review reads back the saved exact offer without another write', async ({ page, baseURL }) => {
  const events = await mock(page, baseURL, { scenario: 'lost-review-response' });
  await page.goto(target);
  await expect(initialReview(page)).toBeEnabled();
  await initialReview(page).click();
  await expect(page.getByText('The result is not confirmed. Retry the same action to check its outcome.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Decline offer', exact: true })).toBeDisabled();
  const readsBeforeRetry = events.reads.length;
  expect(events.posts).toEqual([{ version: 3 }]);
  await page.getByRole('button', { name: 'Retry review', exact: true }).click();
  await expect(page.getByText('Requirements version 3 · Worker has reviewed this version.', { exact: true })).toBeVisible();
  expect(events.reads.length).toBeGreaterThan(readsBeforeRetry);
  expect(events.posts).toEqual([{ version: 3 }]);
  expect(events.unexpected).toEqual([]);
});

test('an authorised worker who loses access sees no retained offer identity, review, or evidence action', async ({ page, baseURL }) => {
  const events = await mock(page, baseURL, { scenario: 'revoked' });
  await page.goto(target);
  await expect(page.getByText('Offer #18 · ' + privateWorker, { exact: true })).toBeVisible();
  events.revoke();
  await page.getByRole('button', { name: 'Refresh evidence and status', exact: true }).click();
  await expect(page.getByText('This offer is no longer available to you.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh requirements', exact: true })).toHaveCount(0);
  await expect(page.getByText(privateWorker)).toHaveCount(0);
  await expect(page.getByText('Vaccination · Shown in profile')).toHaveCount(0);
  await expect(initialReview(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Update Vaccination', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Go to Alerts', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/alerts$/);
  await expect(page.getByRole('heading', { name: 'Alerts', exact: true })).toBeVisible();
  expect(events.posts).toEqual([]);
  expect(events.unexpected).toEqual([]);
});

test('a mismatched response cannot show another offer or expose review actions', async ({ page, baseURL }) => {
  const events = await mock(page, baseURL, { scenario: 'mismatched-detail' });
  await page.goto(target);
  await expect(page.getByText('The offer scope changed. Refresh before continuing.', { exact: true })).toBeVisible();
  await expect(page.getByText(unrelatedWorker)).toHaveCount(0);
  await expect(initialReview(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh requirements', exact: true })).toBeEnabled();
  expect(events.posts).toEqual([]);
  expect(events.unexpected).toEqual([]);
});

test('worker opens the role-scoped evidence editor and can refresh the same offer after returning', async ({ page, baseURL }) => {
  const events = await mock(page, baseURL, { scenario: 'profile-return' });
  await page.goto(target);
  await expect(initialReview(page)).toBeEnabled();
  const readsBeforeProfile = events.reads.length;
  await page.getByRole('button', { name: 'Update Vaccination', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/onboarding\/pharmacist\?step=skills$/);
  expect(events.reads.length).toBeGreaterThan(readsBeforeProfile);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(target + '$'));
  await expect(page.getByText('Offer #18 · ' + privateWorker, { exact: true })).toBeVisible();
  await expect(page.getByText('Needs attention', { exact: true })).toBeVisible();
  const readsBeforeRefresh = events.reads.length;
  events.updateEvidenceFixture();
  await page.getByRole('button', { name: 'Refresh evidence and status', exact: true }).press('Enter');
  await expect(page.getByText('Ready', { exact: true })).toBeVisible();
  await expect(initialReview(page)).toBeEnabled();
  expect(events.reads.length).toBeGreaterThan(readsBeforeRefresh);
  expect(events.posts).toEqual([]);
  expect(events.unexpected).toEqual([]);
});


test('malformed offer links have a safe Alerts exit without loading a different offer', async ({ page, baseURL }) => {
  const events = await mock(page, baseURL, { scenario: 'invalid-id' });
  await page.goto('/dashboard/offer-requirements/018');
  await expect(page.getByText('Open a current offer or its booking requirements alert.', { exact: true })).toBeVisible();
  expect(events.reads).toEqual([]);
  await page.getByRole('button', { name: 'Go to Alerts', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/dashboard\/alerts$/);
  await expect(page.getByRole('heading', { name: 'Alerts', exact: true })).toBeVisible();
  expect(events.posts).toEqual([]);
  expect(events.unexpected).toEqual([]);
});
