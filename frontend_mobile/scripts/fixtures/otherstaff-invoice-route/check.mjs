import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_OTHERSTAFF_INVOICE_PORT??'5693');
const ready=()=>new Promise(resolve=>{
  const request=get(origin,response=>{response.resume();resolve(response.statusCode===200);});
  request.on('error',()=>resolve(false));
  request.setTimeout(1000,()=>request.destroy());
});
const baseline=process.argv.includes('--baseline');
const evidence=process.env.CT_OTHERSTAFF_INVOICE_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
const profiles=[
  ['healthy','/invoices',390,1], ['list-denied','/invoices',390,1], ['list-switch','/invoice',390,1],
  ['legacy-switch','/invoice/42',390,1], ['detail-denied','/invoice/42',390,1], ['invalid','/invoice/unknown',390,1],
  ...(baseline?[]:[['list-retry','/invoice',320,1.4], ['detail-retry','/invoice/42',320,1.4], ['detail-managed','/invoice/42',390,1], ['managed-switch','/invoice/42',390,1]]),
].filter(([scenario])=>!process.env.CT_OTHERSTAFF_INVOICE_CASE||scenario===process.env.CT_OTHERSTAFF_INVOICE_CASE);
assert.ok(profiles.length);
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++){
    assert.equal(server.exitCode,null,logs);
    if(i>145)throw Error(logs);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu']});
  for(const [scenario,path,width,scale] of profiles){
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[],outside=[];
    page.setDefaultTimeout(18000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(outside.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T12:00:00Z'));
    await page.goto(origin+'/otherstaff'+path+'?scenario='+scenario,{waitUntil:'domcontentloaded',timeout:45000});
    if(scale!==1)await page.addStyleTag({content:`body { zoom: ${scale}; }`});
    const button=name=>page.getByRole('button',{name,exact:true});
    const text=name=>page.getByText(name,{exact:true});
    const press=async action=>{await action.focus();await page.keyboard.press('Enter');};
    const fit=async action=>{
      const box=await action.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
    };
    const snap=async label=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);
      await delay(400);
      await page.screenshot({path:resolve(evidence,scenario+'-'+label+'.png'),animations:'disabled'});
    };
    const lists='/api/v1/finance/invoices/', details=lists+'42/', legacy='/api/v1/invoices/42/';
    const reads=path=>page.evaluate(path=>window.calls.filter(c=>c.path===path).map(c=>c.id),path);
    const waitReads=(path,n)=>page.waitForFunction(({path,n})=>window.calls.filter(c=>c.path===path).length===n,{path,n});
    if(scenario==='healthy'){
      await text('FIXTURE-OLD-42').waitFor(); await snap('list');
      await press(button('View invoice'));
      await text('Synthetic January shift').waitFor();
      await button('Back to invoices').click();
      await button('View invoice').waitFor();
      assert.deepEqual(await reads(lists),[77]);
    }else if(scenario==='list-denied'){
      if(baseline)await button('Try again').waitFor();
      else{
        await text('Invoices aren’t available').waitFor();
        assert.equal(await button('Try again').count(),0);
        await snap('exit');
        await press(button('Back to dashboard'));
        await text('Fixture destination: /otherstaff/dashboard').waitFor();
      }
      assert.deepEqual(await reads(lists),[77]);
    }else if(scenario==='list-switch'||scenario==='legacy-switch'){
      const isLegacy=scenario==='legacy-switch', privateText=text(isLegacy?'FIXTURE-LEGACY-PRIVATE':'FIXTURE-OLD-42');
      await privateText.waitFor(); await page.evaluate(()=>window.startSwitch());
      if(baseline){
        await privateText.waitFor();
        assert.deepEqual(await reads(isLegacy?legacy:lists),isLegacy?[77]:[77,77]);
      }
      else{
        await privateText.waitFor({state:'hidden'});await snap('between-accounts');
        await page.evaluate(()=>window.finishSwitch());
        if(isLegacy){
          await text('This invoice isn’t available in your current account or workspace.').waitFor();
          assert.equal(await button('Try again').count(),0);
          assert.deepEqual(await reads(details),[77,88]); assert.deepEqual(await reads(legacy),[77]);
        }else{
          await text('FIXTURE-NEW-42').waitFor();
          assert.deepEqual(await reads(lists),[77,88]);
        }
        assert.equal(await privateText.count(),0);
      }
    }else if(scenario==='managed-switch'){
      await waitReads(details,1);
      await page.evaluate(()=>window.startSwitch());
      await page.evaluate(()=>window.releaseRead());
      await page.evaluate(()=>window.finishSwitch());
      await text('This invoice isn’t available in your current account or workspace.').waitFor();
      assert.match(page.url(),/\/otherstaff\/invoice\/42\?/);
      assert.deepEqual(await reads(details),[77,88]);
      assert.deepEqual(await reads(lists),[]);
      assert.deepEqual(await reads(legacy),[]);
    }else if(scenario==='detail-denied'||scenario==='invalid'){
      await button('Open invoices').waitFor();
      if(scenario==='detail-denied'){
        if(baseline)await button('Try again').waitFor();
        else assert.equal(await button('Try again').count(),0);
        assert.deepEqual(await reads(details),[77]);
      }else{
        await text('This invoice link isn’t valid').waitFor();
        assert.deepEqual(await reads(details),[]);
      }
      assert.deepEqual(await reads(legacy),[]);
      await snap('recovery');
      if(!baseline){
        await press(button('Open invoices'));
        await text('FIXTURE-OLD-42').waitFor();
        assert.deepEqual(await reads(lists),[77]);
      }
    }else if(scenario==='list-retry'||scenario==='detail-retry'){
      const isDetail=scenario==='detail-retry';
      const retry=button('Try again');
      await retry.waitFor();await fit(retry);
      assert.equal(await text('Balance due').count(),0);
      assert.equal(await page.getByText('Synthetic private server error').count(),0);
      await snap('before-retry');await press(retry);await page.keyboard.press('Enter');
      await waitReads(isDetail?details:lists,2);
      assert.equal(await text('FIXTURE-OLD-42').count(),0);
      await page.evaluate(()=>window.releaseRead());
      if(isDetail)await text('Synthetic January shift').waitFor();
      else await text('FIXTURE-OLD-42').waitFor();
      assert.deepEqual(await reads(isDetail?details:lists),[77,77]);
      assert.deepEqual(await reads(legacy),[]);
    }else{
      await text('Synthetic January shift').waitFor();
      await page.waitForURL('**/otherstaff/invoice?invoice=42');
      assert.deepEqual(await reads(details),[77]); assert.deepEqual(await reads(lists),[77]); assert.deepEqual(await reads(legacy),[]);
      await press(button('Back to invoices'));await button('View invoice').waitFor();
      assert.deepEqual(await reads(lists),[77]);
    }
    const calls=await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
    assert.deepEqual(calls.unexpected,[]);assert.ok(calls.calls.every(c=>c.method==='GET'&&c.authorised));
    assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
    console.log('PASS',baseline?'baseline':'candidate',scenario,path,width,scale);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
