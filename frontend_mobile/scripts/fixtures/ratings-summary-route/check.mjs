import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_RATINGS_SUMMARY_PORT??4964);
const evidence=process.env.CT_RATINGS_SUMMARY_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let out='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',b=>{out=(out+b).slice(-10000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){if(i>150||server.exitCode!=null)throw Error(out);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 for(const scenario of ['retry','empty','late','pills']){
  const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(16000);
  const remote=[], errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
  const route=scenario==='pills'?'/rewards/pills':'/profile/ratings';
  await page.goto(base+route+'?scale=1.4&scenario='+scenario,{waitUntil:'domcontentloaded'});
  const get=text=>page.getByText(text,{exact:true});
  const frame=async name=>{if(evidence)await page.screenshot({path:resolve(evidence,scenario+'-'+name+'.png')});};
  const activate=async name=>{const element=page.getByRole('button',{name,exact:true});await element.focus();await element.press('Enter');};
  const record=(account,path='/api/v1/ratings/summary/',query={target_id:String(account),target_type:'worker'})=>({account,method:'GET',path,query});
  const calls=()=>page.evaluate(()=>window.calls);
  let expected;
  if(scenario==='retry'){
   await get('Couldn’t load ratings').waitFor();
   assert.equal(await get('0.0 / 5').count(),0);
   assert.equal(await get('No ratings yet').count(),0);
   assert.equal(await get('Synthetic private diagnostic').count(),0);
   await frame('retry');
   await activate('Try again');await get('4.6 / 5').waitFor();
   await get('9').waitFor();
   expected=[record(77),record(77)];
  }else if(scenario==='empty'){
   await get('No ratings yet').waitFor();
   assert.equal(await get('0.0 / 5').count(),0);
   await activate('Open rating history');
   await page.waitForURL(base+'/profile/ratings/history');
   await get('Rating history').waitFor();
   await get('No ratings yet').waitFor();
   expected=[record(77),record(77,'/api/v1/ratings/received/',{page:'1'})];
  }else if(scenario==='late'){
   await page.waitForFunction(()=>window.calls.length===1);
   assert.equal(await get('0.0 / 5').count(),0);
   await page.evaluate(()=>window.changeRatingAccount());
   await get('3.1 / 5').waitFor();
   await page.evaluate(()=>window.releaseRatingRead());
   await page.waitForTimeout(100);
   assert.equal(await get('4.6 / 5').count(),0);
   assert.equal(await get('3.1 / 5').count(),1);
   expected=[record(77),record(88)];
  }else{
   await get('17').waitFor();
   await get('Pill activity').waitFor();
   expected=['balance','history','referral-code','referrals'].map(slug=>record(77,'/api/v1/pill-rewards/'+slug+'/',
    ['history','referrals'].includes(slug)?{page:'1'}:{}));
  }
  assert.deepEqual(await calls(),expected);
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await frame('verified');
  console.log('PASS Expo exact',route,scenario,'320/140%');
  await page.close();
 }
}catch(error){console.error(out);throw error;}
finally{await browser?.close();server.kill();}
