import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_PASSWORD_ENTRY_PORT??'47845');
const ready=()=>new Promise(done=>{
  const request=get(origin,response=>{response.resume();done(response.statusCode===200);});
  request.on('error',()=>done(false));
  request.setTimeout(1000,()=>request.destroy());
});
const baseline=process.argv.includes('--baseline');
const evidence=process.env.CT_PASSWORD_ENTRY_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++){
    assert.equal(server.exitCode,null,logs);assert.ok(i<180,logs);await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu','--no-zygote','--renderer-process-limit=1','--disk-cache-size=1']});
  for(const [name,start,width,scale] of [['stable-forgot','/forgot-password',390,1],['missing-reset','/reset-password',320,1.4]]){
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[],blocked=[];
    page.setDefaultTimeout(18000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(request.method()==='GET'&&url.origin===origin&&!url.pathname.startsWith('/api/'))return route.continue();
      blocked.push(request.method()+' '+url.pathname);
      return route.abort();
    });
    const heading=name=>page.getByRole('heading',{name,exact:true});
    const link=name=>page.getByRole('link',{name,exact:true});
    const button=name=>page.getByRole('button',{name,exact:true});
    const action=async target=>{
      await target.waitFor(); const box=await target.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width,JSON.stringify(box));
      await target.focus();await page.keyboard.press('Enter');
    };
    const snap=async name=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);await delay(250);
      await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});
    };
    await page.goto(origin+start+'?scale='+scale,{waitUntil:'commit'});
    if(name==='missing-reset'){
      if(baseline){
        await heading('Set a new password').waitFor();
        assert.equal(await button('Reset password').count(),1);
        assert.equal(await button('Request a new reset link').count(),0);
      }else{
        await heading('This reset link is incomplete').waitFor();
        assert.equal(await button('Reset password').count(),0);
        assert.equal(await page.locator('input').count(),0);
        await snap('missing-reset-recovery');
        await action(button('Request a new reset link'));
        await page.waitForURL(origin+'/forgot-password');
        await heading('Reset your password').waitFor();
        assert.equal(await button('Send reset link').count(),1);
        assert.equal(new URL(page.url()).search,'');
        await link('Back to login').click();
        await page.waitForURL(origin+'/login');
        await heading('Welcome back').waitFor();
        assert.equal(new URL(page.url()).search,'');
      }
    }else{
      await heading('Reset your password').waitFor();
      assert.equal(await button('Send reset link').count(),1);
      await snap('stable-forgot');
      await link('Back to login').click();
      await page.waitForURL(origin+'/login');
      await heading('Welcome back').waitFor();
    }
    assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS',baseline?'baseline':'candidate',name,width,scale);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
