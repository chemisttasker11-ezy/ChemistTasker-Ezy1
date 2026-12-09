import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const port = Number(process.env.CT_PHARMACY_EDITOR_PORT ?? 5673);
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_PHARMACY_EDITOR_EVIDENCE;
const selected = process.env.CT_PHARMACY_EDITOR_CASE;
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
  const roles = ['admin','organization','owner'];
  const cases = [
    ...roles.flatMap(role => [[role,'temporary'],[role,'add']]),
    ['admin','healthy'],['owner','false-flag'],['admin','denied'],['organization','not-found'],
    ['owner','mismatch'],['admin','missing-flag'],['organization','null-data'],
    ['organization','scope'],['admin','account'],['owner','expired'],['admin','guest'],['organization','missing'],
  ];
  for (const [role,scenario] of cases.filter(row => !selected || [row[1],row.join(':')].includes(selected))) {
    stage=role+':'+scenario;
    const page=await browser.newPage({ viewport:{width:320,height:900}, reducedMotion:'reduce' });
    const pageErrors=[], remote=[];
    page.setDefaultTimeout(14000);
    page.on('pageerror', error=>{pageErrors.push(error.message); console.error(error.message);});
    await page.route('**/*',route=>new URL(route.request().url()).origin===base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    const family='/'+role+'/pharmacies';
    const path=family+(scenario==='add'?'/add':scenario==='missing'?'/missing/edit':'/12/edit');
    await page.goto(base+path+'?scenario='+scenario+'&scale=1.4',{waitUntil:'domcontentloaded'});
    const button=name=>page.getByRole('button',{name,exact:true});
    const press=async action=>{await action.focus();await page.keyboard.press('Enter');};
    const capture=async state=>{
      if (evidence) await page.screenshot({path:resolve(evidence,[role,scenario,state].join('-')+'.png'),animations:'disabled'});
    };
    const fits=async action=>{
      const box=await action.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=321 && box.height>=40,JSON.stringify(box));
    };
    const calls=()=>page.evaluate(()=>window.pharmacyCalls);
    const read=(id=12,actor=77)=>['GET','pharmacies',id,actor];
    const impact=(id=12,actor=77)=>['GET','booking-impact',id,actor];
    const noEditor=async()=>{
      assert.equal(await button('Save Changes').count(),0);
      assert.equal(await page.getByRole('textbox').count(),0);
      assert.equal(await page.getByText('Private diagnostic',{exact:true}).count(),0);
      assert.equal(await page.getByText('Private wrong-scope marker',{exact:true}).count(),0);
    };
    const form=async id=>{
      await button('Save Changes').waitFor();
      const input=page.locator('input[value="Synthetic Pharmacy '+id+'"]');
      await input.waitFor();
      await page.getByText(/Changes to the address or opening hours will notify booked workers/).waitFor();
    };
    if (scenario==='healthy') {
      await form(12);
      assert.deepEqual(await calls(),[read(),read(),impact()]);
      await capture('confirmed');
    } else if (scenario==='temporary' || scenario==='mismatch') {
      await button('Try again').waitFor(); await noEditor();
      await fits(button('Try again')); await fits(button('Back to pharmacies'));
      assert.deepEqual(await calls(),[read()]);
      await capture('unavailable');
      await press(button('Try again')); await form(12);
      assert.deepEqual(await calls(),[read(),read(),read(),impact()]);
      await capture('confirmed');
    } else if (['false-flag','denied','not-found','missing'].includes(scenario)) {
      await button('Back to pharmacies').waitFor(); await noEditor();
      assert.equal(await button('Try again').count(),0);
      assert.deepEqual(await calls(),scenario==='missing'?[]:[read()]);
      await press(button('Back to pharmacies'));
      await page.waitForURL(base+family);
      if (role==='owner') await page.getByText('Synthetic Pharmacy 12',{exact:true}).waitFor();
    } else if (scenario==='missing-flag' || scenario==='null-data') {
      await button('Try again').waitFor(); await noEditor();
      assert.deepEqual(await calls(),[read()]);
    } else if (scenario==='scope' || scenario==='account') {
      await page.waitForFunction(()=>window.pharmacyCalls.length===1);
      await noEditor();
      if (scenario==='scope') {
        await page.evaluate(()=>window.switchPharmacy()); await form(28);
        await page.evaluate(()=>window.releasePharmacy());
        assert.deepEqual(await calls(),[read(),read(28),read(28),impact(28)]);
        assert.equal(await page.locator('input[value="Synthetic Pharmacy 12"]').count(),0);
      } else {
        await page.evaluate(()=>window.switchAccount()); await button('Back to pharmacies').waitFor();
        await page.evaluate(()=>window.releasePharmacy()); await noEditor();
        assert.deepEqual(await calls(),[read(),read(12,88)]);
      }
    } else if (scenario==='expired' || scenario==='guest') {
      await button('Sign in').waitFor(); await noEditor();
      assert.deepEqual(await calls(),scenario==='expired'?[read()]:[]);
      await press(button('Sign in'));
      await page.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('returnTo')===path);
      assert.equal(await page.evaluate(()=>window.fixtureReturn()),path);
    } else if (scenario==='add') {
      await button('Cancel').waitFor();
      assert.equal(await button('Save Changes').count(),0);
      const name=page.locator('input').first();
      await name.waitFor();
      assert.equal(await name.inputValue(),'');
      await press(button('Cancel'));
      await page.waitForURL(base+family);
      if (role==='owner') await page.getByText('Synthetic Pharmacy 12',{exact:true}).waitFor();
    }
    assert.deepEqual(remote,[]);
    assert.deepEqual(pageErrors,[]);
    assert.deepEqual(await page.evaluate(()=>window.pharmacyUnexpected),[]);
    if(scenario==='add') assert.equal((await calls()).filter(c=>c[1]==='pharmacies'||c[1]==='booking-impact').length,0);
    console.log('PASS',path,scenario,'320px/140%',JSON.stringify(await calls()));
    await page.close();
  }
} catch (error) { console.error(stage,logs); throw error; }
finally { await browser?.close(); server.kill(); }
