import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.CT_RUN_OTP_RECOVERY !== '1', 'Requires isolated production Next and a synthetic API on loopback');

const origin = new URL(process.env.CT_OTP_ORIGIN || 'http://127.0.0.1:5113');
const apiPort = Number(process.env.CT_OTP_API_PORT || 5114);
const baseline = process.env.CT_OTP_BASELINE === '1';
const evidence = process.env.CT_OTP_EVIDENCE;
const axePath = process.env.CT_AXE_SCRIPT;
const board = '/shifts/public-board?organization=301#public-content';
const entry = '/otp-verify?' + new URLSearchParams({ next: board });
const email = 'onboarding-fixture@example.invalid';
const password = 'local-fixture-password-not-a-credential';
const csrf = 'local-fixture-csrf';
const sessionId = randomBytes(12).toString('hex');
const account = { id: 46812, email, first_name: 'Jay', last_name: 'Fixture', role: 'PHARMACIST',
  is_mobile_verified: true, is_otp_verified: true, memberships: [], pharmacies: [], admin_assignments: [] };
const empty = { count: 0, next: null, previous: null, results: [] };
const verify = '/api/v1/users/verify-otp/';
const login = '/api/v1/users/login/';
const list = '/api/v1/public-job-board/';
const csrfPath = '/api/v1/users/csrf/';
let fixture, writes, boardReads, refused, result, verified, release, held;

function json(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

test.beforeAll(async () => {
  expect(origin.protocol).toBe('http:');
  expect(origin.hostname).toBe('127.0.0.1');
  expect(origin.pathname).toBe('/');
  expect(Number.isInteger(apiPort) && apiPort > 0 && apiPort < 65536).toBe(true);
  fixture = createServer(async (req, res) => {
    const request = new URL(req.url, origin);
    const path = request.pathname;
    const active = (req.headers.cookie || '').split(/;\s*/).includes('ct_otp_fixture=' + sessionId);
    if (req.method === 'GET' && path === csrfPath) return json(res, 200, { csrfToken: csrf });
    if (req.method === 'GET' && path === '/api/v1/users/me/') {
      return active ? json(res, 200, account) : json(res, 401, { detail: 'Not signed in' });
    }
    if (req.method === 'POST' && path === '/api/v1/users/token/refresh/') {
      return active ? json(res, 200, { access: 'local-synthetic-access' }) : json(res, 401, { detail: 'Not signed in' });
    }
    if (req.method === 'GET' && path === list) {
      boardReads.push({ scope: request.searchParams.get('organization'), signedIn: active });
      return json(res, 200, empty);
    }
    if (['GET', 'HEAD'].includes(req.method)) return json(res, 200, empty);
    if (req.method !== 'POST' || ![verify, login].includes(path)) {
      refused.push(path);
      return json(res, 405, { detail: 'Fixture rejects unrelated writes' });
    }
    let input;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) return json(res, 413, { detail: 'Oversized synthetic input' });
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return json(res, 400, { detail: 'Invalid synthetic input' });
    }
    const allowed = input.email === email && req.headers.origin === origin.origin && req.headers['x-csrftoken'] === csrf;
    writes.push({ path, allowed, signedIn: active });
    if (!allowed) return json(res, 400, { detail: 'Incorrect synthetic request' });
    if (path === verify) {
      if (result === 'invalid' || input.otp !== '246810') return json(res, 400, { detail: 'Invalid or expired verification code.' });
      if (result === 'unavailable' || result === 'unconfirmed-accepted') {
        if (result === 'unconfirmed-accepted') verified = true;
        else await held;
        return json(res, 503, { detail: 'The platform service is unavailable. Please try again.' });
      }
      verified = true;
      return json(res, 200, { detail: 'Email verified.' });
    }
    if (!verified || input.password !== password) return json(res, 401, { detail: 'No verified synthetic identity' });
    return json(res, 200, { access: 'local-synthetic-access', user: account }, {
      'set-cookie': 'ct_otp_fixture=' + sessionId + '; HttpOnly; SameSite=Lax; Path=/',
    });
  });
  await new Promise((resolve, reject) => fixture.listen(apiPort, '127.0.0.1', resolve).once('error', reject));
});
test.beforeEach(async ({ page }) => {
  writes = []; boardReads = []; refused = []; result = 'invalid'; verified = false;
  held = new Promise(unblock => { release = unblock; });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
});
test.afterEach(() => { release(); expect(refused).toEqual([]); });
test.afterAll(async () => {
  if (fixture) await new Promise(resolve => { fixture.close(resolve); fixture.closeAllConnections(); });
});

async function capture(page, name) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled', fullPage: true });
}

