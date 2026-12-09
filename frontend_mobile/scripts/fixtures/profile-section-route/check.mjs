import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:' + (process.env.CT_PROFILE_SECTION_PORT ?? 5731);
const evidence = process.env.CT_PROFILE_SECTION_EVIDENCE;
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-16000); });
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; ; count++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(base).then(r => r.ok).catch(() => false)) break;
    if (count > 150) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, args:['--disable-dev-shm-usage', '--disable-gpu'] });
  const routes = [
    ['explorer', 'identity'], ['explorer', 'interests'], ['explorer', 'referees'],
    ['otherstaff', 'identity'], ['otherstaff', 'referees'], ['otherstaff', 'skills'],
    ['pharmacist', 'identity'], ['pharmacist', 'referees'], ['pharmacist', 'skills'],
  ];
  const cases = [...routes.map(path => [...path, 'temporary']), ['explorer','referees','denied'],
    ['otherstaff','identity','signed-out'], ['pharmacist','identity','mismatch'],
    ['pharmacist','referees','late'], ['explorer','interests','invalid'], ['otherstaff', 'skills','expired']];
  for (const [role,section,scenario] of cases.filter(entry => !process.env.CT_PROFILE_SECTION_CASE || entry.join(':').includes(process.env.CT_PROFILE_SECTION_CASE))) {
    const page = await browser.newPage({ viewport:{ width:320,height:880 }, reducedMotion:'reduce' });
    const errors=[], remote=[];
    page.setDefaultTimeout(17000);
    page.on('pageerror', error => { errors.push(error.message); console.error('Browser:', error.message); });
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    const path = '/'+role+'/profile-'+section;
    await page.goto(base+path+'?scenario='+scenario+'&scale=1.4',{waitUntil:'domcontentloaded',timeout:45000});
    const button = name => page.getByRole('button',{name,exact:true});
    const waitReads = n => page.waitForFunction(n=>window.calls.length===n,n);
    const noForm = async () => {
      assert.equal(await button('Save').count() + await button('Save Skills').count(),0);
      assert.equal(await page.locator('input:visible').count(),0);
    };
    const press = async action => { await action.focus(); await page.keyboard.press('Enter'); };
    const fits = async action => {
      const box = await action.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 321 && box.height >= 44, JSON.stringify(box));
    };
    const frame = async suffix => {
      if (!evidence) return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(evidence,[role,section,scenario,suffix].join('-')+'.png'),animations:'disabled'});
    };
    const form = async (refName='Synthetic First Reference') => {
      await button(section==='skills'?'Save Skills':'Save').waitFor();
      if (section==='identity') {
        await button('Age Proof Card').waitFor();
        assert.equal(await button('Submit & Verify').isEnabled(),false);
      } else if (section==='referees') {
        const name = page.locator('input').filter({visible:true}).first();
        assert.equal(await name.inputValue(),refName);
        assert.equal(await name.evaluate(input => input.readOnly),true);
        assert.equal(await button('Send / Resend Requests').isEnabled(),false);
      } else if (section==='interests') {
        const interest = page.getByRole('checkbox',{name:'Shadowing'});
        assert.equal(await interest.getAttribute('aria-checked'),'true');
        await interest.focus(); await page.keyboard.press('Space');
        assert.equal(await interest.getAttribute('aria-checked'),'false');
      } else if (section==='skills') {
        const search = page.getByRole('searchbox',{name:'Search skills or software'}).or(page.getByLabel('Search skills or software'));
        await search.fill('zz-no-fixture-match');
        await page.getByText('Nothing matches.',{exact:false}).waitFor();
      }
    };
    let expectedIds;
    if (scenario==='temporary' || scenario==='invalid') {
      const retry=button('Try again');
      await retry.waitFor(); await noForm(); await fits(retry); await fits(button('Back to profile'));
      assert.equal(await page.getByText('Synthetic private server detail',{exact:true}).count(),0);
      await frame('recovery'); await press(retry); await form(); await frame('loaded');
      expectedIds=[77,77];
    } else if (scenario==='denied') {
      const recover=button('Back to profile');
      await recover.waitFor(); await noForm(); await fits(recover); assert.equal(await button('Try again').count(),0);
      await press(recover); await page.waitForURL(base+'/'+role+'/profile');
      expectedIds=[77];
    } else if (scenario==='signed-out' || scenario==='mismatch' || scenario==='expired') {
      const action=button(scenario==='mismatch'?'Go to dashboard':'Sign in');
      await action.waitFor(); await noForm(); await fits(action);
      await press(action);
      await page.waitForURL(url=>scenario==='mismatch'?url.pathname==='/':url.pathname==='/login'&&url.searchParams.get('returnTo')===path);
      expectedIds=scenario==='expired'?[77]:[];
    } else {
      await waitReads(1); await noForm(); await page.evaluate(()=>window.beginRoleSwitch());
      await noForm(); await page.evaluate(()=>window.finishRoleSwitch());
      await form('Synthetic Second Reference');
      await page.evaluate(()=>window.releaseRead());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await form('Synthetic Second Reference');
      expectedIds=[77,88];
    }
    assert.deepEqual(await page.evaluate(()=>window.calls),expectedIds.map(id=>({method:'GET',path:'/api/v1/'+role+'/onboarding/me/',id,authorised:true})));
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.deepEqual(errors,[]); assert.deepEqual(remote,[]);
    console.log('PASS',path,scenario,320,'140%');
    await page.close();
  }
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
