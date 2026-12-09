import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_REFEREE_ENTRY_PORT??4964);
const evidence=process.env.CT_REFEREE_ENTRY_EVIDENCE;
const fixture=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:process.env,stdio:['ignore','pipe','pipe']});
let logs='', browser;
for(const output of [fixture.stdout,fixture.stderr]) output.on('data', chunk=>{logs=(logs+chunk).slice(-18000);});
const questionnaire='/referee/questionnaire';
const decline='/onboarding/referee-reject';
const token='Synthetic-Link-For-Referee';
const account='11111111-2222-4333-8444-555555555555';
const cases=[
  [questionnaire,'malformed'],[decline,'malformed'],
  [questionnaire,'expired'],[decline,'withdrawn'],[decline,'public-denied'],
  [questionnaire,'temporary'],[decline,'temporary'],
  [questionnaire,'account-guest'],[questionnaire,'account-denied'],
];
try {
  for(let attempt=0;!(await fetch(origin).then(r=>r.ok).catch(()=>false));attempt++){
    assert.equal(fixture.exitCode,null,logs);
    if(attempt===140)throw Error('Fixture did not start: '+logs);
    await wait(100);
  }
  if(evidence)await mkdir(evidence,{recursive:true});
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-gpu','--disable-dev-shm-usage','--renderer-process-limit=1']});
  for(const [family,scenario] of cases.filter(([,name])=>!process.env.CT_REFEREE_ENTRY_CASE||name===process.env.CT_REFEREE_ENTRY_CASE)){
    const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    const remote=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      if(new URL(route.request().url()).origin===origin)return route.continue();
      remote.push(route.request().url());return route.abort();
    });
    const chosen=scenario==='malformed'?'synthetic.invalid':scenario.startsWith('account-')?account:token;
    const entry=family+'/'+chosen;
    const button=name=>page.getByRole('button',{name,exact:true});
    const press=async(name)=>{
      const locator=button(name);
      await locator.focus();
      assert.equal(await locator.evaluate(node=>document.activeElement===node),true);
      const box=await locator.boundingBox();
      assert.ok(box&&box.x>=0&&box.x+box.width<=321&&box.height>=44,JSON.stringify(box));
      await page.keyboard.press('Enter');
    };
    const capture=async phase=>{
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(evidence){
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:resolve(evidence,(family===decline?'decline':'questionnaire')+'-'+scenario+'-'+phase+'.png'),animations:'disabled'});
      }
    };
    const record=()=>page.evaluate(()=>({reads:window.fixtureRefereeReads,forbidden:window.fixtureRefereeForbidden,moves:window.fixtureMoves}));
    try {
      await page.goto(origin+entry+'?scenario='+scenario+'&scale=1.4',{waitUntil:'domcontentloaded',timeout:45000});
      const isAccount=scenario.startsWith('account-');
      const expected={method:'GET',path:'/api/v1/onboarding/submit-reference/'+chosen+'/',auth:isAccount,credentials:isAccount?'include':'omit',cache:'no-store'};
      let expectedReads=[];
      if(scenario==='temporary'){
        await button('Retry request').waitFor();
        assert.equal(await page.getByText('Fixture Candidate',{exact:true}).count(),0);
        assert.equal(await button('Contact support').count(),0);
        await capture('outage');
        await press('Retry request');
        await page.getByText('Fixture Candidate',{exact:true}).waitFor();
        assert.equal(new URL(page.url()).pathname,entry);
        if(family===decline){
          await press('Decline to provide a reference');
          await page.getByText('Confirm your decision',{exact:true}).waitFor();
          await button('Confirm decline').waitFor();
        }else{
          await page.getByRole('textbox',{name:'Your name',exact:true}).waitFor();
          await button('Review response').waitFor();
          assert.equal(await page.getByRole('textbox',{name:'Your name',exact:true}).inputValue(),'Fixture Referee');
        }
        await capture('recovered-unsent');
        expectedReads=[expected,expected];
      }else if(scenario==='account-guest'){
        await button('Sign in to continue').waitFor();
        assert.deepEqual((await record()).reads,[]);
        await button('Sign in to continue').focus();
        await page.keyboard.press('Enter');
        await page.getByText('Sign-in destination marker',{exact:true}).waitFor();
        const url=new URL(page.url());
        assert.equal(url.pathname,'/login');
        assert.equal(url.searchParams.get('returnTo'),entry);
      }else if(scenario==='account-denied'){
        await button('Sign out and use invited account').waitFor();
        assert.equal(await button('Retry request').count(),0);
        assert.equal(await page.getByText('Synthetic private diagnostic',{exact:true}).count(),0);
        assert.equal(await page.getByText('Fixture Candidate',{exact:true}).count(),0);
        await press('Contact support');
        await page.getByRole('textbox',{name:'Your message',exact:true}).waitFor();
        assert.deepEqual((await record()).moves,['/contact']);
        expectedReads=[expected];
      }else{
        await button('Contact support').waitFor();
        assert.equal(await button('Retry request').count(),0);
        assert.equal(await page.getByText('Fixture Candidate',{exact:true}).count(),0);
        assert.equal(await page.getByText('Synthetic private diagnostic',{exact:true}).count(),0);
        await capture('unavailable');
        await press('Contact support');
        await page.getByRole('textbox',{name:'Your message',exact:true}).waitFor();
        assert.equal(await page.getByRole('textbox',{name:'Your message',exact:true}).inputValue(),'');
        assert.equal(await page.getByRole('textbox',{name:'Subject',exact:true}).inputValue(),'');
        assert.equal(new URL(page.url()).pathname,'/contact');
        assert.equal(new URL(page.url()).search,'');
        assert.deepEqual((await record()).moves,['/contact']);
        if(scenario!=='malformed')expectedReads=[expected];
      }
      const state=await record();
      assert.deepEqual(state.reads,expectedReads);
      assert.deepEqual(state.forbidden,[]);
      assert.deepEqual(remote,[]);
      assert.deepEqual(errors,[]);
      console.log('PASS exact Expo referee entry',family,scenario);
    }catch(error){
      console.error(await page.evaluate(()=>({text:document.body.innerText,reads:window.fixtureRefereeReads,forbidden:window.fixtureRefereeForbidden})).catch(()=>null),{remote,errors});
      throw error;
    }finally{await page.close();}
  }
}catch(error){
  console.error(logs);throw error;
}finally{
  await browser?.close();
  fixture.kill();
}
