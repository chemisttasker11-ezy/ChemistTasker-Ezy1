import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const base = 'http://127.0.0.1:' + (process.env.CT_ATTENDANCE_REVIEW_FIXTURE_PORT ?? '4487');
const evidence = process.env.CT_ATTENDANCE_REVIEW_EVIDENCE;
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
    page.setDefaultTimeout(18000);
    await page.goto(base+route+(route.includes('?')?'&':'?')+'scale='+(width === 320 ? '1.4' : '1')+'&scenario='+scenario);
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
  const list='/attendance/reviews', detail=list+'/7', decision=detail+'/decision';
  const pending={method:'GET',path:'/api/v1/attendance/manager/pending/',query:{pharmacy_id:'11'}};
  const evidenceCall={method:'GET',path:'/api/v1/attendance/manager/timeline/78/',query:{}};
  const calls=(page)=>page.evaluate(()=>window.calls);
  const button=(page,name)=>page.getByRole('button',{name,exact:true});
  const exact=(page,copy)=>page.getByText(copy,{exact:true});
  const rect=async(locator,width,minHeight=44)=>{
    const box=await locator.boundingBox();
    assert.ok(box&&box.x>=0&&box.x+box.width<=width+0.5&&box.height>=minHeight,'compact recovery control is legible and tappable');
  };
  const assertUnclipped=async locator=>{
    assert.ok(await locator.evaluate(element=> {
      const style=getComputedStyle(element);
      return (!parseInt(style.webkitLineClamp,10)||element.scrollHeight<=element.clientHeight+1)
        &&element.scrollWidth<=element.clientWidth+1;
    }), 'visible label must not be clipped');
  };
  for(const width of [320,390]){
    const {page,finish}=await pageFor(list,width,'healthy');
    await exact(page,'Taylor Fixture').click();
    await exact(page,'CLOCK OUT').waitFor();
    await exact(page,'Synthetic Home Pharmacy').waitFor();
    assert.equal(new URL(page.url()).pathname,detail);
    assert.deepEqual(await calls(page),[pending,pending,evidenceCall]);
    await page.getByText(/9:15 am AEDT/).first().waitFor();
    await page.getByText(/12:45 pm AEDT/).first().waitFor();
    if(!baseline){
      for(const label of ['Started','Ended','Cover type']){
        const tile=page.locator('[aria-label^="'+label+', "]');
        await assertUnclipped(tile.locator(':scope > *').last());
      }
    }
    await frame(page,'healthy-detail-'+width);
    await button(page,'Make decision').press('Enter');
    await exact(page,'CLOCK OUT').waitFor();
    assert.equal(new URL(page.url()).pathname,decision);
    assert.equal(await button(page,'Approve & backfill').isEnabled(),true);
    assert.equal(await button(page,'Reject').isDisabled(),true);
    await rect(button(page,'Approve & backfill'),width,36);
    if(!baseline){
      const reason=page.getByRole('textbox');
      await reason.fill('   ');
      assert.equal(await button(page,'Reject').isDisabled(),true);
      await reason.fill('Review fixture reason');
      assert.equal(await button(page,'Reject').isEnabled(),true);
      await reason.fill('');
      await reason.evaluate(el=>el.blur());
      assert.equal(await button(page,'Reject').isDisabled(),true);
    }
    await frame(page,'healthy-decision-'+width);
    assert.deepEqual(await calls(page),[pending,pending,evidenceCall,pending,evidenceCall]);
    await finish();
    console.log('PASS actual list → detail → decision and pharmacy-local evidence',width);
  }
  if(baseline){
    for(const [route,scenario,error,misleading] of [
      [detail,'pending-failure','Internal pending transport diagnostic','Attendance record not found'],
      [decision,'evidence-failure','Internal chronology transport diagnostic','No timeline events'],
    ]){
      const {page,finish}=await pageFor(route,320,scenario);
      await exact(page,"Unable to load").waitFor();
      await exact(page,misleading).waitFor();
      if(scenario==='evidence-failure')assert.equal(await button(page,'Approve & backfill').isEnabled(),true);
      await frame(page,scenario+'-320');
      await finish();
      console.log('CONFIRMED baseline contradictory state',scenario);
    }
  } else {
    for(const route of [detail,decision]){
      const target=route===detail?'detail':'decision';
      const activeButton=route===detail?'Make decision':'Approve & backfill';
      for(const scenario of ['pending-denied','evidence-denied','local-denied','missing','pending-failure','evidence-failure','evidence-other-site','evidence-malformed','held']){
        const initialRoute=scenario==='missing'?route.replace('/7','/999')+'?sessionId=78':route;
        const {page,finish}=await pageFor(initialRoute,320,scenario);
        const unavailable=/denied$/.test(scenario);
        const waiting=scenario==='held';
        const missing=scenario==='missing';
        const failed=!unavailable&&!waiting&&!missing;
        await exact(page,unavailable?(scenario==='local-denied'?'No attendance management access':'Attendance review access unavailable'):waiting?'Checking recorded attendance':missing?'Attendance record not found':'Attendance evidence not confirmed').waitFor();
        assert.equal(await page.getByText(/Internal .*diagnostic|No timeline events|CLOCK OUT|Attendance approved/).count(),0);
        assert.equal(await button(page,activeButton).count(),0);
        assert.equal(await exact(page,'Attendance record not found').count(),missing?1:0);
        await frame(page,target+'-'+scenario+'-320');
        const expected=scenario==='local-denied'?[]:scenario.startsWith('evidence')||waiting?[pending,evidenceCall]:[pending];
        assert.deepEqual(await calls(page),expected);
        if(waiting) await page.evaluate(()=>window.openEvidence());
        else if(failed){
          const retry=button(page,'Check again');
          await rect(retry,320);
          await assertUnclipped(exact(page,'Check again'));
          await retry.press('Enter');
        } else {
          assert.equal(await button(page,'Check again').count(),0);
          const back=button(page,scenario==='local-denied'?'Back to attendance':'Back to reviews');
          await rect(back,320);
          await assertUnclipped(exact(page,scenario==='local-denied'?'Back to attendance':'Back to reviews'));
          await back.press('Enter');
          assert.equal(new URL(page.url()).pathname,scenario==='local-denied'?'/attendance':list);
          if(scenario!=='local-denied') {
            await exact(page,'Taylor Fixture').waitFor();
            assert.deepEqual(await calls(page),[...expected,pending]);
          } else assert.deepEqual(await calls(page),[]);
        }
        if(waiting||failed){
          await exact(page,'CLOCK OUT').waitFor();
          assert.equal(new URL(page.url()).pathname,route);
          assert.equal(await button(page,activeButton).isEnabled(),true);
          assert.deepEqual(await calls(page),waiting?expected:[...expected,pending,evidenceCall]);
        }
        await finish();
        console.log('PASS',target,scenario);
      }
    }
    for(const [scenario,copy] of [['empty-evidence','No timeline events'],['open-shift','Waiting for clock-out']]){
      const {page,finish}=await pageFor(decision,320,scenario);
      await exact(page,copy).waitFor();
      assert.equal(await button(page,'Approve & backfill').isEnabled(),scenario==='empty-evidence');
      assert.equal(await button(page,'Reject').isDisabled(),true);
      assert.deepEqual(await calls(page),[pending,evidenceCall]);
      await finish();
      console.log('PASS',scenario,'existing decision rules unchanged');
    }
  }
} finally {
  await browser?.close();
  server.kill();
  if(serverLogs.includes('Error')) console.error(serverLogs);
}
