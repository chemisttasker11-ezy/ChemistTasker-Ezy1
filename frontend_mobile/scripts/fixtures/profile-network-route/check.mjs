import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';
const base='http://127.0.0.1:'+(process.env.CT_PROFILE_NETWORK_PORT??4966);
const evidence=process.env.CT_PROFILE_NETWORK_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let out='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',b=>{out=(out+b).slice(-10000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){if(i>150||server.exitCode!=null)throw Error(out);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 for(const [actor,target] of [['worker','/pharmacist/profile'],['explorer','/explorer/profile'],['guest','/login']]){
  const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(13000);
  const remote=[],errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
  await page.goto(base+'/profile/network?actor='+actor+'&scale=1.4&token=synthetic-fixture-only',{waitUntil:'domcontentloaded'});
  await page.getByText('Profile QR is available in the mobile app',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  const action=page.getByRole('button',{name:actor==='guest'?'Sign in':'Back to my profile',exact:true});
  const box=await action.boundingBox();
  assert.ok(box.x>=0&&box.x+box.width<=321&&box.height>=44);
  if(evidence)await page.screenshot({path:resolve(evidence,actor+'.png')});
  await action.focus();await action.press('Enter');
  await page.waitForURL(base+target);
  if(actor==='worker'){
   await page.getByText('Synthetic Worker',{exact:true}).waitFor();
   await page.waitForFunction(()=>window.calls.length===1);
   assert.deepEqual(await page.evaluate(()=>window.calls),[{method:'GET',path:'/api/v1/pharmacist/onboarding/me/'}]);
  }else assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[target]);
  console.log('PASS exact Expo /profile/network browser fallback',actor,target);
  await page.close();
 }
}catch(error){console.error(out);throw error;}
finally{await browser?.close();server.kill();}
