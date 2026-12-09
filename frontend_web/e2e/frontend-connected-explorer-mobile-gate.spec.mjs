import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.CT_RUN_CONNECTED_EXPLORER !== '1', 'Requires isolated production Next, Vite and synthetic API on loopback');

const origin = 'http://127.0.0.1:5471';
const account = {
  id: 46891, email: 'explorer-fixture@example.invalid', role: 'EXPLORER',
  first_name: 'Taylor', last_name: 'Fixture', username: 'taylor-fixture',
  mobile_number: '0491570006', is_mobile_verified: false, memberships: [],
  pharmacies: [], admin_assignments: [],
};
const password = 'only-a-local-fixture';
const csrf = 'only-a-local-csrf-fixture';
const token = 'synthetic-access-in-memory';
const otp = '000111';
const cookieName = 'ct_explorer_journey_fixture';
const proof = 'Start exploring pharmacy opportunities at your own pace.';
const empty = { results: [], count: 0, next: null, previous: null };
const endpoint = '/api/v1/users/mobile/';
let api;
const state = { session: '', issued: false, verified: false, calls: [], hold: null };
const respond = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
};
const profile = () => ({ ...account, is_mobile_verified: state.verified });

async function payload(req) {
  const chunks = [];
  let count = 0;
  for await (const item of req) {
    count += item.length;
    if (count > 4096) throw Error('Unexpected fixture body size');
    chunks.push(item);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

test.beforeAll(async () => {
  api = createServer(async (req, res) => {
    const path = new URL(req.url, origin).pathname;
    const method = req.method;
    const signed = (req.headers.cookie || '').split(/;\s*/).includes(`${cookieName}=${state.session}`);
    const row = { path, method, signed, verified: state.verified };
    state.calls.push(row);
    try {
      if (method === 'GET' && path === '/api/v1/users/csrf/') return respond(res, 200, { csrfToken: csrf });
      if (method === 'GET' && path === '/api/v1/users/me/') return signed
        ? respond(res, 200, profile()) : respond(res, 401, { detail: 'No synthetic session' });
      if (method === 'POST' && path === '/api/v1/users/token/refresh/') return signed
        ? respond(res, 200, { access: token }) : respond(res, 401, { detail: 'No synthetic session' });
      if (method === 'POST' && path === '/api/v1/users/login/') {
        const body = await payload(req);
        row.outcome = !signed && body.email === account.email && body.password === password
          && req.headers['x-csrftoken'] === csrf && req.headers.origin === origin ? 'authenticated' : 'refused';
        return row.outcome === 'authenticated'
          ? respond(res, 200, { access: token, user: profile() },
            { 'set-cookie': `${cookieName}=${state.session}; HttpOnly; SameSite=Lax; Path=/` })
          : respond(res, 400, { detail: 'Fixture sign-in mismatch' });
      }
      if (method === 'POST' && [endpoint + 'request-otp/', endpoint + 'verify-otp/'].includes(path)) {
        if (!signed || req.headers.origin !== origin || state.verified
          || (req.headers.authorization !== `Bearer ${token}` && req.headers['x-csrftoken'] !== csrf)) {
          row.outcome = 'refused';
          return respond(res, 403, { detail: 'Fixture authority mismatch' });
        }
        const body = await payload(req);
        if (path === endpoint + 'request-otp/') {
          row.outcome = !state.issued && body.mobile_number === account.mobile_number && body.username === account.username
            && body.first_name === account.first_name && body.last_name === account.last_name ? 'issued' : 'refused';
          if (row.outcome === 'refused') return respond(res, 400, { detail: 'Fixture identity mismatch' });
          state.issued = true;
          // Do not return debug_otp or call a message provider. Playwright enters synthetic digits.
          return respond(res, 200, { detail: 'Synthetic code issued' });
        }
        if (!state.issued) { row.outcome = 'refused'; return respond(res, 409, { detail: 'Fixture code not issued' }); }
        if (body.otp !== otp) {
          row.outcome = 'invalid';
          return respond(res, 400, { error: 'Invalid OTP' });
        }
        row.outcome = 'pending';
        if (state.hold) await state.hold;
        row.outcome = 'verified';
        state.verified = true;
        return respond(res, 200, { detail: 'Mobile verified', user: profile(), access: token });
      }
      if (method === 'GET' && path === '/api/v1/dashboard/explorer/') return signed && state.verified
        ? respond(res, 200, { message: proof, community_shifts_count: 7, shifts: [], recommended_shifts: [], activity: [] })
        : respond(res, 403, { detail: 'Fixture workspace not verified' });
      if (method === 'POST' && path === '/api/v1/users/ws-ticket/') return respond(res, 404, { detail: 'No fixture socket' });
      if (method === 'GET' && path.startsWith('/api/v1/')) return signed
        ? respond(res, 200, empty) : respond(res, 401, { detail: 'No synthetic session' });
      row.outcome = 'refused';
      return respond(res, 405, { detail: 'Unrelated fixture writes are not allowed' });
    } catch {
      row.outcome = 'refused';
      return respond(res, 400, { detail: 'Invalid fixture request' });
    }
  });
  await new Promise((resolve, reject) => api.listen(5473, '127.0.0.1', resolve).once('error', reject));
});
test.afterAll(async () => {
  if (api) await new Promise(resolve => { api.close(resolve); api.closeAllConnections(); });
});
test.beforeEach(() => {
  Object.assign(state, { session: randomBytes(14).toString('hex'), issued: false, verified: false, calls: [], hold: null });
});

test.afterEach(async ({}, info) => {
  await info.attach('fixture-transport-audit', { body: JSON.stringify(state.calls, null, 2), contentType: 'application/json' });
});

async function capture(page, name) {
  const dir = process.env.CT_CONNECTED_EXPLORER_EVIDENCE_DIR;
  await page.evaluate(() => document.fonts.ready);
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' });
}

for (const width of [320, 1440]) {
  test(`Explorer stays on mobile verification until accepted, then opens actual Vite workspace at ${width}px`, async ({ page, context }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 850 : 960 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(font => {
      document.documentElement.style.fontSize = `${font}%`;
      localStorage.setItem('ct-theme-mode', 'light');
    }, width === 320 ? 140 : 100);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.routeWebSocket('**/*', socket => socket.close());
    const documents = [];
    const assets = [];
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (response.request().resourceType() === 'document') documents.push(path);
      if (/^\/js\/.*\.js$/.test(path) && response.ok()) assets.push(path);
    });
    await page.goto(origin + '/dashboard');
    await expect(page).toHaveURL(url => url.origin === origin && url.pathname === '/login'
      && url.searchParams.get('next') === '/dashboard');
    const login = page.locator('.ct-auth-shell');
    await login.getByRole('textbox', { name: 'Email', exact: true }).fill(account.email);
    await login.getByLabel('Password', { exact: true }).fill(password);
    await login.getByRole('button', { name: 'Login', exact: true }).press('Enter');
    await expect(page).toHaveURL(origin + '/mobile-verify');
    await expect(page.getByRole('heading', { name: 'Verify your mobile' })).toBeVisible();
    expect(state.calls.filter(call => call.path.startsWith('/api/v1/dashboard/'))).toEqual([]);
    await expect(page.getByRole('button', { name: 'Send Code', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Send Code', exact: true }).press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'We sent a code to your mobile.' })).toBeVisible();
    const field = page.getByRole('textbox', { name: /^Verification code/ });
    const submit = page.getByRole('button', { name: 'Verify mobile' });
    await field.fill('101010');
    await submit.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'Invalid OTP' })).toBeVisible();
    await expect(field).toHaveValue('101010');
    expect(state.calls.filter(call => call.path.startsWith('/api/v1/dashboard/'))).toEqual([]);
    await capture(page, `j01-mobile-invalid-${width}`);

    let release;
    state.hold = new Promise(resolve => { release = resolve; });
    try {
      await field.fill(otp);
      await submit.press('Enter');
      await expect.poll(() => state.calls.filter(row => row.outcome === 'pending').length).toBe(1);
      await expect(page).toHaveURL(origin + '/mobile-verify');
      await field.press('Enter');
      expect(state.calls.filter(row => row.path === endpoint + 'verify-otp/')).toHaveLength(2);
      expect(state.calls.filter(call => call.path.startsWith('/api/v1/dashboard/'))).toEqual([]);
    } finally {
      release();
    }

    await expect(page).toHaveURL(origin + '/dashboard/explorer/overview');
    await expect(page.getByText(proof, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Browse opportunities' })).toBeVisible();
    await expect.poll(() => assets.length).toBeGreaterThan(0);
    expect(documents[0]).toBe('/dashboard');
    expect(documents).toContain('/login');
    expect(documents.at(-1)).toBe('/dashboard/explorer/overview');
    expect(state.calls.filter(row => row.path.startsWith('/api/v1/dashboard/'))
      .every(row => row.path === '/api/v1/dashboard/explorer/' && row.signed && row.verified)).toBe(true);
    expect(state.calls.some(row => row.path === '/api/v1/dashboard/explorer/' && row.verified)).toBe(true);
    expect(state.calls.filter(row => row.outcome).map(row => row.outcome)).toEqual(['authenticated', 'issued', 'invalid', 'verified']);
    expect((await context.cookies(origin)).find(cookie => cookie.name === cookieName)).toMatchObject({ httpOnly: true });
    expect(await page.evaluate(() => [localStorage, sessionStorage].every(storage =>
      !storage.getItem('ct_access') && !storage.getItem('ct_refresh') && !storage.getItem('ct:return-to')))).toBe(true);

    const metrics = page.getByRole('region', { name: 'Key figures' });
    const opportunities = metrics.getByText('Public Opportunities', { exact: true });
    await expect(opportunities).toBeVisible();
    await expect(opportunities.locator('xpath=..').getByText('7', { exact: true })).toBeVisible();
    const metricLayout = await metrics.evaluate(strip => {
      const tiles = [...strip.children].map(tile => tile.getBoundingClientRect());
      const clipping = [...strip.querySelectorAll('p')].some(p => p.scrollWidth > p.clientWidth + 1);
      const longWordSplit = [...strip.querySelectorAll('p')].some(p => [...p.childNodes].some(node => {
        if (node.nodeType !== Node.TEXT_NODE) return false;
        for (const match of node.textContent.matchAll(/\b(?:Opportunities|committed)\b/gi)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          if (range.getClientRects().length !== 1) return true;
        }
        return false;
      }));
      return {
        columns: new Set(tiles.map(tile => Math.round(tile.left))).size,
        clipping,
        longWordSplit,
        iconCount: strip.querySelectorAll('svg').length,
      };
    });
    expect(metricLayout).toEqual({ columns: width === 320 ? 1 : 4, clipping: false, longWordSplit: false, iconCount: 4 });
    await capture(page, `j01-explorer-arrival-${width}`);
    if (process.env.CT_CONNECTED_EXPLORER_EVIDENCE_DIR) {
      await metrics.screenshot({ path: join(process.env.CT_CONNECTED_EXPLORER_EVIDENCE_DIR,
        `j01-explorer-metrics-${width}.png`), animations: 'disabled' });
    }
    await page.reload();
    await expect(page.getByText(proof, { exact: true })).toBeVisible();
    await capture(page, `j01-explorer-reload-${width}`);
    expect(state.calls.filter(row => row.outcome).map(row => row.outcome)).toEqual(['authenticated', 'issued', 'invalid', 'verified']);
    await info.attach('fixture-method-path-status-only', {
      body: JSON.stringify({ documents, assets, calls: state.calls }, null, 2), contentType: 'application/json',
    });
  });
}
