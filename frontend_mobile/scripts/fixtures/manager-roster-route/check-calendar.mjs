import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_MANAGER_ROSTER_FIXTURE_PORT??4966);
const evidence=process.env.CT_MANAGER_ROSTER_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{
 env:{...process.env, CT_MANAGER_ROSTER_FIXTURE_PORT:new URL(base).port, CT_MANAGER_ROSTER_EXACT_CORE:'1'},stdio:['ignore','pipe','pipe']});
const planner='/manager/roster';
const target=planner+'/calendar';
const week='2031-02-03';
const request=week_start=>({method:'GET', path:'/api/v1/attendance/roster/period/',query:{pharmacy_id:'11',week_start}});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-14000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){if(i>180||server.exitCode!=null)throw Error(logs);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 for(const scenario of ['linked','denied','invalid']){
  const page=await browser.newPage({viewport:{width:320,height:900},timezoneId:'Europe/London',reducedMotion:'reduce'});
  const out=[],errors=[];
  page.setDefaultTimeout(20000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(out.push(route.request().url()),route.abort()));
  const query='?pharmacyId=11&scale=1.4&scenario=preflight-calendar-'+scenario;
  const calls=()=>page.evaluate(()=>window.calls);
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  const text=name=>page.getByText(name,{exact:typeof name==='string'}).first();
  const activate=async locator=>{await locator.focus();await page.keyboard.press('Enter');};
  const capture=async state=>{
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(evidence)await page.screenshot({path:resolve(evidence,scenario+'-'+state+'.png'),animations:'disabled'});
  };
  const unrevealed=async()=>{
   for(const phrase of ['No assignments','DRAFT','Other Pharmacy Synthetic Worker','Synthetic private diagnostic'])assert.equal(await text(phrase).count(),0);
   assert.equal(await button('Add roster shift').count(),0);
  };
  if(scenario==='linked'){
   await page.goto(base+planner+query,{waitUntil:'domcontentloaded'});
   await button(/^Calendar/).waitFor();
   await activate(button('Choose fixture week'));
   await page.waitForFunction(week=>window.calls.at(-1)?.query.week_start===week,week);
   const offset=(await calls()).length;
   await activate(button(/^Calendar/));
   await page.waitForURL(base+target+'?pharmacyId=11&weekStart='+week);
   await text('Roster not confirmed').waitFor();
   await unrevealed();
   const retry=button('Retry roster');
   await capture('503');
   await activate(retry);
   await page.waitForFunction(count=>window.calls.length===count,offset+2);
   await text('Roster not confirmed').waitFor();
   await unrevealed();
   await activate(retry);
   await text('Harbour Pharmacy Synthetic Worker').waitFor();
   await text(/2031-02-04.*09:15:00–12:45:00/).waitFor();
   await capture('confirmed');
   for(const value of ['Status','Assignments','Vacancies']){
    assert.equal(await text(value).evaluate(el=>{
     const range=document.createRange();range.selectNodeContents(el);
     const lines=[...range.getClientRects()];
     return lines.length===1&&lines[0].right<=Math.min(innerWidth,el.getBoundingClientRect().right)+1;
    }),true,value+' wraps within the tile');
   }
   await activate(button('Choose next fixture week'));
   await page.waitForURL(base+target+'?pharmacyId=11&weekStart=2031-02-10');
   await text('No assignments').waitFor();
   assert.equal(await text('Harbour Pharmacy Synthetic Worker').count(),0);
   assert.deepEqual((await calls()).slice(offset),[request(week),request(week),request(week),request('2031-02-10')]);
  }else{
   const start=scenario==='invalid'?'2031-02-04':week;
   await page.goto(base+target+query+'&weekStart='+start,{waitUntil:'domcontentloaded'});
   await text(scenario==='invalid'?'Roster week unavailable':'Roster access unavailable').waitFor();
   await unrevealed();
   await capture(scenario);
   if(scenario==='invalid'){
    assert.deepEqual(await calls(),[]);
    await activate(button('Open roster'));
    await page.waitForURL(base+planner+'?pharmacyId=11');
    await button(/^Calendar/).waitFor();
   }else{
    assert.deepEqual(await calls(),[request(week)]);
    await activate(button('Open your dashboard'));
    await page.waitForURL(origin=>origin.pathname==='/admin-invitations');
    assert.deepEqual(await calls(),[request(week)]);
   }
  }
  assert.ok((await calls()).every(row=>row.method==='GET'));
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
  assert.deepEqual(out,[]); assert.deepEqual(errors,[]);
  console.log('PASS exact /manager/roster/calendar',scenario,'320/140%');
  await page.close();
 }
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();server.kill();}
