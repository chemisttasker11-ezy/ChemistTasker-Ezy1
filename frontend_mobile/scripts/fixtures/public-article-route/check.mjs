import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const port = process.env.CT_PUBLIC_ARTICLE_PORT ?? '4669';
const origin = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_PUBLIC_ARTICLE_EVIDENCE;
const article = 'Pharmacy community stories';
const target = '/explore/article/pharmacy-community';
const root = '/api/v1/public-hub/articles/';
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url)), ...(baseline ? ['--fixture-original'] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-7500); });
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; ; count++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(origin).then(r => r.ok).catch(() => false)) break;
    if (count > 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH,
    args: ['--no-sandbox', '--renderer-process-limit=1', '--disable-gpu'] });
  const scenarios = [
    ['empty', '/explore/news', 390, 1], ['initial', '/explore/learning', 320, 2],
    ['pagination', '/explore/blog', 390, 1], ['missing', target, 320, 2],
    ['detail', target, 320, 2], ['healthy', '/explore', 390, 1],
    ...(!baseline ? [['states', '/explore/learning', 320, 2]] : []),
  ];
  for (const [scenario, routePath, width, scale] of scenarios.filter(row => !process.env.CT_PUBLIC_ARTICLE_CASE || row[0] === process.env.CT_PUBLIC_ARTICLE_CASE)) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(22000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', entry => new URL(entry.request().url()).origin === origin
      ? entry.continue()
      : (remote.push(entry.request().url()), entry.abort()));
    await page.goto(origin + routePath + '?scenario=' + scenario + '&scale=' + scale, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const calls = () => page.evaluate(() => window.articleCalls);
    const waitReads = n => page.waitForFunction(n => window.articleCalls.length === n, n);
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const button = name => page.getByRole('button', { name, exact: true });
    const byText = name => page.getByText(name, { exact: true });
    const keyboard = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const actionFits = async locator => {
      const box = await locator.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.height >= 44, JSON.stringify(box));
    };
    const frame = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode().catch(() => {}))));
      await page.screenshot({ path: resolve(evidence, scenario + '-' + name + '.png'), animations: 'disabled' });
    };
    const preciseRead = (path, query, route = routePath) => ({ route, path, query, method: 'GET', authorization: false });

    if (scenario === 'empty') {
      await byText(article).waitFor();
      await button('Topic Industry').click();
      await waitReads(2);
      const search = page.getByPlaceholder('Search published articles');
      await search.fill('no stories');
      await byText('No published articles match these filters.').waitFor();
      await frame('before-clear');
      await keyboard(button(baseline ? 'Refresh' : 'Clear filters'));
      await byText(article).waitFor();
      assert.deepEqual((await calls()).map(c => c.query), [
        { kind: 'news' }, { topic: 'industry', kind: 'news' }, { topic: 'industry', kind: 'news', q: 'no stories' },
        ...(baseline ? [{ topic: 'industry', kind: 'news', q: 'no stories' }, { topic: 'industry', kind: 'news' }] : [{ kind: 'news' }]),
      ]);
      assert.equal(await search.inputValue(), '');
    } else if (scenario === 'initial' || scenario === 'detail') {
      const status = page.getByRole('alert');
      await (baseline
        ? status.filter({ hasText: 'Request failed with status 503' })
        : byText(scenario === 'initial' ? 'Articles couldn’t load.' : 'This article couldn’t load.')).waitFor();
      await frame('temporary');
      const retry = button(baseline ? 'Retry' : 'Try again');
      if (!baseline) await actionFits(retry);
      await keyboard(retry);
      await page.keyboard.press('Enter');
      await waitReads(2);
      await page.evaluate(() => window.releaseArticleRead());
      await byText(article).waitFor();
      const query = scenario === 'initial' ? { topic: 'career' } : {};
      assert.deepEqual((await calls()).slice(0, 2), [
        preciseRead(scenario === 'initial' ? root : root + 'pharmacy-community/', query),
        preciseRead(scenario === 'initial' ? root : root + 'pharmacy-community/', query),
      ]);
      if (scenario === 'detail') assert.equal((await calls()).length, 3);
      else assert.equal((await calls()).length, 2);
    } else if (scenario === 'states') {
      await byText('Articles couldn’t load.').waitFor();
      assert.equal(await byText('No articles have been published here yet.').count(), 0);
      await keyboard(button('Try again'));
      await byText('No articles have been published here yet.').waitFor();
      await actionFits(button('Refresh'));
      assert.equal(await button('Clear filters').count(), 0);
      assert.deepEqual(await calls(), [preciseRead(root, { topic: 'career' }), preciseRead(root, { topic: 'career' })]);
    } else if (scenario === 'pagination') {
      await byText(article).waitFor();
      await keyboard(button('Load more articles'));
      await (baseline
        ? page.getByRole('alert').filter({ hasText: 'Request failed with status 503' })
        : byText('More articles could not load.')).waitFor();
      assert.ok(await byText(article).isVisible());
      await frame('pagination');
      await keyboard(button(baseline ? 'Load more articles' : 'Retry more articles'));
      await byText('A second community story').waitFor();
      assert.ok(await byText(article).isVisible());
      assert.deepEqual((await calls()).map(c => c.query), [{ kind: 'blog' }, { page: '2', kind: 'blog' }, { page: '2', kind: 'blog' }]);
    } else if (scenario === 'missing') {
      if (baseline) {
        await page.getByRole('alert').filter({ hasText: 'Synthetic internal article service diagnostic' }).waitFor();
        assert.ok(await button('Retry').isVisible());
        await frame('missing');
      } else {
        await byText('This article is no longer available.').waitFor();
        assert.equal(await button('Try again').count(), 0);
        const browse = button('Back to Explore');
        await actionFits(browse); await frame('missing');
        await keyboard(browse);
        await page.waitForURL(origin + '/explore');
        await byText('Explore ChemistTasker').waitFor();
      }
      assert.deepEqual((await calls()), [preciseRead(root + 'pharmacy-community/', {})]);
    } else {
      await byText('Explore ChemistTasker').waitFor();
      await frame('explore');
      await byText('Blog').click();
      await page.waitForURL('**/explore/blog');
      await byText(article).waitFor();
      await frame('feed');
      await byText(article).click();
      await page.waitForURL('**' + target);
      await byText('A welcoming team makes learning together easier.').waitFor();
      await page.getByRole('img', { name: 'Synthetic editorial cover' }).waitFor();
      await frame('article');
      await keyboard(button('Back'));
      await page.waitForURL('**/explore/blog');
      await byText(article).waitFor();
      assert.deepEqual((await calls()), [
        preciseRead(root, { kind: 'blog' }, '/explore/blog'),
        preciseRead(root + 'pharmacy-community/', {}, target),
        preciseRead(root + 'pharmacy-community/comments/', {}, target),
        preciseRead(root, { kind: 'blog' }, '/explore/blog'),
      ]);
    }
    assert.equal(await noOverflow(), true);
    assert.deepEqual(await page.evaluate(() => window.unexpectedArticleCalls), []);
    assert.deepEqual(remote, []); assert.deepEqual(errors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', scenario, width, scale);
    await page.close();
  }
} catch (error) { console.error(logs); throw error; } finally { await browser?.close(); server.kill(); }
