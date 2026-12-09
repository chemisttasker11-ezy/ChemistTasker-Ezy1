import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline=process.argv.includes('--baseline');
const base='http://127.0.0.1:'+(process.env.CT_MARKETPLACE_COMPLETION_FIXTURE_PORT??'4487');
const evidence=process.env.CT_MARKETPLACE_COMPLETION_EVIDENCE;
let logs='', browser;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
for(const out of [server.stdout,server.stderr])out.on('data',chunk=>{logs=(logs+chunk).slice(-10000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let count=0;;count++){
  assert.equal(server.exitCode,null,logs);
  if(await fetch(base).then(r=>r.ok).catch(()=>false))break;
  if(count>120)throw Error(logs); await delay(100);
 }
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true});
 for(const [width,scenario,scale=1] of baseline?[[390,'buyer']]:[[320,'buyer',1.4],[320,'buyer',2],[390,'buyer',1],[390,'seller',1],[390,'denied',1]]){
  const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
  const errors=[], remote=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
  await page.clock.setFixedTime(new Date('2027-01-13T00:00:00Z'));
  const frame=async name=>{
   if(evidence){await page.evaluate(()=>document.fonts.ready); await page.screenshot({path:resolve(evidence,width+'-'+scale+'-'+scenario+'-'+name+'.png'),animations:'disabled'});}
  };
  await page.goto(base+'/marketplace/exchanges/cabinet?id=cabinet&scenario='+scenario+'&scale='+scale+'&legacy='+(baseline?'1':'0'));
  const submit=page.getByRole('button',{name:'Confirm completion',exact:true});
  const check=page.getByRole('button',{name:'Check status',exact:true});
  await submit.waitFor();
  if(!baseline){
   const gridLabels=['Status','Accepted','Quantity','Version'];
   for(const label of gridLabels){
    const textNode=page.getByText(label,{exact:true});
    assert.ok(await textNode.evaluate(node=>{
     const range=document.createRange();range.selectNodeContents(node);
     const boxes=Array.from(range.getClientRects());
     return boxes.length>0&&new Set(boxes.map(box=>Math.round(box.top))).size===1&&boxes.every(box=>box.left>=0&&box.right<=innerWidth);
    }),label+' must be fully readable on one line');
   }
  }
  await frame('before');
  await submit.click();
  const postCount=async()=>page.evaluate(()=>window.calls.filter(r=>r.method==='POST').length);
  if(baseline){
   await page.getByText('The exchange changed or the response was interrupted. Refresh its status or retry this action.',{exact:true}).waitFor();
   assert.equal(await submit.isEnabled(),true);
   assert.equal(await check.count(),0);await frame('baseline-lost');
  }else{
   await page.getByRole('status').getByText('Checking this exchange…',{exact:true}).waitFor();
   assert.equal(await submit.count(),0);
   assert.equal(await page.getByText('Private pickup details',{exact:true}).count(),0);
   await page.evaluate(()=>window.releaseRead());
   await page.getByRole('status').getByText(/couldn’t tell/).waitFor();
   const box=await check.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width&&box.height>=44);
   const fits=await check.getByText('Check status',{exact:true}).evaluate(node=>node.scrollWidth<=node.clientWidth);
   assert.ok(fits,'Visible action must not truncate');
   assert.equal(await page.evaluate(()=>window.calls.some(r=>r.path==='/api/v1/marketplace/me/exchanges/')),false);
   await frame('unknown');
   await check.focus();await page.keyboard.press('Enter');
   if(scenario==='denied'){
    await page.getByText('This exchange is no longer available',{exact:true}).waitFor();await frame('denied');
    await page.getByRole('button',{name:'Back to my exchanges',exact:true}).click();
    await page.waitForURL('**/marketplace/exchanges');
    await page.getByText('No exchanges',{exact:true}).waitFor();
   }else{
    await page.getByRole('status').getByText('Exchange status updated.',{exact:true}).waitFor();
    assert.equal(await page.getByText('Accepted exchange',{exact:true}).count(),scenario==='seller'?0:1);
    assert.equal(await submit.count(),0);await frame('resolved');
   }
  }
  assert.equal(await postCount(),1);
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
  assert.deepEqual(errors,[]); assert.deepEqual(remote,[]);
  console.log('PASS',baseline?'baseline replay reproduction':scenario,width,scale);
  await page.close();
 }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
