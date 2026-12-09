import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_WORKFORCE_SETTINGS_PORT ?? '4942');
const evidence = process.env.CT_WORKFORCE_SETTINGS_EVIDENCE;
const selected = process.env.CT_WORKFORCE_SETTINGS_CASE;
const base = '/workforce';
const hub = '/workforce-settings';
const scope = '?pharmacy_id=11';
const api = '/api/v1/workforce';
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
  env:process.env, stdio:['ignore','pipe','pipe'],
});
let logs = '';
for (const stream of [server.stdout,server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-10000); });
const ready = () => new Promise(resolve => {
  const request = get(origin, {timeout:500}, response => {
    response.on('error', () => resolve(false));
    response.on('end', () => resolve(response.statusCode === 200));
    response.resume();
  });
  request.on('error', () => resolve(false));
  request.on('timeout', () => request.destroy());
});
try {
  if (evidence) await mkdir(evidence, {recursive:true});
  for (let i = 0; !await ready(); i++) {
    assert.equal(server.exitCode, null, logs);
    if (i === 120) throw Error(logs);
    await delay(100);
  }
  for (const [name,width,scale] of [['linked',320,1.4],['empty',390,1],['denied',390,1]].filter(([name]) => !selected || selected === name)) {
    const browser = await chromium.launch({ executablePath:process.env.CT_CHROMIUM_PATH, args:[
      '--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=1','--disable-gpu',
    ] });
    const page = await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
    page.setDefaultTimeout(25000);
    const remote = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    const query='scenario=' + name + '&scale=' + scale;
    const button = name => page.getByRole('button',{name,exact:typeof name === 'string'});
    const label = text => page.getByText(text,{exact:typeof text === 'string'}).first();
    const activate = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const receipt = () => page.evaluate(() => ({calls:window.calls,unexpected:window.unexpected,nav:window.fixtureRoutes}));
    const capture = async phase => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
      if (evidence) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({path:resolve(evidence,name + '-' + phase + '.png'),animations:'disabled'});
      }
    };
    const checked = (path,id,route) => ({method:'GET',path:api+'/'+path+'/',query:{pharmacy_id:String(id)},route});
    try {
      if (name === 'linked') {
        await page.goto(origin + hub + '?' + query,{waitUntil:'domcontentloaded'});
        await label('Current: Fixture Branch Pharmacy').waitFor();
        await label('No eligible staff are available for this pharmacy.').waitFor();
        await activate(button('Change pharmacy'));
        await activate(page.getByRole('radio',{name:'Fixture Harbour Pharmacy',exact:true}));
        await label('Could not confirm workforce settings for this pharmacy.').waitFor();
        assert.equal(await label('No eligible staff are available for this pharmacy.').count(),0);
        assert.equal(await page.getByRole('switch').count(),0);
        assert.equal(await button('Edit employment terms').isEnabled(),false);
        assert.equal(await label('Synthetic private diagnostic').count(),0);
        await capture('hub-recovery');
        let before = (await receipt()).calls.length;
        await activate(button('Retry workforce settings'));
        await label('Taylor Fixture').waitFor();
        await capture('hub-ready');
        assert.deepEqual((await receipt()).calls.slice(before), ['payroll-configuration','work-settings','employment-engagements'].map(key=>checked(key,11,hub)));
        before = (await receipt()).calls.length;
        await activate(button('Edit employment terms'));
        await page.waitForURL(origin + base + '/employment-engagements' + scope);
        await label('Workforce settings not confirmed').waitFor();
        assert.equal(await label('No employment engagements').count(),0);
        assert.equal(await label('Taylor Fixture').count(),0);
        await activate(button('Retry this pharmacy'));
        await label('Taylor Fixture').waitFor();
        assert.deepEqual((await receipt()).calls.slice(before), [1,2].map(()=>checked('employment-engagements',11,base+'/employment-engagements')));
        await capture('employment-ready');
        before = (await receipt()).calls.length;
        await activate(button(/^Work settings/));
        await page.waitForURL(origin + base + '/work-settings' + scope);
        await label('Workforce settings not confirmed').waitFor();
        assert.equal(await label('No workforce settings').count(),0);
        await activate(button('Retry this pharmacy'));
        await label('Taylor Fixture').waitFor();
        await label(/30.0 h\/week/).waitFor();
        assert.deepEqual((await receipt()).calls.slice(before), [1,2].map(()=>checked('work-settings',11,base+'/work-settings')));
        await capture('hours-ready');
        await activate(button('Go back'));
        await page.waitForURL(origin + base + '/employment-engagements' + scope);
        before = (await receipt()).calls.length;
        await activate(button(/^Payroll configuration/));
        await page.waitForURL(origin + base + '/payroll-configuration' + scope);
        await label('Workforce settings not confirmed').waitFor();
        assert.equal(await page.getByRole('switch').count(),0);
        assert.equal(await label(/Disabled\. Timesheet/).count(),0);
        await capture('payroll-recovery');
        await activate(button('Retry this pharmacy'));
        await label('Fixture Harbour Pharmacy').waitFor();
        await label(/Enabled for workforce calculations/).waitFor();
        assert.deepEqual((await receipt()).calls.slice(before), [1,2].map(()=>checked('payroll-configuration',11,base+'/payroll-configuration')));
        await capture('payroll-ready');
      } else if (name === 'empty') {
        await page.goto(origin + base + '/employment-engagements?' + query,{waitUntil:'domcontentloaded'});
        await label('No employment engagements').waitFor();
        assert.equal(await label('Workforce settings not confirmed').count(),0);
        await activate(button(/^Work settings/));
        await page.waitForURL(origin + base + '/work-settings?pharmacy_id=12');
        await label('No workforce settings').waitFor();
        assert.equal(await label('Workforce settings not confirmed').count(),0);
        await capture('confirmed-empty');
        await activate(button('Go back'));
        await page.waitForURL(origin + base + '/employment-engagements?' + query);
        await activate(button(/^Payroll configuration/));
        await page.waitForURL(origin + base + '/payroll-configuration?pharmacy_id=12');
        await label(/Disabled\. Timesheet/).waitFor();
        assert.equal(await page.getByRole('switch').count(),1);
        assert.ok((await receipt()).calls.every(call=>call.query.pharmacy_id==='12'));
      } else {
        await page.goto(origin + base + '/payroll-configuration' + scope + '&' + query,{waitUntil:'domcontentloaded'});
        await label('Workforce settings are not available').waitFor();
        assert.equal(await label('Synthetic private diagnostic').count(),0);
        assert.equal(await page.getByRole('switch').count(),0);
        assert.equal(await button('Retry this pharmacy').count(),0);
        await activate(button('Open your dashboard'));
        await page.waitForURL(origin + '/owner/dashboard');
        assert.deepEqual((await receipt()).calls,[checked('payroll-configuration',11,base+'/payroll-configuration')]);
      }
      const final = await receipt();
      assert.deepEqual({remote,errors,unexpected:final.unexpected},{remote:[],errors:[],unexpected:[]});
      assert.ok(final.calls.every(call => call.method === 'GET'));
      console.log('PASS Expo workforce settings',name,width,scale,JSON.stringify(final));
    } catch (error) {
      console.error(await page.evaluate(() => ({text:document.body.innerText,calls:window.calls,unexpected:window.unexpected}))
        .catch(() => 'Browser snapshot unavailable'),{errors,remote});
      throw error;
    } finally { await browser.close(); }
  }
} catch (error) { console.error(logs); throw error; }
finally { server.kill(); }
