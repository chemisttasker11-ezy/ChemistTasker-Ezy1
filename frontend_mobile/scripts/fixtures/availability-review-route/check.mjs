import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline=process.argv.includes('--baseline');
const base='http://127.0.0.1:'+(process.env.CT_AVAILABILITY_REVIEW_FIXTURE_PORT??'4493');
const evidence=process.env.CT_AVAILABILITY_REVIEW_EVIDENCE;
let logs='',browser;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
for(const output of [server.stdout,server.stderr])output.on('data',chunk=>{logs=(logs+chunk).slice(-18000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let attempt=0;;attempt++){
  assert.equal(server.exitCode,null,logs);
  if(await fetch(base).then(r=>r.ok).catch(()=>false))break;
  if(attempt>120)throw Error(logs);await delay(100);
 }
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true});
 const all=[['pharmacist','empty',320,1.4],['explorer','empty',320,2],['pharmacist','healthy',390,1],['explorer','healthy',390,1]];
 if(!baseline)all.push(['explorer','retry',390,1],['otherstaff','empty',320,1.4],['otherstaff','retry',390,1],['otherstaff','healthy',390,1]);
 const roleFilter=process.env.CT_AVAILABILITY_REVIEW_ROLE;
 const samples=all.filter(([role])=>!roleFilter||role===roleFilter);
 assert.ok(samples.length,'Expected at least one mounted availability case');
 for(const [role,scenario,width,scale] of samples){
  const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce',timezoneId:'Australia/Brisbane'});
  page.setDefaultTimeout(18000);
  const errors=[],remote=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
  await page.clock.setFixedTime(new Date('2026-12-07T04:00:00Z'));
  const frame=async name=>{
   if(evidence){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,[role,scenario,width,scale,name].join('-')+'.png'),animations:'disabled'});}
  };
  await page.goto(base+'/'+role+'/availability?scenario='+scenario+'&scale='+scale,{waitUntil:'domcontentloaded'});
  const open=page.getByRole('button',{name:'Last updated and reminders'});
  await open.click();
  const check=page.getByRole('button',{name:'Confirm my availability is current'});
  const recovery=page.getByRole('button',{name:'Add dates',exact:true});
  if(scenario==='retry'){
   await page.getByRole('alert').getByText('Could not load your review. Please refresh.').waitFor();
   assert.equal(await recovery.count(),0);
   const before=await page.evaluate(()=>window.calls.length);
   await page.getByRole('button',{name:'Refresh review'}).press('Enter');
   await recovery.waitFor();
   assert.deepEqual(await page.evaluate(index=>window.calls.slice(index),before),[{method:'GET',path:'/api/v1/user-availability/review/'}]);
  }
  if(scenario==='healthy'){
   await check.waitFor();assert.equal(await check.isEnabled(),true);
   assert.equal(await recovery.count(),0);await frame('panel');
  }else if(baseline){
   await check.waitFor();assert.equal(await check.isEnabled(),false);
   assert.equal(await recovery.count(),0);await frame('panel');
  }else{
   await recovery.waitFor();assert.equal(await check.count(),0);
   const button=await recovery.boundingBox();assert.ok(button.x>=0&&button.x+button.width<=width&&button.height>=44);
   const fits=await recovery.getByText('Add dates',{exact:true}).evaluate(node=>node.scrollWidth<=node.clientWidth);
   assert.ok(fits,'Visible Add dates action must not truncate');
   await frame('panel');
   await recovery.focus();await page.keyboard.press('Enter');
   const heading=page.getByRole('heading',{name:'Add dates',exact:true});
   await heading.waitFor();
   assert.equal(await heading.evaluate(node=>node.isSameNode(document.activeElement)),true);
   const position=await heading.boundingBox();assert.ok(position.y>=0&&position.y+position.height<=920);
   await page.keyboard.press('Tab');
   assert.equal(await page.getByRole('button',{name:'Specific dates',exact:true}).evaluate(node=>node.isSameNode(document.activeElement)),true);
   if (width===320) {
    let bottom=0;
    for (const label of ['Specific dates','Repeating']) {
     const mode=page.getByRole('button',{name:label,exact:true});
     const modeBox=await mode.boundingBox();
     assert.ok(modeBox.x>=0&&modeBox.x+modeBox.width<=width&&modeBox.height>=44);
     assert.ok(modeBox.y>=bottom,'Stacked mode controls must not overlap');
     bottom=modeBox.y+modeBox.height;
     assert.ok(await mode.getByText(label,{exact:true}).evaluate(node=>node.scrollWidth<=node.clientWidth));
    }
    for (const label of ['Selected','Saved','Repeats']) {
     const legend=await page.getByText(label,{exact:true}).boundingBox();
     assert.ok(legend.x>=0&&legend.x+legend.width<=width,'Calendar legend must remain inside viewport');
    }
   }
   assert.match(new URL(page.url()).pathname,new RegExp('^/'+role+'/availability$'));
   await frame('destination');
  }
  const calls=await page.evaluate(()=>window.calls);
  assert.equal(calls.filter(c=>c.path==='/api/v1/user-availability/review/').length,scenario==='retry'?2:1);
  assert.ok(calls.every(call=>call.method==='GET'));
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
  await page.close();
  console.log(JSON.stringify({role,scenario,width,scale,reads:calls.length,writes:0}));
 }
}catch(error){ console.error(logs);throw error; }
finally{await browser?.close();server.kill();}
