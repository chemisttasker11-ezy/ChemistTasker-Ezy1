import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {get} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const port = process.env.CT_MARKETPLACE_TRANSFERS_FIXTURE_PORT ?? '4512';
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_MARKETPLACE_TRANSFERS_EVIDENCE;
const ready = () => new Promise(done => {
  const request = get(base, response => {response.resume(); done(response.statusCode === 200);});
  request.on('error', () => done(false));
  request.setTimeout(750, () => request.destroy());
});
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {stdio: ['ignore', 'pipe', 'pipe']});
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => {logs = (logs + chunk).slice(-12000);});
try {
  if (evidence) await mkdir(evidence, {recursive: true});
  for (let count = 0; !(await ready()); count++) {
    assert.equal(server.exitCode, null, logs);
    if (count > 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({executablePath: process.env.CT_CHROMIUM_PATH, headless: true});
  for (const [width, scale] of [[390, 1], [320, 1.4]]) {
    const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'});
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    const frame = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path: resolve(evidence, width + '-' + scale + '-' + name + '.png'), animations: 'disabled'});
    };
    await page.goto(base + '/marketplace/transfers?scale=' + scale);
    const item = page.getByText('Stockroom label holder', {exact: true});
    const next = page.getByRole('button', {name: 'Next', exact: true});
    const previous = page.getByRole('button', {name: 'Previous', exact: true});
    const empty = page.getByText('No transfers', {exact: true});
    await item.waitFor();
    await page.getByText('Banksia Pharmacy → Paperbark Pharmacy', {exact: true}).waitFor();
    await frame('first-page');
    assert.equal(await next.isEnabled(), true);
    await next.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => Boolean(window.releasePageTwo));
    assert.equal(await empty.count(), 0);
    assert.equal(await item.count(), 0);
    await page.evaluate(() => window.releasePageTwo());
    await page.getByText('Unable to load', {exact: true}).waitFor();
    assert.equal(await empty.count(), 0);
    assert.equal(await item.count(), 0);
    assert.equal(await page.getByText('Synthetic private diagnostic').count(), 0);
    await frame('failed-page');
    assert.equal(await next.isEnabled(), baseline, 'Next must only be enabled by a verified response for the current page');
    if (!baseline) {
      assert.equal(await page.getByRole("button", {name: "Refresh", exact: true}).count(), 0);
      const retry = page.getByRole('button', {name: 'Try again', exact: true});
      const bounds = await retry.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.height >= 44);
      await retry.focus();
      await page.keyboard.press('Enter');
      await empty.waitFor();
      await frame('confirmed-empty');
      assert.equal(await next.isEnabled(), false);
      assert.equal(await previous.isEnabled(), true);
      await previous.focus();
      await page.keyboard.press('Enter');
      await item.waitFor();
    }
    assert.deepEqual(await page.evaluate(() => window.calls.map(call => [call.method, call.page])),
      (baseline ? ['1', '2'] : ['1', '2', '2', '1']).map(value => ['GET', value]));
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log('PASS', baseline ? 'baseline reproduced' : 'same-page transfer recovery', width, scale);
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
