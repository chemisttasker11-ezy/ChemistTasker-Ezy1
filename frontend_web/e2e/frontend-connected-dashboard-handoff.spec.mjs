import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';

test.skip(process.env.CT_RUN_CONNECTED_DASHBOARD !== '1', 'Requires isolated production Next and Vite on loopback');
test.describe.configure({ mode: 'serial' });

function localOrigin(value, fallback) {
  const url = new URL(value || fallback);
  if (url.origin !== url.href.replace(/\/$/, '') || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) {
    throw new Error('Connected fixture requires a bare HTTP loopback origin with an explicit port.');
  }
  return url.origin;
}

const nextOrigin = localOrigin(process.env.CT_CONNECTED_NEXT_ORIGIN, 'http://127.0.0.1:4781');
const mockOrigin = localOrigin(process.env.CT_CONNECTED_API_ORIGIN, 'http://127.0.0.1:4783');
const email = 'pharmacist-journey@example.invalid';
const password = 'local-synthetic-password-not-a-credential';
const account = {
  id: 46123, email, first_name: 'Avery', last_name: 'Fixture', role: 'PHARMACIST',
  is_mobile_verified: true, memberships: [], pharmacies: [], admin_assignments: [],
};
const site = 'Paperbark Fixture Pharmacy';
const dashboard = {
  shifts: [{ id: 6301, pharmacy_name: site, date: '2027-01-12', suburb: 'Brisbane City',
    start_time: '09:00:00', end_time: '17:00:00', status: 'Confirmed' }],
  recommended_shifts: [],
  upcoming_stats: { today: 0, week: 0, month: 1 },
  shift_summary: { open_count: 0, all_count: 1, confirmed_count: 1 },
  invoice_summary: { unpaid_count: 0, unpaid_total: '$0.00', total_billed: '$0.00' },
  activity: [],
};
const empty = { results: [], count: 0, next: null, previous: null };
const sessionId = randomBytes(14).toString('hex');
const csrf = 'local-fixture-csrf';
let server;
const traffic = [];

function json(res, status, data, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

test.beforeAll(async () => {
  const fixturePort = Number(new URL(mockOrigin).port);
  server = createServer(async (req, res) => {
    const method = req.method;
    const url = new URL(req.url, mockOrigin);
    const path = url.pathname;
    const signedIn = (req.headers.cookie || '').split(/;\s*/).includes(`ct_journey_fixture=${sessionId}`);
    const trace = { method, path, signedIn, workspace: url.searchParams.get('workspace') };
    traffic.push(trace);
    if (method === 'GET' && path === '/api/v1/users/csrf/') return json(res, 200, { csrfToken: csrf });
    if (method === 'GET' && path === '/api/v1/users/me/') return signedIn
      ? json(res, 200, account) : json(res, 401, { detail: 'No synthetic session.' });
    if (method === 'POST' && path === '/api/v1/users/token/refresh/') return signedIn
      ? json(res, 200, { access: 'synthetic-access-in-memory' }) : json(res, 401, { detail: 'No synthetic session.' });
    if (method === 'POST' && path === '/api/v1/users/login/') {
      try {
        const parts = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) return json(res, 413, { detail: 'Fixture payload too large.' });
          parts.push(chunk);
        }
        const input = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (input.email !== email || input.password !== password || req.headers['x-csrftoken'] !== csrf
            || req.headers.origin !== nextOrigin) return json(res, 400, { detail: 'Fixture sign-in does not match.' });
        trace.accepted = true;
        return json(res, 200, { access: 'synthetic-access-in-memory', user: account }, {
          'set-cookie': `ct_journey_fixture=${sessionId}; HttpOnly; SameSite=Lax; Path=/`,
        });
      } catch {
        return json(res, 400, { detail: 'Invalid fixture request.' });
      }
    }
    if (method === 'GET' && path === '/api/v1/dashboard/pharmacist/') return signedIn
      ? json(res, 200, dashboard) : json(res, 401, { detail: 'No synthetic session.' });
    if (method === 'POST' && path === '/api/v1/users/ws-ticket/') return json(res, 404, { detail: 'Socket unavailable in fixture.' });
    if (method === 'GET' && path.startsWith('/api/v1/') && signedIn) return json(res, 200, empty);
    if (method === 'GET' && path.startsWith('/api/v1/')) return json(res, 401, { detail: 'No synthetic session.' });
    trace.refused = true;
    return json(res, 405, { detail: 'Connection fixture is local and disallows mutations.' });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(fixturePort, '127.0.0.1', resolve);
  });
});

test.afterAll(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

function capture(page, name) {
  const evidence = process.env.CT_CONNECTED_EVIDENCE_DIR;
  if (!evidence) return;
  return page.screenshot({ path: `${evidence}/${name}.png`, animations: 'disabled' });
}

async function scan(scope, name, page, info) {
  const path = process.env.CT_AXE_SCRIPT;
  if (!path) return;
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ path });
  const issues = await scope.evaluate(element => window.axe.run(element, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
  }).then(result => result.violations.map(issue => ({ id: issue.id, nodes: issue.nodes.map(node => node.target) }))));
  await info.attach(`${name}-axe`, { body: JSON.stringify(issues), contentType: 'application/json' });
  expect(issues).toEqual([]);
}

