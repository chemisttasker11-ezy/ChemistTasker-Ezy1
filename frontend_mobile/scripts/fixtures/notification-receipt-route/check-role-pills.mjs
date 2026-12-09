import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:' + (process.env.CT_NOTIFICATION_RECEIPT_PORT ?? 4612);
const evidence = process.env.CT_NOTIFICATION_RECEIPT_EVIDENCE;
const selected = process.env.CT_NOTIFICATION_RECEIPT_CASE;
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-12000); });

const cases = [
  { name: 'owner-ready', path: '/owner/pills', state: 'ready', id: 77, width: 390, scale: 1 },
  { name: 'organisation-ready', path: '/organization/pills', state: 'ready', id: 88, width: 390, scale: 1 },
  { name: 'admin-ready', path: '/admin/pills', state: 'ready', id: 99, width: 390, scale: 1 },
  { name: 'owner-retry', path: '/owner/pills', state: 'retry', id: 77, width: 320, scale: 1.4 },
  { name: 'organisation-forbidden', path: '/organization/pills', state: 'forbidden', id: 88, width: 320, scale: 1.4 },
  { name: 'owner-expired', path: '/owner/pills', state: 'expired', id: 77, width: 390, scale: 1 },
  { name: 'owner-account-switch', path: '/owner/pills', state: 'switch', id: 77, width: 390, scale: 1 },
  { name: 'owner-inflight-switch', path: '/owner/pills', state: 'inflight-switch', id: 77, width: 390, scale: 1 },
  { name: 'admin-scope-switch', path: '/admin/105/pills', state: 'scope', id: 99, width: 390, scale: 1 },
];

try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; ; count++) {
    assert.equal(server.exitCode, null, logs);
    if (logs.includes(base)) break;
    if (count > 100) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({
    executablePath: process.env.CT_CHROMIUM_PATH,
    headless: true,
    args: ['--disable-gpu'],
  });
  for (const c of cases.filter(c => !selected || selected === c.name)) {
    const page = await browser.newPage({ viewport: { width: c.width, height: 900 }, reducedMotion: 'reduce' });
    const errors = [], remote = [];
    page.setDefaultTimeout(14000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()), route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T10:00:00Z'));
    await page.goto(base + c.path + '?scenario=pill-' + c.state + '&scale=' + c.scale + (c.state === 'scope' ? '&pharmacyId=105' : ''));
    const text = value => page.getByText(value, { exact: true });
    const button = name => page.getByRole('button', { name, exact: true });
    const ready = async (id, n) => {
      await text('Synthetic ledger ' + id + '-' + n).waitFor({ state: 'visible' });
      await text('referral-' + id + '@example.test').waitFor({ state: 'visible' });
      assert.equal(await text(String(id + n)).count(), 2);
      assert.ok(await page.locator('img').first().isVisible());
    };
    const readScopes = () => page.evaluate(() => window.calls.filter(c => c.path.endsWith('/balance/')).map(c => c.scope));
    const waitScopes = n => page.waitForFunction(n => window.calls.filter(c => c.path.endsWith('/balance/')).length >= n, n);
    const press = async node => {
      await node.focus();
      await page.keyboard.press('Enter');
    };
    const noPrivateState = async () => {
      assert.equal(await page.getByText(/Synthetic ledger|referral-.*@example.test|Current balance|No pill activity yet|No pending referrals/).count(), 0);
    };
    const stash = async state => {
      if (evidence) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: resolve(evidence, c.name + '-' + state + '.png'), animations: 'disabled' });
      }
    };
    let expectedScopes = [c.id];
    if (c.state === 'ready') {
      await ready(c.id, 1);
      await stash('balance');
      assert.equal(await button('Referral code & rewards').count(), 1);
    } else if (c.state === 'retry') {
      await text('Could not load your pills').waitFor();
      await noPrivateState();
      assert.equal(await page.getByText(/private upstream fixture diagnostic/).count(), 0);
      const retry = button('Try again');
      const box = await retry.boundingBox();
      assert.ok(box.x >= 0 && box.width + box.x <= c.width && box.height >= 44);
      await stash('error');
      await press(retry);
      await ready(c.id, 2);
      await stash('recovered');
      expectedScopes = [c.id, c.id];
    } else if (c.state === 'forbidden' || c.state === 'expired') {
      const expired = c.state === 'expired';
      await text(expired ? 'Sign in to view your pills' : 'Pill rewards are unavailable').waitFor();
      await noPrivateState();
      assert.equal(await page.getByText(/private .* fixture diagnostic/).count(), 0);
      assert.equal(await button('Try again').count(), 0);
      if (expired) await page.keyboard.press('Tab');
      await stash('unavailable');
      await press(button(expired ? 'Sign in' : 'Go to dashboard'));
      await page.waitForURL(url => url.pathname === (expired ? '/login' : '/'));
      if (expired) assert.equal(new URL(page.url()).searchParams.get('returnTo'), c.path);
    } else if (c.state === 'switch' || c.state === 'inflight-switch') {
      if (c.state === 'switch') await ready(77, 1);
      await waitScopes(1);
      await page.evaluate(() => window.beginPillAccountSwitch());
      await text('Checking your account').waitFor();
      await noPrivateState();
      assert.deepEqual(await readScopes(), [77]);
      await page.evaluate(() => window.commitPillAccountSwitch());
      await ready(81, 2);
      await page.evaluate(() => window.releaseCheck());
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      assert.equal(await text('Synthetic ledger 77-1').count(), 0);
      assert.equal(await text('referral-77@example.test').count(), 0);
      await stash('fresh-account');
      expectedScopes = [77, 81];
    } else if (c.state === 'scope') {
      await waitScopes(1);
      await page.evaluate(() => window.openPillFixtureRoute('/admin/106/pills?scenario=pill-scope&pharmacyId=106'));
      await ready(99, 2);
      await page.evaluate(() => window.releaseCheck());
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      assert.equal(await text('Synthetic ledger 99-1').count(), 0);
      assert.equal(await page.getByText(/Pharmacy #105/).count(), 0);
      await page.getByText(/Pharmacy #106/).waitFor({ state: 'visible' });
      await stash('fresh-scope');
      expectedScopes = [99, 99];
    }
    assert.deepEqual(await readScopes(), expectedScopes);
    const calls = await page.evaluate(() => window.calls);
    assert.ok(calls.every(x => x.method === 'GET' && x.authorised && !x.url.includes('?')));
    assert.deepEqual(calls.map(c => [c.scope, c.path]), expectedScopes.flatMap(id => [
      '/api/v1/pill-rewards/balance/', '/api/v1/pill-rewards/history/', '/api/v1/pill-rewards/referrals/',
    ].map(path => [id, path])));
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    console.log('PASS', c.name, c.width, c.scale);
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
