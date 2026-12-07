import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';
const origin='http://127.0.0.1:'+(process.env.CT_PHARMACIST_INVOICE_PORT??'4597');
const base=process.argv.includes('--baseline');
const ref=process.env.CT_PHARMACIST_INVOICE_PROFILE;
const evidence=process.env.CT_PHARMACIST_INVOICE_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-8000);});
const profiles=[
  ['retry','/pharmacist/invoice',320,1.4],
  ['empty','/pharmacist/invoice',390,1],
  ['healthy','/pharmacist/invoices',390,1],
  ['denied','/pharmacist/invoices',390,1],
  ['explorer','/pharmacist/invoices',390,1],
].filter(([name])=>!ref||name===ref);
assert.ok(profiles.length>0);
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await fetch(origin).then(r=>r.ok).catch(()=>false));i++){
    assert.equal(server.exitCode,null,logs);
    if(i>140)throw Error(logs);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true});
  for(const [scenario,path,width,scale] of profiles){
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[], outside=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(outside.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T12:00:00Z'));
    await page.goto(origin+path+'?scenario='+scenario+(scenario==='explorer'?'&role=EXPLORER':''));
    if(scale!==1)await page.addStyleTag({content:`body { zoom: ${scale}; }`});
    const snap=async label=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(evidence,`${scenario}-${label}.png`),animations:'disabled'});
    };
    const amount=page.getByText('Balance due',{exact:true});
    const toolbar=page.getByRole('button',{name:'Create invoice',exact:true}).first();
    const exportButton=page.getByRole('button',{name:'Export invoices CSV',exact:true});
    const reads=()=>page.evaluate(()=>window.calls.filter(c=>c.path.endsWith('/invoices/')).length);
    const title=page.getByText('Could not refresh this workspace',{exact:true});
    if(scenario==='retry'){
      await title.waitFor();
      const retry=page.getByRole('button',{name:'Try again',exact:true});
      const box=await retry.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width);
      assert.equal(await page.getByText('Create your first invoice',{exact:true}).count(),0);
      if(base){
        await amount.waitFor();
        assert.equal(await toolbar.isEnabled(),true);
        assert.equal(await exportButton.isEnabled(),true);
        await snap('false-zero');
      }else{
        assert.equal(await amount.count(),0);
        assert.equal(await toolbar.isEnabled(),false);
        assert.equal(await exportButton.count(),0);
        assert.equal(await page.getByText(/Request failed with status|Synthetic upstream failure/).count(),0);
        await snap('unverified');
        await retry.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>window.calls.filter(c=>c.path.endsWith('/invoices/')).length===2);
        assert.equal(await amount.count(),0);
        assert.equal(await page.getByText('Create your first invoice',{exact:true}).count(),0);
        await page.evaluate(()=>window.releaseNextRead());
        await page.getByText('CT-INV-042',{exact:true}).waitFor();
        assert.equal(await reads(),2);
        assert.equal(await toolbar.isEnabled(),true);
        await snap('recovered');
      }
    }else if(scenario==='empty'){
      await page.getByText('Create your first invoice',{exact:true}).waitFor();
      assert.equal(await amount.count(),1);
      assert.equal(await title.count(),0);
      await snap('verified-empty');
    }else if(scenario==='healthy'){
      const view=page.getByRole('button',{name:'View invoice',exact:true});
      await view.waitFor();
      await snap('list');
      await view.focus();
      await page.keyboard.press('Enter');
      await page.getByText('Agreed shift',{exact:true}).waitFor();
      const back=page.getByRole('button',{name:'Back to invoices',exact:true});
      await back.waitFor();
      assert.equal(await reads(),1);
      await back.click();
      await back.waitFor({state:'hidden'});
      await view.waitFor();
    }else if(scenario==='denied'){
      if(base){await title.waitFor();}
      else{
        await page.getByText('Invoices aren’t available',{exact:true}).waitFor();
        const back=page.getByRole('button',{name:'Back to dashboard',exact:true});
        assert.equal(await page.getByRole('button',{name:'Try again',exact:true}).count(),0);
        assert.equal(await amount.count(),0);
        assert.equal(await exportButton.count(),0);
        assert.equal(await toolbar.isEnabled(),false);
        await snap('exit');
        await back.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL('**/pharmacist/dashboard');
      }
      assert.equal(await reads(),1);
    }else{
      await page.getByText('Invoices & finances',{exact:true}).waitFor({state:'hidden'});
      assert.equal(await reads(),0);
    }
    const calls=await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
    assert.deepEqual(calls.unexpected,[]);
    assert.ok(calls.calls.every(call=>call.method==='GET'&&call.authorised));
    assert.deepEqual(outside,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',base?'baseline':'candidate',scenario,path,width,scale,await reads());
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