for (const width of [320, 1440]) test('reopened OTP can retry and return through real sign-in to scoped shifts at ' + width, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.addInitScript(size => {
    if (size === 320) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '140%'; });
  }, width);
  await page.goto(new URL(entry, origin).href);
  const shell = page.locator('.ct-auth-shell');
  const address = shell.getByRole('textbox', { name: 'Email' });
  const code = shell.getByRole('textbox', { name: 'Verification code' });
  const submit = shell.getByRole('button', { name: 'Verify', exact: true });
  const back = shell.getByRole('link', { name: 'Login', exact: true });
  const signIn = '/login?' + new URLSearchParams({ next: board });
  await expect(address).toHaveValue('');
  await expect(back).toHaveAttribute('href', signIn);
  await capture(page, 'idle-' + width);
  await address.fill(email);
  await code.fill('135791');
  await submit.press('Enter');
  await expect(shell.getByRole('alert')).toHaveText('Invalid or expired verification code.');
  await expect(code).toHaveValue('135791');
  await expect(back).toBeVisible();

  result = 'unavailable';
  await code.fill('246810');
  await submit.press('Enter');
  await expect.poll(() => writes.length).toBe(2);
  await expect(shell.locator('button[type=submit]')).toBeDisabled();
  await code.press('Enter');
  expect(writes.map(x => x.path)).toEqual([verify, verify]);
  expect(boardReads).toEqual([]);
  release();
  if (baseline) await expect(shell.getByRole('alert')).toHaveText('Verification failed. Please check your code.');
  else {
    const outage = shell.getByRole('alert');
    await expect(outage).toContainText('We couldn’t confirm your email');
    await expect(outage.getByRole('link', { name: 'sign in', exact: true })).toHaveAttribute('href', signIn);
    await expect(outage.getByRole('link', { name: 'sign in', exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(address).toHaveValue(email);
  await expect(code).toHaveValue('246810');
  await expect(submit).toBeEnabled();
  await expect(back).toHaveAttribute('href', signIn);
  await capture(page, 'unavailable-' + width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  if (!baseline && axePath && width === 320) {
    await page.addScriptTag({ path: axePath });
    expect(await shell.evaluate(async element => (await window.axe.run(element, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'],
    })).violations.map(item => item.id))).toEqual([]);
    expect((await submit.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }

  result = 'ready';
  await submit.press('Enter');
  await expect(shell.getByRole('status')).toContainText('Verification successful');
  if (!baseline) {
    await expect(shell.locator('button[type=submit]')).toBeDisabled();
    await code.press('Enter');
  }
  await expect(page).toHaveURL(url => url.pathname + url.search === signIn);
  expect(new URL(page.url()).searchParams.has('email')).toBe(false);
  expect(writes.map(x => x.path)).toEqual([verify, verify, verify]);
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname + url.search + url.hash === board);
  await expect(page.getByRole('heading', { name: 'Locum shifts and pharmacy jobs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No public shifts right now', exact: true })).toBeVisible();
  await expect.poll(() => boardReads.length).toBeGreaterThan(0);
  expect(boardReads.every(x => x.scope === '301' && x.signedIn)).toBe(true);
  expect(writes).toEqual([verify, verify, verify, login].map(path => ({ path, allowed: true, signedIn: false })));
  const cookies = await context.cookies(origin.origin);
  expect(cookies.some(cookie => cookie.name === 'ct_otp_fixture' && cookie.httpOnly)).toBe(true);
});

test('ambiguous response after acceptance can take the real sign-in escape without another code', async ({ page }) => {
  test.skip(baseline, 'The old error did not tell the visitor that they may already be verified');
  result = 'unconfirmed-accepted';
  await page.goto(new URL(entry, origin).href);
  const shell = page.locator('.ct-auth-shell');
  await shell.getByRole('textbox', { name: 'Email' }).fill(email);
  await shell.getByRole('textbox', { name: 'Verification code' }).fill('246810');
  await shell.getByRole('button', { name: 'Verify', exact: true }).press('Enter');
  await expect(shell.getByRole('alert')).toContainText('sign in if you’ve already verified it');
  await shell.getByRole('alert').getByRole('link', { name: 'sign in', exact: true }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === board);
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).press('Enter');
  await expect(page).toHaveURL(url => url.pathname + url.search + url.hash === board);
  await expect(page.getByRole('heading', { name: 'No public shifts right now', exact: true })).toBeVisible();
  await expect.poll(() => boardReads.length).toBeGreaterThan(0);
  expect(boardReads.every(read => read.scope === '301' && read.signedIn)).toBe(true);
  expect(writes).toEqual([verify, login].map(path => ({ path, allowed: true, signedIn: false })));
});
