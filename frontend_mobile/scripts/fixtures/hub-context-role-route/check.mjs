import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:'+(process.env.CT_HUB_CONTEXT_PORT??'5713');
const evidence = process.env.CT_HUB_CONTEXT_EVIDENCE;
const baseline = process.argv.includes('--baseline');
const publicProfile = scenario => scenario.startsWith('public-handoff');
const expectedHandoffs = {
  'public-handoff': 'https://chemisttasker.com.au/hubs',
  'public-handoff-hub': 'https://chemisttasker.com.au/hubs/staff',
  'public-handoff-post': 'https://chemisttasker.com.au/hubs/posts/42',
};
const ready = () => new Promise(resolve => {
  const request = get(origin, response => { response.resume(); resolve(response.statusCode===200); });
  request.on('error', () => resolve(false));
  request.setTimeout(1000, () => request.destroy());
});
const server = spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let output = '', browser;
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { output = (output+chunk).slice(-16000); });
const cases = [
  ['healthy', '/pharmacist/hub', 390], ['retry', '/otherstaff/hub', 320], ['empty', '/organization/hub', 390],
  ['owner-retry', '/owner/hub', 320], ['public-handoff', '/explore/hubs', 390],
  ['public-handoff-hub', '/explore/hubs/staff', 320],
  ['public-handoff-post', '/explore/hubs/post/42', 390],
  ['public-handoff-invalid', '/explore/hubs/post/not-a-post', 320],
  ['switch', '/admin/hub', 390], ['held-switch', '/pharmacist/hub', 390], ['selection', '/organization/hub', 390],
].filter(([scenario]) => (!baseline || (!['held-switch','owner-retry'].includes(scenario) && !publicProfile(scenario))) &&
  (!process.env.CT_HUB_CONTEXT_CASE || scenario===process.env.CT_HUB_CONTEXT_CASE || (process.env.CT_HUB_CONTEXT_CASE==='public' && publicProfile(scenario))));
assert.ok(cases.length);
try {
  if (evidence) await mkdir(evidence,{recursive:true});
  for (let i=0; !(await ready()); i++) {
    assert.equal(server.exitCode,null,output);
    if (i>145) throw Error(output);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu'] });
  for (const [scenario,path,width] of cases) {
    const page = await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    const outside = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin===origin ? route.continue() :
      (outside.push(route.request().url()),route.abort()));
    if (publicProfile(scenario)) await page.goto(origin+'/explore', {waitUntil:'domcontentloaded'});
    await page.goto(origin+path+'?scenario='+scenario+(scenario==='selection'?'&scope=organization&organization_id=177':''),
      {waitUntil:'domcontentloaded',timeout:45000});
    if (width===320) await page.addStyleTag({content:'body { zoom: 1.4; }'});
    const exact = label => page.getByText(label,{exact:true});
    const old = exact('Harbour Pharmacy');
    const next = exact('Ridge Pharmacy');
    const pending = exact('Loading hub...');
    const empty = exact('No pharmacies available.');
    const failure = exact('Could not load the Hub. Please try again.');
    const retry = page.getByRole('button',{name:'Retry',exact:true});
    const readIDs = () => page.evaluate(() => window.hubReads.map(request => request.id));
    const waitReads = n => page.waitForFunction(n => window.hubReads.length>=n,n);
    const snap = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await delay(400);
      await page.screenshot({path:resolve(evidence,scenario+'-'+name+'.png'),animations:'disabled'});
    };
    if (scenario==='healthy') {
      await old.waitFor();
      await exact('Harbour Team').waitFor();
      await snap('healthy');
      assert.deepEqual(await readIDs(),[77]);
    } else if (scenario==='retry'||scenario==='owner-retry') {
      await failure.waitFor();
      assert.equal(await empty.count(),0);
      if (!baseline) {
        const [message, action] = await Promise.all([failure.boundingBox(), retry.boundingBox()]);
        assert.ok(message.x >= 20 && message.x+message.width <= width-20, JSON.stringify(message));
        assert.ok(action.height >= 44 && action.x >= 0 && action.x+action.width <= width, JSON.stringify(action));
      }
      await snap('error');
      await retry.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await waitReads(2);
      await pending.waitFor();
      assert.equal(await empty.count(),0);
      await page.evaluate(() => window.releaseRead());
      await old.waitFor();
      if (scenario==='owner-retry') await exact('Harbour Team').waitFor();
      assert.deepEqual(await readIDs(),[77,77]);
    } else if (publicProfile(scenario)) {
      const open = page.getByRole('button', {name:'Open community website', exact:true});
      const back = page.getByRole('button', {name:'Back to app', exact:true});
      const expected = expectedHandoffs[scenario];
      await page.getByRole('alert').getByText(/community website could not be opened/).waitFor();
      assert.equal(await back.isEnabled(), true);
      assert.deepEqual(await page.evaluate(() => window.hubBrowserCalls), expected ? [expected] : []);
      assert.equal(new URL(page.url()).pathname,path);
      if (expected) {
        await snap('open-failed');
        if (width===320) {
          const bounds=await open.boundingBox();
          assert.ok(bounds && bounds.height>=44 && bounds.x>=0 && bounds.x+bounds.width<=width+1, JSON.stringify(bounds));
        }
        await open.focus();
        await page.keyboard.press('Enter');
        await exact('Community opened in your browser. You can return to the app at any time.').waitFor();
        assert.equal(await page.getByRole('alert').count(), 0);
        assert.deepEqual(await page.evaluate(() => window.hubBrowserCalls), [expected, expected]);
        await snap('opened');
      } else {
        await snap('invalid-post');
      }
      assert.deepEqual(await readIDs(), []);
      await back.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/explore');
    } else if (scenario==='empty') {
      await waitReads(1);
      await pending.waitFor();
      assert.equal(await empty.count(),0);
      await page.evaluate(() => window.releaseRead());
      await empty.waitFor();
      assert.equal(await retry.count(),0);
      assert.deepEqual(await readIDs(),[77]);
    } else if (scenario==='switch'||scenario==='held-switch') {
      if (scenario==='switch') await old.waitFor(); else await waitReads(1);
      await page.evaluate(() => window.startSwitch());
      if (baseline) {
        // Current build leaves the original account visibly mounted during and after the auth transition.
        await old.waitFor();
        await page.evaluate(() => window.finishSwitch());
        await old.waitFor();
        assert.deepEqual(await readIDs(), [77]);
      } else {
        await pending.waitFor();
        assert.equal(await old.count(),0);
        assert.equal(await empty.count(),0);
        await page.evaluate(() => window.finishSwitch());
        await next.waitFor();
        if (scenario==='held-switch') {
          await page.evaluate(() => window.releaseRead());
          await delay(200);
          await next.waitFor();
        }
        assert.equal(await old.count(),0);
        assert.equal(await failure.count(),0);
        assert.deepEqual(await readIDs(),[77,88]);
      }
    } else {
      await exact('Context destination organization:177 · Harbour Organisation').waitFor();
      assert.deepEqual(await readIDs(),[77]);
    }
    if (!publicProfile(scenario)) assert.deepEqual(await page.evaluate(() => window.hubBrowserCalls), []);
    assert.deepEqual(await page.evaluate(() => window.hubUnexpected),[]);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[]);
    console.log('PASS',baseline?'baseline':'candidate',scenario,path,width);
    await page.close();
  }
} catch (error) {
  console.error(output);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
