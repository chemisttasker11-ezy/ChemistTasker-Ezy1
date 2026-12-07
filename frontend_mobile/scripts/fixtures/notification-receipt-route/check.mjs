import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline=process.argv.includes('--baseline');
const base='http://127.0.0.1:'+(process.env.CT_NOTIFICATION_RECEIPT_PORT??'4612');
const evidence=process.env.CT_NOTIFICATION_RECEIPT_EVIDENCE;
const selected=process.env.CT_NOTIFICATION_RECEIPT_CASE;
let logs='', browser;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
for(const out of [server.stdout,server.stderr])out.on('data',chunk=>{logs=(logs+chunk).slice(-10000);});
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let count=0;;count++){
    assert.equal(server.exitCode,null,logs);
    if(await fetch(base).then(r=>r.ok).catch(()=>false))break;
    if(count>100)throw Error(logs);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true});
  const cases=[['retry','owner',320,2],['healthy','owner',390,1],['healthy','organization',390,1],
    ...(baseline?[]:[['unavailable','organization',320,1.4],['switch','owner',390,1]])];
  for(const [scenario,persona,width,scale] of cases.filter(c=>!selected||selected===c[0])){
    const description=persona+'-'+scenario;const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[], remote=[];
    page.setDefaultTimeout(14000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T10:00:00Z'));
    await page.goto(base+'/'+persona+'/notifications?scenario='+scenario+'&scale='+scale);
    const frame=async state=>{
      if(evidence){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,description+'-'+state+'.png'),animations:'disabled'});}
    };
    const alert=page.getByRole('button',{name:/Pill balance changed/});
    const exactReads=()=>page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/alerts/42/'));
    const listReads=()=>page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/alerts/'));
    const waitReads=async n=>page.waitForFunction(k=>window.calls.filter(c=>c.path==='/api/v1/alerts/42/').length===k,n);
    const press=async node=>{await node.focus();await page.keyboard.press('Enter');};
    const fits=async node=>{
      assert.ok(await node.evaluate(el=>el.scrollWidth<=el.clientWidth));
      const box=await node.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width&&box.height>=44);
    };
    await alert.waitFor();
    if(scenario==='healthy'){
      await frame('list');
    }else{
      await press(alert); await waitReads(1);
      if(baseline){
        await page.getByText('Alert unavailable',{exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Check again',exact:true}).count(),0);
        await page.getByRole('button',{name:'Refresh alerts',exact:true}).waitFor();await frame('false-unavailable');
      }else if(scenario==='retry'){
        await page.getByText('Could not check this alert',{exact:true}).waitFor();
        const retry=page.getByRole('button',{name:'Check again',exact:true});
        await fits(retry); assert.ok(await retry.getByText('Check again',{exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth)); await frame('retry');
        assert.equal(await alert.count(),1);
        await press(retry); await page.keyboard.press('Enter'); await waitReads(2);
        assert.equal((await listReads()).length,1);
        assert.deepEqual((await exactReads()).map(x=>x.scope),[77,77]);
        assert.equal(new URL(page.url()).pathname,'/owner/notifications');
        await page.evaluate(()=>window.releaseCheck());
        await page.waitForURL('**/rewards/pills');
        await page.getByRole('heading',{name:'Pill rewards',exact:true}).waitFor();
        await page.getByText('17',{exact:true}).waitFor();
        await page.getByText('synthetic-code',{exact:true}).waitFor();await frame('linked-destination');
        assert.equal(await page.evaluate(()=>window.calls.some(c=>c.path==='/api/v1/pill-rewards/balance/'&&c.scope===77)),true);
      }else if(scenario==='unavailable'){
        await page.getByText('Alert unavailable',{exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Check again',exact:true}).count(),0);
        assert.equal(await alert.count(),0);
        const refresh=page.getByRole('button',{name:'Refresh alerts',exact:true});
        await fits(refresh); await frame('unavailable'); await press(refresh);
        await page.getByText('No notifications',{exact:true}).waitFor();
        assert.equal((await exactReads()).length,1);
        assert.deepEqual((await listReads()).map(x=>x.scope),[88,88]);
      }else if(scenario==='switch'){
        await page.evaluate(()=>window.switchToOrganisation());await page.waitForURL('**/organization/notifications');
        await page.getByText('Organisation inbox only',{exact:true}).waitFor();
        await page.evaluate(()=>window.releaseCheck());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await alert.count(),0);
        assert.equal(await page.getByRole('alert').count(),0);
        assert.deepEqual((await exactReads()).map(x=>x.scope),[77]);
        assert.deepEqual((await listReads()).map(x=>x.scope),[77,88]);
        assert.equal(new URL(page.url()).pathname,'/organization/notifications');
      }
    }
    const calls=await page.evaluate(()=>window.calls);
    assert.ok(calls.every(x=>x.method==='GET'&&x.authorised));
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
    console.log('PASS',baseline?'baseline':'candidate',description,width,scale);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
