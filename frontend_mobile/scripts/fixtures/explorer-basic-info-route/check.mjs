import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const base = 'http://127.0.0.1:' + (process.env.CT_EXPLORER_BASIC_PORT ?? '4615');
const evidence = process.env.CT_EXPLORER_BASIC_EVIDENCE;
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-16000); });
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; ; count++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(base).then(r => r.ok).catch(() => false)) break;
    if (count > 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH });
  const cases = [['temporary', 320, 2], ['healthy', 390, 1], ...(baseline ? [] : [['denied', 320, 2], ['switch', 390, 1], ['empty', 390, 1], ['invalid', 390, 1]])];
  for (const [scenario, width, scale] of cases.filter(row => !process.env.CT_EXPLORER_BASIC_CASE || row[0] === process.env.CT_EXPLORER_BASIC_CASE)) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const errors = [], remote = [];
    page.setDefaultTimeout(24000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()), route.abort()));
    const startsOnProfile = scenario === 'healthy';
    await page.goto(base + '/explorer/' + (startsOnProfile ? 'profile' : 'profile-basic-info') + '?scenario=' + scenario + '&scale=' + scale, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const frame = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(evidence, scenario + '-' + name + '.png'), animations: 'disabled' });
    };
    const reads = () => page.evaluate(() => window.calls.filter(c => c.route === '/explorer/profile-basic-info'));
    const waitReads = n => page.waitForFunction(n => window.calls.filter(c => c.route === '/explorer/profile-basic-info').length === n, n);
    const save = page.getByRole('button', { name: 'Save', exact: true });
    const verify = page.getByRole('button', { name: 'Submit & Verify Basic' });
    const displayedValue = value => page.locator('input').evaluateAll((els, value) => els.some(el => el.value === value), value);
    const waitValue = value => page.waitForFunction(value => [...document.querySelectorAll('input')].some(el => el.value === value), value);
    const press = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const fits = async locator => {
      const box = await locator.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.height >= 44, JSON.stringify(box));
      assert.equal(await locator.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    };
    const noForm = async () => {
      assert.equal(await save.count(), 0);
      assert.equal(await verify.count(), 0);
      assert.equal(await page.locator('input').count(), 0);
    };
    if (scenario === 'healthy') {
      await page.getByText('First explorer', { exact: true }).waitFor();
      await page.getByText('Basic Info', { exact: true }).waitFor();
      await page.getByText('Checking verification', { exact: true }).waitFor({ state: 'hidden' });
      await frame('profile');
      await page.getByText('Basic Info', { exact: true }).click();
      await waitValue('verified-first');
      assert.equal(await page.locator('input').evaluateAll(els => els.find(el => el.value === 'First')?.readOnly), true);
      await save.waitFor(); await verify.waitFor(); await frame('form');
    } else if (scenario === 'temporary' && baseline) {
      await save.waitFor(); await verify.waitFor();
      assert.ok(await page.getByText('Request failed with status 503').isVisible());
      assert.equal(await displayedValue('verified-first'), false);
      await frame('false-editable');
    } else if (scenario === 'temporary' || scenario === 'invalid') {
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      const exit = page.getByRole('button', { name: 'Back to profile', exact: true });
      await retry.waitFor(); await noForm();
      assert.equal(await page.getByText('Synthetic private server detail').count(), 0);
      await fits(retry); await fits(exit); await frame('recover');
      await press(retry);
      if (scenario === 'temporary') {
        await page.keyboard.press('Enter'); await waitReads(2); await noForm();
        await page.evaluate(() => window.releaseRetry());
      }
      await waitValue('verified-first'); await save.waitFor();
      assert.deepEqual((await reads()).map(c => c.id), [77, 77]);
    } else if (scenario === 'denied') {
      const exit = page.getByRole('button', { name: 'Back to profile', exact: true });
      await exit.waitFor(); await noForm(); await fits(exit);
      assert.equal(await page.getByRole('button', { name: 'Try again', exact: true }).count(), 0);
      assert.equal(await page.getByText('Synthetic private server detail').count(), 0);
      await frame('unavailable');
      await press(exit);
      await page.waitForURL('**/explorer/profile');
      await page.getByText('First explorer', { exact: true }).waitFor();
      await page.getByText('Basic Info', { exact: true }).waitFor();
      assert.equal((await reads()).length, 1);
    } else if (scenario === 'switch') {
      await waitReads(1); await noForm();
      await page.evaluate(() => window.switchExplorer()); await waitValue('verified-second');
      await page.evaluate(() => window.releaseOld());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await displayedValue('verified-first'), false);
      assert.equal(await displayedValue('verified-second'), true);
      assert.deepEqual((await reads()).map(c => c.id), [77, 88]);
    } else {
      await save.waitFor();
      assert.equal(await page.locator('input').evaluateAll(els => els.some(el => !el.readOnly)), true);
      assert.equal((await reads()).length, 1);
    }
    const calls = await page.evaluate(() => window.calls);
    assert.ok(calls.every(x => x.method === 'GET' && x.authorised && x.path === '/api/v1/explorer/onboarding/me/'));
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(remote, []); assert.deepEqual(errors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', scenario, width, scale);
    await page.close();
  }
} catch (error) { console.error(logs); throw error; } finally { await browser?.close(); server.kill(); }