for (const { width, height, font } of [{ width: 320, height: 850, font: 140 }, { width: 1440, height: 960, font: 100 }]) {
  test(`production Next dashboard → sign-in → actual Vite pharmacist workspace at ${width}px`, async ({ page, context }, info) => {
    traffic.length = 0;
    await page.setViewportSize({ width, height });
    await page.addInitScript(zoom => {
      document.documentElement.style.fontSize = `${zoom}%`;
      localStorage.setItem('ct-theme-mode', 'light');
    }, font);
    // No browser response substitution. Only the real Next origin may be visited,
    // and no provider/third-party/browser socket can receive a fixture request.
    await page.route('**/*', route => new URL(route.request().url()).origin === nextOrigin
      ? route.continue() : route.abort());
    await page.routeWebSocket('**/*', socket => socket.close());
    const documents = [];
    const viteAssets = [];
    page.on('response', response => {
      const url = new URL(response.url());
      if (response.request().resourceType() === 'document') documents.push(url.pathname);
      if (/^\/js\/.*\.js$/.test(url.pathname) && response.ok()) viteAssets.push(url.pathname);
    });

    await page.goto(nextOrigin + '/dashboard');
    await expect(page).toHaveURL(url => url.origin === nextOrigin && url.pathname === '/login'
      && url.searchParams.get('next') === '/dashboard');
    const login = page.locator('.ct-auth-shell');
    const submit = login.getByRole('button', { name: 'Login', exact: true });
    await expect(submit).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await scan(login, 'next-login', page, info);
    await capture(page, `j01-login-${width}`);
    await login.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await login.getByLabel('Password', { exact: true }).fill(password);
    await submit.press('Enter');

    const actual = page.locator('[data-worker-overview]');
    await expect(page).toHaveURL(url => url.origin === nextOrigin && url.pathname === '/dashboard/pharmacist/overview');
    await expect(actual.getByRole('region', { name: 'My shifts', exact: true })).toContainText(site);
    await expect(actual.getByRole('button', { name: /Paperbark Fixture Pharmacy.*Confirmed/ })).toBeVisible();
    await expect(actual.getByText('9:00 AM – 5:00 PM')).toBeVisible();
    await expect.poll(() => viteAssets.length).toBeGreaterThan(0);
    expect(documents[0]).toBe('/dashboard');
    expect(documents).toContain('/login');
    expect(documents.at(-1)).toBe('/dashboard/pharmacist/overview');
    expect(traffic.filter(row => row.path === '/api/v1/users/login/')).toEqual([
      expect.objectContaining({ method: 'POST', accepted: true, signedIn: false }),
    ]);
    expect(traffic.find(row => row.path === '/api/v1/users/me/' && !row.signedIn)).toBeDefined();
    expect(traffic.find(row => row.path === '/api/v1/users/me/' && row.signedIn)).toBeDefined();
    expect(traffic.find(row => row.path === '/api/v1/dashboard/pharmacist/' && row.signedIn)).toEqual(
      expect.objectContaining({ method: 'GET', workspace: 'platform' }),
    );
    expect(traffic.filter(row => row.refused)).toEqual([]);
    expect((await context.cookies(nextOrigin)).find(cookie => cookie.name === 'ct_journey_fixture')).toMatchObject({ httpOnly: true });
    expect(await page.evaluate(() => [localStorage, sessionStorage].every(storage =>
      !storage.getItem('ct_access') && !storage.getItem('ct_refresh')))).toBe(true);

    await page.evaluate(() => document.fonts.ready);
    await capture(page, `j01-vite-arrival-${width}`);
    await page.reload();
    await expect(actual.getByRole('region', { name: 'My shifts', exact: true })).toContainText(site);
    await page.evaluate(() => document.fonts.ready);
    await capture(page, `j01-vite-refresh-control-${width}`);
    expect(traffic.filter(row => row.path === '/api/v1/users/login/')).toHaveLength(1);
    await info.attach('local-method-and-path-receipt', {
      body: JSON.stringify({ documents, viteAssets, calls: traffic }, null, 2), contentType: 'application/json',
    });
  });
}

test('signed-out direct Vite workspace has no pharmacist data and returns to Next sign-in', async ({ page }, info) => {
  traffic.length = 0;
  await page.route('**/*', route => new URL(route.request().url()).origin === nextOrigin
    ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  const assets = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (/^\/js\/.*\.js$/.test(url.pathname) && response.ok()) assets.push(url.pathname);
  });

  await page.goto(nextOrigin + '/dashboard/pharmacist/overview');
  await expect(page).toHaveURL(url => url.origin === nextOrigin && url.pathname === '/login'
    && url.searchParams.get('next') === '/dashboard/pharmacist/overview');
  await expect(page.locator('.ct-auth-shell').getByRole('button', { name: 'Login', exact: true })).toBeVisible();
  await expect.poll(() => assets.length).toBeGreaterThan(0);
  await expect(page.locator('[data-worker-overview]')).toHaveCount(0);
  await expect(page.getByText(site)).toHaveCount(0);
  expect(traffic.some(row => row.path === '/api/v1/users/me/' && !row.signedIn)).toBe(true);
  expect(traffic.filter(row => ['/api/v1/users/login/', '/api/v1/dashboard/pharmacist/'].includes(row.path) || row.refused)).toEqual([]);
  await info.attach('signed-out-local-method-and-path-receipt', {
    body: JSON.stringify({ assets, calls: traffic }, null, 2), contentType: 'application/json',
  });
});
