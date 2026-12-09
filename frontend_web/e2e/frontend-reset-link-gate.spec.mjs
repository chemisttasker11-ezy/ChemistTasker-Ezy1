import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// Requires the isolated builds documented alongside this test. Every auth response
// is synthetic; the Next case crosses its real production proxy on loopback.
test.skip(process.env.CT_RUN_RESET_LINK_GATE !== '1', 'Requires isolated Vite and Next builds');
test.describe.configure({ mode: 'serial' });

const next = 'http://127.0.0.1:5531';
const vite = 'http://127.0.0.1:5532';
const uid = 'fixture-uid';
const token = 'synthetic-review-link';
const link = `/reset-password/${uid}/${token}/`;
const checkPath = '/users/password-reset-link-check/';
const confirmPath = '/users/password-reset-confirm/';
const requestPath = '/users/password-reset/';
const state = { checks: [], submissions: [], replies: [], confirmations: [], requests: [], requestReplies: [] };
let stub;

function clearFixtures() {
  for (const rows of Object.values(state)) rows.length = 0;
}

function fixture(path, method, headers, body) {
  const json = (status, value) => ({ status, value });
  if (path.endsWith(checkPath) && method === 'POST') {
    state.checks.push({ body, headers });
    return state.replies.shift() ?? json(200, { valid: true });
  }
  if (path.endsWith(confirmPath) && method === 'POST') {
    state.submissions.push({ body });
    return state.confirmations.shift() ?? json(200, { detail: 'Password has been reset.' });
  }
  if (path.endsWith(requestPath) && method === 'POST') {
    state.requests.push({ body, headers });
    return state.requestReplies.shift() ?? json(200, { detail: 'Synthetic generic acknowledgement.' });
  }
  if (path.endsWith('/users/logout/') && method === 'POST') return json(200, {});
  return json(401, { detail: 'Synthetic anonymous request.' });
}

test.beforeAll(async () => {
  stub = createServer(async (req, res) => {
    let raw = '';
    for await (const part of req) raw += part;
    const answer = fixture(new URL(req.url, next).pathname, req.method, req.headers, raw ? JSON.parse(raw) : null);
    res.writeHead(answer.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(answer.value));
  });
  await new Promise((resolve, reject) => stub.listen(5533, '127.0.0.1', resolve).once('error', reject));
});
test.afterAll(async () => {
  if (stub) await new Promise(resolve => { stub.close(resolve); stub.closeAllConnections(); });
});
test.beforeEach(() => clearFixtures());

async function isolate(page, origin) {
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (origin === vite && url.pathname.startsWith('/api/v1/')) {
      const answer = fixture(url.pathname, req.method(), req.headers(), req.postDataJSON());
      return route.fulfill({ status: answer.status, json: answer.value });
    }
    return route.continue();
  });
}

