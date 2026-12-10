import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_ATTENDANCE_REVIEW_FIXTURE_PORT ?? '4487');
const evidence = process.env.CT_ATTENDANCE_REVIEW_EVIDENCE;
const baseline = process.argv.includes('--baseline');
const entry = '/attendance/exceptions/7';
const list = '/attendance/reviews';
const pending = { method: 'GET', path: '/api/v1/attendance/manager/pending/', query: { pharmacy_id:'11' } };
const chronology = { method: 'GET', path: '/api/v1/attendance/manager/timeline/78/', query: {} };
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
  env: { ...process.env, CT_ATTENDANCE_REVIEW_EXACT_CORE: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
let browser;
for (const stream of [server.stdout,server.stderr]) stream.on('data', chunk => { logs=(logs+chunk).slice(-10000); });
const ready = () => new Promise(done => {
  const request = get(origin, { timeout:500 }, response => {
    response.on('error', () => done(false));
    response.on('end', () => done(response.statusCode === 200));
    response.resume();
  });
  request.on('error', () => done(false));
  request.on('timeout', () => request.destroy());
});
try {
  if (evidence) await mkdir(evidence, {recursive:true});
  for(let attempt=0; !await ready(); attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (attempt >= 160) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({
    executablePath:process.env.CT_CHROMIUM_PATH, headless:true,
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--renderer-process-limit=1'],
  });
  for (const [scenario,width] of [['healthy',390],['evidence-failure',320],['missing',390],['local-denied',390],['pending-denied',390]]) {
    if(process.env.CT_ATTENDANCE_EXCEPTION_CASE && process.env.CT_ATTENDANCE_EXCEPTION_CASE!==scenario) continue;
    const page = await browser.newPage({viewport:{width,height:940}, timezoneId:'America/Los_Angeles', reducedMotion:'reduce',serviceWorkers:'block'});
    const errors=[],remote=[];
    page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/*', route=>{
      if(new URL(route.request().url()).origin===origin) return route.continue();
      remote.push(route.request().url());
      return route.abort();
    });
    page.setDefaultTimeout(18000);
    await page.goto(origin+entry+'?scale='+(width===320?'1.4':'1')+'&scenario='+scenario,{waitUntil:'domcontentloaded'});
    const text = copy => page.getByText(copy, {exact:true});
    const button = name => page.getByRole('button', {name,exact:true});
    const calls = () => page.evaluate(()=>window.calls);
    const capture = async (name) => {
      if(!evidence) return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});
    };
    if(scenario==='healthy') {
      await text('CLOCK OUT').waitFor();
      await page.getByText(/9:15 am AEDT/).first().waitFor();
      await text('Synthetic Home Pharmacy').waitFor();
      assert.deepEqual(await calls(), [pending,chronology]);
      await capture('exception-healthy-390');
    } else if(baseline) {
      if(scenario==='missing') {
        await text('Attendance record not found').waitFor();
        assert.equal(await button('Back to reviews').count(),0);
      } else if(scenario==='evidence-failure') {
        await text('No timeline events').waitFor();
        assert.equal(await button('Check again').count(),0);
      } else if(scenario==='local-denied') {
        await text('No attendance management access').waitFor();
        assert.equal(await button('Back to attendance').count(),0);
      } else {
        await text('Attendance record not found').waitFor();
        assert.equal(await button('Back to reviews').count(),0);
      }
    } else if(scenario==='evidence-failure') {
      await text('Attendance evidence not confirmed').waitFor();
      assert.equal(await text('No timeline events').count(),0);
      assert.equal(await button('Make decision').count(),0);
      assert.deepEqual(await calls(),[pending,chronology]);
      const retry=button('Check again');
      const box=await retry.boundingBox();
      assert.ok(box&&box.x>=0&&box.x+box.width<=320.5&&box.height>=44);
      await capture('exception-retry-320');
      await retry.press('Enter');
      await text('CLOCK OUT').waitFor();
      await page.getByText(/12:45 pm AEDT/).first().waitFor();
      assert.deepEqual(await calls(),[pending,chronology,pending,chronology]);
    } else {
      const local=scenario==='local-denied';
      await text(local?'No attendance management access':scenario==='missing'
        ?'Attendance record not found':'Attendance review access unavailable').waitFor();
      assert.equal(await button('Make decision').count(),0);
      assert.deepEqual(await calls(),local?[]:[pending]);
      await button(local?'Back to attendance':'Back to reviews').press('Enter');
      assert.equal(new URL(page.url()).pathname,local?'/attendance':list);
      if (!local) { await text('Taylor Fixture').waitFor(); assert.deepEqual(await calls(),[pending,pending]); }
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    await page.close();
    console.log(baseline?'BASELINE':'PASS',scenario,width);
  }
} finally {
  await browser?.close();
  server.kill();
}
