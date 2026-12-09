import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_ORG_PROFILE_PORT??4986);
const evidence=process.env.CT_ORG_PROFILE_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let out='', browser;
for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{out=(out+chunk).slice(-12000);});
try {
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!await fetch(base).then(r=>r.ok).catch(()=>false);i++){
    if(server.exitCode!=null||i>150)throw Error(out);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  for(const scenario of ['retry','invalid','org-switch','identity-switch']){
    const page=await browser.newPage({viewport:{width:320,height:960},reducedMotion:'reduce'});
    const remote=[], errors=[];
    page.setDefaultTimeout(14000);
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(remote.push(route.request().url()),route.abort()));
    await page.goto(base+'/organization/profile?scale=1.4&scenario='+scenario,{waitUntil:'domcontentloaded'});
    const text=(value)=>page.getByText(value,{exact:true});
    const retry=page.getByRole('button',{name:'Retry pill balance'});
    const shot=async name=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(evidence,scenario+'-'+name+'.png'),animations:'disabled'});
    };
    let expected;
    await text('Fixture group 11').waitFor();
    await text('Manage Pharmacies').waitFor();
    assert.equal(await text('Invite Staff').count(),0);
    assert.equal(await page.getByRole('button',{name:'Billing & subscription'}).count(),0);
    if(['retry','invalid'].includes(scenario)){
      await text('Pill balance unavailable').waitFor();
      await text('Shift posting cost unavailable').waitFor();
      assert.equal(await text('0 pills available').count(),0);
      assert.equal(await text('0 pills per shift post.').count(),0);
      assert.equal(await text('Synthetic private balance diagnostic').count(),0);
      const box=await retry.boundingBox();
      assert.ok(box.width>100&&box.x>=0&&box.x+box.width<=321&&box.height>=44,JSON.stringify(box));
      await shot('unavailable');
      await retry.focus();await page.keyboard.press('Enter');
      await text('0 pills available').waitFor();
      await text('2 pills per shift post.').waitFor();
      assert.equal(await retry.count(),0);
      expected=['77-11','77-11'];
    }else{
      await page.waitForFunction(()=>window.calls.length===1);
      await text('Checking pill balance…').waitFor();
      if(scenario==='org-switch'){
        await page.evaluate(()=>window.switchOrg());
        await text('Fixture group 22').waitFor();
        await text('17 pills available').waitFor();
        await text('4 pills per shift post.').waitFor();
        expected=['77-11','77-22'];
      }else{
        await page.evaluate(()=>window.beginIdentity());
        await text('Pill balance unavailable').waitFor();
        assert.equal(await retry.count(),0);
        assert.deepEqual(await page.evaluate(()=>window.calls.map(x=>x.token)),['77-11']);
        await page.evaluate(()=>window.finishIdentity());
        await text('Fixture group 33').waitFor();
        await text('26 pills available').waitFor();
        await text('9 pills per shift post.').waitFor();
        expected=['77-11','88-33'];
      }
      await page.evaluate(()=>window.releaseFormer());
      await page.waitForTimeout(150);
      assert.equal(await text('0 pills available').count(),0);
      assert.equal(await text('2 pills per shift post.').count(),0);
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected})),{
      calls:expected.map(token=>({token,method:'GET',path:'/api/v1/pill-rewards/balance/'})),unexpected:[]
    });
    assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
    assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[]);
    await shot('ready');
    await page.close(); console.log('PASS exact Expo /organization/profile',scenario,'320/140%');
  }
}catch(error){console.error(out);throw error;}
finally{await browser?.close();server.kill();}
