import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

// Verify pinned Expo Router registers the provider alias under its real
// forwarding layout. It is not a separate renderable setup form.
const require=createRequire(import.meta.url);
const {getRoutes}=require('expo-router/build/getRoutes');
const files=await readdir(fileURLToPath(new URL('../../../app/',import.meta.url)),{recursive:true});
const context=()=>({default:function DiscoveryPlaceholder(){}});
context.keys=()=>files.filter(name=>/\.tsx?$/.test(name)).map(name=>'./'+name.replaceAll('\\','/'));
const manifest=getRoutes(context,{ignoreEntryPoints:true,skipGenerated:true,platform:'ios'});
const flatten=node=>[node,...(node.children??[]).flatMap(flatten)];
const oldOwner=flatten(manifest).find(n=>n.contextKey==='./owner/onboarding/_layout.tsx');
assert.ok(oldOwner?.children.some(n=>n.route==='_context'&&n.contextKey==='./owner/onboarding/_context.tsx'));

const port = Number(process.env.CT_OWNER_SETUP_PORT ?? 5691);
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_OWNER_SETUP_EVIDENCE;
const selected = process.env.CT_OWNER_SETUP_CASE;
let logs = '', browser, stage='';
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-12000); });
const listening = () => new Promise(resolve => {
  const socket = connect(port, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => { socket.destroy(); resolve(false); });
});
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; ; count++) {
    assert.equal(server.exitCode, null, logs);
    if (await listening()) break;
    if (count > 160) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-gpu','--disable-dev-shm-usage'] });
  const onboarding = '/setup/owner/onboarding';
  const pharmacy = '/setup/owner/pharmacies';
  const cases = [
    [onboarding,'gate-error'],[onboarding,'profile-error'],[onboarding,'first-run'],[onboarding,'switch'],
    [pharmacy,'pharmacy-temporary'],[pharmacy,'pharmacy-not-found'],[pharmacy,'from-pharmacies'],
    ...['step1','step2','step3','review'].map(step=>['/owner/onboarding/'+step,'legacy']),
    ['/owner/onboarding/_context','legacy-context'],
  ];
  for (const [path,scenario] of cases.filter(row => !selected || row[1] === selected)) {
    stage=scenario+':'+path;
    const page=await browser.newPage({ viewport:{width:320,height:900}, reducedMotion:'reduce' });
    const pageErrors=[],remote=[];
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => { pageErrors.push(error.message);console.error(error.stack); });
    await page.route('**/*',route=>new URL(route.request().url()).origin===base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    await page.goto(base+path+'?scenario='+scenario+'&scale=1.4',{waitUntil:'domcontentloaded'});
    const button=name=>page.getByRole('button',{name,exact:true});
    const press=async action=>{await action.focus();await page.keyboard.press('Enter');};
    const capture=async state=>{
      if (evidence) {
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:resolve(evidence,[scenario,state].join('-')+'.png'),animations:'disabled'});
      }
    };
    const fits=async action=>{
      const box=await action.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=321 && box.height>=44,JSON.stringify(box));
    };
    const reads=()=>page.evaluate(()=>window.setupCalls);
    const read=(actor=77)=>['GET','/api/v1/owner/onboarding/me/','',actor];
    const list=['GET','/api/v1/pharmacies/','?page=1',77];
    const field=name=>page.getByRole('textbox',{name:new RegExp('^'+name)});
    const noForm=async()=>{
      assert.equal(await page.getByRole('textbox').count(),0);
      assert.equal(await button('Continue').count(),0);
      assert.equal(await button('Save').count(),0);
      assert.equal(await page.getByText('Private diagnostic marker',{exact:false}).count(),0);
    };
    if (scenario==='gate-error' || scenario==='profile-error') {
      const retry=button('Try again');
      await retry.waitFor();
      await page.getByText(scenario==='profile-error'?"Owner profile didn't load":"Owner setup didn't load",{exact:true}).waitFor();
      await noForm(); await fits(retry);
      assert.deepEqual(await reads(), scenario==='profile-error' ? [read(),read()] : [read()]);
      await capture('retry');
      await press(retry);
      await field('Username').waitFor();
      assert.equal(await field('Username').inputValue(),'synthetic-owner');
      assert.deepEqual(await reads(),[read(),read(),read()]);
      await field('Username').fill('unsaved-alias');
      await press(button('Continue'));
      await page.getByText('Your role',{exact:true}).first().waitFor();
      const back=button('Back to About you');
      await back.waitFor();
      await press(back);
      assert.equal(await field('Username').inputValue(),'unsaved-alias');
      await capture('restored');
    } else if (scenario==='pharmacy-temporary' || scenario==='pharmacy-not-found') {
      const retry=button('Try again');
      await retry.waitFor();
      await page.getByText("Pharmacy setup didn't load",{exact:true}).waitFor();
      await noForm(); await fits(retry);
      assert.equal(new URL(page.url()).pathname,pharmacy);
      assert.deepEqual(await reads(),[read(),list]);
      await capture('retry');
      await press(retry);
      const heading=page.getByText('Add your pharmacy',{exact:true});
      await heading.waitFor();
      assert.equal(await heading.evaluate(element => {
        const text=element.firstChild;
        const range=document.createRange();
        range.setStart(text, 'Add your '.length);
        range.setEnd(text, text.textContent.length);
        return range.getClientRects().length;
      }),1,'the setup hero does not split the word pharmacy');
      const input=page.getByRole('textbox').first();
      await input.waitFor();
      assert.equal(await input.inputValue(),'');
      assert.deepEqual(await reads(),[read(),list,read(),list]);
      assert.equal(new URL(page.url()).pathname,pharmacy);
      await capture('blank-confirmed');
    } else if (scenario==='switch') {
      await page.waitForFunction(()=>window.setupCalls.length===1);
      await noForm();
      await page.evaluate(()=>window.switchOwner());
      await field('Username').waitFor();
      await page.evaluate(()=>window.releaseOwnerSetupRead());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await field('Username').inputValue(),'');
      assert.equal(await page.getByText('Synthetic',{exact:true}).count(),0);
      assert.deepEqual(await reads(),[read(),read(88),read(88)]);
    } else {
      await page.waitForURL(url=>url.pathname===onboarding);
      await field('Username').waitFor();
      assert.equal(await field('Username').inputValue(),scenario==='from-pharmacies'?'synthetic-owner':'');
      if (scenario==='legacy' || scenario==='legacy-context') {
        assert.equal(await page.getByText('Step 1 of 4',{exact:false}).count(),1);
        assert.equal(await button('Back to About you').count(),0);
      }
      assert.deepEqual(await reads(),scenario==='from-pharmacies'?[read(),read(),read()]:[read(),read()]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),scenario==='first-run'?[]:[onboarding]);
    }
    assert.deepEqual(await page.evaluate(()=>window.setupUnexpected),[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(pageErrors,[]);
    console.log('PASS',scenario,path,'320/140%');
    await page.close();
  }
} catch (error) {
  if (logs) console.error(logs);
  console.error(stage);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
