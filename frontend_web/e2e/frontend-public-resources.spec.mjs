import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const origin = new URL(process.env.CT_PUBLIC_RESOURCES_ORIGIN ?? 'http://127.0.0.1:4993');
const fixturePort = Number(process.env.CT_PUBLIC_RESOURCES_API_PORT ?? 4994);
const axepath = process.env.CT_AXE_SCRIPT;
const evidence = process.env.CT_PUBLIC_RESOURCES_EVIDENCE;
const article = {
  id: 42, title: 'A better first week in community pharmacy', slug: 'resource-fixture', kind: 'blog',
  topic: 'career', excerpt: 'A fictional learning article used for the local route check.', body: 'A fictional article.',
  read_minutes: 3, published_at: '2026-01-10T03:00:00Z', author_name: 'ChemistTasker Editorial',
  updated_at: '2026-01-10T03:00:00Z', featured: true, comments_open: false, comment_count: 0,
  cover_url: '/public-resources-fixture.svg', cover_alt: 'Violet and gold journal illustration',
  source_name: '', source_url: '', seo_title: '', seo_description: '', reactions: { counts: {}, mine: null },
};
const pageData = rows => ({ results: rows, count: rows.length, next: null, previous: null });
let server;
let learning;
let careerReads;
let unsettled;
let mutations;
test.skip(process.env.CT_RUN_PUBLIC_RESOURCES !== '1', 'Requires a loopback production Next app');
test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  expect(origin.hostname).toBe('127.0.0.1');
  expect(origin.protocol).toBe('http:');
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let status = 404, data = {};
    if (!['GET', 'HEAD'].includes(req.method)) {
      mutations.push(req.method);
      status = 405;
    } else if (url.pathname === '/api/v1/public-hub/articles/') {
      status = 200;
      data = pageData([article]);
    } else if (url.pathname === '/api/v1/public-hub/articles/resource-fixture/') {
      status = 200;
      data = article;
    }
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(data));
  });
  await new Promise((resolve, reject) => server.listen(fixturePort, '127.0.0.1', resolve).once('error', reject));
});
test.afterAll(async () => {
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
});
test.beforeEach(async ({ page }) => {
  learning = 'ready'; careerReads = []; mutations = []; unsettled = undefined;
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin.origin) return route.abort();
    if (!['GET', 'HEAD'].includes(route.request().method())) {
      mutations.push(route.request().method());
      return route.abort();
    }
    if (url.pathname === '/public-resources-fixture.svg') return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="480"><rect width="960" height="480" fill="#2c1568"/><circle cx="650" cy="250" r="110" fill="#f7bc70"/><path d="m0 460 340-310 260 330" fill="#6f44b8"/></svg>',
    });
    if (url.pathname === '/api/platform/public-hub/articles/' && url.searchParams.get('topic') === 'career') {
      careerReads.push(url.search);
      if (learning === 'held') await new Promise(resolve => { unsettled = resolve; });
      if (learning === 'outage') return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ json: pageData(learning === 'empty' ? [] : [article]) });
    }
    if (url.pathname.includes('/comments/')) return route.fulfill({json: pageData([])});
    return route.continue();
  });
  await page.routeWebSocket('**/*', socket => socket.close());
});
test.afterEach(() => expect(mutations).toEqual([]));

async function sizing(page, width) {
  await page.setViewportSize({ width, height: 930 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(size => {
    if (size === 320) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '140%'; });
  }, width);
}
async function snapshot(page, name, region) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter(i => i.complete).map(i => i.decode().catch(() => {})));
  });
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  const props = { path: join(evidence, name + '.png'), animations: 'disabled' };
  if (region) await region.screenshot(props);
  else await page.screenshot({ ...props, fullPage: true });
}

