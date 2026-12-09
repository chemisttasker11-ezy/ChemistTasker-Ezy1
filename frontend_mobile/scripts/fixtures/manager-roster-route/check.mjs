import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const publication = process.argv.includes('--publication');
const base = 'http://127.0.0.1:' + (process.env.CT_MANAGER_ROSTER_FIXTURE_PORT ?? '4466');
const evidence = process.env.CT_MANAGER_ROSTER_EVIDENCE;
let serverLogs = '';
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', text => { serverLogs = (serverLogs + text).slice(-12000); });
let browser;
try {
  if (evidence) await mkdir(evidence, {recursive:true});
  for (let attempt = 0; ; attempt++) {
    assert.equal(server.exitCode, null, serverLogs);
    if (await fetch(base).then(r => r.ok).catch(() => false)) break;
    if (attempt >= 160) throw Error(serverLogs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, headless:true });
  const pageFor = async (route, width, scenario) => {
    const page = await browser.newPage({viewport:{width,height:940}, timezoneId:'America/Los_Angeles', reducedMotion:'reduce'});
    const errors = [], remote = [];
    page.on('pageerror', e => {errors.push(e.message); console.error(e.stack);});
    await page.route('**/*', request => {
      const url = new URL(request.request().url());
      if (url.origin === base) return request.continue();
      remote.push(url.href);
      return request.abort();
    });
    await page.clock.setFixedTime(new Date('2027-01-13T00:00:00Z'));
    page.setDefaultTimeout(45000);
    await page.goto(base+route+'?scale='+(width === 320 ? '1.4' : '1')+'&scenario='+scenario,
      {waitUntil:'commit', timeout:90000});
    return {page, async finish() {
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
      assert.deepEqual(await page.evaluate(()=>window.unexpected), []);
      await page.close();
    }};
  };
  const frame = async(page, name) => {
    if (!evidence) return;
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:resolve(evidence,name+'.png'), animations:'disabled'});
  };
  if (publication) for (const [width, scenario] of baseline ? [[390,'publication-lost']]
    : [[320,'publication-lost'], [390,'publication-lost'], [390,'publication-unpublished'], [390,'publication-denied']]) {
    const {page,finish}=await pageFor('/manager/roster',width,scenario);
    const readPath='/api/v1/attendance/roster/period/';
    const calls=()=>page.evaluate(()=>window.calls);
    const original=page.getByRole('button',{name:'No notification',exact:true});
    const publish=page.getByRole('button',{name:'Republish shift',exact:true});
    const verify=page.getByRole('button',{name:'Check shift status',exact:true});
    const notifyFill=()=>original.evaluate(node=>getComputedStyle(node.firstElementChild).backgroundColor);
    const initialFill=await notifyFill();
    await original.click();
    const selectedFill=await notifyFill();
    assert.notEqual(selectedFill,initialFill,'the original notification option is visually selected');
    await frame(page,`publication-${width}-${scenario}-ready`);
    await publish.click();
    await page.waitForFunction(()=>window.calls.filter(row=>row.method==='POST').length===1);
    if (baseline) {
      await page.getByText('Unable to load',{exact:true}).waitFor();
      assert.equal(await publish.isEnabled(),true,'baseline offers a repeat after the response was lost');
      assert.equal(await verify.count(),0,'baseline has no exact readback action');
      await frame(page,`publication-${width}-${scenario}-baseline-lost`);
      console.log('PASS baseline reproduction: lost confirmation exposes another write without readback');
    } else {
      await page.getByText('Publication not yet confirmed',{exact:true}).waitFor();
      assert.equal(await publish.count(),0,'uncertainty does not allow a new write');
      await verify.scrollIntoViewIfNeeded();
      await frame(page,`publication-${width}-${scenario}-uncertain`);
      const box=await verify.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=width+1 && box.height>=44);
      await verify.press('Enter');
      await page.getByRole('button',{name:'Checking shift status…',exact:true}).waitFor();
      assert.equal(await publish.count(),0);
      assert.equal(await page.getByRole('button',{name:'Checking shift status…',exact:true}).isEnabled(),false);
      await page.waitForFunction(()=>window.calls.filter(row=>row.path==='/api/v1/attendance/roster/period/').length===2);
      await page.evaluate(()=>window.finishPublicationRead());
      if (scenario === 'publication-lost') {
        await page.getByText('We couldn’t verify this shift. Check again before republishing.',{exact:true}).waitFor();
        assert.equal(await page.getByText('Wrong pharmacy private row',{exact:true}).count(),0,
          'ignore the wrong-pharmacy response without rendering it');
        assert.equal(await publish.count(),0);
        await verify.press('Enter');
        await page.getByText('The roster confirms this shift is published.',{exact:true}).waitFor();
        assert.equal(await publish.count(),0);
      } else if (scenario === 'publication-unpublished') {
        await page.getByText('This shift is still unpublished. Review your notification choice before republishing.',{exact:true}).waitFor();
        assert.equal(await publish.isEnabled(),true);
        assert.equal(await notifyFill(),selectedFill,'same choice after exact read, no automatic command');
      } else {
        await page.getByText('Roster access unavailable',{exact:true}).waitFor();
        assert.equal(await page.getByText('Taylor Fixture',{exact:true}).count(),0);
        assert.equal(await verify.count(),0);
        assert.equal(await publish.count(),0);
        await page.getByRole('button',{name:'Open your dashboard',exact:true}).press('Enter');
        await page.getByText('Fixture destination: /admin-invitations',{exact:true}).waitFor();
      }
      console.log('PASS',width,scenario,'exact selected-pharmacy readback');
    }
    const actual=await calls();
    assert.deepEqual(actual.filter(row=>row.method==='POST').map(row=>row.body),[{slot_id:71,notify:'none'}]);
    const reads=actual.filter(row=>row.path===readPath);
    assert.equal(reads.length,baseline?1:scenario==='publication-lost'?3:2);
    assert.ok(reads.every(row=>JSON.stringify(row.query)===JSON.stringify(reads[0].query)));
    assert.equal(reads[0].query.pharmacy_id,'11');
    await finish();
  }
  if (!publication) for (const entry of [{route:'/manager/roster', title:'Roster workspace', label:'planner', marker:'Taylor Fixture', fake:'No assignments'},
                       {route:'/manager/roster/operations', title:'Roster operations', label:'operations', marker:'New assignment', fake:'New assignment'}]) {
    const {route,label,title,marker,fake} = entry;
    for (const width of [320,390]) {
      const {page,finish}=await pageFor(route,width,'healthy');
      await page.getByText(title,{exact:true}).last().waitFor();
      await page.getByText(marker,{exact:true}).first().waitFor();
      await page.getByText('Taylor Fixture',{exact:true}).first().waitFor();
      await page.getByText(/09:15.*12:45/).first().waitFor();
      if (label === 'planner' && !baseline) {
        await page.evaluate(() => document.fonts.ready);
        for (const text of ['PUBLISHED', 'Assignments', 'Vacancies']) {
          const geometry = await page.getByText(text, {exact:true}).evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const lines = Array.from(range.getClientRects()).filter(rect => rect.width > 0);
            const tile = node.closest('[aria-label]')?.getBoundingClientRect();
            return {
              rows: new Set(lines.map(rect => Math.round(rect.top))).size,
              fits: Boolean(tile) && lines.every(rect => rect.left >= tile.left && rect.right <= tile.right
                && rect.left >= 0 && rect.right <= document.documentElement.clientWidth),
            };
          });
          assert.deepEqual(geometry, {rows:1,fits:true}, `${width}px: ${text} remains readable on one line`);
        }
      }
      await frame(page,label+'-'+width+'-healthy');
      if (label === 'planner' && width === 390) {
        await page.getByText('Roster operations',{exact:true}).click();
        await page.getByText('New assignment',{exact:true}).waitFor();
        assert.equal(new URL(page.url()).pathname,'/manager/roster/operations');
      }
      await finish();
      console.log('PASS',label,width,'healthy exact initial mount');
    }
    {
      const {page,finish}=await pageFor(route,320,'retry');
      if (baseline) {
        await page.getByText('Unable to load',{exact:true}).waitFor();
        await page.getByText(fake,{exact:true}).waitFor();
        await frame(page,label+'-320-retry');
      } else {
        await page.getByText('Roster not confirmed',{exact:true}).waitFor();
        assert.equal(await page.getByText(/Internal fixture|Unavailable \(503\)/).count(),0,'No internal diagnostics');
        assert.equal(await page.getByText(fake,{exact:true}).count(),0,'No empty/mutable state before successful scoped read');
        const retry = page.getByRole('button',{name:'Retry roster',exact:true});
        const box = await retry.boundingBox();
        assert.ok(box && box.x >= 0 && box.x+box.width <= 321 && box.height >= 44,'compact control fits');
        await frame(page,label+'-320-retry');
        const before=await page.evaluate(()=>window.calls);
        await retry.press('Enter');
        await page.getByText(marker,{exact:true}).first().waitFor();
        const after=await page.evaluate(()=>window.calls);
        const primary=label==='planner'?'/api/v1/attendance/roster/period/':'/api/v1/roster-owner/';
        assert.deepEqual(after.filter(r=>r.path===primary),[before.find(r=>r.path===primary),before.find(r=>r.path===primary)],'one same scope/period retry');
      }
      await finish();
      console.log('PASS',label,baseline?'baseline conflates failure with empty/editable state':'retry stays in scope');
    }
    if (!baseline) {
      {
        const {page,finish}=await pageFor(route,320,'forbidden');
        await page.getByText('Roster access unavailable',{exact:true}).waitFor();
        assert.equal(await page.getByText(fake,{exact:true}).count(),0);
        assert.equal(await page.getByRole('button',{name:'Retry roster',exact:true}).count(),0);
        await frame(page,label+'-320-forbidden');
        await page.getByRole('button',{name:'Open your dashboard',exact:true}).press('Enter');
        await page.getByText('Fixture destination: /admin-invitations',{exact:true}).waitFor();
        await finish();
        console.log('PASS',label,'denied has actual persona destination and no protected controls');
      }
      {
        const {page,finish}=await pageFor(route,320,'no-site');
        await page.getByText('Select a pharmacy',{exact:true}).waitFor();
        assert.deepEqual(await page.evaluate(()=>window.calls),[],'No read without selected pharmacy');
        await page.getByRole('button',{name:'Go to dashboard',exact:true}).press('Enter');
        await page.getByText('Fixture destination: /admin-invitations',{exact:true}).waitFor();
        await finish();
        console.log('PASS',label,'missing selected pharmacy has dashboard action without reads');
      }
      {
        const {page,finish}=await pageFor(route,320,'empty');
        await page.getByText(fake,{exact:true}).waitFor();
        assert.equal(await page.getByText('Roster not confirmed',{exact:true}).count(),0);
        assert.equal(await page.getByText('Taylor Fixture',{exact:true}).count(),0);
        await finish();
        console.log('PASS',label,'known empty remains ordinary');
      }
    }
  }
} catch (e) {
  console.error(serverLogs);
  throw e;
} finally {
  await browser?.close();
  server.kill();
}
