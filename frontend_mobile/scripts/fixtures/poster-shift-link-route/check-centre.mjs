import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_POSTER_LINK_PORT ?? '47837');
const evidence = process.env.CT_POSTER_LINK_EVIDENCE;
const selected = process.env.CT_POSTER_CENTRE_PERSONA;
const baseline = process.argv.includes('--baseline');
const cases = [
  ['owner', 'centre-empty', 'Fill open shifts, check who is booked and look back at past shifts across your pharmacies.'],
  ['organization', 'centre-retry', "Fill open shifts and check coverage across your organisation's pharmacies."],
  ['admin', 'centre-admin', 'Fill open shifts and check who is booked at this pharmacy.'],
].filter(([persona]) => !selected || persona === selected);
assert.ok(cases.length > 0, 'unexpected Shift Centre profile');

const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '', browser;
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-11000); });
const ready = () => new Promise(done => {
  const request = get(origin, response => { response.resume(); done(response.statusCode === 200); });
  request.on('error', () => done(false));
  request.setTimeout(1000, () => request.destroy());
});
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let attempt = 0; !(await ready()); attempt++) {
    assert.equal(server.exitCode, null, logs); assert.ok(attempt < 170, logs); await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, args: [
    '--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=1', '--disk-cache-size=1',
  ] });
  for (const [persona, scenario, subtitle] of cases) {
    const width = persona === 'admin' ? 390 : 320;
    const page = await browser.newPage({ viewport: { width, height: 920 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(15000);
    const outside = [], errors = [];
    page.on('pageerror', error => { errors.push(error.message); logs += '\n' + error.message; });
    page.on('console', message => { if (message.type() === 'error') logs += '\n' + message.text(); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && route.request().method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
      outside.push(url.href); return route.abort();
    });
    await page.addInitScript(() => {
      window.sawEmpty = false;
      new MutationObserver(records => {
        if (records.some(record => [...record.addedNodes].some(node => node.textContent?.includes('No active shifts')))) window.sawEmpty = true;
      }).observe(document, { subtree: true, childList: true });
    });
    await page.clock.setFixedTime(new Date('2027-01-10T00:00:00Z'));
    const centre = '/' + persona + '/shifts';
    const text = value => page.getByText(value, { exact: true }).first();
    const button = name => page.getByRole('button', { name, exact: true });
    const list = '/api/v1/shifts/active/';
    const reads = () => page.evaluate(path => window.calls.filter(call => call.path === path), list);
    const expected = { method: 'GET', path: list, authorised: true, query: { page: '1' } };
    const press = async action => {
      await action.waitFor();
      const bounds = await action.boundingBox();
      assert.ok(bounds && bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, JSON.stringify(bounds));
      await action.focus();
      await page.keyboard.press('Enter');
    };
    const snap = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await delay(250);
      await page.screenshot({ path: resolve(evidence, persona + '-' + name + '.png'), animations: 'disabled' });
    };

    // Actual mounted detail fallback links to each actual role-local Shift Centre.
    await page.goto(origin + centre + '/not-a-shift?scenario=' + scenario + '&scale=' + (width === 320 ? 1.4 : 1), { waitUntil: 'commit', timeout: 25000 });
    await text('This shift link isn’t valid').waitFor();
    assert.deepEqual(await reads(), []);
    await press(button('Open Shift Centre'));
    await page.waitForURL(url => url.pathname === centre);
    await page.getByRole('heading', { name: 'Shift Centre', exact: true }).waitFor();
    await text(subtitle).waitFor();

    if (scenario === 'centre-retry') {
      await text('Active shifts did not load').waitFor();
      const technical = text('Request failed with status 503. Check your connection and try again.');
      if (baseline) await technical.waitFor();
      else {
        await text('Try again to see the latest active shifts in this workspace.').waitFor();
        assert.equal(await technical.count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      assert.equal(await text('No active shifts').count(), 0);
      assert.deepEqual(await reads(), [expected]);
      await snap('retry');
      await press(button('Try again'));
      await text('Loading active shifts…').waitFor();
      assert.deepEqual(await reads(), [expected, expected]);
    } else {
      await text('Loading active shifts…').waitFor();
      assert.deepEqual(await reads(), [expected]);
    }
    assert.equal(await text('No active shifts').count(), 0);
    if (!baseline) assert.equal(await page.evaluate(() => window.sawEmpty), false, 'an in-flight read must never show the confirmed empty state');
    if (persona === 'admin') assert.equal(await page.getByRole('tab', { name: 'Public' }).count(), 0);
    await page.evaluate(() => window.releaseRead());
    if (scenario === 'centre-empty') {
      await text('No active shifts').waitFor();
      await button('Post a shift').waitFor(); // Visible only, never exercised.
      await snap('empty');
    } else {
      await text('Synthetic linked pharmacy').waitFor();
      assert.equal(await text('Second fixture pharmacy').count(), 0);
      await snap('healthy');
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.ok((await page.evaluate(() => window.calls)).every(call => call.method === 'GET' && call.authorised));
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', persona, scenario, width);
    await page.close();
  }
} catch (error) { console.error(logs); throw error; }
finally { await browser?.close(); server.kill(); }
