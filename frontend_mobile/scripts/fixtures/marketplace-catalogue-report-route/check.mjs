import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_MARKETPLACE_CATALOGUE_REPORT_FIXTURE_PORT??4967);
const evidence=process.env.CT_MARKETPLACE_CATALOGUE_REPORT_EVIDENCE;
const selected=process.env.CT_MARKETPLACE_CATALOGUE_REPORT_CASE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-10000);});
const fixtureId='294d23af-96d9-4f15-9671-7edb7f5892a1';
const listingRead={method:'GET',path:'/api/v1/marketplace/listings/'+fixtureId+'/',auth:null,query:{}};
const catalogueReads=[
 {method:'GET',path:'/api/v1/marketplace/me/listing-options/',auth:'Bearer fixture-1',query:{}},
 {method:'GET',path:'/api/v1/marketplace/catalogue/proposals/',auth:'Bearer fixture-1',query:{page:'1'}}
];
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let attempt=0;!await fetch(base).then(r=>r.ok).catch(()=>false);attempt++){
  if(attempt>130||server.exitCode!=null)throw Error(logs);await delay(100);
 }
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--renderer-process-limit=1']});
 for(const [profile,scenario] of [['report','retry'],['report','malformed'],['report','denied'],['report','gone'],['report','mismatch'],['report','late'],
    ['catalogue','retry'],['catalogue','restricted'],['catalogue','denied'],['catalogue','guest']].filter(([group,state])=>!selected||selected===group||selected===group+':'+state)){
  const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
  const errors=[],external=[];
  page.setDefaultTimeout(14000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',r=>new URL(r.request().url()).origin===base&&r.request().method()==='GET'
    ?r.continue():(external.push(r.request().url()),r.abort()));
  const route=profile==='report'?'/marketplace/items/'+(scenario==='malformed'?'not-a-listing':fixtureId)+'/report':'/marketplace/catalogue';
  await page.goto(base+route+'?scenario='+scenario+'&scale=1.4',{waitUntil:'domcontentloaded'});
  const text=label=>page.getByText(label,{exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const reads=()=>page.evaluate(()=>window.calls);
  const frame=async state=>{if(evidence){await page.evaluate(()=>document.fonts.ready);await delay(250);await page.screenshot({path:resolve(evidence,profile+'-'+scenario+'-'+state+'.png'),animations:'disabled'});}};
  const activate=async name=>{const element=button(name);const rect=await element.boundingBox();assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=321,name+' fits');await element.focus();await element.press('Enter');};
  const browse=async()=>{await activate('Browse Marketplace');await page.waitForURL(base+'/marketplace');await text('No listings yet').waitFor();};
  const noReport=async()=>{assert.equal(await button('Submit report').count(),0);assert.equal(await page.getByRole('textbox',{name:'Reason',exact:true}).count(),0);};
  const noProposal=async()=>{assert.equal(await button('Submit for review').count(),0);assert.equal(await page.getByRole('textbox',{name:'Product name',exact:true}).count(),0);};
  const assertNoDiagnostic=async()=>assert.equal(await text('Private synthetic diagnostic').count(),0);
  if(profile==='report'&&scenario==='retry'){
   await text('We couldn’t load this listing').waitFor();
   await noReport();await assertNoDiagnostic();await frame('recovery');
   assert.deepEqual(await reads(),[listingRead]);
   await activate('Try again');await text('Ordinary reference book').waitFor();
   assert.equal(await button('Submit report').isEnabled(),false);
   await page.getByRole('textbox',{name:'Reason',exact:true}).fill('Unsent fixture note');
   assert.equal(await button('Submit report').isEnabled(),true);
   assert.deepEqual(await reads(),[listingRead,listingRead]);await frame('unsent');
  }else if(profile==='report'&&scenario==='late'){
   await page.waitForFunction(()=>window.calls.length===1);await noReport();
   await page.evaluate(()=>window.switchMarketAccount());
   await text('Ordinary reference book').waitFor();
   await page.evaluate(()=>window.releaseMarketRead());
   await page.waitForTimeout(120);
   assert.deepEqual(await reads(),[listingRead,listingRead]);
   assert.equal(await text('Previous account fixture').count(),0);
  }else if(profile==='report'){
   await text('This listing isn’t available').waitFor();
   await noReport();await assertNoDiagnostic();
   assert.equal(await text('Wrong account fixture').count(),0);
   assert.deepEqual(await reads(),scenario==='malformed'?[]:[listingRead]);
   await frame('unavailable');await browse();
  }else if(scenario==='retry'){
   await text('We couldn’t load your catalogue suggestions.').waitFor();
   await noProposal();await assertNoDiagnostic();await frame('recovery');
   assert.deepEqual(await reads(),catalogueReads);
   await activate('Try again');await text('Awaiting platform review').waitFor();
   await text('Library shelf').waitFor();
   assert.equal(await button('Submit for review').isEnabled(),false);
   await page.getByRole('textbox',{name:'Product name',exact:true}).fill('Unsent bookshelf suggestion');
   assert.equal(await button('Submit for review').isEnabled(),false);
   assert.deepEqual(await reads(),[...catalogueReads,...catalogueReads]);await frame('unsent');
  }else if(scenario==='restricted'){
   await text('You can’t suggest products from this account').waitFor();
   await text('You have not submitted any suggestions.').waitFor();
   await noProposal();assert.deepEqual(await reads(),catalogueReads);
   await frame('scope');await browse();
  }else if(scenario==='denied'){
   await text('Catalogue suggestions aren’t available').waitFor();await noProposal();await assertNoDiagnostic();
   assert.deepEqual(await reads(),catalogueReads);await browse();
  }else{
   await text('Sign in to suggest a product').waitFor();assert.equal(await button('Sign in').isEnabled(),true);
   await noProposal();assert.deepEqual(await reads(),[]);await browse();
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS exact Expo',route,scenario,'320/140%');await page.close();
 }
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();server.kill();}
