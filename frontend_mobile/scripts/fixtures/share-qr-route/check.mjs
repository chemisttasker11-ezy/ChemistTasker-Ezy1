import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_QR_FIXTURE_PORT??4974);
const evidence=process.env.CT_QR_FIXTURE_EVIDENCE;
const selected=process.env.CT_QR_FIXTURE_CASE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='';
for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{logs=(logs+data).slice(-18000);});
const ready=()=>new Promise(resolve=>{
 const request=get(origin,response=>{response.resume();resolve(response.statusCode===200);});
 request.on('error',()=>resolve(false));
});
const paths={worker:'/share/worker',scan:'/share/scan'};
const publicFeed='/api/v1/explorer-posts/public-feed/';
const expectedPublic={method:'GET',path:publicFeed,authorization:null,search:'?page=1&page_size=100'};
let browser;
try {
 for(let i=0;!await ready();i++){assert.equal(server.exitCode,null,logs);assert.ok(i<130,logs);await delay(100);}
 if(evidence)await mkdir(evidence,{recursive:true});
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH, args:['--no-sandbox','--disable-dev-shm-usage','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1']});
 for(const scenario of ['worker-guest','worker-empty','worker-retry','worker-switch','scan-guest','scan-account'].filter(x=>!selected||x===selected)) {
  const entry=paths[scenario.split('-')[0]];
  const context=await browser.newContext({viewport:{width:320,height:880},reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage();
  const remote=[],errors=[];
  page.setDefaultTimeout(16000);
  page.on('pageerror',error=>{errors.push(error.message);console.error('Browser:',String(error),error.stack);});
  await page.route('**/*',route=>{
   const request=route.request();
   if(new URL(request.url()).origin===origin&&request.method()==='GET')return route.continue();
   remote.push([request.method(),request.url()]);
   return route.abort();
  });
  await page.routeWebSocket('**/*',socket=>socket.close());
  await page.goto(origin+entry+'?'+new URLSearchParams({scenario,scale:1.4}),{waitUntil:'domcontentloaded'});
  const button=name=>page.getByRole('button',{name,exact:true});
  const label=phrase=>page.getByText(phrase,{exact:typeof phrase==='string'}).first();
  const activate=async action=>{await action.focus();await page.keyboard.press('Enter');};
  const fits=async action=>{const box=await action.boundingBox();assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=321,JSON.stringify(box));};
  const capture=async suffix=>{
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(evidence){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,scenario+'-'+suffix+'.png'),animations:'disabled'});}
  };
  const data=()=>page.evaluate(()=>({calls:window.calls,device:window.deviceCalls,nav:window.fixtureRoutes,unexpected:window.unexpected}));
  if(scenario==='worker-guest') {
   await button('Sign in').waitFor();await fits(button('Sign in'));await capture('guest');
   await activate(button('Sign in'));
   const {calls,nav}=await data();assert.deepEqual(calls,[]);
   assert.deepEqual(nav,['/login?returnTo=%2Fshare%2Fworker']);
   assert.equal(await page.evaluate(()=>window.fixtureSanitizeReturn('/share/worker')),'/share/worker');
  } else if(scenario==='worker-empty') {
   await button('Open Talent Board').waitFor();await fits(button('Open Talent Board'));await capture('empty');
   assert.deepEqual((await data()).calls,[expectedPublic]);
   await activate(button('Back to profile'));
   assert.deepEqual((await data()).nav,['/pharmacist/profile']);
   await activate(button('Open Talent Board'));
   await page.waitForURL(origin+'/pharmacist/talent-board');
   await button('Pitch yourself').waitFor();
   assert.deepEqual((await data()).nav,['/pharmacist/profile','/pharmacist/talent-board']);
  } else if(scenario==='worker-retry') {
   await label(/couldn’t check your public listing/).waitFor();await fits(button('Try again'));await capture('unavailable');
   assert.equal(await label('Synthetic private transport diagnostic').count(),0);
   await activate(button('Try again'));
   await label('Synthetic public pharmacist').waitFor();await fits(button('Show my QR code'));
   assert.equal(await label('Other fixture account').count(),0);
   assert.equal(await label('https://chemisttasker.com.au/talent/public-board?reference_code=SYNTH-66').count(),1);
   await activate(button('Show my QR code'));
   await page.locator('svg[viewBox]').last().waitFor();
   await capture('verified');
   assert.equal(await button('Hide my QR code').count(),1);
   assert.deepEqual((await data()).calls,[expectedPublic,expectedPublic]);
  } else if(scenario==='worker-switch') {
   await page.waitForFunction(()=>Boolean(window.releasePriorRead));
   await page.evaluate(()=>window.replaceFixtureAccount());
   await button('Open Talent Board').waitFor();
   await page.evaluate(()=>window.releasePriorRead());
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await label('Synthetic public pharmacist').count(),0);
   assert.equal(await button('Show my QR code').count(),0);
   assert.deepEqual((await data()).calls,[expectedPublic,expectedPublic]);
  } else {
   const field=page.getByRole('textbox',{name:'Paste a ChemistTasker link'});
   await field.waitFor();
   if(scenario==='scan-guest') {
    await activate(button('Scan QR with camera'));
    await label(/Camera permission denied/).waitFor();
    await field.fill('https://fixture.invalid/organization/synthetic-test');
    await activate(button('Review link'));
    await label(/not a supported ChemistTasker contact QR link/).waitFor();
    assert.equal(await button('View public details').count(),0);
   }
   await field.fill('https://chemisttasker.com.au/organization/synthetic-pharmacy');
   await activate(button('Review link'));
   await label('Public organisation profile').waitFor();
   assert.equal(await button('View public details').count(),1);
   if(scenario==='scan-guest') {
    assert.equal(await button('Save privately for later').count(),0);
    await fits(button('Sign in to save'));await capture('review');
    await activate(button('Sign in to save'));
    const {calls,nav,device}=await data();
    assert.deepEqual(nav,['/login?returnTo=%2Fshare%2Fscan']);assert.deepEqual(calls,[]);
    assert.deepEqual(device,['request-camera-permission']);
    assert.equal(await page.evaluate(()=>window.fixtureSanitizeReturn('/share/scan?token=synthetic-private')),'/share/scan');
   } else {
    assert.equal(await button('Sign in to save').count(),0);
    await fits(button('Save privately for later'));await capture('review');
    const {calls,nav,device}=await data();assert.deepEqual([calls,nav,device],[[],[],[]]);
   }
  }
  assert.deepEqual((await data()).unexpected,[]);assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
  if(scenario.startsWith('worker'))assert.deepEqual((await data()).device,[]);
  console.log('PASS',scenario,entry,'320px/140%');
  await context.close();
 }
} catch(error) { if(logs)console.error(logs);throw error; }
finally {await browser?.close();server.kill();}
