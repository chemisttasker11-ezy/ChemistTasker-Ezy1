import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_SHIFT_SIGNIN_PORT ?? '4691');
const evidence = process.env.CT_SHIFT_SIGNIN_EVIDENCE;
const centrePath = '/explorer/shifts';
const centreEndpoint = '/api/v1/public-shifts/';
const boardEndpoint = '/api/v1/public-job-board/';
const detailEndpoint = '/api/v1/shifts/931/';
const fixtureReady = () => new Promise(resolve => {
  const request = get(origin, { timeout:500 }, response => {
    response.on('error', () => resolve(false));
    response.on('end', () => resolve(response.statusCode === 200));
    response.resume();
  });
  request.on('error', () => resolve(false));
  request.on('timeout', () => request.destroy());
});
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '', browser;
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-9500); });

try {
  if (evidence) await mkdir(evidence, { recursive:true });
  for (let attempt = 0; ; attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (await fixtureReady()) break;
    if (attempt === 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath:process.env.CT_CHROMIUM_PATH,
    args:['--no-sandbox', '--renderer-process-limit=1', '--disable-gpu', '--disable-dev-shm-usage'] });
  for (const [width, scale] of [[390, 1], [320, 1.4]]) {
    const page = await browser.newPage({ viewport:{ width, height:860 }, reducedMotion:'reduce', serviceWorkers:'block' });
    page.setDefaultTimeout(15000);
    const remote = [], errors = [];
    page.on('pageerror', err => { errors.push(err.message); if (process.env.CT_SHIFT_SIGNIN_DEBUG) console.error(err); });
    page.on('console', entry => { if (process.env.CT_SHIFT_SIGNIN_DEBUG) console.log('BROWSER', entry.type(), entry.text()); });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    await page.routeWebSocket('**/*', socket => new URL(socket.url()).host === new URL(origin).host ? socket.connectToServer() : socket.close());
    await page.addInitScript(() => { sessionStorage.fixtureSignedIn = '1'; });
    await page.goto(origin + centrePath + '?scenario=explorer-centre&scale=' + scale, { waitUntil:'domcontentloaded' });
    const browse = page.getByRole('link', { name:'Browse all public shifts', exact:true });
    const title = name => page.getByText(name, { exact:true }).first();
    const button = name => page.getByRole('button', { name, exact:true });
    const enter = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const capture = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path:resolve(evidence, name + '-' + width + '.png'), animations:'disabled' });
    };
    await title("Public shifts did not load").waitFor().catch(async error => {
      console.error(await page.evaluate(() => ({text:document.body.innerText, calls:window.calls, unexpected:window.unexpected})), {errors,remote});
      throw error;
    });
    await browse.waitFor();
    assert.equal(await title('No open shifts right now').count(), 0);
    assert.equal(await title('Synthetic internal diagnostic').count(), 0);
    await capture('explorer-recovery');
    await enter(button('Try again'));
    await page.waitForFunction(() => typeof window.finishExplorerBoardRetry === 'function');
    assert.equal(await title('No open shifts right now').count(), 0);
    await page.evaluate(() => window.finishExplorerBoardRetry());
    await title('Harbour Fixture Pharmacy').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await capture('explorer-centre');

    assert.equal(await browse.getAttribute('href'), '/shifts/public-board');
    assert.equal(await browse.evaluate(element => {
      const { width, height } = element.getBoundingClientRect();
      const text = [...element.querySelectorAll('span,div')].filter(child => child.childElementCount === 0 && child.textContent.trim());
      const left = element.getBoundingClientRect().left, right = element.getBoundingClientRect().right;
      return width >= 44 && height >= 44 && text.every(child => {
        const range = document.createRange();
        range.selectNodeContents(child);
        return [...range.getClientRects()].every(line => line.left >= left && line.right <= right);
      });
    }), true, 'The branded link and its text fit the mobile layout');
    await enter(browse);
    await page.waitForURL(origin + '/shifts/public-board');
    await title('Public Shift Board').waitFor();
    await title('Harbour Fixture Pharmacy').waitFor();
    await enter(button('View shift'));
    await page.waitForURL(origin + '/explorer/shifts/931');
    await title('Harbour Fixture Pharmacy').waitFor();
    await title('Shift Details').waitFor();
    await capture('explorer-linked-detail');

    const receipt = await page.evaluate(() => ({ calls:window.calls, unexpected:window.unexpected,
      navigation:window.navigationReceipts }));
    assert.deepEqual(receipt.unexpected, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    assert.ok(receipt.calls.every(call => call.method === 'GET'));
    const centre = receipt.calls.filter(call => call.path === centreEndpoint);
    assert.deepEqual(centre, [1, 2].map(() => ({ method:'GET', path:centreEndpoint,
      query:{ search:'', page:'1', page_size:'10' }, auth:true })));
    assert.deepEqual(receipt.calls.filter(call => call.path === boardEndpoint), [
      { method:'GET', path:boardEndpoint, query:{page:'1'}, auth:true },
    ]);
    assert.deepEqual(receipt.calls.filter(call => call.path === detailEndpoint), [
      { method:'GET', path:detailEndpoint, query:{}, auth:true },
    ]);
    assert.deepEqual(receipt.navigation.map(([, path]) => path), ['/shifts/public-board', '/explorer/shifts/931']);
    console.log('PASS Explorer Centre outage, same-page retry and existing Board → detail', { width, scale, ...receipt });
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
