import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_NOTIFICATION_RECEIPT_PORT??'4612');
const evidence=process.env.CT_NOTIFICATION_RECEIPT_EVIDENCE;
const baseline=process.argv.includes('--baseline');
const ready=()=>new Promise(resolve=>{
  const request=get(origin,response=>{response.resume();resolve(response.statusCode===200);});
  request.on('error',()=>resolve(false));
  request.setTimeout(1000,()=>request.destroy());
});
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-14000);});
const cases=[
  ['inbox-empty','/notifications',390,1],
  ['inbox-signed-out','/notifications',320,1.4],
  ['inbox-retry','/otherstaff/notifications',320,1.4],
  ['inbox-older','/otherstaff/notifications',390,1],
  ['inbox-switch','/explorer/notifications',390,1],
  ...(!baseline?[['inbox-held-switch','/explorer/notifications',390,1]]:[]),
].filter(([scenario])=>!process.env.CT_NOTIFICATION_RECEIPT_CASE||scenario===process.env.CT_NOTIFICATION_RECEIPT_CASE);
assert.ok(cases.length);
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++){
    assert.equal(server.exitCode,null,logs);
    if(i>145)throw Error(logs);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu']});
  for(const [scenario,path,width,scale] of cases){
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[],outside=[];
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(outside.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T10:00:00Z'));
    await page.goto(origin+path+'?scenario='+scenario+'&scale='+scale,{waitUntil:'domcontentloaded',timeout:45000});
    const button=name=>page.getByRole('button',{name,exact:true});
    const text=name=>page.getByText(name,{exact:true});
    const press=async action=>{await action.focus();await page.keyboard.press('Enter');};
    const fit=async action=>{
      const box=await action.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
      assert.ok(await action.evaluate(el=>el.scrollWidth<=el.clientWidth));
    };
    const snap=async label=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);
      await delay(400);
      await page.screenshot({path:resolve(evidence,scenario+'-'+label+'.png'),animations:'disabled'});
    };
    const key=number=>'/api/v1/alerts/?page='+number;
    const reads=number=>page.evaluate(url=>window.calls.filter(c=>c.url===url).map(c=>c.scope),key(number));
    const waitReads=(number,count)=>page.waitForFunction(({url,count})=>(window.calls??[]).filter(c=>c.url===url).length>=count,{url:key(number),count});
    const loading=text('Loading alerts…'), empty=text('No notifications');
    if(scenario==='inbox-empty'){
      await waitReads(1,1);
      await loading.waitFor();
      assert.equal(await empty.count(),0);
      await page.evaluate(()=>window.releaseCheck());
      await empty.waitFor();
      await snap('empty');
      assert.deepEqual(await reads(1),[77]);
    }else if(scenario==='inbox-signed-out'){
      if(baseline){
        await empty.waitFor();
        assert.equal(await button('Sign in').count(),0);
      }else{
        await text('Sign in to see your alerts').waitFor();
        const signIn=button('Sign in');
        await fit(signIn);await snap('sign-in');
        assert.equal(await empty.count(),0);
        await press(signIn);
        await page.waitForURL('**/login?returnTo=%2Fnotifications');
        assert.equal(await page.evaluate(()=>window.inboxReturnTo()),'/notifications');
      }
      assert.deepEqual(await reads(1),[]);
    }else if(scenario==='inbox-retry'){
      const retry=button('Try again');
      await text('Could not load notifications').waitFor();
      assert.equal(await empty.count(),0);
      assert.equal(await text('Private synthetic server diagnostic').count(),0);
      await fit(retry);await snap('retry');
      await press(retry);await page.keyboard.press('Enter');
      await waitReads(1,2);
      await loading.waitFor();
      assert.equal(await empty.count(),0);
      await page.evaluate(()=>window.releaseCheck());
      await text('Team update restored').waitFor();
      assert.deepEqual(await reads(1),[76,76]);
    }else if(scenario==='inbox-older'){
      await text('Recent team update').waitFor();
      // On small displays the scroll sentinel may request page two automatically.
      await page.waitForFunction(() => window.calls.some(call=>call.url==='/api/v1/alerts/?page=2')
        || Array.from(document.querySelectorAll('button,[role="button"]'))
          .some(control=>control.textContent?.trim()==='Load older notifications'));
      await page.evaluate(() => {
        if (window.calls.some(call=>call.url==='/api/v1/alerts/?page=2')) return;
        Array.from(document.querySelectorAll('button,[role="button"]'))
          .find(control=>control.textContent?.trim()==='Load older notifications')?.click();
      });
      const retryOlder=button('Retry older notifications');
      await retryOlder.waitFor();
      assert.equal(await text('Recent team update').count(),1);
      assert.equal(await empty.count(),0);
      await press(retryOlder);
      await waitReads(2,2);
      await page.evaluate(()=>window.releaseCheck());
      await text('Older team update').waitFor();
      assert.deepEqual(await reads(1),[76]);
      assert.deepEqual(await reads(2),[76,76]);
    }else{
      const first=text('First Explorer account update'), next=text('Second Explorer account update');
      if(scenario==='inbox-switch'){
        await first.waitFor();await snap('healthy');
      }else await waitReads(1,1);
      await page.evaluate(()=>window.beginInboxAccountSwitch());
      if(baseline){
        await first.waitFor();
        assert.deepEqual(await reads(1),[67]);
      }else{
        await loading.waitFor();
        assert.equal(await first.count(),0);
        assert.equal(await empty.count(),0);
        assert.deepEqual(await reads(1),[67]);
        await page.evaluate(()=>window.commitInboxAccountSwitch());
        await next.waitFor();
        if(scenario==='inbox-held-switch'){
          await page.evaluate(()=>window.releaseCheck());
          await delay(200);
        }
        assert.equal(await first.count(),0);
        assert.equal(await text('Could not load notifications').count(),0);
        assert.deepEqual(await reads(1),[67,68]);
      }
    }
    const requests=await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
    assert.ok(requests.calls.every(call=>call.method==='GET'&&call.authorised));
    assert.deepEqual(requests.unexpected,[]);
    assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
    console.log('PASS',baseline?'baseline':'candidate',scenario,path,width,scale);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();server.kill();}
