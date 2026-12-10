import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:' + (process.env.CT_ATTENDANCE_NOTICE_FIXTURE_PORT ?? 4834);
const baseline = process.argv.includes('--baseline');
const receipt = process.env.CT_ATTENDANCE_NOTICE_EVIDENCE;
const profile = process.env.CT_ATTENDANCE_NOTICE_PROFILE;
assert.ok(!profile || ['pin', 'pairing'].includes(profile), 'unrecognized notice profile');
const ready = () => new Promise(resolve => {
  const request = get(base, response => {
    response.resume();
    resolve(response.statusCode === 200);
  });
  request.on('error', () => resolve(false));
  request.setTimeout(1000, () => request.destroy());
});
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', value => { logs = (logs + value).slice(-15000); });
let browser;
const exact = (page, title) => page.getByText(title, { exact: true });
const noticeCalls = page => page.evaluate(() => window.receipts.filter(call => call[1].endsWith('/notice-code/')));
const shape = kind => ['GET', '/api/v1/attendance/kiosk/notice-code/',
  kind === 'pin' ? '?kind=pin' : '?kind=pairing&authorization_id=17'];
try {
  if (receipt) await mkdir(receipt, { recursive: true });
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || i >= 160) throw new Error(logs);
    if (await ready()) break;
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, headless: true,
    args: ['--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=1', '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=127.0.0.1;localhost;[::1]'] });
  const open = async (route, width = 390) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(12000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.stack));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base && route.request().method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
      remote.push(url.href);
      return route.abort();
    });
    await page.addInitScript(() => {
      window.sawNoticeMarker = false;
      const matches = value => typeof value === 'string' && value.includes('[DISPLAY PLACEHOLDER]');
      new MutationObserver(records => {
        if (records.some(record => matches(record.oldValue) || matches(record.target.textContent)
          || [...record.addedNodes].some(node => matches(node.textContent)))) window.sawNoticeMarker = true;
      }).observe(document, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
    });
    await page.clock.setFixedTime(new Date('2027-01-12T12:00:00Z'));
    await page.goto(base + route, { waitUntil: 'domcontentloaded', timeout: 25000 });
    return { page, async finish() {
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
      assert.deepEqual(await page.evaluate(() => window.unexpected), []);
      await page.close();
    } };
  };

  for (const [kind, route, name, temporary, terminalAction, destination, marker] of [
    ['pin', '/attendance-pin?show_setup_code=1', '/attendance-pin', 'We couldn’t load the verification code. Try again.', 'Open attendance PIN settings',
      'Fixture Pharmacy', 'Your kiosk verification code: [DISPLAY PLACEHOLDER]'],
    ['pairing', '/kiosk-link?source=kiosk&authorization_id=17', '/kiosk-link', 'We couldn’t load the pairing code. Try again.', 'Open terminal setup instructions',
      '1. On the pharmacy computer, open ChemistTasker attendance terminal setup.', '[DISPLAY PLACEHOLDER]'],
  ]) {
    if (profile && kind !== profile) continue;
    {
      const { page, finish } = await open(name + '?platform=android');
      await exact(page, destination).waitFor();
      assert.deepEqual(await noticeCalls(page), []);
      await finish();
    }
    {
      const { page, finish } = await open(route + '&platform=android&scenario=healthy');
      await exact(page, marker).waitFor();
      assert.equal(await page.evaluate(() => window.sawNoticeMarker), true, 'observer detects the healthy display');
      assert.deepEqual(await noticeCalls(page), [shape(kind)]);
      if (receipt) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: resolve(receipt, kind + '-healthy.png'), animations: 'disabled' });
      }
      await finish();
    }
    {
      const { page, finish } = await open(route + '&platform=android&scenario=temporary&scale=1.4', 320);
      if (baseline) {
        await exact(page, kind === 'pin' ? 'This verification code is unavailable or expired.' : 'This pairing code is unavailable or expired. Create a new code.').waitFor();
        if (kind === 'pairing') {
          await page.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
          assert.deepEqual(await noticeCalls(page), [shape(kind)]);
        } else {
          assert.equal(await page.getByRole('button', { name: 'Retry code', exact: true }).count(), 0);
        }
      } else {
        await exact(page, temporary).waitFor();
        assert.deepEqual(await noticeCalls(page), [shape(kind)]);
        const retry = page.getByRole('button', { name: 'Retry code', exact: true });
        const bounds = await retry.boundingBox();
        assert.ok(bounds && bounds.height >= 44, 'read retry has a practical target');
        await retry.press('Enter');
        await exact(page, marker).waitFor();
        assert.deepEqual(await noticeCalls(page), [shape(kind), shape(kind)]);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
      await finish();
    }
    for (const scenario of baseline ? ['missing', 'expired'] : ['missing', 'expired', 'invalid-expiry']) {
      const { page, finish } = await open(route + '&platform=android&scenario=' + scenario);
      if (scenario !== 'missing') {
        await exact(page, kind === 'pin' ? 'This verification code has expired.' : 'Expired').waitFor();
      } else {
        await exact(page, kind === 'pin' ? 'This verification code is unavailable or expired.' : baseline
          ? 'This pairing code is unavailable or expired. Create a new code.' : 'This pairing code is unavailable or expired.').waitFor();
      }
      assert.equal(await exact(page, marker).count(), 0);
      assert.deepEqual(await noticeCalls(page), [shape(kind)]);
      if (!baseline) {
        assert.equal(await page.evaluate(() => window.sawNoticeMarker), false, 'an initially unusable notice must never render');
        const back = page.getByRole('button', { name: terminalAction, exact: true });
        await back.press('Enter');
        await exact(page, destination).waitFor();
        const url = new URL(page.url());
        assert.equal(url.pathname, name);
        assert.equal(url.searchParams.has('authorization_id') || url.searchParams.has('show_setup_code'), false);
        assert.deepEqual(await noticeCalls(page), [shape(kind)]);
      }
      await finish();
    }
    console.log(kind + ': ordinary entry, healthy marker, temporary read, missing notice and expired display passed' + (baseline ? ' (baseline recovery gaps confirmed)' : ', including invalid expiry without display'));
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
