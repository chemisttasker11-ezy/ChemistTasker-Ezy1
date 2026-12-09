import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_MOBILE_SETTINGS_PORT??4967);
const evidence=process.env.CT_MOBILE_SETTINGS_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{
 env:{...process.env,CT_MOBILE_SETTINGS_PORT:new URL(base).port},stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-13000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){if(i>180||server.exitCode!=null)throw Error(logs);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 for(const scenario of ['calendar-signed-in','calendar-signed-out']){
  const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  const outside=[],errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(outside.push(route.request().url()),route.abort()));
  const receipts=()=>page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
  await page.goto(base+'/personal-calendar?scale=1.4&scenario='+scenario,{waitUntil:'domcontentloaded'});
  await page.getByText('Personal calendar',{exact:true}).waitFor();
  const signedIn=scenario==='calendar-signed-in';
  const copy=signedIn?'Link calendars in the mobile app':'Sign in to manage your calendar';
  await page.getByText(copy,{exact:true}).waitFor();
  const button=page.getByRole('button',{name:signedIn?'Open mobile settings':'Sign in',exact:true});
  assert.equal(await page.getByRole('button',{name:/Allow calendar access|Save and synchronize|Synchronize now|Open device settings/}).count(),0);
  assert.equal(await page.getByRole('switch').count(),0);
  assert.deepEqual(await receipts(),{calls:[],unexpected:[]});
  const box=await button.boundingBox();
  assert.ok(box && box.width>=44 && box.x>=0 && box.x+box.width<=321 && box.height>=44,JSON.stringify(box));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await button.focus();
  if(evidence)await page.screenshot({path:resolve(evidence,scenario+'.png'),animations:'disabled'});
  await page.keyboard.press('Enter');
  if(signedIn){
   await page.waitForURL(base+'/settings/mobile');
   await page.getByText('Mobile settings',{exact:true}).waitFor();
   await page.getByRole('textbox',{name:'Quiet hours start'}).waitFor();
   assert.deepEqual(await receipts(),{calls:[{from:'77',method:'GET',path:'/api/v1/notification-push-preferences/'}],unexpected:[]});
  }else{
   await page.waitForURL(url=>url.pathname==='/login');
   assert.equal(new URL(page.url()).searchParams.get('returnTo'),'/personal-calendar');
   assert.deepEqual(await receipts(),{calls:[],unexpected:[]});
  }
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  console.log('PASS exact /personal-calendar Web entry',scenario,'320/140%');
  await page.close();
 }
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();server.kill();}
