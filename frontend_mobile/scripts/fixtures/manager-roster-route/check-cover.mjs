import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_MANAGER_ROSTER_FIXTURE_PORT ?? '4466');
const evidence = process.env.CT_MANAGER_ROSTER_EVIDENCE;
const selected = process.env.CT_MANAGER_ROSTER_COVER_CASE;
const base = '/api/v1/attendance/roster/team-cover/';
const requests = '/api/v1/worker-shift-requests/';
const healthy = 'Harbour Fixture Worker';
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
  env:{ ...process.env, CT_MANAGER_ROSTER_EXACT_CORE:'1' }, stdio:['ignore', 'pipe', 'pipe'],
});
let logs = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-9500); });
const ready = () => new Promise(resolve => {
  const request = get(origin, { timeout:500 }, response => {
    response.on('error', () => resolve(false));
    response.on('end', () => resolve(response.statusCode === 200));
    response.resume();
  });
  request.on('error', () => resolve(false));
  request.on('timeout', () => request.destroy());
});

try {
  if (evidence) await mkdir(evidence, {recursive:true});
  for (let attempt = 0; !await ready(); attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (attempt === 120) throw Error(logs);
    await delay(100);
  }
  for (const [name, width, scale] of [
    ['manager-retry', 320, 1.4], ['manager-empty', 390, 1], ['manager-denied', 390, 1],
    ['worker-retry', 320, 1.4], ['worker-healthy', 390, 1], ['worker-denied', 390, 1], ['worker-missing', 390, 1],
  ].filter(([name]) => !selected || selected === name)) {
    const browser = await chromium.launch({ executablePath:process.env.CT_CHROMIUM_PATH,
      args:['--no-sandbox', '--disable-dev-shm-usage', '--renderer-process-limit=1', '--disable-gpu'] });
    const page = await browser.newPage({ viewport:{width, height:860}, reducedMotion:'reduce', serviceWorkers:'block' });
    page.setDefaultTimeout(16000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    const label = text => page.getByText(text,{exact:true}).first();
    const button = text => page.getByRole('button',{name:text,exact:true});
    const activate = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const assertReadableAction = async text => {
      await label(text).waitFor();
      const proof = await label(text).evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const bounds = element.getBoundingClientRect();
        const action = element.closest('[role="button"]').getBoundingClientRect();
        return action.height >= 44 && [...range.getClientRects()].every(line =>
          line.left >= Math.max(action.left, bounds.left, 0) - 1 && line.right <= Math.min(action.right, bounds.right, innerWidth) + 1);
      });
      assert.equal(proof, true, text + ' is fully displayed on the action');
    };
    const capture = async phase => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (evidence) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({path:resolve(evidence, name + '-' + phase + '.png'), animations:'disabled'});
      }
    };
    const scenario = '?scenario=cover-' + name + '&scale=' + scale;
    try {
      if (name.startsWith('manager')) {
        await page.goto(origin + '/manager/roster' + scenario + '&pharmacyId=11');
        await activate(page.getByRole('button', {name:/^Swap & cover approvals/}));
        await page.waitForURL(origin + '/manager/roster/approvals?pharmacyId=11');
        if (name === 'manager-retry') {
          await label('Roster not confirmed').waitFor();
          assert.equal(await label('No pending requests').count(), 0);
          assert.equal(await button('Review release').count(), 0);
          assert.equal(await label('Fixture transport diagnostic').count(), 0);
          await capture('recovery');
          await activate(button('Retry roster'));
          await page.waitForFunction(() => typeof window.finishCoverRead === 'function');
          assert.equal(await label('No pending requests').count(), 0);
          await page.evaluate(() => window.finishCoverRead());
          await label(healthy).waitFor();
          await button('Review release').waitFor();
          await capture('healthy');
        } else if (name === 'manager-empty') {
          await label('No pending requests').waitFor();
          await label('No pending team cover requests.').waitFor();
          assert.equal(await button('Review release').count(), 0);
          await capture('confirmed-empty');
        } else {
          await label('Roster access unavailable').waitFor();
          assert.equal(await label('No pending requests').count(), 0);
          assert.equal(await button('Review release').count(), 0);
          assert.equal(await label('Fixture authority diagnostic').count(), 0);
          await activate(button('Open your dashboard'));
          await page.waitForURL(origin + '/admin-invitations');
        }
      } else {
        const missing = name === 'worker-missing';
        await page.goto(origin + (missing ? '/team-cover' : '/fixture/cover-notification') + scenario);
        if (missing) await label('Choose a pharmacy').waitFor();
        else {
          await activate(button('Open cover invitation'));
          await page.waitForURL(origin + '/team-cover?pharmacy_id=11');
        }
        if (name === 'worker-retry' || name === 'worker-healthy') {
          if (name === 'worker-retry') {
            await label('Team cover did not load').waitFor();
            assert.equal(await label('No pending team cover requests.').count(), 0);
            await capture('recovery');
            await activate(button('Refresh team cover'));
          }
          await label('Harbour Fixture Pharmacy').waitFor();
          assert.equal(await button('Review release').count(), 0);
          if (name === 'worker-retry') await assertReadableAction('Review my cover terms');
          else await capture('board');
          await activate(button('Review my cover terms'));
          const terms = page.getByText(/Your casual staff terms apply\./);
          await terms.waitFor();
          assert.deepEqual((await terms.textContent()).split('\n\n'), [
            'Harbour Fixture Pharmacy · 2027-01-13 · 09:15–12:45 · Australia/Sydney',
            'Your casual staff terms apply.',
            'Weekday: $62.50/hour',
            'Your response is for this reviewed occurrence. Manager approval is still required.',
          ]);
          if (name === 'worker-retry') await assertReadableAction('Accept cover and my terms');
          await terms.scrollIntoViewIfNeeded();
          await capture('own-terms');
        } else {
          if (!missing) await label('Team cover access unavailable').waitFor();
          assert.equal(await label(healthy).count(), 0);
          assert.equal(await button('Review my cover terms').count(), 0);
          assert.equal(await label('Fixture authority diagnostic').count(), 0);
          await activate(button('Open my roster'));
          await page.waitForURL(origin + '/my-roster');
          await label('No pharmacies on your roster').waitFor();
        }
      }
      const receipt = await page.evaluate(() => ({calls:window.calls, unexpected:window.unexpected, nav:window.fixtureRoutes}));
      assert.deepEqual({ errors, remote, unexpected:receipt.unexpected }, {errors:[],remote:[],unexpected:[]});
      assert.ok(receipt.calls.every(call => call.method === 'GET'));
      const expected = {
        'manager-retry':[2,1,0], 'manager-empty':[1,1,0], 'manager-denied':[1,0,0],
        'worker-retry':[0,2,1], 'worker-healthy':[0,1,1], 'worker-denied':[0,1,0], 'worker-missing':[0,0,0],
      }[name];
      assert.deepEqual([requests, base, base + '314/'].map(path => receipt.calls.filter(call => call.path === path).length), expected);
      for (const call of receipt.calls.filter(call => [requests,base].includes(call.path))) assert.equal(call.query.pharmacy_id ?? call.query.pharmacy,'11');
      console.log('PASS Team Cover', name, width, scale, JSON.stringify(receipt));
    } catch (error) {
      console.error(await page.evaluate(() => ({ text:document.body.innerText, calls:window.calls, unexpected:window.unexpected }))
        .catch(() => 'Browser snapshot unavailable'), {errors,remote});
      throw error;
    } finally {
      await browser.close();
    }
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  server.kill();
}
