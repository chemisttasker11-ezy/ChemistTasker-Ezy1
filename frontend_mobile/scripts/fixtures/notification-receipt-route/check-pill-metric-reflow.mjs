import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const port = process.env.CT_NOTIFICATION_RECEIPT_PORT ?? '4679';
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_PILL_REFLOW_EVIDENCE;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
  env: { ...process.env, CT_NOTIFICATION_RECEIPT_PORT: port },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let browser, logs = '';
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-10000); });

const metrics = [
  ['Balance', 17], ['Earned', 0], ['Spent', 0], ['Shift post cost', 2],
  ['Shift links shared', 0], ['Friend links shared', 0], ['Waiting verification', 0], ['Rewards awarded', 0],
];

try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; ; count++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(base).then(r => r.ok).catch(() => false)) break;
    if (count > 150) throw new Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, headless: true });
  for (const [width, scale] of [[320, 2], [390, 1]]) {
    const page = await browser.newPage({ viewport: { width, height: 950 }, reducedMotion: 'reduce' });
    const errors = [], remote = [];
    let dimensionsBridged = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) {
        remote.push(url.href);
        return route.abort();
      }
      const response = await fetch(url);
      const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
      // The inherited fixture scales Text. Bridge that same synthetic setting into
      // the RNW dimensions hook so it also exercises the product's native reflow.
      if (url.pathname.endsWith('/post-shift-route/rn.mjs')) {
        dimensionsBridged = true;
        assert.equal(response.status, 200);
        const body = await response.text() + '\nexport const useWindowDimensions = () => ({width:innerWidth,height:innerHeight,scale:devicePixelRatio,fontScale:Number(new URLSearchParams(location.search).get("scale")??1)});\n';
        return route.fulfill({ contentType, body });
      }
      return route.fulfill({ status: response.status, contentType, body: Buffer.from(await response.arrayBuffer()) });
    });
    await page.goto(base + '/rewards/pills?scale=' + scale);
    await page.getByRole('heading', { name: 'Pill rewards', exact: true }).waitFor();
    await page.getByText('synthetic-code', { exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.ok(dimensionsBridged);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const results = [];
    for (const [label, value] of metrics) {
      const tile = page.getByLabel(label + ', ' + value, { exact: true });
      const caption = tile.getByText(label, { exact: true });
      const result = await caption.evaluate((element, viewport) => {
        const text = element.firstChild;
        const tile = element.parentElement.getBoundingClientRect();
        const bounds = element.getBoundingClientRect();
        const textRange = document.createRange();
        const broken = [];
        for (const word of text.textContent.matchAll(/\S+/g)) {
          textRange.setStart(text, word.index);
          textRange.setEnd(text, word.index + word[0].length);
          const fragments = [...textRange.getClientRects()];
          if (fragments.length !== 1 ||
             fragments.some(rect => rect.x < bounds.x - 0.5 || rect.right > bounds.right + 0.5)) {
            broken.push(word[0]);
          }
        }
        return {
          left: tile.x, top: tile.y, width: tile.width,
          fits: tile.x >= 0 && tile.right <= viewport,
          broken,
          color: getComputedStyle(element).color,
          tint: getComputedStyle(element.parentElement).backgroundColor,
        };
      }, width);
      assert.ok(result.fits, label + ' must fit the viewport');
      results.push({ label, ...result });
    }
    if (scale === 2) {
      if (baseline) assert.ok(results.slice(0, 3).some(tile => tile.broken.length), 'Baseline must reproduce a split summary word');
      else {
        assert.deepEqual(results.flatMap(tile => tile.broken), []);
        assert.ok(results.every((tile, index) => index === 0 || tile.top > results[index - 1].top), 'Large-text tiles stack in reading order');
      }
    } else {
      assert.equal(results[0].top, results[1].top, 'Standard summary stays compact');
      assert.equal(results[4].top, results[5].top, 'Standard referral metrics stay compact');
    }
    assert.deepEqual((await page.evaluate(() => window.calls))
      .filter(call => call.path.startsWith('/api/v1/pill-rewards/'))
      .map(call => [call.method, call.path, call.scope, call.authorised]).sort(), [
      ['GET', '/api/v1/pill-rewards/balance/', 77, true],
      ['GET', '/api/v1/pill-rewards/history/', 77, true],
      ['GET', '/api/v1/pill-rewards/referral-code/', 77, true],
      ['GET', '/api/v1/pill-rewards/referrals/', 77, true],
    ]);
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    if (evidence) {
      const prefix = resolve(evidence, 'pill-reflow-' + width);
      await page.screenshot({ path: prefix + '-summary.png', animations: 'disabled' });
      await page.getByRole('heading', { name: 'Referral pipeline', exact: true }).evaluate(el => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: prefix + '-referrals.png', animations: 'disabled' });
    }
    console.log('PASS', baseline ? 'baseline' : 'candidate', width, scale, JSON.stringify(results));
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
