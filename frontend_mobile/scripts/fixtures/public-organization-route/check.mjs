import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const origin = 'http://127.0.0.1:' + (process.env.CT_PUBLIC_ORG_PORT ?? '4674');
const evidence = process.env.CT_PUBLIC_ORG_EVIDENCE;
const path = '/explore/organization/harbour-pharmacy';
const expected = { method: 'GET', path: '/api/v1/organizations/public/harbour-pharmacy/', search: '', authorization: false };
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
const ready = () => new Promise(done => get(origin, res => { res.resume(); done(res.statusCode === 200); }).on('error', () => done(false)));
let browser, logs = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-7500); });
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let n = 0; !await ready(); n++) {
    assert.equal(server.exitCode, null, logs);
    if (n > 150) throw Error(logs);
    await delay(100);
  }
  const profiles = [['retry', 320, 1.4], ['missing', 320, 1.4], ['withdrawn', 320, 1.4], ['healthy', 390, 1]];
  for (const [scenario, width, scale] of profiles.filter(row => !process.env.CT_PUBLIC_ORG_CASE || process.env.CT_PUBLIC_ORG_CASE === row[0])) {
    browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disk-cache-size=1'] });
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(18000);
    const remote = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.routeWebSocket('**/*', socket => {
      const url = new URL(socket.url());
      if (url.origin !== origin.replace(/^http:/, 'ws:') || url.pathname !== '/' || !url.searchParams.has('token')) remote.push('unexpected websocket');
      socket.close();
    });
    await page.route('**/*', entry => {
      if (new URL(entry.request().url()).origin === origin && entry.request().method() === 'GET') return entry.continue();
      remote.push(entry.request().url());
      return entry.abort();
    });
    await page.goto(origin + path + '?scenario=' + scenario + '&scale=' + scale);
    const byText = name => page.getByText(name, { exact: true });
    const button = name => page.getByRole('button', { name, exact: true });
    const calls = () => page.evaluate(() => window.organisationReads);
    const keyboard = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const actionFits = async locator => {
      const box = await locator.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44, JSON.stringify(box));
    };
    const frame = async label => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => Promise.all([...document.images].map(img => img.decode().catch(() => {}))));
      await page.screenshot({ path: resolve(evidence, scenario + '-' + label + '.png'), animations: 'disabled' });
    };
    const organization = byText('Harbour Pharmacy Group');
    const temporary = byText('This organisation profile couldn’t load.');
    const unavailable = byText('This organisation profile is unavailable.');
    if (scenario === 'retry') {
      await (baseline ? byText('Request failed with status 503') : temporary).waitFor();
      assert.equal(await unavailable.count(), 0);
      assert.equal(await organization.count(), 0);
      await frame('outage');
      const retry = button(baseline ? 'Retry' : 'Try again');
      if (!baseline) await actionFits(retry);
      await keyboard(retry);
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.organisationReads.length >= 2);
      assert.equal(await organization.count(), 0);
      await page.evaluate(() => window.releaseOrganisationRetry());
      await organization.waitFor();
      assert.deepEqual(await calls(), [expected, expected]);
    } else if (scenario === 'healthy') {
      await organization.waitFor();
      assert.deepEqual(await calls(), [expected]);
    } else {
      await (baseline ? byText('Synthetic ' + scenario + ' diagnostic') : unavailable).waitFor();
      assert.equal(await temporary.count(), 0);
      assert.equal(await organization.count(), 0);
      assert.equal(await button(baseline ? 'Retry' : 'Try again').count(), baseline && scenario === 'withdrawn' ? 1 : 0);
      await frame('unavailable');
      const exit = button('Explore');
      if (!baseline) await actionFits(exit);
      await keyboard(exit);
      await page.waitForURL(origin + '/explore');
      await page.getByText('Explore ChemistTasker', { exact: true }).first().waitFor();
      assert.deepEqual(await calls(), [expected]);
    }
    if (scenario === 'retry' || scenario === 'healthy') {
      await byText('About Harbour Pharmacy Group').waitFor();
      await byText('Independent pharmacies supporting their local communities.').waitFor();
      await page.getByLabel('Harbour Pharmacy Group', { exact: true }).waitFor();
      await button('See public shifts').waitFor();
      await frame('ready');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(await page.evaluate(() => window.unexpectedOrganisationReads), []);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', scenario, width, scale);
    await browser.close();
    browser = null;
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
