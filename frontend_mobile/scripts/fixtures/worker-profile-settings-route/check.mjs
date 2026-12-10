import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:' + (process.env.CT_WORKER_SETTINGS_PORT ?? 5743);
const evidence = process.env.CT_WORKER_SETTINGS_EVIDENCE;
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
  const routes = [['otherstaff', 'payment'], ['otherstaff', 'regulatory'], ['pharmacist', 'rate']];
  const cases = [...routes.map(path => [...path, 'temporary']), ['otherstaff','payment','denied'],
    ['otherstaff','payment','signed-out'], ['otherstaff','regulatory','late'],
    ['pharmacist','rate','invalid'], ['pharmacist','rate','late']];
  for (const [role,section,scenario] of cases.filter(entry => !process.env.CT_WORKER_SETTINGS_CASE || entry.join(':').includes(process.env.CT_WORKER_SETTINGS_CASE))) {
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
      const titles = ['How you get paid','Role & qualifications','Rate'];
      for (const title of titles) assert.equal(await page.getByText(title,{exact:true}).count(),0);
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
    const form = async (afterSwitch=false) => {
      if (section==='payment') {
        await page.getByText('How you get paid',{exact:true}).waitFor();
        assert.equal(await button('Save TFN & Super').isEnabled(),false);
      } else if (section==='regulatory') {
        const role = button(afterSwitch ? 'Pharmacy Student' : 'Pharmacy Assistant');
        await role.waitFor();
        assert.equal(await role.isEnabled(),false);
        if(afterSwitch) assert.equal(await button('Pharmacy Assistant').count(),0);
        else {
          const training = page.getByText('Dispensing training',{exact:true});
          await training.waitFor();
          assert.ok(await training.evaluate(label=>label.scrollWidth<=label.clientWidth+1), 'Dispensing training label is not clipped');
          await page.getByText(/^Optional\. Pharmacies see your training/).waitFor();
        }
      } else if (section==='rate') {
        const field = page.getByRole('textbox',{name:'Early Morning (< 8 am)',exact:true});
        await field.waitFor();
        assert.equal(await field.isEditable(),afterSwitch);
      }
    };
    let expectedIds;
    if (scenario==='temporary' || scenario==='invalid') {
      const retry=button('Try again');
      await retry.waitFor();
      const sectionLabel = { payment:'your payment details', regulatory:'your role and qualifications', rate:'your rates' }[section];
      await page.getByText('Couldn’t load '+sectionLabel,{exact:true}).waitFor();
      await noForm(); await fits(retry); await fits(button('Back to profile'));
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
      await form(true);
      await page.evaluate(()=>window.releaseRead());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await form(true);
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
