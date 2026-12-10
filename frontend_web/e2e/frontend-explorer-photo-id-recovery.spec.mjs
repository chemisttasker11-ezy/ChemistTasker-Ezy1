import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const stepPath = '/onboarding/explorer';
const dashboardPath = '/dashboard/explorer';
const endpoint = '/api/v1/explorer/onboarding/me/';
const sameRead = { method: 'GET', path: endpoint };
const confirmed = {
  government_id: null, identity_meta: null, gov_id_verified: false, government_id_type: null,
  progress_percent: 60, verification: { verified: true, missing: [], outstanding: [] },
};
const region = page => page.getByRole('region', { name: 'Photo ID details' });
const retry = p => region(p).getByRole('button', { name: 'Retry Photo ID details', exact: true });
const editable = p => region(p).getByRole('combobox', { name: 'Document Type', exact: true });
const save = p => region(p).getByRole('button', { name: 'Save', exact: true });
const verify = p => region(p).getByRole('button', { name: 'Submit & Verify', exact: true });
const sibling = p => p.getByRole('heading', { name: 'Your profile is verified' });
const step = '?step=identity';

async function mount(page, baseURL, width, handler) {
  const app = new URL(baseURL).origin;
  const facts = { reads: [], blocked: [], external: [], pageErrors: [] };
  const review = reviewApi();
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), width === 390 ? 'light' : 'dark');
  page.on('pageerror', err => facts.pageErrors.push(err.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === app || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    facts.external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers.explorer, (route, req) => {
    if (req.method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(req.path)) {
      facts.blocked.push(req.path);
      return json(route, {}, 405);
    }
    if (req.path !== endpoint) return review(route, req);
    facts.reads.push({ method: req.method, path: req.path });
    return handler(route, facts.reads.length, req);
  });
  return facts;
}

