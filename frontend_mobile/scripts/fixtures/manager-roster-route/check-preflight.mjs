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
const selected = process.env.CT_MANAGER_ROSTER_PREFLIGHT_CASE;
const week = '2031-02-03';
const period = '/api/v1/attendance/roster/period/';
const templates = '/api/v1/attendance/roster/templates/';
const members = '/api/v1/roster-owner/members-for-roster/';
const planner = '/manager/roster';
const scope = '?pharmacyId=11&weekStart=' + week;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
  env:{ ...process.env, CT_MANAGER_ROSTER_EXACT_CORE:'1' }, stdio:['ignore','pipe','pipe'],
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
  for (let attempt = 0; !await ready(); attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (attempt === 120) throw Error(logs);
    await delay(100);
  }
  for (const [name,width,scale] of [['linked',320,1.4],['denied',390,1],['invalid',390,1],['empty',390,1],
    ['staffing-linked',320,1.4],['staffing-empty',390,1],['staffing-denied',390,1],
    ['tools-linked',320,1.4],['tools-empty',390,1],['tools-denied',390,1],['tools-default',390,1]]
    .filter(([name]) => !selected || selected === name
      || (selected === 'staffing' || selected === 'tools') && name.startsWith(selected + '-'))) {
    const browser = await chromium.launch({ executablePath:process.env.CT_CHROMIUM_PATH, args:[
      '--no-sandbox','--disable-dev-shm-usage','--renderer-process-limit=1','--disable-gpu',
    ] });
    const page = await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce',serviceWorkers:'block'});
    page.setDefaultTimeout(25000);
    const remote = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    const goto = url => page.goto(url, { waitUntil:'domcontentloaded' });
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
    const noCommands = async () => {
      for (const name of ['Run validation','Review current revision','Publish reviewed revision','Unpublish whole week']) {
        assert.equal(await button(name).count(),0,name + ' is hidden until the roster read is confirmed');
      }
      assert.equal(await label('DRAFT').count(),0);
      assert.equal(await label('Synthetic private roster diagnostic').count(),0);
    };
    const query = 'scenario=preflight-' + name + '&scale=' + scale;
    const entry = route => planner + '/' + route + scope;
    const assertExactReads = async (before,count) => {
      const actual = (await receipt()).calls.slice(before);
      assert.deepEqual(actual,Array.from({length:count},() => ({
        method:'GET',path:period,query:{pharmacy_id:'11',week_start:week},
      })));
    };
    try {
      if (name === 'linked') {
        await goto(origin + planner + '?pharmacyId=11&' + query);
        const selectWeek = async () => {
          await activate(button('Choose fixture week'));
          await page.waitForFunction(week => window.calls.at(-1)?.query.week_start === week, week);
        };
        await selectWeek();
        let before=(await receipt()).calls.length;
        await activate(button(/^Validate revision/));
        await page.waitForURL(origin + entry('validate'));
        await label('Roster not confirmed').waitFor();
        await noCommands();
        await capture('validate-recovery');
        await activate(button('Retry roster'));
        await page.waitForFunction(() => typeof window.finishPreflightRead === 'function');
        await noCommands();
        await page.evaluate(() => window.finishPreflightRead());
        await label('Harbour Fixture Pharmacy · week of ' + week + ' · DRAFT').waitFor();
        await button('Run validation').waitFor();
        await assertExactReads(before,2);
        await capture('validate-ready');
        await activate(button('Go back'));
        await page.waitForURL(url => url.pathname === planner);
        // The fixture mounts each actual route separately; select the same week
        // on return rather than claiming preservation of the native stack.
        await selectWeek();
        before=(await receipt()).calls.length;
        await activate(button(/^Publish revision/));
        await page.waitForURL(origin + entry('publish'));
        await label('Roster not confirmed').waitFor();
        await noCommands();
        await assertExactReads(before,1);
        await capture('publish-recovery');
        await activate(button('Retry roster'));
        await label('DRAFT').waitFor();
        await button('Review current revision').waitFor();
        for (const text of ['Status','DRAFT','Assignments','Vacancies']) {
          assert.equal(await label(text).evaluate(element => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const bounds = element.getBoundingClientRect();
            const lines = [...range.getClientRects()];
            return lines.length === 1 && lines[0].right <= Math.min(bounds.right,innerWidth) + 1;
          }), true, text + ' fits as one readable label');
        }
        assert.equal(await button('Publish reviewed revision').isEnabled(),false);
        assert.equal(await button('Unpublish whole week').count(),0);
        await assertExactReads(before,2);
        await capture('publish-ready');
      } else if (name === 'staffing-linked') {
        await goto(origin + planner + '?pharmacyId=11&' + query);
        const selectWeek = async () => {
          await activate(button('Choose fixture week'));
          await page.waitForFunction(week => window.calls.at(-1)?.query.week_start === week,week);
        };
        await selectWeek();
        let before=(await receipt()).calls.length;
        await activate(button(/^By staff/));
        await page.waitForURL(origin + entry('staff'));
        await label('Roster not confirmed').waitFor();
        assert.equal(await label('No assignments').count(),0);
        assert.equal(await label('Taylor Fixture').count(),0);
        assert.equal(await label('Synthetic private roster diagnostic').count(),0);
        await capture('staff-recovery');
        await activate(button('Retry roster'));
        await label('Taylor Fixture').waitFor();
        await assertExactReads(before,2);
        for (const text of ['Status','DRAFT','Assignments','Vacancies']) {
          assert.equal(await label(text).evaluate(element => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const bounds = element.getBoundingClientRect();
            const lines = [...range.getClientRects()];
            return lines.length === 1 && lines[0].right <= Math.min(bounds.right,innerWidth) + 1;
          }),true,text + ' fits as one readable staff metric');
        }
        await capture('staff-ready');
        await activate(button('Choose next fixture week'));
        await page.waitForURL(origin + planner + '/staff?pharmacyId=11&weekStart=2031-02-10');
        await label('No assignments').waitFor();
        assert.equal(await label('Taylor Fixture').count(),0);
        assert.deepEqual((await receipt()).calls.at(-1),{method:'GET',path:period,query:{pharmacy_id:'11',week_start:'2031-02-10'}});
        await activate(button('Go back'));
        await page.waitForURL(url => url.pathname === planner);
        await selectWeek();
        before=(await receipt()).calls.length;
        await activate(button(/^Templates/));
        await page.waitForURL(origin + entry('templates'));
        await label('Roster not confirmed').waitFor();
        assert.equal(await label('No templates').count(),0);
        assert.equal(await button('Save template').count(),0);
        await capture('templates-recovery');
        await activate(button('Retry roster'));
        await label('Harbour Fixture Template').waitFor();
        assert.equal(await button('Apply').isEnabled(),false);
        await capture('templates-ready');
        assert.deepEqual((await receipt()).calls.slice(before), [1,2].flatMap(() => [
          {method:'GET',path:period,query:{pharmacy_id:'11',week_start:week}},
          {method:'GET',path:templates,query:{pharmacy_id:'11'}},
        ]));
      } else if (name === 'staffing-empty' || name === 'staffing-denied') {
        await goto(origin + entry('templates') + '&' + query);
        if (name === 'staffing-empty') {
          await label('No templates').waitFor();
          assert.equal(await label('Roster not confirmed').count(),0);
          await capture('templates-confirmed-empty');
        } else {
          await label('Roster access unavailable').waitFor();
          assert.equal(await label('No templates').count(),0);
          assert.equal(await button('Save template').count(),0);
          assert.equal(await label('Synthetic private roster diagnostic').count(),0);
          await activate(button('Open your dashboard'));
          await page.waitForURL(origin + '/admin-invitations');
        }
        assert.deepEqual((await receipt()).calls,[
          {method:'GET',path:period,query:{pharmacy_id:'11',week_start:week}},
          {method:'GET',path:templates,query:{pharmacy_id:'11'}},
        ]);
      } else if (name === 'tools-linked') {
        await goto(origin + planner + '?pharmacyId=11&' + query);
        const selectWeek = async () => {
          await activate(button('Choose fixture week'));
          await page.waitForFunction(week => window.calls.at(-1)?.query.week_start === week,week);
        };
        await selectWeek();
        let before = (await receipt()).calls.length;
        await activate(button(/^Copy week/));
        await page.waitForURL(origin + entry('copy-week'));
        await label('Roster not confirmed').waitFor();
        assert.equal(await button('Copy roster week').count(),0);
        assert.equal(await label('Source week').count(),0);
        await assertExactReads(before,1);
        await capture('copy-recovery');
        await activate(button('Retry roster'));
        await label('Harbour Fixture Pharmacy · ' + week + ' · DRAFT').waitFor();
        assert.equal(await button('Copy roster week').isEnabled(),false,'no destination selected');
        await assertExactReads(before,2);
        await capture('copy-ready');
        await activate(button('Go back'));
        await page.waitForURL(url => url.pathname === planner);
        await selectWeek();
        before = (await receipt()).calls.length;
        await activate(button('Add roster shift'));
        await page.waitForURL(origin + entry('shift-editor'));
        await label('Roster not confirmed').waitFor();
        assert.equal(await label('Shift details').count(),0);
        assert.equal(await button('Create draft shift').count(),0);
        await assertExactReads(before,1);
        await capture('editor-recovery');
        await activate(button('Retry roster'));
        await label('Harbour Fixture Pharmacy').waitFor();
        await label('Shift date · 03/02/2031').waitFor();
        await label('Harbour Fixture Pharmacist').waitFor();
        await label('Start (HH:MM)').waitFor();
        await label('End (HH:MM)').waitFor();
        assert.deepEqual(await page.getByRole('textbox').evaluateAll(inputs => inputs.map(input => input.value)), ['09:00','17:00']);
        assert.deepEqual((await receipt()).calls.slice(before),[
          ...[1,2].map(() => ({method:'GET',path:period,query:{pharmacy_id:'11',week_start:week}})),
          {method:'GET',path:members,query:{pharmacy_id:'11',role:'PHARMACIST'}},
        ]);
        await capture('editor-ready');
      } else if (name === 'tools-empty') {
        await goto(origin + entry('copy-week') + '&' + query);
        await label('Harbour Fixture Pharmacy · ' + week + ' · No saved roster').waitFor();
        assert.equal(await button('Copy roster week').isEnabled(),false);
        assert.equal(await label('Roster not confirmed').count(),0);
        await assertExactReads(0,1);
        await capture('copy-confirmed-empty');
      } else if (name === 'tools-denied') {
        await goto(origin + entry('shift-editor') + '&' + query);
        await label('Roster access unavailable').waitFor();
        assert.equal(await label('Shift details').count(),0);
        assert.equal(await button('Create draft shift').count(),0);
        assert.equal(await label('Synthetic private roster diagnostic').count(),0);
        await assertExactReads(0,1);
        await activate(button('Open your dashboard'));
        await page.waitForURL(origin + '/admin-invitations');
      } else if (name === 'tools-default') {
        await goto(origin + planner + '/shift-editor?' + query);
        await label('Synthetic Brisbane Pharmacy').waitFor();
        await label('Harbour Fixture Pharmacist').waitFor();
        const current = new Date();
        current.setDate(current.getDate() - (current.getDay() + 6) % 7);
        const pad = number => String(number).padStart(2,'0');
        const monday = [current.getFullYear(),pad(current.getMonth()+1),pad(current.getDate())].join('-');
        assert.deepEqual((await receipt()).calls,[
          {method:'GET',path:period,query:{pharmacy_id:'12',week_start:monday}},
          {method:'GET',path:members,query:{pharmacy_id:'12',role:'PHARMACIST'}},
        ]);
      } else if (name === 'denied') {
        await goto(origin + entry('publish') + '&' + query);
        await label('Roster access unavailable').waitFor();
        await noCommands();
        await assertExactReads(0,1);
        await activate(button('Open your dashboard'));
        await page.waitForURL(origin + '/admin-invitations');
      } else if (name === 'invalid') {
        await goto(origin + planner + '/validate?pharmacyId=11&weekStart=2031-02-05&' + query);
        await label('Roster week unavailable').waitFor();
        await noCommands();
        await assertExactReads(0,0);
        await activate(button('Open roster'));
        await page.waitForURL(origin + planner + '?pharmacyId=11');
        await label('Roster workspace').waitFor();
      } else {
        await goto(origin + entry('publish') + '&' + query);
        await label('DRAFT').waitFor();
        await button('Review current revision').waitFor();
        assert.equal(await button('Publish reviewed revision').isEnabled(),false);
        assert.equal(await button('Unpublish whole week').count(),0);
        await assertExactReads(0,1);
        await capture('confirmed-no-period');
      }
      const final = await receipt();
      assert.deepEqual({remote,errors,unexpected:final.unexpected},{remote:[],errors:[],unexpected:[]});
      assert.ok(final.calls.every(call => call.method === 'GET' && [period,templates,members].includes(call.path)
        && call.query.pharmacy_id === (name === 'tools-default' ? '12' : '11')));
      console.log('PASS Publication preflight',name,width,scale,JSON.stringify(final));
    } catch (error) {
      console.error(await page.evaluate(() => ({text:document.body.innerText,calls:window.calls,unexpected:window.unexpected}))
        .catch(() => 'Browser snapshot unavailable'),{errors,remote});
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
