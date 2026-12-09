import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const token = '837c52a2-c53a-4361-8983-c34576998734';
const origin = 'http://127.0.0.1:' + (process.env.CT_SHIFT_SIGNIN_PORT ?? '4691');
const exactLink = '/shifts/link?token=' + token;
const evidence = process.env.CT_SHIFT_SIGNIN_EVIDENCE;
const sharedEndpoint = '/api/v1/view-shared-shift/';
const detailEndpoint = '/api/v1/shifts/314/';
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-7500); });
try {
  if (evidence) await mkdir(evidence, {recursive:true});
  for (let attempt = 0; ; attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(origin).then(r => r.ok).catch(() => false)) break;
    if (attempt > 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH,
    args: ['--no-sandbox', '--renderer-process-limit=1', '--disable-gpu'] });
  for (const [scenario, width] of [['open', 390], ['denied', 320]]) {
    const page = await browser.newPage({ viewport: {width, height: 900}, reducedMotion:'reduce' });
    page.setDefaultTimeout(20000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', request => new URL(request.request().url()).origin === origin
      ? request.continue() : (remote.push(request.request().url()), request.abort()));
    await page.goto(origin + exactLink + '&scenario=' + scenario, {waitUntil:'domcontentloaded'});
    const byText = name => page.getByText(name, {exact:true});
    const button = name => page.getByRole('button', {name, exact:true});
    const keyPress = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const capture = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:resolve(evidence, name + '.png'), animations:'disabled'});
    };
    await byText(scenario === 'open' ? 'Ready to apply?' : 'Sign in to check access').waitFor();
    assert.equal(await byText('Fixture private diagnostic').count(), 0);
    await capture(scenario + '-signed-out');
    await keyPress(button('Sign in'));
    await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('returnTo') === exactLink);
    await page.getByLabel('Email', {exact:true}).fill('fixture-worker@example.invalid');
    await page.getByLabel('Password', {exact:true}).fill('synthetic-only');
    await keyPress(button('Sign in'));
    if (scenario === 'open') {
      await page.waitForURL(origin + '/pharmacist/shifts/314');
      // The actual worker detail card must load, not merely the matching route.
      await byText('Bayside Mock Pharmacy').first().waitFor();
      await byText('Shift Details').waitFor();
      await page.waitForFunction(() => window.calls.some(call => call.path === '/api/v1/shifts/counter-offers-batch/'));
      await capture('open-worker-detail');
    } else {
      await byText('This shared shift is unavailable').waitFor();
      assert.equal(await button('Sign in').count(), 0);
      assert.equal(await byText('Fixture private diagnostic').count(), 0);
      await capture('denied-signed-in');
      await keyPress(button('Browse available shifts'));
      await page.waitForURL(url => url.pathname === '/shifts/public-board');
      await byText('No shifts found').waitFor();
      await capture('denied-board-recovery');
    }
    const receipt = await page.evaluate(() => ({ calls: window.calls, unexpected: window.unexpected,
      navigation: window.navigationReceipts, attempts: window.loginAttempts }));
    assert.deepEqual(receipt.unexpected, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    assert.equal(receipt.attempts, 1);
    assert.deepEqual(receipt.calls.filter(call => call.path === sharedEndpoint), [
      { method:'GET', path:sharedEndpoint, query:{token}, auth:false },
      { method:'GET', path:sharedEndpoint, query:{token}, auth:true },
    ]);
    assert.equal(receipt.calls.filter(call => call.path === detailEndpoint).length, scenario === 'open' ? 1 : 0);
    assert.equal(receipt.calls.every(call => call.method === 'GET'), true);
    assert.deepEqual(receipt.navigation.slice(0,2), [
      ['pushState','/login',{returnTo:exactLink,...(scenario === 'open' ? {referral_shift_id:'314'} : {})}],
      ['replaceState','/shifts/link',{token}],
    ]);
    console.log('PASS', scenario, width, JSON.stringify({calls:receipt.calls.map(({method,path,auth})=>[method,path,auth]), destinations:receipt.navigation.map(([,path])=>path)}));
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
