import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const port = Number(process.env.CT_MEMBERSHIP_PORT ?? 5664);
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_MEMBERSHIP_EVIDENCE;
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-16000); });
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
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, args: ['--disable-gpu','--disable-dev-shm-usage'] });
  const cases = [
    ['explorer','healthy',390], ['otherstaff','healthy',390], ['pharmacist','healthy',390],
    ['explorer','temporary',320], ['otherstaff','partial',390], ['pharmacist','denied',390],
    ['otherstaff','switch',390], ['explorer','hold-old',390], ['pharmacist','expired',390],
    ['explorer','empty',390], ['otherstaff','malformed',390],
  ];
  for (const [role,scenario,width] of cases.filter(row => (!baseline || ['healthy','switch','denied'].includes(row[1]))
      && (!process.env.CT_MEMBERSHIP_CASE || [row[1],row[0]+':'+row[1]].includes(process.env.CT_MEMBERSHIP_CASE)))) {
    const page = await browser.newPage({ viewport:{width,height:900},reducedMotion:'reduce' });
    const remote = [], errors = [];
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    await page.goto(base+'/'+role+'/memberships?scenario='+scenario+'&scale='+(width===320?1.5:1), {waitUntil:'domcontentloaded',timeout:45000});
    const get = name => page.getByText(name,{exact:true});
    const button = name => page.getByRole('button',{name,exact:true});
    const first = kind => get('Synthetic first '+kind+' pharmacy');
    const second = kind => get('Synthetic second '+kind+' pharmacy');
    const noActions = async () => {
      for(const name of ['Accept','Reject','Accept admin access','Decline','Quit membership','Apply to join']) assert.equal(await button(name).count(),0);
    };
    const absent = async kind => { assert.equal(await first(kind).count(),0); };
    const capture = async suffix => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready); await delay(450);
      if (scenario==='healthy') await page.evaluate(() => document.activeElement?.blur?.());
      await page.screenshot({path:resolve(evidence,role+'-'+scenario+'-'+suffix+'.png'),animations:'disabled'});
    };
    const press = async loc => { await loc.focus(); await page.keyboard.press('Enter'); };
    const waitCalls = (n,actor) => page.waitForFunction(({n,actor})=>window.membershipCalls?.filter(c=>!actor||c.actor===actor).length===n,{n,actor});
    const rolesReadFor = async actor => {
      const hits = await page.evaluate(actor => window.membershipCalls.filter(c=>c.actor===actor),actor);
      assert.deepEqual(hits.map(c=>c.path).sort(), ['/api/v1/my-memberships/','/api/v1/pharmacy-admins/my-pending-invitations/']);
    };
    if (scenario==='healthy') {
      await first('member').waitFor(); await first('admin').waitFor();
      assert.equal(await button('Accept').count(),0);
      assert.equal(await button('Accept admin access').count(),1);
      assert.equal(await button('Quit membership').count(),1);
      await rolesReadFor(77); await capture('form');
    } else if (baseline && scenario==='switch') {
      await first('member').waitFor(); await first('admin').waitFor();
      await page.evaluate(()=>window.beginMembershipSwitch());
      assert.equal(await first('member').isVisible(),true);
      assert.equal(await button('Accept admin access').isVisible(),true);
      await capture('before-identity-stale');
    } else if (baseline && scenario==='denied') {
      await button('Retry').waitFor();
      assert.equal(await button('Back to profile').count(),0);
      await capture('denied-retry');
    } else if (scenario==='switch' || scenario==='hold-old') {
      if (scenario==='switch') { await first('member').waitFor(); await first('admin').waitFor(); }
      else await waitCalls(2,77);
      await page.evaluate(()=>window.beginMembershipSwitch());
      await get('Loading memberships...').waitFor();
      for(const kind of ['member','pending','admin']) await absent(kind);
      await noActions();
      if (scenario==='switch') await capture('before-identity-stale');
      await page.evaluate(()=>window.commitMembershipSwitch());
      await second('member').waitFor(); await second('admin').waitFor();
      if (scenario==='hold-old') await page.evaluate(()=>window.releaseOldMembership());
      await rolesReadFor(88);
      for(const kind of ['member','pending','admin']) await absent(kind);
    } else if (scenario==='temporary' || scenario==='malformed') {
      await get('Could not load your memberships. Try again to see your pharmacies.').waitFor();
      await noActions();
      assert.equal(await get('No memberships yet').count(),0);
      const retry = button('Retry'), box = await retry.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=width+1 && box.height>=44, JSON.stringify(box));
      await capture('recovery'); await press(retry);
      await waitCalls(4,77);
      if(scenario==='temporary') { await noActions(); assert.equal(await retry.count(),0); await page.evaluate(()=>window.releaseMembershipRetry()); }
      await first('member').waitFor();
    } else if (scenario==='partial') {
      await first('member').waitFor(); await first('pending').waitFor(); await absent('admin');
      assert.equal(await button('Accept').count(),0);
      assert.equal(await button('Reject').count(),0);
      assert.equal(await button('Accept admin access').count(),0);
      await press(button('Retry')); await waitCalls(4,77); await first('admin').waitFor();
      assert.equal(await button('Accept').count(),0);
      assert.equal(await button('Accept admin access').count(),1);
    } else if (scenario==='denied' || scenario==='expired') {
      const expired = scenario==='expired';
      await button(expired?'Sign in':'Back to profile').waitFor();
      assert.equal(await button('Retry').count(),0);
      await noActions();
      assert.equal(await get('Internal fixture diagnostic').count(),0);
      if (!expired) await capture('denied-retry');
      await press(button(expired?'Sign in':'Back to profile'));
      await get('Fixture navigation destination: '+(expired?'/login':'/'+role+'/profile')).waitFor();
      if (expired) {
        assert.equal(new URL(page.url()).searchParams.get('sessionEnded'),'1');
        assert.equal(await page.evaluate(()=>window.membershipLoginReturn()),'/'+role+'/memberships');
      }
    } else if (scenario==='empty') {
      await get('No memberships yet').waitFor(); await noActions(); await rolesReadFor(77);
    }
    assert.deepEqual(await page.evaluate(()=>window.membershipUnexpected),[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',baseline?'baseline':'candidate',role,scenario,width);
    await page.close();
  }
} catch(error) { console.error(logs); throw error; } finally { await browser?.close(); server.kill(); }
