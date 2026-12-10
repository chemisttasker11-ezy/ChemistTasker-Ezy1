import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_ADMIN_HOME_PORT??'4984');
const evidence=process.env.CT_ADMIN_HOME_EVIDENCE;
const ready=()=>new Promise(done=>{
  const request=get(origin,response=>{response.resume();done(response.statusCode===200);});
  request.on('error',()=>done(false));
  request.setTimeout(1000,()=>request.destroy());
});
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
try {
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++){
    assert.equal(server.exitCode,null,logs); assert.ok(i<180,logs); await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:[
    '--disable-dev-shm-usage','--disable-gpu','--no-zygote','--renderer-process-limit=1','--disk-cache-size=1',
  ]});
  const width=320, scale=1.4, path='/admin';
  for(const name of ['retry','late-site','comms-only']
    .filter(name=>!process.env.CT_ADMIN_HOME_CASE||process.env.CT_ADMIN_HOME_CASE===name)){
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const remote=[],errors=[];
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin
      ?route.continue():(remote.push(route.request().url()),route.abort()));
    const text=name=>page.getByText(name,{exact:true});
    const action=async locator=>{
      await locator.waitFor();
      const box=await locator.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
      await locator.press('Enter');
    };
    const snap=async phase=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(evidence,`${name}-${phase}.png`),animations:'disabled'});
    };
    const calls=()=>page.evaluate(()=>window.calls);
    await page.goto(origin+path+'?scenario='+name+'&scale='+scale,{waitUntil:'commit'});
    await text('7 pills').waitFor();
    const button=name=>page.getByRole('button',{name,exact:true});
    const shiftButton=button('Post a shift');
    const expected=['/dashboard/owner/','/pharmacy-admins/my-pending-invitations/','/pill-rewards/balance/'];
    if(name!=='comms-only'){
      expected.push('/shifts/active/','/workforce/timesheet-periods/');
      await text('Need cover at Fixture Harbour Pharmacy?').waitFor();
      await text('Shift counts are unavailable.').waitFor();
      assert.equal(await text('Open shifts').count(),0);
      assert.equal(await text('Synthetic private diagnostic').count(),0);
      await snap('counts-unavailable');
      const before=(await calls()).length;
      await action(button('Reload shift counts'));
      await page.waitForFunction(()=>typeof window.fixtureResolveOldDashboard==='function');
      await page.getByText('Loading…',{exact:true}).waitFor();
      assert.equal((await calls()).length,before+1);
      assert.deepEqual((await calls()).at(-1),{
        path:'/dashboard/owner/',query:{workspace:'internal',pharmacy_id:'11'},method:'GET',authorized:true,site:11,
      });
      if(name==='retry'){
        await page.evaluate(()=>window.fixtureResolveOldDashboard());
        await text('Open shifts').waitFor();
        await text('Upcoming confirmed shifts').waitFor();
        assert.equal(await text('Shift counts are unavailable.').count(),0);
        await snap('counts-restored');
        await action(shiftButton);
        await page.waitForURL(origin+'/admin/11/post-shift');
        await text('Navigation receipt: /admin/11/post-shift').waitFor();
        assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),['/admin/11/post-shift']);
      } else {
        await page.evaluate(()=>window.fixtureSwitchAdminSite());
        await text('Need cover at Fixture Hill Pharmacy?').waitFor();
        await text('8').waitFor();await text('9').waitFor();
        await page.evaluate(()=>window.fixtureResolveOldDashboard());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await text('3').count()+await text('4').count(),0);
        await action(shiftButton);
        await page.waitForURL(origin+'/admin/22/post-shift');
      }
    }else{
      await text('Your team at Fixture Harbour Pharmacy').waitFor();
      assert.equal(await shiftButton.count(),0);
      assert.equal(await text('Shift fill').count(),0);
      assert.equal(await text('Needs you').count(),0);
      await snap('comms-only');
      await action(button('Open Pharmacy Hub'));
      await page.waitForURL(origin+'/admin/hub');
      await text('Navigation receipt: /admin/hub').waitFor();
    }
    const all=await calls();
    assert.ok(all.every(call=>call.method==='GET'&&call.authorized));
    assert.deepEqual([...new Set(all.map(call=>call.path))].sort(),expected.sort());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS actual Expo admin Home',name,path,width,scale,JSON.stringify(all));
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
