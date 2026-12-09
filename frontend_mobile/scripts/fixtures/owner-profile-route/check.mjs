import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const port = Number(process.env.CT_OWNER_PROFILE_PORT ?? 5698);
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_OWNER_PROFILE_EVIDENCE;
const selected = process.env.CT_OWNER_PROFILE_CASE;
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
  const profile = '/owner/profile';
  const detail = '/owner/profile-detail';
  const cases = [
    [profile,'profile-retry'],[profile,'profile-malformed'],[profile,'profile-switch'],[profile,'profile-expired'],
    [detail,'detail-retry'],[detail,'detail-denied'],[detail,'detail-switch'],
  ];
  for (const [path,scenario] of cases.filter(row => !selected || row[1] === selected)) {
    stage=scenario+':'+path;
    const page=await browser.newPage({ viewport:{width:320,height:900}, reducedMotion:'reduce' });
    const pageErrors=[],remote=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => { pageErrors.push(error.message);console.error(error.stack); });
    await page.route('**/*',route=>new URL(route.request().url()).origin===base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    await page.goto(base+path+'?scenario='+scenario+'&scale=1.4',{waitUntil:'domcontentloaded',timeout:45000});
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
    const reads=()=>page.evaluate(()=>window.profileCalls);
    const read=(actor=77)=>['GET','/api/v1/owner/onboarding/me/','',actor];
    const billing=(actor=77)=>['GET','/api/v1/billing/subscription/','',actor];
    const field=name=>page.getByRole('textbox',{name:new RegExp('^'+name)});
    const noForm=async()=>{
      assert.equal(await page.getByRole('textbox').count(),0);
      assert.equal(await button('Save').count(),0);
      assert.equal(await page.getByText('Profile Detail',{exact:true}).count(),0);
      assert.equal(await page.getByText('Private diagnostic marker',{exact:false}).count(),0);
    };
    if (scenario.endsWith('-retry') || scenario==='profile-malformed') {
      const retry=button('Try again');
      await retry.waitFor();
      await page.getByText(path===detail?'Couldn’t load your profile details':'Couldn’t load your profile',{exact:true}).waitFor();
      await noForm(); await fits(retry);
      await fits(button(path===detail?'Back to profile':'Back to dashboard'));
      assert.deepEqual(await reads(), [read()]);
      await capture('retry');
      await press(retry);
      if (path===detail) {
        await field('Username').waitFor();
        assert.equal(await field('Username').inputValue(),'fixture-owner');
        assert.equal(await field('First Name').isEditable(), false);
        await field('Username').fill('unsaved-profile');
        assert.equal(await field('Username').inputValue(),'unsaved-profile');
        assert.deepEqual(await reads(),[read(),read()]);
      } else {
        await page.getByText('Fixture Owner',{exact:true}).waitFor();
        for (const name of ['Terms of Service','Privacy Policy']) {
          const label = page.getByText(name,{exact:true});
          assert.ok(await label.evaluate(node => {
            const range=document.createRange();
            range.selectNodeContents(node);
            const rect=node.getBoundingClientRect();
            return [...range.getClientRects()].every(part=>part.right<=rect.right+1 && part.bottom<=rect.bottom+1);
          }), name+' stays within its visible label at larger text');
        }
        await page.getByText(scenario==='profile-malformed'?'View subscription and seats.':'Active with 17 seats (12 extra).',{exact:true}).waitFor();
        assert.deepEqual(await reads(),[read(),read(),billing()]);
        if (scenario==='profile-retry') {
          await press(page.getByRole('button',{name:/Profile Detail/}));
          await page.waitForURL(url=>url.pathname===detail);
          await field('Username').waitFor();
          assert.equal(await field('Username').inputValue(),'fixture-owner');
          assert.deepEqual(await reads(),[read(),read(),billing(),read()]);
        }
      }
      await capture('confirmed');
    } else if (scenario==='detail-switch' || scenario==='profile-switch') {
      await page.waitForFunction(n=>window.profileCalls.length===n, path===detail?1:2);
      if (path===detail) await noForm();
      else await page.getByText('Fixture Owner',{exact:true}).waitFor();
      await page.evaluate(()=>window.switchOwner());
      if (path===detail) {
        await field('Username').waitFor();
        assert.equal(await field('Username').inputValue(),'second-owner');
      } else await page.getByText('Active with 8 seats (3 extra).',{exact:true}).waitFor();
      await page.evaluate(()=>window.releaseOwnerProfileRead());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      if (path===detail) assert.equal(await field('Username').inputValue(),'second-owner');
      else assert.equal(await page.getByText('Active with 17 seats (12 extra).',{exact:true}).count(),0);
      assert.equal(await page.getByText('Fixture Owner',{exact:true}).count(),0);
      assert.deepEqual(await reads(),path===detail?[read(),read(88)]:[read(),billing(),read(88),billing(88)]);
    } else if (scenario==='detail-denied') {
      const back=button('Back to profile');
      await page.getByText('Owner profile unavailable',{exact:true}).waitFor();
      await noForm(); await fits(back);
      assert.equal(await button('Try again').count(),0);
      await press(back);
      await page.waitForURL(url=>url.pathname===profile);
      await page.getByText('Fixture Owner',{exact:true}).waitFor();
      await page.getByText('Active with 17 seats (12 extra).',{exact:true}).waitFor();
      assert.deepEqual(await reads(),[read(),read(),billing()]);
    } else {
      await noForm();
      const signIn=button('Sign in');
      await signIn.waitFor();await fits(signIn);await press(signIn);
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),['/login']);
      assert.deepEqual(await reads(),[read()]);
    }
    assert.deepEqual(await page.evaluate(()=>window.profileUnexpected),[]);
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
