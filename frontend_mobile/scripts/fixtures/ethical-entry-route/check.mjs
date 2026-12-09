import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_ETHICAL_ENTRY_FIXTURE_PORT??4967);
const evidence=process.env.CT_ETHICAL_ENTRY_EVIDENCE;
const prefix='/marketplace/ethical';
const pathname=entry=>prefix+'/'+entry;
const privateEntries=[
 'grants','inventory','inventory/scan','inventory/import','inventory/import/review','inventory/lots/71',
 'listings','listings/new','listings/new/s8','requests','transfers','transfers/71','transfers/71/documents','transfers/71/complete',
];
const access=(principal=7)=>({method:'GET',path:'/api/v1/ethical/me/access/',query:{},principal});
const approval={method:'GET',path:'/api/v1/ethical/pharmacies/7/approval/',query:{},principal:7};
const lotRead={method:'GET',path:'/api/v1/ethical/inventory/lots/',query:{pharmacy:'7'},principal:7};
const ready=()=>new Promise(done=>{
 const request=get(base,r=>{r.resume();done(r.statusCode===200);});
 request.on('error',()=>done(false));request.setTimeout(750,()=>request.destroy());
});
let logs='',browser;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-10000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let count=0;!(await ready());count++){assert.equal(server.exitCode,null,logs);if(count>120)throw Error(logs);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true,args:['--disable-dev-shm-usage','--disable-gpu']});
 const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
 page.setDefaultTimeout(10000);
 const errors=[],remote=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===base&&route.request().method()==='GET'
   ?route.continue():(remote.push(route.request().url()),route.abort()));
 await page.routeWebSocket('**/*',socket=>{
  const url=new URL(socket.url());
  if(url.origin!==base.replace(/^http:/,'ws:')||url.pathname!=='/'||!url.searchParams.has('token'))remote.push(socket.url());
  socket.close();
 });
 await page.goto(base+'/?scale=1.4',{waitUntil:'domcontentloaded',timeout:45000});
 await page.waitForFunction(()=>typeof window.resetEthicalFixture==='function');
 async function run(scenario,entry,script){
  if(process.env.CT_ETHICAL_ENTRY_CASE && process.env.CT_ETHICAL_ENTRY_CASE!==scenario+' '+entry)return;
  const button=name=>page.getByRole('button',{name,exact:true});
  const heading=name=>page.getByRole('heading',{name,exact:true});
  const text=name=>page.getByText(name,{exact:true});
  const keyboard=async target=>{await target.focus();await page.keyboard.press('Enter');};
  const bounded=async target=>{
   await target.scrollIntoViewIfNeeded();
   const box=await target.boundingBox();
   assert.ok(box&&box.x>=0&&box.x+box.width<=320&&box.height>=44,JSON.stringify(box));
  };
  const calls=()=>page.evaluate(()=>window.calls);
  const screenshot=async name=>{if(!evidence)return;await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});};
  await page.evaluate(([scenario,path])=>window.resetEthicalFixture(scenario,path),[scenario,pathname(entry)]);
  await page.waitForFunction(()=>window.calls.length>0);
  try{
   await script({page,button,heading,text,keyboard,bounded,calls,screenshot});
   assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
   assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }catch(error){console.error('BODY',(await page.locator('body').innerText()).slice(0,2200));console.error('CALLS',await calls());console.error('BROWSER ERRORS',errors);throw error;}
  console.log('PASS',scenario,pathname(entry),'320px/140%');
 }
 for(const entry of privateEntries)await run('denied',entry,async({page,button,heading,text,keyboard,bounded,calls,screenshot})=>{
  await heading('Ethical Marketplace access').waitFor();
  await text('Access required').waitFor();
  assert.equal(await page.getByRole('textbox').count(),0);
  assert.deepEqual(await calls(),[access()]);
  const action=button('Review pharmacy access');await bounded(action);
  if(entry==='inventory')await screenshot('inventory-denied');
  await keyboard(action);
  await page.waitForURL(url=>url.pathname===pathname('access'));
  await text('Private professional area').waitFor();
  await text('Fixture pharmacy').waitFor();
  assert.deepEqual(await calls(),[access(),access()]);
 });
 for(const scenario of ['access-retry','access-malformed'])await run(scenario,'access',async({button,text,keyboard,bounded,calls,screenshot})=>{
  await text('The pharmacy access and records could not be checked. Try again before continuing.').waitFor();
  assert.equal(await text('No pharmacy contexts').count(),0);
  assert.equal(await text('Fixture private diagnostic').count(),0);
  assert.deepEqual(await calls(),[access()]);
  const retry=button('Try again');await bounded(retry);
  if(scenario==='access-retry')await screenshot('access-retry');
  await keyboard(retry);await text('Fixture pharmacy').waitFor();
  assert.deepEqual(await calls(),[access(),access()]);
 });
 for(const scenario of ['approval-retry','approval-mismatch'])await run(scenario,'pharmacy',async({page,button,text,keyboard,bounded,calls,screenshot})=>{
  await text('The pharmacy approval could not be checked. Try again before continuing.').waitFor();
  assert.equal(await page.getByRole('textbox').count(),0);
  assert.equal(await text('Fixture private diagnostic').count(),0);
  assert.deepEqual(await calls(),[access(),approval]);
  const retry=button('Try again');await bounded(retry);
  if(scenario==='approval-retry')await screenshot('approval-retry');
  await keyboard(retry);
  await button('Submit / update approval').waitFor();
  const status=text('Not submitted');
  await status.waitFor();
  assert.ok(await status.evaluate(node=>{
   const text=node.firstChild;
   const word=document.createRange();
   word.setStart(text,'Not '.length);word.setEnd(text,'Not submitted'.length);
   return node.scrollWidth<=node.clientWidth+1&&word.getClientRects().length===1;
  }),'approval status is readable without splitting submitted');
  assert.ok(await button('Submit / update approval').isDisabled());
  assert.equal(await page.getByRole('textbox').count(),3);
  assert.deepEqual(await calls(),[access(),approval,access(),approval]);
  if(scenario==='approval-retry')await screenshot('approval-confirmed-empty');
 });
 await run('approval-denied','pharmacy',async({page,button,text,keyboard,bounded,calls})=>{
  await text('Not available to this account').waitFor();
  assert.equal(await page.getByRole('textbox').count(),0);
  const proceed=button('Review pharmacy access');await bounded(proceed);await keyboard(proceed);
  await page.waitForURL(url=>url.pathname===pathname('access'));
  await text('Fixture pharmacy').waitFor();
  assert.deepEqual(await calls(),[access(),approval,access()]);
 });
 await run('no-context','pharmacy',async({page,button,text,keyboard,bounded,calls})=>{
  await text('Verified pharmacy required').waitFor();
  assert.equal(await page.getByRole('textbox').count(),0);
  const proceed=button('Review pharmacy access');await bounded(proceed);await keyboard(proceed);
  await page.waitForURL(url=>url.pathname===pathname('access'));
  await text('No pharmacy contexts').waitFor();
  assert.deepEqual(await calls(),[access(),access()]);
 });
 await run('closed','inventory',async({page,button,heading,text,keyboard,bounded,calls})=>{
  await text('Not currently available').waitFor();
  const leave=button('Back to Marketplace');await bounded(leave);await keyboard(leave);
  await page.waitForURL(url=>url.pathname==='/marketplace');
  await heading('Marketplace').waitFor();await text('No listings yet').waitFor();
  const browse=['/api/v1/marketplace/listings/','/api/v1/marketplace/categories/'];
  const observed=await calls();assert.deepEqual(observed[0],access());
  assert.deepEqual(observed.slice(1).map(x=>x.path).sort(),browse.sort());
 });
 await run('healthy','inventory',async({heading,text,calls})=>{
  await heading('Ethical inventory').waitFor();await text('No ethical inventory').waitFor();
  assert.deepEqual(await calls(),[access(),lotRead]);
 });
 await run('late','inventory',async({page,text,calls})=>{
  await page.waitForFunction(()=>window.calls.length===1);
  await page.evaluate(()=>window.switchPharmacy());
  await text('Verified pharmacy required').waitFor();
  await page.evaluate(()=>window.releaseAccess());
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await text('Access required').count(),0);
  assert.deepEqual(await calls(),[access(),access(8)]);
 });
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();server.kill();}
