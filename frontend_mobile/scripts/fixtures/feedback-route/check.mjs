import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';
const port = process.env.CT_FEEDBACK_FIXTURE_PORT ?? '4444';
const origin = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_FEEDBACK_EVIDENCE ? resolve(process.env.CT_FEEDBACK_EVIDENCE) : undefined;
const baseline = process.argv.includes('--baseline');
const axe = process.env.CT_AXE_SCRIPT;
let logs = '';
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const output of [server.stdout, server.stderr]) output.on('data', text => { logs = (logs + text).slice(-12000); });
let browser;
try {
  for (let attempt = 0; ; attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(origin).then(res => res.ok).catch(() => false)) break;
    if (attempt >= 100) throw Error('Local fixture did not start: ' + logs);
    await delay(100);
  }
  if (evidence) await mkdir(evidence, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH || undefined, headless: true });
  async function open(path, search, width) {
    const page = await browser.newPage({ viewport: { width, height: 920 }, reducedMotion: 'reduce' });
    const errors = [], remote = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.stack); });
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      remote.push(route.request().url());
      return route.abort();
    });
    await page.goto(origin + path + '?scale=' + (width === 320 ? '1.5' : '1') + '&' + search,
      { timeout: 60000, waitUntil: 'domcontentloaded' });
    page.setDefaultTimeout(12000);
    return { page, async finish(expected) {
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
      assert.deepEqual(await page.evaluate(() => window.unexpected), []);
      assert.deepEqual(await page.evaluate(() => window.calls.map(r => [r.method,r.params.page,r.params.pharmacy_id ?? null])), expected);
      await page.close();
    } };
  }
  const visible = (page, text) => page.getByText(text, { exact: true }).waitFor();
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const capture = async (page, name) => {
    await page.evaluate(() => document.fonts.ready);
    if (evidence) await page.screenshot({ path: resolve(evidence, name + '.png') });
  };
  async function checkAction(page, action, name) {
    await action.waitFor();
    const box = await action.boundingBox();
    assert.ok(box.x >= 8 && box.x + box.width <= 312 && box.height >= 44);
    assert.ok(await action.evaluate(element => {
      const body = element.getBoundingClientRect();
      const label = [...element.querySelectorAll('*')].find(child => child.textContent === element.textContent && !child.children.length);
      if (!label || label.scrollWidth > label.clientWidth + 1) return false;
      const text = label.getBoundingClientRect();
      return text.width <= body.width && text.x >= body.x && text.right <= body.right;
    }));
    if (axe) {
      await page.addScriptTag({ path: axe });
      const violations = await action.evaluate(async element => (await window.axe.run(element,
        { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] } })).violations.map(({ id }) => id));
      assert.deepEqual(violations, []);
      console.log('PASS scoped Axe', name);
    }
  }
  const scope = (pages, pharmacy = null) => pages.map(page => ['GET', String(page), pharmacy]);
  for (const [width, query, pharmacy, title] of [[320, '', null, 'My ratings received'], [390, 'pharmacy_id=7', '7', 'Pharmacy ratings received']]) {
    const { page, finish } = await open('/ratings', query, width);
    await visible(page, title);
    await visible(page, 'Clear handover and a helpful team.');
    await capture(page, 'healthy-ratings-' + width);
    await finish(scope([1], pharmacy));
    console.log('PASS ratings healthy', width, query || 'self');
  }
  {
    const { page, finish } = await open('/ratings', 'scenario=missing', 320);
    await button(page, 'Next').press('Enter');
    if (baseline) {
      await button(page, 'Retry').waitFor();
      assert.equal(await button(page, 'Back to first page').count(), 0);
      await capture(page, 'missing-ratings');
      await finish(scope([1,2]));
      console.log('BASELINE confirmed missing action');
    } else {
      await visible(page, 'That ratings page is no longer available.');
      const recover = button(page, 'Back to first page');
      await recover.waitFor();
      assert.equal(await button(page, 'Refresh').count(), 0);
      await page.waitForFunction(() => document.activeElement?.textContent?.includes('Back to first page'));
      await checkAction(page, recover, 'ratings first-page recovery action');
      await capture(page, 'missing-ratings');
      await page.keyboard.press('Enter');
      await visible(page, 'Clear handover and a helpful team.');
      await finish(scope([1,2,1]));
      console.log('PASS exact missing page → keyboard recovery → first page');
    }
  }
  if (!baseline) for (const scenario of ['transient','other-404','denied','empty','duplicate']) {
    const { page, finish } = await open('/ratings', (scenario === 'duplicate' ? 'pharmacy_id=7&pharmacy_id=8' : 'pharmacy_id=7') + '&scenario=' + scenario, 320);
    if (scenario === 'duplicate') {
      await visible(page, 'Choose a valid pharmacy rating inbox.');
      await finish(scope([]));
    } else if (scenario === 'denied') {
      await visible(page, 'Your account cannot view this pharmacy rating inbox.');
      await button(page, 'Review access').press('Enter');
      assert.equal(await page.evaluate(() => window.fixtureRoutes[0]?.pathname), '/access-denied');
      await finish(scope([1], '7'));
    } else if (scenario === 'empty') {
      await visible(page, 'No ratings yet');
      await finish(scope([1], '7'));
    } else {
      await button(page, 'Next').press('Enter');
      assert.equal(await button(page, 'Back to first page').count(), 0);
      await button(page, 'Retry').press('Enter');
      await visible(page, 'Older feedback from this inbox.');
      await finish(scope([1,2,2], '7'));
    }
    console.log('PASS ratings', scenario);
  }
  if (!process.argv.includes('--ratings-only')) for (const [width, scenario] of [[320,'healthy'],[390,'healthy'],[320,'denied'],[320,'empty'],[320,'transient']]) {
    const { page, finish } = await open('/shift-reviews', 'pharmacy_id=7&scenario=' + scenario, width);
    const expected = [1];
    if (scenario === 'denied') {
      await visible(page, baseline ? 'These shift reviews are unavailable. Refresh to recheck your pharmacy access.' : 'You don’t have access to these shift reviews.');
      if (!baseline) {
        const action = button(page, 'Review access');
        await checkAction(page, action, 'shift-reviews denied action');
        await capture(page, 'denied-shift-reviews-320');
        await action.press('Enter');
        assert.equal(await page.evaluate(() => window.fixtureRoutes[0]?.pathname), '/access-denied');
      }
    } else if (scenario === 'empty') await visible(page, 'No completed confirmed posted shifts are available.');
    else {
      if (scenario === 'transient') {
        const label = baseline ? 'Refresh reviews' : 'Retry';
        await visible(page, baseline ? 'These shift reviews are unavailable. Refresh to recheck your pharmacy access.' : 'Couldn’t load the completed shift reviews.');
        if (!baseline) {
          await checkAction(page, button(page, label), 'shift-reviews transient action');
          await capture(page, 'transient-shift-reviews-320');
        }
        await button(page, label).press('Enter');
        expected.push(1);
      }
      await visible(page, 'Sample private shift note');
      if (scenario === 'healthy') await capture(page, 'healthy-shift-reviews-' + width);
    }
    await finish(scope(expected, '7'));
    console.log('PASS shift-reviews', scenario, width);
  }
  if (!baseline && !process.argv.includes('--ratings-only')) {
    const { page, finish } = await open('/shift-reviews', 'scenario=invalid', 320);
    await visible(page, 'Open shift reviews from a pharmacy notification.');
    const action = button(page, 'Open notifications');
    await action.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.fixtureRoutes), ['/notifications']);
    await finish(scope([]));
    console.log('PASS shift-reviews unscoped link → notifications, no read');
  }
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