for (const [site, origin] of [['Vite', vite], ['Next', next]]) {
  test(`${site} withholds the password fields until validation and sends only one confirmation`, async ({page}) => {
    await isolate(page, origin);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route(`**${checkPath}`, async route => {
      await held;
      await route.fallback();
    });
    await page.goto(origin + link);
    await expect(page.getByText('Checking your link…')).toBeVisible();
    await expect(page.getByLabel('New Password', { exact: true })).toHaveCount(0);
    expect(state.submissions).toHaveLength(0);
    release();
    const form = page.getByLabel('New Password', { exact: true });
    await expect(form).toBeVisible();
    expect(state.checks).toHaveLength(1);
    expect(state.checks[0].body).toEqual({ uid, token });
    for (const name of ['cookie', 'authorization', 'referer']) {
      expect(state.checks[0].headers[name]).toBeUndefined();
    }
    await form.fill('DisposableNewPass924!');
    await page.getByLabel('Confirm New Password', { exact: true }).fill('DisposableNewPass924!');
    await page.locator('form').evaluate(element => { element.requestSubmit(); element.requestSubmit(); });
    await expect(page).toHaveURL(/\/login(?:\/|$)/);
    expect(state.submissions).toHaveLength(1);
    expect(state.submissions[0].body).toEqual({
      uid, token, new_password1: 'DisposableNewPass924!', new_password2: 'DisposableNewPass924!',
    });
  });

  test(`${site} distinguishes rate limits and an unavailable link without revealing account or invitation status`, async ({page}) => {
    await page.setViewportSize({ width: 390, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await isolate(page, origin);
    state.replies.push({ status: 429, value: { detail: 'Synthetic throttle' } }, { status: 200, value: { valid: false } });
    await page.goto(origin + link);
    await expect(page.getByText('Too many link checks. Wait a moment, then try again.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a new reset link' })).toHaveCount(0);
    await expect(page.getByLabel('New Password', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('This link is no longer available.')).toBeVisible();
    await expect(page.getByText(/ask the person who invited you for a fresh invitation/)).toBeVisible();
    const recovery = page.getByRole('link', { name: 'Request a new reset link' });
    await expect(recovery).toHaveAttribute('href', '/password-reset');
    const evidence = process.env.CT_RESET_LINK_EVIDENCE_DIR;
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await recovery.focus();
      await page.screenshot({ path: join(evidence, `${site.toLowerCase()}-invalid-link-390.png`), animations: 'disabled' });
    }
    await recovery.click();
    await expect(page).toHaveURL(/\/password-reset(?:\/|$)/);
    expect(state.checks.map(check => check.body)).toEqual([{ uid, token }, { uid, token }]);
    expect(state.submissions).toHaveLength(0);
  });

  test(`${site} returns to recovery if the valid check no longer holds at confirmation`, async ({page}) => {
    await isolate(page, origin);
    state.confirmations.push({ status: 400, value: { detail: 'Invalid or expired token.' } });
    await page.goto(origin + link);
    await page.getByLabel('New Password', { exact: true }).fill('DisposableNewPass924!');
    await page.getByLabel('Confirm New Password', { exact: true }).fill('DisposableNewPass924!');
    await page.getByRole('button', { name: /^(?:reset|set new) password$/i }).click();
    await expect(page.getByText('This link is no longer available.')).toBeVisible();
    await expect(page.getByLabel('New Password', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Request a new reset link' })).toBeVisible();
    expect(state.checks).toHaveLength(1);
    expect(state.submissions).toHaveLength(1);
  });
}

test('Next follows an expired reset link through a fresh request and back to sign in', async ({ page }) => {
  const email = 'reset-journey@example.invalid';
  state.replies.push({ status: 200, value: { valid: false } });
  state.requestReplies.push({ status: 503, value: { detail: 'Synthetic temporary failure.' } });
  await page.setViewportSize({ width: 320, height: 850 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await isolate(page, next);
  await page.goto(next + link);
  await expect(page.getByText('This link is no longer available.')).toBeVisible();
  const newLink = page.getByRole('link', { name: 'Request a new reset link' });
  const requestPage = page.waitForRequest(request =>
    request.isNavigationRequest() && request.url() === next + '/password-reset');
  await newLink.focus();
  await page.keyboard.press('Enter');
  expect((await (await requestPage).allHeaders()).referer).toBeUndefined();
  await expect(page).toHaveURL(next + '/password-reset');
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();

  const emailField = page.getByRole('textbox', { name: 'Email' });
  const send = page.getByRole('button', { name: 'Send Reset Link' });
  await emailField.fill(email);
  await send.click();
  await expect(page.getByText('We couldn’t request a reset link. Try again in a moment.')).toBeVisible();
  await expect(emailField).toHaveValue(email);
  expect(state.requests.map(request => request.body)).toEqual([{ email }]);

  await send.click();
  await expect(page.getByRole('status')).toContainText('If this email is registered, check your inbox or junk folder for a reset link.');
  expect(state.requests.map(request => request.body)).toEqual([{ email }, { email }]);
  for (const request of state.requests) {
    const referer = request.headers.referer ?? '';
    expect(referer).not.toContain(uid);
    expect(referer).not.toContain(token);
    expect(request.headers.authorization).toBeUndefined();
  }
  const horizontalOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth);
  expect(horizontalOverflow).toBe(false);
  const back = page.getByRole('link', { name: 'Back to sign in' });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(next + '/login');
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
  expect(state.checks.map(check => check.body)).toEqual([{ uid, token }]);
  expect(state.submissions).toHaveLength(0);
});
