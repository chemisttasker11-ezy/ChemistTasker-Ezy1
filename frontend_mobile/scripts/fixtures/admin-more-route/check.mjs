import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_ADMIN_MORE_PORT??'4598');
const selected=process.env.CT_ADMIN_MORE_PROFILE;
const target=process.env.CT_ADMIN_MORE_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{logs=(logs+chunk).slice(-8000);});
const all=[['healthy',390,1],['retry',390,1],['unselected',320,1.4]];
const profiles=selected?all.filter(([scenario])=>scenario===selected):all;
assert.ok(profiles.length);
try{
  if(target) await mkdir(target,{recursive:true});
  for(let i=0;!(await fetch(origin).then(r=>r.ok).catch(()=>false));i++){
    assert.equal(server.exitCode,null,logs);
    if(i>140) throw Error(logs);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true});
  for(const [scenario,width,scale] of profiles){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    const errors=[],remote=[];
    page.on('pageerror',error=>errors.push(error.stack??error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(remote.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T12:00:00Z'));
    await page.goto(origin+'/admin/more?scenario='+scenario+'&scale='+scale);
    const frame=async label=>{
      if(!target) return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(target,`${scenario}-${label}.png`),animations:'disabled'});
    };
    const findReads=()=>page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/dashboard/owner/'));
    const keyboard=async target=>{await target.focus();await page.keyboard.press('Enter');};
    if(scenario==='unselected'){
      await page.getByText('No pharmacy is selected. Activity is shown separately for each pharmacy.',{exact:true}).waitFor();
      const back=page.getByRole('button',{name:'Return to my workspace',exact:true});
      await back.scrollIntoViewIfNeeded();
      const fits=await back.evaluate(node=>{const b=node.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.height>=44});
      assert.equal(fits,true);
      await frame('fallback');
      assert.deepEqual(await findReads(),[]);
      await keyboard(back);
      await page.waitForURL('**/pharmacist/dashboard');
    } else {
      if(scenario==='retry'){
        await page.getByText('Activity could not load.',{exact:true}).waitFor();
        assert.equal((await findReads()).length,1);
        await frame('outage');
        await keyboard(page.getByRole('button',{name:'Try again',exact:true}));
      }
      const row=page.getByRole('button',{name:'Invoice ready for review, Banksia Pharmacy',exact:true});
      await row.scrollIntoViewIfNeeded();
      const reads=await findReads();
      assert.equal(reads.length,scenario==='retry'?2:1);
      assert.ok(reads.every(c=>c.authorised&&c.method==='GET'&&c.search==='?workspace=internal&pharmacy_id=101'));
      await frame('activity');
      await keyboard(row);
      await page.waitForURL('**/admin/invoice');
      await page.getByText('Received invoices',{exact:true}).waitFor();
      await page.getByText('No received invoices yet',{exact:true}).waitFor();
      const invoices=await page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/finance/received-invoices/'));
      assert.equal(invoices.length,1);
      assert.ok(invoices[0].authorised&&invoices[0].method==='GET');
    }
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.ok(await page.evaluate(()=>window.calls.every(c=>c.method==='GET'&&c.authorised)));
    assert.deepEqual(remote,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',scenario,width,scale);
    await page.close();
  }
}catch(error){ console.error(logs);throw error; }
finally{await browser?.close();server.kill();}
