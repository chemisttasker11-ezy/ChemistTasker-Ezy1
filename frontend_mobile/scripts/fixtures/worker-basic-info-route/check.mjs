import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const legacy = process.argv.includes('--legacy-pharmacist');
const base = 'http://127.0.0.1:' + (process.env.CT_WORKER_BASIC_PORT ?? '5683');
const evidence = process.env.CT_WORKER_BASIC_EVIDENCE;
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
  const cases = legacy ? [['pharmacist','temporary',320,1.4]] : [['pharmacist','healthy',390,1], ['otherstaff','healthy',390,1], ['pharmacist','switch',390,1], ['otherstaff','denied',320,2],
    ...(baseline ? [] : [['pharmacist','temporary',320,2], ['otherstaff','late',390,1], ['pharmacist','empty',390,1], ['otherstaff','invalid',390,1]])];
  for (const [role,scenario,width,scale] of cases.filter(row => !process.env.CT_WORKER_BASIC_CASE || row[1] === process.env.CT_WORKER_BASIC_CASE)) {
    const page = await browser.newPage({ viewport:{ width,height:900 }, reducedMotion:'reduce' });
    const errors=[], remote=[];
    page.setDefaultTimeout(17000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    await page.goto(base+'/'+role+(legacy?'/onboarding':'/profile-basic-info')+'?scenario='+scenario+'&scale='+scale+(legacy?'&retired=fixture-only':''),{waitUntil:'domcontentloaded',timeout:45000});
    if (legacy) {
      await page.waitForURL(url=>url.pathname==='/pharmacist/profile-basic-info');
      assert.equal(new URL(page.url()).searchParams.has('retired'),false);
    }
    const readIds = () => page.evaluate(()=>window.calls.map(c=>c.id));
    const waitReads = n => page.waitForFunction(n=>window.calls.length===n,n);
    const verifiedFirst = page.locator('input').filter({visible:true});
    const value = text => page.locator('input').evaluateAll((nodes,text)=>nodes.some(n=>n.value===text),text);
    const waitValue = text => page.waitForFunction(text=>[...document.querySelectorAll('input')].some(n=>n.value===text),text);
    const isLocked = text => page.locator('input').evaluateAll((nodes,text)=>nodes.find(n=>n.value===text)?.readOnly,text);
    const button = name => page.getByRole('button',{name,exact:true});
    const noForm = async () => {
      assert.equal(await verifiedFirst.count(),0);
      assert.equal(await button('Save').count(),0);
      assert.equal(await button('Submit & Verify Basic').count(),0);
    };
    const press = async action => { await action.focus(); await page.keyboard.press('Enter'); };
    const fits = async action => {
      const box = await action.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width+1 && box.height >= 44, JSON.stringify(box));
    };
    const frame = async suffix => {
      if (!evidence) return;
      await page.evaluate(()=>document.fonts.ready);
      await delay(400);
      await page.screenshot({path:resolve(evidence,role+'-'+scenario+'-'+suffix+'.png'),animations:'disabled'});
    };
    if (scenario==='healthy') {
      await waitValue('synthetic-first');
      assert.equal(await isLocked('Fixture First'),true);
      await button('Save').waitFor();
      assert.equal(await button('Submit & Verify Basic').isEnabled(),role==='otherstaff');
      assert.deepEqual(await readIds(),[77]); await frame('form');
    } else if(scenario==='denied') {
      const action = button(baseline?'Try again':'Back to profile');
      await action.waitFor(); await noForm(); await fits(action); await frame('recovery');
      if(!baseline) {
        assert.equal(await page.getByText('Synthetic private server detail',{exact:true}).count(),0);
        assert.equal(await button('Try again').count(),0);
        await press(action);
        await page.getByText('Fixture navigation destination: /'+role+'/profile',{exact:true}).waitFor();
      }
      assert.deepEqual(await readIds(),[77]);
    } else if(scenario==='switch' || scenario==='late') {
      if (scenario==='switch') {
        await waitValue('synthetic-first');
        await page.locator('input').filter({visible:true}).nth(2).fill('synthetic-unsaved-draft');
        assert.equal(await value('synthetic-unsaved-draft'),true);
      } else await waitReads(1);
      await page.evaluate(()=>window.beginRoleSwitch());
      if (baseline) {
        assert.equal(await value('synthetic-unsaved-draft'),true);
        await frame('changing-account');
      } else {
        await noForm(); await frame('changing-account');
        await page.evaluate(()=>window.finishRoleSwitch());
        await waitValue('synthetic-second');
        await page.evaluate(()=>window.releaseBasicRead());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await isLocked('Fixture Second'),false);
        assert.equal(await value('synthetic-first'),false);
        assert.equal(await value('synthetic-unsaved-draft'),false);
        assert.deepEqual(await readIds(),[77,88]);
      }
    } else if(scenario==='temporary' || scenario==='invalid') {
      const retry = button('Try again');
      await retry.waitFor(); await noForm(); await fits(retry); await fits(button('Back to profile'));
      assert.equal(await page.getByText('Synthetic private server detail',{exact:true}).count(),0);
      await frame('recovery'); await press(retry);
      if(scenario==='temporary') {
        await page.keyboard.press('Enter'); await waitReads(2); await noForm();
        await page.evaluate(()=>window.releaseBasicRead());
      }
      await waitValue('synthetic-first');
      assert.deepEqual(await readIds(),[77,77]);
    } else {
      await button('Save').waitFor();
      assert.ok(await verifiedFirst.count()>0);
      assert.deepEqual(await readIds(),[77]);
    }
    const calls = await page.evaluate(()=>window.calls);
    assert.ok(calls.every(c=>c.method==='GET' && c.authorised && c.path==='/api/v1/'+role+'/onboarding/me/'));
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.deepEqual(remote,[]); assert.deepEqual(errors,[]);
    console.log('PASS',legacy?'exact /pharmacist/onboarding redirect':baseline?'baseline':'candidate',role,scenario,width,scale);
    await page.close();
  }
} catch(error) { console.error(logs); throw error; } finally { await browser?.close(); server.kill(); }
