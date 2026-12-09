import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_MOBILE_SETTINGS_PORT??4963);
const evidence=process.env.CT_MOBILE_SETTINGS_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let out='', browser;
for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{out=(out+chunk).slice(-12000);});
try {
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){if(server.exitCode!=null||i>150)throw Error(out);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 for(const scenario of ['retry','late']){
  const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
  const remote=[], errors=[];
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
  await page.goto(base+'/settings/mobile?scale=1.4&scenario='+scenario,{waitUntil:'domcontentloaded'});
  const retry=page.getByRole('button',{name:'Retry push preferences'});
  const start=page.getByRole('textbox',{name:'Quiet hours start'});
  const end=page.getByRole('textbox',{name:'Quiet hours end'});
  if(scenario==='retry'){
   await retry.waitFor();
   assert.equal(await start.count(),0);
   assert.equal(await page.getByText('Synthetic private diagnostics',{exact:true}).count(),0);
   const box=await retry.boundingBox();
   assert.ok(box.x>=0&&box.x+box.width<=321&&box.height>=44);
   await retry.focus();await retry.press('Enter');
   await start.waitFor();assert.equal(await start.inputValue(),'22:00');
   assert.equal(await retry.count(),0);
  }else{
   await page.waitForFunction(()=>window.calls.length===1);
   assert.equal(await start.count(),0);
   await page.evaluate(()=>window.switchAccount());
   await start.waitFor();assert.equal(await start.inputValue(),'21:15');
   await page.evaluate(()=>window.releaseFormer());
   await page.waitForTimeout(100);
   assert.equal(await start.inputValue(),'21:15');
   assert.equal(await page.getByText('Time zone: Australia/Brisbane',{exact:true}).count(),0);
  }
  assert.equal(await end.inputValue(),'07:00');
  assert.ok((await end.boundingBox()).y>(await start.boundingBox()).y);
  await start.fill('08:45');
  await end.fill('08:45');
  assert.equal(await page.getByRole('button',{name:'Save quiet hours'}).isEnabled(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  for(const label of ['Device sign-in','Device notifications','Device permissions','Open QR scanner']){
   const text=page.getByText(label,{exact:true});
   assert.ok(await text.evaluate(node=>node.scrollWidth<=node.clientWidth+1),label+' does not truncate');
  }
  if(evidence){await page.getByText('Push notification preferences',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:resolve(evidence,scenario+'.png')});}
  const receipts=await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
  assert.deepEqual(receipts,{calls:(scenario==='retry'?['77','77']:['77','88']).map(from=>({from,method:'GET',path:'/api/v1/notification-push-preferences/'})),unexpected:[]});
  assert.deepEqual(errors,[]); assert.deepEqual(remote,[]);
  await page.close();console.log('PASS exact Expo /settings/mobile',scenario,'320/140%');
 }
}catch(error){console.error(out);throw error;}
finally{await browser?.close();server.kill();}