for (const width of [320, 1440]) test(`healthy learning article and visual control at ${width}`, async ({ page }) => {
  await sizing(page, width);
  await page.goto(origin + 'learning');
  const item = page.getByRole('link', { name: /A better first week in community pharmacy/ });
  await expect(item.getByRole('img')).toBeVisible();
  await expect.poll(() => item.getByRole('img').evaluate(img => img.complete && img.naturalWidth > 0)).toBeTruthy();
  await snapshot(page, `learning-healthy-${width}`);
  await expect.poll(() => careerReads).toEqual(['?topic=career']);
  await item.click();
  await expect(page).toHaveURL(/\/blog\/resource-fixture$/);
  await expect(page.getByRole('heading', { name: article.title })).toBeVisible();
});

test('learning outage offers a visible alternate; keyboard retry retains focus and reads the same topic', async ({ page }) => {
  await sizing(page, 320);
  learning = 'outage';
  await page.goto(origin + 'learning');
  const card = page.getByRole('region', { name: /We couldn.t load learning resources./ });
  await expect(card).toBeVisible();
  const retry = card.getByRole('button', { name: 'Try again' });
  const escape = card.getByRole('link', { name: 'Back to home' });
  await expect(escape).toHaveAttribute('href', '/');
  await expect(page.getByText('No learning resources are published yet.')).toHaveCount(0);
  await retry.focus();
  await page.keyboard.press('Tab');
  await expect(escape).toBeFocused();
  for (const control of [retry, escape]) {
    const box = await control.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  if (axepath) {
    await page.addScriptTag({ path: axepath });
    const violations = await card.evaluate(async el => (await window.axe.run(el, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations.map(v => v.id));
    expect(violations).toEqual([]);
  }
  await snapshot(page, 'learning-outage-320', card);
  await page.keyboard.press('Shift+Tab');
  await expect(retry).toBeFocused();
  learning = 'held';
  await page.keyboard.press('Enter');
  const heading = page.getByRole('heading', { name: 'Learning resources', exact: true });
  await expect(heading).toBeFocused();
  await expect.poll(() => careerReads).toEqual(['?topic=career', '?topic=career']);
  await expect(page.getByRole('status', { name: 'Loading learning resources' })).toBeVisible();
  learning = 'ready';
  unsettled();
  await expect(page.getByRole('heading', { name: article.title })).toBeVisible();
  await expect(heading).toBeFocused();
});

test('empty learning offers a working journal destination', async ({ page }) => {
  learning = 'empty';
  await page.goto(origin + 'learning');
  await expect(page.getByRole('heading', { name: 'No learning resources are published yet.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Browse the journal' }).click();
  await expect(page).toHaveURL(/\/blog$/);
  await expect(page.getByRole('heading', { name: article.title })).toBeVisible();
});

test('learning outage offers a working home destination', async ({ page }) => {
  learning = 'outage';
  await page.goto(origin + 'learning');
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page).toHaveURL(origin.href);
});

test('contact-us issues the existing server redirect and opens the canonical contact entry', async ({ page, request }) => {
  await sizing(page, 320);
  const result = await request.get(origin + 'contact-us', { maxRedirects: 0 });
  expect(result.status()).toBe(307);
  expect(new URL(result.headers().location, origin).pathname).toBe('/contact');
  await page.goto(origin + 'contact-us');
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole('heading', { name: "Let's talk pharmacy." })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Full name' })).toBeVisible();
  await snapshot(page, 'contact-redirect-320');
});

test('calculator preview communicates validation pending and opens its local scope without changing inputs', async ({ page }) => {
  await sizing(page, 320);
  await page.goto(origin + 'calculator');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex.*nofollow/);
  await expect(page.getByRole('status', { name: 'Clinical validation status: pending' })).toBeVisible();
  await expect(page.getByText('This preview does not assess treatment suitability.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Sources & scope', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sources, scope & limitations' })).toBeVisible();
  await page.getByRole('button', { name: 'Dose calculator' }).click();
  await expect(page.getByRole('button', { name: 'Dose calculator' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('banner').getByRole('link', { name: 'ChemistTasker home' }).click();
  await expect(page).toHaveURL(new RegExp('^' + origin.href + '$'));
});
