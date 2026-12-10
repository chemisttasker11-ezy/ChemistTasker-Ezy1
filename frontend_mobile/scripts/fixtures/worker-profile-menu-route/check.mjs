import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_WORKER_PROFILE_PORT??4968);
const evidence=process.env.CT_WORKER_PROFILE_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
try {
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){
  if(server.exitCode!=null||i>150)throw Error(logs);
  await delay(100);
 }
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 for(const role of ['pharmacist','otherstaff']) for(const scenario of ['empty','replacement']){
  const page=await browser.newPage({viewport:{width:320,height:950},reducedMotion:'reduce'});
  const remote=[],errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=> {
   const url=new URL(route.request().url());
   if(url.origin===base || url.protocol==='data:')return route.continue();
   remote.push(url.href);return route.abort();
  });
  const exact = '/'+role+'/profile';
  await page.goto(base+exact+'?scale=1.4&scenario='+scenario,{waitUntil:'domcontentloaded'});
  const name=id=>page.getByText('Worker '+id,{exact:true});
  const photoVisible=i=>page.evaluate(index=> {
   const uri=window.fixturePhotos[index];
   return [...document.querySelectorAll('img')].some(img=>img.src===uri&&img.getClientRects().length>0);
  },i);
  const waitPhoto=i=>page.waitForFunction(index=> {
   const uri=window.fixturePhotos[index];
   return [...document.querySelectorAll('img')].some(img=>img.src===uri&&img.getClientRects().length>0);
  },i);
  await name(77).waitFor();
  await waitPhoto(0);
  await page.waitForFunction(()=>window.calls.length===1);
  await page.evaluate(()=>window.beginProfileSwitch());
  await page.getByText('Loading your profile…',{exact:true}).waitFor();
  assert.equal(await name(77).count(),0);
  assert.equal(await photoVisible(0),false);
  await page.evaluate(()=>window.finishProfileSwitch());
  await name(88).waitFor();
  if(scenario==='replacement')await waitPhoto(1);
  else {
    await page.getByText('WO',{exact:true}).waitFor();
    assert.equal(await photoVisible(1),false);
  }
  assert.equal(await photoVisible(0),false);
  await page.waitForFunction(()=>window.calls.length===2);
  await page.evaluate(()=>window.releaseFirstProfileRead());
  await page.waitForFunction(()=>document.body.innerText.includes('To get verified'));
  assert.equal(await page.getByText('Verification status unavailable',{exact:true}).count(),0);
  await page.evaluate(()=>window.updateFixturePhoto());
  await waitPhoto(2);
  assert.equal(await photoVisible(1),false);
  assert.equal(await photoVisible(0),false);
  const trigger=page.getByRole('button',{name:'Show my public worker QR',exact:true});
  const bounds=await trigger.boundingBox();
  assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=321&&bounds.height>=44);
  assert.ok(await page.getByText('Public worker QR',{exact:true}).evaluate(node=>node.scrollWidth<=node.clientWidth+1),
   'QR CTA fully readable at 320px / 140%');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(evidence){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,role+'-'+scenario+'.png')});}
  await trigger.focus();await page.keyboard.press('Enter');
  await page.waitForURL(base+'/share/worker');
  await page.getByText('Navigation pointer: /share/worker',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls),[77,88].map(id=>({id,method:'GET',path:'/api/v1/'+role+'/onboarding/me/'})));
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  await page.close();
  console.log('PASS exact Expo worker menu',exact,scenario,'320/140%', 'reads only, scoped photos and QR pointer');
 }
}catch(e){console.error(logs);throw e;}
finally{await browser?.close();server.kill();}
