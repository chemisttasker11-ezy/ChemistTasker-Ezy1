import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const origin = new URL(process.env.CT_CONTENT_ORIGIN || 'http://127.0.0.1:5043');
const apiPort = Number(process.env.CT_CONTENT_API_PORT || 5044);
const baseline = process.env.CT_CONTENT_BASELINE === '1';
const artifacts = process.env.CT_CONTENT_EVIDENCE;
const axePath = process.env.CT_AXE_SCRIPT;
const actor = { id: 41, first_name: 'Avery', email: 'writer@example.test', role: 'PHARMACIST' };
const grants = { user_id: actor.id, name: 'Avery Example', administrator: false,
  areas: { blog: 'writer', news: 'writer' }, area_labels: { blog: 'Journal', news: 'News' } };
const listing = area => ({
  count: 1, next: null, previous: null,
  results: [{ id: area === 'blog' ? 58 : 79, area, archived: false, revision: {
    id: 100, version: 1, status: 'draft', payload: { title: area === 'blog' ? 'Synthetic journal draft' : 'Synthetic news draft', slug: 'synthetic-editorial-fixture' },
  } }],
});
let fixture;
let serverWrites;
test.skip(process.env.CT_RUN_CONTENT_WORKSPACE !== '1', 'Requires a loopback production Next app');
test.beforeAll(async () => {
  expect(origin.protocol).toBe('http:');
  expect(origin.hostname).toBe('127.0.0.1');
  fixture = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const read = ['GET', 'HEAD'].includes(req.method);
    if (!read) serverWrites.push([req.method, path]);
    const hubs = path === '/api/v1/public-hub/community/';
    res.writeHead(!read ? 405 : hubs ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(hubs && read ? JSON.stringify([{ key: 'chemisttasker', label: 'ChemistTasker' }]) : '{}');
  });
  await new Promise((resolve, reject) => fixture.listen(apiPort, '127.0.0.1', resolve).once('error', reject));
});
test.beforeEach(() => { serverWrites = []; });
test.afterEach(() => expect(serverWrites).toEqual([]));
test.afterAll(async () => {
  if (fixture) await new Promise(resolve => { fixture.close(resolve); fixture.closeAllConnections(); });
});

async function setup(page, mode, width = 320) {
  const reads = [], blockedWrites = [];
  let accountId = actor.id;
  let identity = mode === 'session-outage' ? 'outage' : 'ready';
  let access = ['session-outage', 'writer'].includes(mode) ? 'ready' : mode;
  let resumeGate;
  let staleCompleted = false;
  await page.setViewportSize({ width, height: 980 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(({ mode, width }) => {
    if (mode === 'anonymous') localStorage.setItem('ct:signed-out', '1');
    if (width === 320) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '140%'; });
  }, { mode, width });
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin.origin) return route.abort();
    if (!['GET', 'HEAD'].includes(request.method())) { blockedWrites.push([request.method(), url.pathname]); return route.abort(); }
    if (url.pathname === '/api/platform/users/me/') {
      reads.push('session');
      return identity === 'ready' ? route.fulfill({ json: {...actor, id: accountId} }) : route.fulfill({ status: 503, json: {} });
    }
    if (url.pathname === '/api/platform/content/me/') {
      reads.push('access');
      if (access === 'held') await new Promise(resolve => { resumeGate = resolve; });
      if (access === 'held-stale') {
        await new Promise(resolve => { resumeGate = resolve; });
        await route.fulfill({ json: grants });
        staleCompleted = true;
        return;
      }
      if (access === 'anonymous') return route.fulfill({ status: 401, json: { detail: 'Synthetic authentication refusal' } });
      if (access === 'denied') return route.fulfill({ status: 403, json: { detail: 'Synthetic permission refusal' } });
      if (access === 'mismatch') return route.fulfill({ json: { ...grants, user_id: 99 } });
      if (access === 'outage') return route.fulfill({ status: 503, json: { detail: 'Synthetic service detail' } });
      return route.fulfill({ json: grants });
    }
    if (url.pathname === '/api/platform/content/documents/') {
      const area = url.searchParams.get('area');
      reads.push(['documents', area, url.searchParams.get('page')]);
      if (area !== 'blog' && area !== 'news') return route.fulfill({ status: 403, json: {} });
      return route.fulfill({ json: listing(area) });
    }
    if (url.pathname.startsWith('/api/platform/content/')) throw new Error('Unexpected private read ' + url.pathname);
    return route.continue();
  });
  await page.goto(new URL('/content', origin).href);
  return { reads, blockedWrites, setAccess: value => { access = value; }, restoreSession: () => { identity = 'ready'; }, interruptSession: () => { identity = 'outage'; }, switchAccount: id => { accountId = id; access = 'denied'; }, release: () => resumeGate?.(), staleCompleted: () => staleCompleted };
}
const privateReads = state => state.reads.filter(read => read !== 'session');
async function capture(page, name) {
  if (!artifacts) return;
  await page.evaluate(() => document.fonts.ready);
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: join(artifacts, name + '.png'), animations: 'disabled', fullPage: true });
}