async function assertWithheld(page) {
  await expect(editable(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expect(verify(page)).toHaveCount(0);
  await expect(region(page).locator('input[type=file]')).toHaveCount(0);
  await expect(region(page).getByRole('img', { name: /^Photo ID: Not verified/ })).toHaveCount(0);
  await expect(region(page).getByRole('link', { name: /Download/ })).toHaveCount(0);
}

async function capture(page, info, name, facts, scan = false) {
  await page.evaluate(() => document.fonts.ready);
  const documentOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const photoOverflow = await region(page).count() ? await region(page).evaluate(element => {
    const { left, right } = element.getBoundingClientRect();
    return Math.max(0, -left, right - innerWidth, element.scrollWidth - element.clientWidth);
  }) : null;
  if (photoOverflow !== null) expect(photoOverflow).toBeLessThanOrEqual(0);
  expect(facts.blocked).toEqual([]);
  expect(facts.external).toEqual([]);
  expect(facts.pageErrors).toEqual([]);
  if (!process.env.CT_EXPLORER_PHOTO_CAPTURE) return;
  if (scan && process.env.CT_EXPLORER_PHOTO_AXE) {
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: process.env.CT_EXPLORER_PHOTO_AXE });
    const result = await page.evaluate(async () => (await window.axe.run('[aria-label="Photo ID details"]', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(n => n.target) })));
    expect(result).toEqual([]);
    await info.attach(name + '-axe', { body: JSON.stringify(result), contentType: 'application/json' });
  }
  await info.attach(name + '-receipt', { body: JSON.stringify({ ...facts, pathname: new URL(page.url()).pathname, documentOverflow, photoOverflow }, null, 2), contentType: 'application/json' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
}

for (const width of [390, 1440]) {
  test(`Explorer Photo ID waits, then retries only its own read after an outage at ${width}px`, async ({ page, baseURL }, info) => {
    let releaseInitial, releaseRetry;
    const initial = new Promise(resolve => { releaseInitial = resolve; });
    const retried = new Promise(resolve => { releaseRetry = resolve; });
    const facts = await mount(page, baseURL, width, async (route, attempt) => {
      if (attempt === 1) {
        await initial;
        return json(route, { detail: 'Synthetic step outage.' }, 503);
      }
      if (attempt === 4) await retried;
      return json(route, confirmed);
    });
    try {
      await page.goto(stepPath + step);
      await expect(region(page).getByRole('status')).toContainText('Loading your saved Photo ID details');
      await expect(sibling(page)).toBeVisible();
      await assertWithheld(page);
      await expect(retry(page)).toHaveCount(0);
      expect(facts.reads).toEqual([sameRead, sameRead, sameRead]);
      await capture(page, info, 'pending', facts, true);

      releaseInitial();
      await expect(region(page).getByRole('heading', { name: 'Couldn’t load your Photo ID details' })).toBeVisible();
      await expect(region(page).getByText(/Request failed|Synthetic step outage/)).toHaveCount(0);
      await assertWithheld(page);
      await expect(sibling(page)).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === stepPath && url.search === step);
      await retry(page).scrollIntoViewIfNeeded();
      await capture(page, info, 'temporary', facts, true);

      await retry(page).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(retry(page)).toBeFocused();
      await expect(retry(page)).toHaveCSS('outline-width', '2px');
      await expect(retry(page).locator('.MuiTouchRipple-ripplePulsate')).toHaveCount(0);
      await capture(page, info, 'retry-focus', facts, true);
      await page.keyboard.press('Enter');
      await expect(region(page)).toBeFocused();
      await expect(region(page).getByRole('status')).toContainText('Loading your saved Photo ID details');
      await assertWithheld(page);
      await expect.poll(() => facts.reads.length).toBe(4);
      expect(facts.reads).toEqual([sameRead, sameRead, sameRead, sameRead]);
      releaseRetry();

      await expect(editable(page)).toBeVisible();
      await expect(save(page)).toBeEnabled();
      await expect(verify(page)).toBeEnabled();
      await expect(region(page).getByRole('img', { name: /^Photo ID: Not verified/ })).toBeVisible();
      await expect(sibling(page)).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === stepPath && url.search === step);
      expect(facts.reads).toEqual([sameRead, sameRead, sameRead, sameRead]);
      await capture(page, info, 'recovered', facts);
    } finally { releaseInitial(); releaseRetry(); }
  });

  test(`Explorer Photo ID refusal keeps only the signed-in dashboard exit at ${width}px`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, width, (route, attempt) => attempt === 1
      ? json(route, { detail: 'Synthetic private refusal.' }, 403)
      : json(route, confirmed));
    await page.goto(stepPath + step);
    await expect(region(page).getByRole('heading', { name: 'Photo ID details unavailable' })).toBeVisible();
    await expect(region(page).getByText('Synthetic private refusal.')).toHaveCount(0);
    await assertWithheld(page);
    await expect(sibling(page)).toBeVisible();
    await expect(retry(page)).toHaveCount(0);
    const exit = region(page).getByRole('link', { name: 'Go to Explorer dashboard' });
    await expect(exit).toHaveAttribute('href', dashboardPath);
    await exit.scrollIntoViewIfNeeded();
    await capture(page, info, 'denied', facts, true);
    expect(facts.reads).toEqual([sameRead, sameRead, sameRead]);
    await exit.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === dashboardPath && !url.search);
    await expect(page.getByRole('heading', { name: /Welcome back/ })).toBeVisible();
    expect(facts.blocked).toEqual([]);
  });

  test(`genuine no-document Explorer control stays editable at ${width}px`, async ({ page, baseURL }, info) => {
    const facts = await mount(page, baseURL, width, route => json(route, confirmed));
    await page.goto(stepPath + step);
    await expect(verify(page)).toBeEnabled();
    await expect(save(page)).toBeEnabled();
    await expect(editable(page)).toBeVisible();
    await expect(region(page).getByRole('img', { name: /^Photo ID: Not verified/ })).toBeVisible();
    await expect(sibling(page)).toBeVisible();
    await verify(page).scrollIntoViewIfNeeded();
    await capture(page, info, 'healthy', facts);
  });
}

test('a late Photo ID read does not reopen the completed step when the user moves on', async ({ page, baseURL }, info) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const facts = await mount(page, baseURL, 1440, async (route, attempt) => {
    if (attempt === 1) await held;
    return json(route, confirmed);
  });
  try {
    await page.goto(stepPath + step);
    await expect(region(page).getByRole('status')).toContainText('Loading your saved Photo ID details');
    await assertWithheld(page);
    await expect(sibling(page)).toBeVisible();
    await page.getByRole('button', { name: 'Next: References', exact: true }).click();
    await expect(page).toHaveURL(url => url.searchParams.get('step') === 'referees');
    await expect(region(page)).toHaveCount(0);
    const oldRead = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
    release();
    await (await oldRead).finished();
    await expect(region(page)).toHaveCount(0);
    await expect(page).toHaveURL(url => url.searchParams.get('step') === 'referees');
    await capture(page, info, 'current-step', facts);
  } finally { release(); }
});
