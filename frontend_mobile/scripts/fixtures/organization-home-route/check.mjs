import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_ORGANIZATION_HOME_PORT??'4968');
const evidence=process.env.CT_ORGANIZATION_HOME_EVIDENCE;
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
  for(const [name,path,width,scale] of [['base','/organization',390,1],['retry','/organization/dashboard',320,1.4]]
    .filter(([name])=>!process.env.CT_ORGANIZATION_HOME_CASE||process.env.CT_ORGANIZATION_HOME_CASE===name)){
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
    await text('Your pharmacies').waitFor();
    await text('Every pharmacy is covered for its posted shifts.').waitFor();
    assert.equal(await text('Needs you').count(),0);
    assert.equal(await text('Invite staff').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(name==='retry'){
      await text('Your team could not load.').waitFor();
      assert.equal(await text('No one has joined your organization yet.').count(),0);
      assert.equal(await text('Synthetic private diagnostic').count(),0);
      const retry=page.getByText('Try again',{exact:true});
      await retry.scrollIntoViewIfNeeded();
      await snap('team-unconfirmed');
      const before=(await calls()).length;
      await page.evaluate(()=>window.fixtureRecoverTeam());
      await action(page.getByRole('button',{name:'Try again',exact:true}));
      await text('No one has joined your organization yet.').waitFor();
      await snap('team-confirmed-empty');
      assert.deepEqual((await calls()).slice(before).map(item=>item.path).sort(),[
        '/dashboard/organization/31/','/pharmacy-admins/my-pending-invitations/','/users/organization-memberships/',
      ]);
    }else{
      await text('Leila Fixture').waitFor();
      await text('Region admin').waitFor();
      assert.equal(await text('Your team could not load.').count(),0);
      await snap('organization-home');
      await action(page.getByRole('button',{name:'Open pharmacies',exact:true}));
      await page.waitForURL(origin+'/organization/pharmacies');
      await text('Navigation receipt: /organization/pharmacies').waitFor();
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),['/organization/pharmacies']);
    }
    const all=await calls();
    assert.ok(all.every(call=>call.method==='GET'&&call.authorized));
    assert.deepEqual([...new Set(all.map(call=>call.path))].sort(),[
      '/dashboard/organization/31/','/pharmacies/','/pharmacy-admins/my-pending-invitations/','/users/organization-memberships/',
    ]);
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS actual Expo organization Home',name,path,width,scale,JSON.stringify(all));
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
