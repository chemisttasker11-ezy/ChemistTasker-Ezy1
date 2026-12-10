import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const enabled = process.env.CT_RUN_PUBLIC_EDITORIAL === '1';
const origin = new URL(process.env.CT_EDITORIAL_ORIGIN || 'http://127.0.0.1:4793');
const apiPort = Number(process.env.CT_EDITORIAL_API_PORT || 4794);
const axe = process.env.CT_AXE_SCRIPT;
const evidence = process.env.CT_EDITORIAL_EVIDENCE_DIR;
const fixtures = ['blog', 'news'].map((kind, i) => ({
  id: 71 + i, title: kind === 'blog' ? 'Better handovers in a busy pharmacy' : 'Pharmacy teams connect at a community forum',
  slug: `fixture-${kind}`, kind, topic: 'practice', excerpt: 'A fictional story for the local editorial journey.',
  body: 'An introduction to the article.\n\n## What comes next\n\nRead the complete fictional article.',
  cover_url: '/editorial-fixture-cover.svg', cover_alt: 'Illustrated violet and gold pharmacy journal cover',
  source_name: '', source_url: '', author_name: 'ChemistTasker Editorial', published_at: '2026-01-10T03:00:00Z',
  updated_at: '2026-01-10T03:00:00Z', featured: true, comments_open: true, comment_count: 0,
  seo_title: '', seo_description: '', read_minutes: 3, reactions: { counts: {}, mine: null },
}));
const articleList = '/api/v1/public-hub/articles/';
const box = { reads: [], writes: [], listUnavailable: false, detailUnavailable: false };
const respond = (res, payload, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
};

test.skip(!enabled, 'Run against the production-mode Next app and synthetic editorial fixture');
test.describe.configure({ mode: 'serial' });

let server;
test.beforeAll(async () => {
  expect(origin.hostname).toBe('127.0.0.1');
  expect(origin.protocol).toBe('http:');
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      box.writes.push(req.method);
      return respond(res, {}, 405);
    }
    if (url.pathname === articleList) {
      box.reads.push({ type: 'list', query: Object.fromEntries(url.searchParams) });
      if (box.listUnavailable) return respond(res, {}, 503);
      const rows = url.searchParams.get('q') === 'no matching story' ? [] :
        fixtures.filter(article => article.kind === url.searchParams.get('kind'));
      return respond(res, { results: rows, count: rows.length, next: null, previous: null });
    }
    if (url.pathname.startsWith(articleList)) {
      const slug = url.pathname.slice(articleList.length).split('/')[0];
      const article = fixtures.find(value => value.slug === slug);
      if (url.pathname.endsWith('/comments/')) return respond(res, { results: [], count: 0, next: null, previous: null });
      box.reads.push({ type: 'detail', slug });
      if (box.detailUnavailable) return respond(res, {}, 503);
      return article ? respond(res, article) : respond(res, {}, 404);
    }
    return respond(res, {}, 404);
  });
  await new Promise((resolve, reject) => server.listen(apiPort, '127.0.0.1', resolve).once('error', reject));
});
test.afterAll(async () => {
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  Object.assign(box, { listUnavailable: false, detailUnavailable: false, reads: [], writes: [] });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin.origin) return route.abort();
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') {
      box.writes.push(route.request().method());
      return route.abort();
    }
    if (url.pathname === '/editorial-fixture-cover.svg') return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="480"><rect width="960" height="480" fill="#2c1568"/><circle cx="650" cy="250" r="110" fill="#f7bc70"/><path d="m0 460 340-310 260 330" fill="#6f44b8"/></svg>',
    });
    if (url.pathname.includes('/comments/')) return route.fulfill({
      json: { results: [], count: 0, next: null, previous: null },
    });
    return route.continue();
  });
  await page.routeWebSocket('**/*', socket => socket.close());
});
test.afterEach(() => expect(box.writes).toEqual([]));

async function plate(page, filename, region) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter(img => img.loading !== 'lazy').map(img => img.decode().catch(() => {})));
  });
  if (evidence) {
    await mkdir(evidence, { recursive: true });
    const options = { path: join(evidence, filename + '.png'), animations: 'disabled' };
    if (region) await region.screenshot(options);
    else await page.screenshot({ ...options, fullPage: true });
  }
}

async function keyboardRecovery(recovery) {
  const button = recovery.getByRole('button', { name: 'Try again' });
  const exit = recovery.getByRole('link');
  await button.press('Tab');
  await expect(exit).toBeFocused();
  await expect(exit).toHaveCSS('outline-width', '3px');
  await exit.press('Shift+Tab');
  await expect(button).toBeFocused();
  await expect(button).toHaveCSS('outline-width', '3px');
  for (const action of [button, exit]) {
    const box = await action.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
}

async function recoveryAxe(page, selector) {
  if (!axe) return;
  await page.addScriptTag({ path: axe });
  const violations = await page.evaluate(async selector => {
    const result = await window.axe.run(selector, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } });
    return result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }));
  }, selector);
  expect(violations).toEqual([]);
}

