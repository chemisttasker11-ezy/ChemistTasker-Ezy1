import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_POSTER_LINK_PORT??'47837');
const ready=()=>new Promise(done=>{
  const request=get(origin,response=>{response.resume();done(response.statusCode===200);});
  request.on('error',()=>done(false));
  request.setTimeout(1000,()=>request.destroy());
});
const baseline=process.argv.includes('--baseline');
const evidence=process.env.CT_POSTER_LINK_EVIDENCE;
const selected=process.env.CT_POSTER_LINK_CASE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
const cases=[
  ['owner-healthy','owner','healthy','42'], ['owner-invalid','owner','invalid','bad'],
  ['admin-denied','admin','denied','42'],
  ...(baseline?[]:[
    ['admin-invalid','admin','invalid','1e2'],
    ['organization-invalid','organization','invalid','9007199254740992'],
    ['organization-missing','organization','missing','42'],
    ['organization-temporary','organization','temporary','42'],
    ['admin-different-scope','admin','different-scope','42'],
    ['admin-no-access','admin','no-access','42'],
    ['owner-exact','owner','healthy','42','&shift_id=43'],
    ['owner-booked','owner','booked','42'],
  ]),
].filter(([name])=>!selected||selected===name);
assert.ok(cases.length);
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++) {
    assert.equal(server.exitCode,null,logs);assert.ok(i<170,logs);await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu','--no-zygote','--renderer-process-limit=1','--disk-cache-size=1']});
  for(const [name,persona,scenario,id,query=''] of cases){
    const width=scenario==='invalid'||scenario==='temporary'?320:390;
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[],outside=[];
    page.setDefaultTimeout(18000);
    page.on('pageerror',error=>{errors.push(error.message);logs+=(error.message+'\n');});
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(outside.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-10T00:00:00Z'));
    await page.goto(origin+'/'+persona+'/shifts/'+id+'?scenario='+scenario+'&scale='+(width===320?1.4:1)+query,{waitUntil:'commit'});
    const button=name=>page.getByRole('button',{name,exact:true});
    const text=name=>page.getByText(name,{exact:true});
    const paths=()=>page.evaluate(()=>window.calls.map(call=>call.path));
    const active='/api/v1/shifts/active/42/', confirmed='/api/v1/shifts/confirmed/42/';
    const readIds=async()=> (await paths()).filter(path=>/\/shifts\/(active|confirmed)\/[^/]+\/$/.test(path));
    const press=async action=>{
      await action.waitFor(); const box=await action.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
      await action.focus();await page.keyboard.press('Enter');
    };
    const snap=async stamp=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);await delay(450);
      await page.screenshot({path:resolve(evidence,name+'-'+stamp+'.png'),animations:'disabled'});
    };
    const exit=async()=>{
      await press(button('Open Shift Centre'));
      await page.waitForURL(url=>url.pathname==='/'+persona+'/shifts');
      await page.getByRole('heading',{name:'Shift Centre',exact:true}).waitFor();
      assert.equal(new URL(page.url()).searchParams.has('shift_id'),false);
    };
    if(scenario==='healthy'){
      await text('Synthetic linked pharmacy').waitFor();
      await snap('healthy');
      assert.deepEqual(await readIds(),[active]);
      assert.equal((await paths()).includes('/api/v1/shifts/active/'),false);
    }else if(scenario==='booked'){
      await page.waitForURL(url=>url.pathname==='/owner/shifts'&&url.searchParams.get('section')==='confirmed');
      await page.getByRole('heading',{name:'Shift Centre',exact:true}).waitFor();
      await text('No confirmed shifts available.').waitFor();
      assert.equal(await text('Shift unavailable').count(),0);
      assert.deepEqual(await readIds(),[active,confirmed]);
    }else if(scenario==='invalid'){
      if(baseline){
        await text('The requested shift ID is invalid or missing.').waitFor();
        assert.equal(await button('Open Shift Centre').count(),0);
      }else{
        await text('This shift link isn’t valid').waitFor();await snap('recovery');
        assert.deepEqual(await paths(),[]);
        await exit();
      }
      assert.deepEqual(await readIds(),[]);
    }else if(scenario==='temporary'){
      const heading=page.getByRole('heading',{name:'This shift couldn’t load'});
      await heading.waitFor();
      const card=await heading.locator('..').boundingBox();
      assert.ok(card&&card.x>0&&card.x+card.width<=width,JSON.stringify(card));
      await snap('recovery');
      assert.equal(await text('Synthetic private status detail').count(),0);
      await press(button('Try again'));
      await page.waitForFunction(path=>(window.calls??[]).filter(call=>call.path===path).length===2,active);
      assert.equal(await text('No active shifts').count(),0);
      await page.evaluate(()=>window.releaseRead());
      await text('Synthetic linked pharmacy').waitFor();
      assert.deepEqual(await readIds(),[active,active]);
    }else if(baseline&&scenario==='denied'){
      await button('Try again').waitFor();
      assert.equal(await button('Open Shift Centre').count(),0);
      assert.deepEqual(await readIds(),[active]);
    }else{
      await text('Shift unavailable').waitFor();
      assert.equal(await button('Try again').count(),0);
      assert.equal(await text('Synthetic private status detail').count(),0);
      assert.equal(await text('Synthetic linked pharmacy').count(),0);
      assert.deepEqual(await readIds(),scenario==='missing'?[active,confirmed]:scenario==='no-access'?[]:[active]);
      if(scenario==='no-access'){
        await press(button('Open dashboard'));
        await page.waitForURL(url=>url.pathname==='/admin');
        await text('Dashboard destination').waitFor();
      }else await exit();
    }
    const result=await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
    assert.deepEqual(result.unexpected,[]);
    assert.ok(result.calls.every(call=>call.method==='GET'&&call.authorised));
    assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
    console.log('PASS',baseline?'baseline':'candidate',name,width);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