for (const width of [320, 1440]) test('authorized writer area and document navigation at ' + width, async ({ page }) => {
  const state = await setup(page, 'writer', width);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Synthetic journal draft' })).toBeVisible();
  await expect(main.getByRole('tab', { name: 'Team' })).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await capture(page, 'workspace-authorized-' + width);
  const news = main.getByRole('button', { name: 'News writer' });
  await news.focus();
  await page.keyboard.press('Enter');
  await expect(main.getByRole('heading', { name: 'Synthetic news draft' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Synthetic journal draft' })).toHaveCount(0);
  const documentReads = state.reads.filter(Array.isArray);
  const scope = baseline ? [...new Set(documentReads.map(read => read.join(':')))].map(read => read.split(':')) : documentReads;
  expect(scope).toEqual([['documents', 'blog', '1'], ['documents', 'news', '1']]);
  await main.getByRole('button', { name: 'Open document' }).click();
  await expect(main.getByRole('textbox', { name: 'Article title' })).toHaveValue('Synthetic news draft');
  await expect(main.getByRole('button', { name: 'Publish now' })).toHaveCount(0);
  await main.getByRole('button', { name: 'Documents', exact: true }).click();
  await expect(main.getByRole('heading', { name: 'Synthetic news draft' })).toBeVisible();
  await main.getByRole('link', { name: 'Visit the community' }).click();
  await expect(page).toHaveURL(/\/hubs$/);
  await expect(page.getByRole('heading', { name: 'Find your community.' })).toBeVisible();
  expect(state.blockedWrites).toEqual([]);
});

test('anonymous reader gets real sign-in with the content return and no document reads', async ({ page }) => {
  const state = await setup(page, 'anonymous');
  const main = page.getByRole('main');
  const signIn = main.getByRole('link', { name: 'Sign in' });
  await expect(signIn).toBeVisible();
  await expect(main.getByRole('link', { name: 'Request access' })).toHaveCount(0);
  await capture(page, 'workspace-anonymous-320');
  expect(privateReads(state).filter(Array.isArray)).toEqual([]);
  if (!baseline) {
    expect(privateReads(state)).toEqual([]);
    await expect(main.getByRole('alert')).toHaveCount(0);
  }
  await signIn.click();
  await expect.poll(() => {
    const url = new URL(page.url());
    return [url.pathname, url.searchParams.get('next')];
  }).toEqual(['/login', '/content']);
  if (!baseline) expect(state.blockedWrites).toEqual([]);
});

test('explicitly denied writer can visit the existing access form without a document read', async ({ page }) => {
  const state = await setup(page, 'denied');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Request access' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await capture(page, 'workspace-denied-320');
  expect(privateReads(state).filter(Array.isArray)).toEqual([]);
  if (!baseline) expect(privateReads(state)).toEqual(['access']);
  await main.getByRole('link', { name: 'Request access' }).click();
  await expect.poll(() => {
    const url = new URL(page.url());
    return [url.pathname, url.searchParams.get('request'), url.searchParams.get('path')];
  }).toEqual(['/contact', 'access', '/content']);
  await expect(page.getByRole('textbox', { name: /email/i }).first()).toBeVisible();
  expect(state.blockedWrites).toEqual([]);
});

test('workspace outage is not denial and retries only the same gate before opening documents', async ({ page }) => {
  const state = await setup(page, 'outage');
  const main = page.getByRole('main');
  if (baseline) {
    await expect(main.getByRole('link', { name: 'Request access' })).toBeVisible();
    await expect(main.getByRole('alert')).toContainText('status 503');
    await expect(main.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await capture(page, 'workspace-outage-320');
    return;
  }
  const retry = main.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await expect(main.getByRole('link', { name: 'Request access' })).toHaveCount(0);
  await expect(main.getByRole('alert')).not.toContainText('Synthetic service detail');
  expect(privateReads(state)).toEqual(['access']);
  if (axePath) {
    await page.addScriptTag({ path: axePath });
    expect(await main.evaluate(async el => (await window.axe.run(el, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations.map(v => v.id))).toEqual([]);
  }
  await retry.focus();
  await capture(page, 'workspace-outage-320');
  state.setAccess('held');
  await page.keyboard.press('Enter');
  await expect(retry).toBeFocused();
  await expect(main.getByRole('status')).toContainText('Checking your publishing workspace');
  await expect.poll(() => privateReads(state)).toEqual(['access', 'access']);
  await page.keyboard.press('Enter');
  expect(privateReads(state)).toEqual(['access', 'access']);
  state.setAccess('ready');
  state.release();
  await expect(main.getByRole('heading', { name: 'Synthetic journal draft' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'A place for your perspective.' })).toBeFocused();
  expect(privateReads(state)).toEqual(['access', 'access', ['documents', 'blog', '1']]);
  expect(state.blockedWrites).toEqual([]);
});

test('identity check outage stays recoverable without a publishing or document read', async ({ page }) => {
  test.skip(baseline, 'The old page classified identity outage as unauthenticated');
  const state = await setup(page, 'session-outage');
  const main = page.getByRole('main');
  const retry = main.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await expect(main.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  expect(state.reads).toEqual(['session']);
  state.restoreSession();
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(main.getByRole('heading', { name: 'Synthetic journal draft' })).toBeVisible();
  expect(state.reads).toEqual(['session', 'session', 'access', ['documents', 'blog', '1']]);
  expect(state.blockedWrites).toEqual([]);
});

test('a keyboard retry that becomes denied focuses the access-request card', async ({ page }) => {
  test.skip(baseline, 'Recovery focus was not implemented on the old page');
  const state = await setup(page, 'outage');
  const main = page.getByRole('main');
  const retry = main.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  state.setAccess('denied');
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(main.getByRole('link', { name: 'Request access' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Your publishing workspace' })).toBeFocused();
  expect(privateReads(state)).toEqual(['access', 'access']);
  expect(state.blockedWrites).toEqual([]);
});

test('a session retry that settles signed-out focuses the sign-in card without a publishing read', async ({ page }) => {
  test.skip(baseline, 'Recovery focus was not implemented on the old page');
  const state = await setup(page, 'session-outage');
  const main = page.getByRole('main');
  const retry = main.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => localStorage.setItem('ct:signed-out', '1'));
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(main.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Your publishing workspace' })).toBeFocused();
  expect(privateReads(state)).toEqual([]);
  expect(state.blockedWrites).toEqual([]);
});

test('account replacement closes a held old publishing gate before requesting any documents', async ({ page }) => {
  test.skip(baseline, 'Exact prior-session arrival characterization is out of old baseline controls');
  const state = await setup(page, 'held-stale');
  const main = page.getByRole('main');
  await expect.poll(() => privateReads(state)).toEqual(['access']);
  state.switchAccount(42);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ct:session-changed', { detail: 'login' })));
  await expect(main.getByRole('link', { name: 'Request access' })).toBeVisible();
  state.release();
  await expect.poll(state.staleCompleted).toBe(true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(privateReads(state)).toEqual(['access', 'access']);
  await expect(main.getByRole('heading', { name: 'A place for your perspective.' })).toHaveCount(0);
  expect(state.blockedWrites).toEqual([]);
});

test('publishing grant response for a different account cannot open the workspace', async ({ page }) => {
  test.skip(baseline, 'Old workspace did not compare grant and session identities');
  const state = await setup(page, 'mismatch');
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'A place for your perspective.' })).toHaveCount(0);
  expect(privateReads(state)).toEqual(['access']);
  expect(state.blockedWrites).toEqual([]);
});

test('same-account session recheck hides private controls and restores an unsaved draft', async ({ page }) => {
  test.skip(baseline, 'Paused workspace controls are candidate-only');
  const state = await setup(page, 'writer');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Synthetic journal draft' })).toBeVisible();
  await main.getByRole('button', { name: 'Open document' }).click();
  const title = main.getByRole('textbox', { name: 'Article title' });
  await title.fill('Unsaved synthetic edit');
  state.interruptSession();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const retry = main.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await expect(title).toHaveCount(0);
  expect(privateReads(state)).toEqual(['access', ['documents', 'blog', '1']]);
  state.restoreSession();
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(title).toHaveValue('Unsaved synthetic edit');
  await expect(main.getByText('Unsaved changes', { exact: true })).toBeVisible();
  expect(state.blockedWrites).toEqual([]);
});

test('temporary publishing outage can open the real community destination', async ({ page }) => {
  test.skip(baseline, 'Old workspace did not offer a community exit on outage');
  const state = await setup(page, 'outage');
  await page.getByRole('main').getByRole('link', { name: 'Visit the community' }).click();
  await expect(page).toHaveURL(/\/hubs$/);
  await expect(page.getByRole('heading', { name: 'Find your community.' })).toBeVisible();
  expect(privateReads(state)).toEqual(['access']);
  expect(state.blockedWrites).toEqual([]);
});