for (const article of fixtures) {
  const listPath = '/' + article.kind;
  const detailPath = listPath + '/' + article.slug;

  for (const width of [320, 1440]) {
    test(`${article.kind} healthy list to exact article and back at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(new URL(listPath, origin).href);
      await expect(page.getByRole('navigation', { name: 'Publication sections' }).locator('[aria-current=page]')).toHaveAttribute('href', listPath);
      const featured = page.getByRole('region', { name: 'Featured article' });
      await expect(featured.getByRole('img', { name: article.cover_alt })).toBeVisible();
      await expect(featured.getByRole('link', { name: article.title, exact: true })).toHaveAttribute('href', detailPath);
      await expect(page.getByRole('banner').getByText('Checking your session…')).toHaveCount(0);
      await plate(page, `${article.kind}-listing-${width}`);
      await featured.getByRole('link', { name: article.title, exact: true }).press('Enter');
      await expect(page).toHaveURL(new URL(detailPath, origin).href);
      await expect(page.getByRole('heading', { name: article.title, level: 1 })).toBeVisible();
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(detailPath + '$'));
      await expect(page.getByRole('img', { name: article.cover_alt })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'What comes next' })).toBeVisible();
      await plate(page, `${article.kind}-article-${width}`);
      await page.getByRole('link', { name: article.kind === 'news' ? 'Back to news' : 'Back to the journal' }).press('Enter');
      await expect(page).toHaveURL(new URL(listPath, origin).href);
      await expect(featured).toBeVisible();
    });
  }

  test(`${article.kind} list outage keeps exact search state and keyboard retry reads it afresh`, async ({ page }) => {
    const query = { q: 'pharmacy & staff', topic: 'practice', page: '2' };
    const url = new URL(listPath + '?' + new URLSearchParams(query), origin);
    box.listUnavailable = true;
    await page.setViewportSize({ width: 320, height: 920 });
    await page.goto(url.href);
    await page.addStyleTag({ content: 'html{font-size:140%}' });
    const recovery = page.getByRole('status').filter({ hasText: 'We couldn’t load the latest stories.' });
    await expect(recovery).toBeVisible();
    await expect(page.getByText(/0 results|No stories found/)).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: /Search (news|articles)/ })).toHaveValue(query.q);
    await expect(recovery.getByRole('link', { name: article.kind === 'news' ? 'Browse the blog' : 'Browse news' }))
      .toHaveAttribute('href', article.kind === 'news' ? '/blog' : '/news');
    const matching = () => box.reads.filter(read => read.type === 'list' &&
      read.query.kind === article.kind && Object.entries(query).every(([key, value]) => read.query[key] === value)).length;
    expect(matching()).toBe(1);
    await keyboardRecovery(recovery);
    await recoveryAxe(page, '.hub-editorial-recovery');
    await plate(page, `${article.kind}-listing-recovery-320`, recovery);
    box.listUnavailable = false;
    await recovery.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(page.getByRole('heading', { name: article.title })).toBeVisible();
    await expect(page.locator('#hub-main').getByText('1 results for “pharmacy & staff”')).toBeVisible();
    expect(matching()).toBe(2);
    await expect(page).toHaveURL(url.href);
    await page.goto(new URL(listPath + '?q=no+matching+story', origin).href);
    await expect(page.locator('#hub-main').getByText('0 results for “no matching story”')).toBeVisible();
    await expect(page.getByRole('link', { name: 'View all stories' })).toHaveAttribute('href', listPath);
    const other = fixtures.find(value => value.kind !== article.kind);
    box.listUnavailable = true;
    await page.goto(url.href);
    await expect(recovery).toBeVisible();
    box.listUnavailable = false;
    await recovery.getByRole('link').press('Enter');
    await expect(page).toHaveURL(new URL('/' + other.kind, origin).href);
    await expect(page.getByRole('heading', { name: other.title })).toBeVisible();
  });

  test(`${article.kind} detail outage offers same story retry and section exit, true missing stays distinct`, async ({ page }) => {
    box.detailUnavailable = true;
    await page.setViewportSize({ width: 320, height: 920 });
    const url = new URL(detailPath, origin).href;
    await page.goto(url);
    await page.addStyleTag({ content: 'html{font-size:140%}' });
    const recovery = page.getByRole('status').filter({ hasText: 'We couldn’t load this story.' });
    await expect(recovery).toBeVisible();
    await expect(page.getByRole('heading', { name: 'We couldn’t load this story.', level: 1 })).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel=canonical]')).toHaveCount(0);
    await expect(recovery.getByRole('link', { name: article.kind === 'news' ? 'Back to news' : 'Back to the journal' })).toHaveAttribute('href', listPath);
    await keyboardRecovery(recovery);
    await recoveryAxe(page, '.hub-editorial-recovery');
    await plate(page, `${article.kind}-article-recovery-320`, recovery);
    const detailReads = () => box.reads.filter(read => read.type === 'detail' && read.slug === article.slug).length;
    expect(detailReads()).toBeGreaterThanOrEqual(1);
    const beforeRetry = box.reads.length;
    box.detailUnavailable = false;
    await recovery.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { name: article.title, level: 1 })).toBeVisible();
    const retryDetails = box.reads.slice(beforeRetry).filter(read => read.type === 'detail');
    expect(retryDetails.length).toBeGreaterThanOrEqual(1);
    expect(retryDetails.every(read => read.slug === article.slug)).toBe(true);
    for (const slug of ['missing-story', fixtures.find(value => value.kind !== article.kind).slug]) {
      await page.goto(new URL(listPath + '/' + slug, origin).href);
      await expect(page.getByRole('heading', { name: "Let’s find your next read." })).toBeVisible();
      await expect(recovery).toHaveCount(0);
    }
    box.detailUnavailable = true;
    await page.goto(url);
    await recovery.getByRole('link').press('Enter');
    await expect(page).toHaveURL(new URL(listPath, origin).href);
    await expect(page.getByRole('heading', { name: article.title })).toBeVisible();
  });
}
