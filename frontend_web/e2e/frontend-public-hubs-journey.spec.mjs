import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const origin = new URL(process.env.CT_HUBS_ORIGIN || 'http://127.0.0.1:5063');
const apiPort = Number(process.env.CT_HUBS_API_PORT || 5064);
const baseline = process.env.CT_HUBS_BASELINE === '1';
const artifacts = process.env.CT_HUBS_EVIDENCE;
const axePath = process.env.CT_AXE_SCRIPT;
const directoryPath = '/api/v1/public-hub/community/';
const feedPath = '/api/v1/public-hub/community/pharmacist/posts/';
const postPath = '/api/v1/public-hub/posts/73/';
const post = {
  id: 73, platform_hub: 'pharmacist', body: '', author_name: 'Synthetic Editorial',
  created_at: '2026-12-01T06:00:00Z', allow_comments: true, is_pinned: true,
  comment_count: 0, reactions: {}, can_interact: false, can_edit: false, attachments: [],
  editorial: {
    title: 'Morning handovers for the pharmacy team',
    body_document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Synthetic conversation for the route check.' }] }] },
  },
};
const mediaPost = {
  ...post,
  id: 74,
  attachments: [{
    id: 75, kind: 'image', url: '/api/hub/attachments/75/',
    name: 'community-handover-illustration.png', content_type: 'image/png',
  }],
};
const mediaPostPath = '/api/v1/public-hub/posts/74/';
const mediaPath = '/api/v1/public-hub/attachments/75/';
const hubs = [
  { key: 'pharmacist', label: 'Pharmacist Hub', can_post: false, can_interact: false },
  { key: 'public', label: 'ChemistTasker Hub', can_post: false, can_interact: false },
];
const listing = rows => ({ count: rows.length, next: null, previous: null, results: rows });
let fixture;
let states;
let requests;
let unexpected;
let withMedia;
test.skip(process.env.CT_RUN_HUBS_JOURNEY !== '1', 'Requires a production Next app and synthetic community fixture on loopback');
test.describe.configure({ mode: 'default' });
test.beforeAll(async () => {
  expect(origin.protocol).toBe('http:');
  expect(origin.hostname).toBe('127.0.0.1');
  const illustration = await readFile(new URL('./fixtures/community-handover-illustration.png', import.meta.url));
  fixture = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname;
    requests.push([req.method, path, url.search]);
    if (!['GET', 'HEAD'].includes(req.method)) {
      unexpected.push([req.method, path]);
      res.writeHead(405).end();
      return;
    }
    let status = states.get(path);
    let data = {};
    if (!status) {
      if (path === directoryPath) data = hubs;
      else if (path === feedPath) data = listing([withMedia ? mediaPost : post]);
      else if (withMedia && path === mediaPostPath) data = mediaPost;
      else if (withMedia && path === mediaPostPath + 'comments/') data = listing([]);
      else if (withMedia && path === mediaPath) {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Disposition': 'inline; filename="community-handover-illustration.png"',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        }).end(req.method === 'HEAD' ? undefined : illustration);
        return;
      } else if (path === postPath) data = post;
      else if (path === postPath + 'comments/' || path === '/api/v1/public-hub/community/pharmacist/polls/') data = listing([]);
      else if (path === '/api/v1/users/me/') status = 401;
      else if (path === '/api/v1/public-hub/posts/8901/') status = 404;
      else { unexpected.push([req.method, path]); status = 404; }
    }
    res.writeHead(status || 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  });
  await new Promise((resolve, reject) => fixture.listen(apiPort, '127.0.0.1', resolve).once('error', reject));
});
test.beforeEach(async ({ page }) => {
  withMedia = false;
  states = new Map();
  requests = [];
  unexpected = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin.origin) return route.abort();
    if (!['GET', 'HEAD'].includes(req.method())) { unexpected.push([req.method(), url.pathname]); return route.abort(); }
    return route.continue();
  });
});
test.afterEach(() => expect(unexpected).toEqual([]));
test.afterAll(async () => {
  if (fixture) await new Promise(resolve => { fixture.close(resolve); fixture.closeAllConnections(); });
});

async function configure(page, width) {
  await page.setViewportSize({ width, height: 960 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-06T04:00:00Z'));
  await page.addInitScript(size => {
    if (size === 320) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '140%'; });
  }, width);
}
async function capture(page, name) {
  if (!artifacts) return;
  await page.evaluate(() => document.fonts.ready);
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: join(artifacts, name + '.png'), animations: 'disabled', fullPage: true });
}

