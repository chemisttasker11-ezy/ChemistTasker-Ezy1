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
  for (const [name,width,scale] of [
    ['linked',320,1.4],['empty',390,1],['denied',390,1],
    ['terms-linked',320,1.4],['rates-direct',390,1],['terms-empty',390,1],['rates-denied',390,1],
    ['export-retry',320,1.4],['export-empty',390,1],['export-denied',390,1],
    ['new-setup',320,1.4],['award-inputs',390,1],['award-empty',390,1],
  ].filter(([name]) => !selected || selected === name
    || selected === 'engagement' && /^(terms|rates)-/.test(name)
    || selected === 'export' && name.startsWith('export-')
    || selected === 'setup' && /^(new|award)-/.test(name))) {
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
    const engagements = base + '/employment-engagements';
    const detail = engagements + '/fixture-engagement';
    const rates = detail + '/rates';
    const noTerms = async () => {
      assert.equal(await label('Taylor Fixture').count(),0);
      assert.equal(await label('Other scope marker').count(),0);
      assert.equal(await label('Classification').count(),0);
      assert.equal(await label('Weekday').count(),0);
      assert.equal(await button('New terms').count(),0);
      assert.equal(await button('End / notes').count(),0);
    };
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
      } else if (name === 'terms-linked' || name === 'rates-direct') {
        const entry = name === 'terms-linked' ? detail : rates;
        if (name === 'terms-linked') {
          await page.goto(origin + engagements + scope + '&' + query,{waitUntil:'domcontentloaded'});
          await label('Taylor Fixture').waitFor();
          await activate(button(/^Taylor Fixture/));
          await page.waitForURL(origin + detail + scope);
        } else {
          await page.goto(origin + rates + scope + '&' + query,{waitUntil:'domcontentloaded'});
        }
        await label('Employment terms not confirmed').waitFor();
        await noTerms();
        assert.equal(await label('Engagement not found').count(),0);
        await capture('unconfirmed');
        await activate(button('Retry this pharmacy'));
        await label('Taylor Fixture').waitFor();
        await label('Fixture Level 1').waitFor();
        await label('Weekday').waitFor();
        await label('$46.00/hr').waitFor();
        const effectiveDate = label('2026-01-01');
        await effectiveDate.waitFor();
        await capture('confirmed');
        const dateLayout = await effectiveDate.evaluate(element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const outer = element.getBoundingClientRect();
          return {
            width:outer.width, left:outer.left, height:outer.height, viewport:innerWidth,
            scroll:element.scrollWidth, clamp:getComputedStyle(element).webkitLineClamp,
            lines:[...range.getClientRects()].map(({left,right,bottom,width}) => ({left,right,bottom,width})),
          };
        });
        assert.ok(dateLayout.lines.length > 0 && dateLayout.clamp === 'none' && dateLayout.scroll <= dateLayout.width + 1,
          'the complete effective date is not clamped or horizontally clipped: ' + JSON.stringify(dateLayout));
        assert.equal(await label('Other scope marker').count(),0);
        const exact = [1,2].map(()=>checked('employment-engagements',11,entry));
        if (name === 'terms-linked') exact.unshift(checked('employment-engagements',11,engagements));
        assert.deepEqual((await receipt()).calls,exact);
      } else if (name === 'terms-empty' || name === 'rates-denied') {
        await page.goto(origin + (name === 'terms-empty' ? detail : rates) + scope + '&' + query,{waitUntil:'domcontentloaded'});
        if (name === 'terms-empty') {
          await label('Engagement not found').waitFor();
          await noTerms();
          assert.equal(await button('Retry this pharmacy').count(),0);
          await capture('confirmed-absent');
          await activate(button('Open employment list'));
          await page.waitForURL(origin + engagements + scope);
          await label('Taylor Fixture').waitFor();
          assert.deepEqual((await receipt()).calls,[checked('employment-engagements',11,detail),checked('employment-engagements',11,engagements)]);
        } else {
          await label('Employment terms are not available').waitFor();
          await noTerms();
          assert.equal(await button('Retry this pharmacy').count(),0);
          assert.equal(await label('Synthetic private diagnostic').count(),0);
          await activate(button('Open your dashboard'));
          await page.waitForURL(origin + '/owner/dashboard');
          assert.deepEqual((await receipt()).calls,[checked('employment-engagements',11,rates)]);
        }
      } else if (name === 'new-setup' || name === 'award-inputs' || name === 'award-empty') {
        const isNew = name === 'new-setup';
        const entry = isNew ? engagements + '/new' : base + '/award-preview';
        const selectedRead = ['work-settings','employment-engagements'].map(key=>checked(key,11,entry));
        await page.goto(origin + engagements + scope + '&' + query,{waitUntil:'domcontentloaded'});
        if (isNew) await label('No employment engagements').waitFor();
        else await label('Taylor Fixture').waitFor();
        await activate(button(isNew ? 'New engagement' : /^Award preview/));
        await page.waitForURL(origin + entry + scope);
        const exact = [checked('employment-engagements',11,engagements),...selectedRead];
        if (name === 'award-empty') {
          await label('No eligible staff').waitFor();
          assert.equal(await label('Ineligible staff marker').count(),0);
          assert.equal(await button('Retry this pharmacy').count(),0);
          assert.equal(await button('Preview Award').count(),0);
          await capture('confirmed-no-eligible-staff');
        } else {
          await label('Eligible staff not confirmed').waitFor();
          for (const text of ['Taylor Fixture','Unconfirmed staff marker','Synthetic private diagnostic','No eligible staff','Choose a worker','Choose an eligible worker']) {
            assert.equal(await label(text).count(),0,text);
          }
          assert.equal(await button('Save engagement').count(),0);
          assert.equal(await button('Preview Award').count(),0);
          await capture('unconfirmed');
          await activate(button('Retry this pharmacy'));
          await label('Taylor Fixture').waitFor();
          await label(isNew ? 'Choose an eligible worker' : 'Choose a worker').waitFor();
          assert.equal(await label('Unconfirmed staff marker').count(),0);
          assert.equal(await label('Eligible staff not confirmed').count(),0);
          await capture('confirmed-eligible-staff');
          exact.push(...selectedRead);
        }
        await activate(name === 'award-empty' ? button('Open employment list') : button('Go back'));
        await page.waitForURL(url => url.pathname === engagements && url.searchParams.get('pharmacy_id') === '11');
        await label(isNew ? 'No employment engagements' : 'Taylor Fixture').waitFor();
        exact.push(checked('employment-engagements',11,engagements));
        assert.deepEqual((await receipt()).calls,exact);
      } else if (name.startsWith('export-')) {
        const entry=base+'/payroll-export';
        await page.goto(origin+entry+scope+'&'+query,{waitUntil:'domcontentloaded'});
        const requests=[];
        const record=()=>requests.push(checked('timesheet-periods',11,entry));
        record();
        if (name === 'export-retry') {
          const checkUnavailable=async()=>{
            await label('Payroll periods not confirmed').waitFor();
            assert.equal(await label('No timesheet periods').count(),0);
            assert.equal(await label(/2026-02-01/).count(),0);
            assert.equal(await button('Export CSV').count(),0);
            assert.equal(await label('Synthetic private diagnostic').count(),0);
          };
          await checkUnavailable();
          await capture('unavailable');
          await activate(button('Retry this pharmacy'));
          await page.waitForFunction(()=>window.calls.length===2);
          await checkUnavailable();
          record();
          await activate(button('Retry this pharmacy'));
          await label('2026-03-01 – 2026-03-07').waitFor();
          assert.equal(await button('Export CSV').isEnabled(),false);
          assert.equal(await label(/0 timesheets/).count(),0);
          await activate(button(/^2026-04-01/));
          assert.equal(await button('Export CSV').isEnabled(),true);
          const lockedDate=label('2026-04-01 – 2026-04-07');
          assert.ok(await lockedDate.evaluate(element => {
            const range=document.createRange();
            range.selectNodeContents(element);
            return getComputedStyle(element).webkitLineClamp==='none'
              && [...range.getClientRects()].every(rect=>rect.left>=0 && rect.right<=innerWidth);
          }), 'The complete selected period date is readable');
          await capture('locked-selected');
          await activate(button(/^2026-03-01/));
          assert.equal(await button('Export CSV').isEnabled(),false);
          record();
        } else if (name === 'export-empty') {
          await label('No timesheet periods').waitFor();
          assert.equal(await button('Export CSV').isEnabled(),false);
          await activate(button('Open timesheets'));
          const timesheets='/workforce-timesheets';
          await page.waitForURL(origin+timesheets);
          await label('Timesheets').waitFor();
          await page.waitForFunction(()=>window.calls.some(call=>call.route==='/workforce-timesheets' && call.path.endsWith('/timesheet-periods/')));
          await activate(button('Change pharmacy'));
          await activate(page.getByRole('radio',{name:'Fixture Harbour Pharmacy',exact:true}));
          await label('Current: Fixture Harbour Pharmacy').waitFor();
          await page.waitForFunction(()=>window.calls.some(call=>call.route==='/workforce-timesheets' && call.query.pharmacy_id==='11'));
          requests.push({method:'GET',path:'/api/v1/pharmacies/',query:{page:'1'},route:timesheets},
            checked('timesheet-periods',12,timesheets),checked('timesheet-periods',11,timesheets));
        } else {
          await label('Payroll periods are not available').waitFor();
          assert.equal(await button('Retry this pharmacy').count(),0);
          assert.equal(await button('Export CSV').count(),0);
          await activate(button('Open your dashboard'));
          await page.waitForURL(origin+'/owner/dashboard');
        }
        assert.deepEqual((await receipt()).calls, requests);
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