for (const width of [320, 1440]) test('actual signed-out directory to conversation and back at ' + width, async ({ page }) => {
  await configure(page, width);
  await page.goto(new URL('/hubs', origin).href);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Find your community.' })).toBeVisible();
  await capture(page, 'directory-' + width);
  const selected = main.getByRole('link', { name: /Pharmacist Hub/ });
  await selected.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/hubs\/pharmacist$/);
  await expect(main.getByRole('heading', { name: 'Pharmacist Hub' })).toBeVisible();
  await expect(main.getByRole('heading', { name: post.editorial.title })).toBeVisible();
  await capture(page, 'hub-' + width);
  const comment = main.getByRole('link', { name: 'Comment', exact: true });
  await comment.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/hubs\/posts\/73$/);
  await expect(main.getByRole('heading', { name: post.editorial.title })).toBeVisible();
  await expect(main.getByText('No comments yet.')).toBeVisible();
  await expect(main.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', /next=(?:%2F|\/)hubs/);
  await expect(main.getByRole('button', { name: /^(Like|Report|Edit post|Write a comment)$/ })).toHaveCount(0);
  await capture(page, 'conversation-' + width);
  await main.getByRole('link', { name: 'Back to the hub' }).click();
  await expect(page).toHaveURL(/\/hubs\/pharmacist$/);
  await main.getByRole('link', { name: 'All communities' }).click();
  await expect(page).toHaveURL(/\/hubs$/);
  await expect(main.getByRole('heading', { name: 'Find your community.' })).toBeVisible();
  const getPaths = requests.filter(([method]) => method === 'GET').map(([, path]) => path);
  for (const key of [directoryPath, feedPath, postPath, postPath + 'comments/']) expect(getPaths).toContain(key);
});

for (const width of [320, 1440]) test('signed-out public conversation keeps its loaded image at ' + width, async ({ page }) => {
  withMedia = true;
  await configure(page, width);
  await page.goto(new URL('/hubs', origin).href);

  const main = page.getByRole('main');
  const image = main.getByRole('img', { name: 'Photo shared by Synthetic Editorial', exact: true });

  async function verifyImage(name) {
    await expect(image).toBeVisible();
    await image.scrollIntoViewIfNeeded();
    // Product CSS alone cannot prove a lazy-loaded image is present.
    await expect.poll(() => image.evaluate(img => [img.complete, img.naturalWidth, img.naturalHeight]))
      .toEqual([true, 640, 360]);
    const mediaLink = main.getByRole('link', { name: 'Photo shared by Synthetic Editorial', exact: true });
    await expect(mediaLink).toHaveAttribute('href', '/api/hub/attachments/75/');
    await expect(mediaLink).toHaveAttribute('target', '_blank');
    await expect(mediaLink).toHaveAttribute('rel', /\bnoopener\b/);
    const box = await image.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height / box.width).toBeCloseTo(360 / 640, 2);
    await expect(main.getByText('This attachment is currently unavailable.')).toHaveCount(0);
    await capture(page, name + '-' + width);
  }

  const hubLink = main.getByRole('link', { name: /Pharmacist Hub/ });
  await hubLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new URL('/hubs/pharmacist', origin).href);
  await expect(main.getByRole('heading', { name: mediaPost.editorial.title })).toBeVisible();
  await verifyImage('media-hub');
  const comment = main.getByRole('link', { name: 'Comment', exact: true });
  await comment.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new URL('/hubs/posts/74', origin).href);
  await expect(main.getByRole('heading', { name: mediaPost.editorial.title })).toBeVisible();
  await expect(main.getByText('No comments yet.')).toBeVisible();
  if (width === 320) {
    expect(await page.locator('html').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(22.4, 1);
  }
  const memberLink = main.getByRole('link', { name: 'Sign in', exact: true });
  await expect(memberLink).toHaveAttribute('href', /next=(?:%2F|\/)hubs(?:%2F|\/)posts(?:%2F|\/)74/);
  await expect(main.getByRole('button', { name: /^(Like|Report|Edit post|Post comment)$/ })).toHaveCount(0);
  await expect(main.getByRole('textbox', { name: 'Write a comment' })).toHaveCount(0);
  await verifyImage('media-conversation');
  if (axePath) {
    await page.addScriptTag({ path: axePath });
    const violations = await main.evaluate(async el => (await window.axe.run(el, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) })));
    expect(violations).toEqual([]);
  }

  // Make the non-colour sign-in affordance mandatory even when Axe is not installed.
  await expect(memberLink).toHaveCSS('text-decoration-line', 'underline');

  const back = main.getByRole('link', { name: 'Back to the hub' });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new URL('/hubs/pharmacist', origin).href);
  await main.getByRole('link', { name: 'All communities' }).click();
  await expect(page).toHaveURL(new URL('/hubs', origin).href);
  const getPaths = requests.filter(([method]) => method === 'GET').map(([, path]) => path);
  for (const path of [directoryPath, feedPath, mediaPostPath, mediaPostPath + 'comments/', mediaPath]) {
    expect(getPaths).toContain(path);
  }
});

for (const route of ['/hubs/missing-community', '/hubs/posts/8901', '/hubs/posts/not-a-conversation']) test('genuinely missing has working contextual escape: ' + route, async ({ page }) => {
  await configure(page, 320);
  await page.goto(new URL(route, origin).href);
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  if (baseline) {
    await expect(main.getByRole('heading', { name: /This page isn't here/i })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Browse all communities' })).toHaveCount(0);
    await capture(page, route.endsWith('not-a-conversation') ? 'post-malformed-320' : route.includes('/posts/') ? 'post-missing-320' : 'hub-missing-320');
    return;
  }
  await expect(main.getByRole('heading', { name: 'This community page isn’t available.' })).toBeVisible();
  await capture(page, route.endsWith('not-a-conversation') ? 'post-malformed-320' : route.includes('/posts/') ? 'post-missing-320' : 'hub-missing-320');
  if (route.endsWith('not-a-conversation')) expect(requests.some(([, path]) => path.startsWith('/api/v1/public-hub/posts/'))).toBe(false);
  await main.getByRole('link', { name: 'Browse all communities' }).click();
  await expect(page).toHaveURL(/\/hubs$/);
  await expect(main.getByRole('heading', { name: 'Find your community.' })).toBeVisible();
});

for (const [name, route, path, heading] of [
  ['directory', '/hubs', directoryPath, 'Find your community.'],
  ['hub', '/hubs/pharmacist', feedPath, 'Pharmacist Hub'],
  ['post', '/hubs/posts/73', postPath, post.editorial.title],
]) test('temporary ' + name + ' failure retries its exact route and keeps query', async ({ page }) => {
  await configure(page, 320);
  states.set(path, 503);
  const routeWithQuery = new URL(route + '?from=community', origin);
  await page.goto(routeWithQuery.href);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'The community is temporarily unavailable.' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'This community page isn’t available.' })).toHaveCount(0);
  const retry = main.getByRole('button', { name: 'Try again' });
  await retry.focus();
  await capture(page, name + '-outage-320');
  if (!baseline && axePath && name === 'post') {
    await page.addScriptTag({ path: axePath });
    const output = await main.evaluate(async el => (await window.axe.run(el, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    })).violations.map(v => v.id));
    expect(output).toEqual([]);
    const box = await retry.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  const before = requests.filter(([, p]) => p === path).length;
  states.delete(path);
  await page.keyboard.press('Enter');
  if (baseline) {
    // Characterize the original reset: the restored fixture gets no new server read.
    await new Promise(resolve => setTimeout(resolve, 750));
    expect(requests.filter(([, p]) => p === path).length).toBe(before);
    await expect(main.getByRole('heading', { name: 'The community is temporarily unavailable.' })).toBeVisible();
    await expect(page).toHaveURL(routeWithQuery.href);
    return;
  }
  await expect(main.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  await expect(page).toHaveURL(routeWithQuery.href);
  expect(requests.filter(([, p]) => p === path).length).toBeGreaterThan(before);
});

test('temporary deeper-route error can open the actual community directory', async ({ page }) => {
  test.skip(baseline, 'Old boundary lacked a direct communities link');
  await configure(page, 320);
  states.set(postPath, 503);
  await page.goto(new URL('/hubs/posts/73', origin).href);
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Browse all communities' }).click();
  await expect(page).toHaveURL(/\/hubs$/);
  await expect(main.getByRole('heading', { name: 'Find your community.' })).toBeVisible();
});
