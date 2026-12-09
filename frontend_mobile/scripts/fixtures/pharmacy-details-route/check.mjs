import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const roleBadges = process.argv.includes('--role-badges');
const originalBadges = process.argv.includes('--original-badges');
const port = Number(process.env.CT_PHARMACY_PORT ?? 5658);
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_PHARMACY_EVIDENCE;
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
  const roles = ['admin', 'owner', 'organization'];
  const teamKinds = ['staff', 'locums'];
  const ownerIndex = process.argv.includes('--owner-team-index');
  const ownerLegacy = process.argv.includes('--owner-legacy');
  const cases = ownerLegacy ? [['owner','list-count',320,'']] : ownerIndex ? teamKinds.flatMap(team=>[
    ['owner','owner-team-retry',320,12,team], ['owner','owner-team-no-scope',390,'',team],
  ]) : (process.argv.includes('--toolbar') || roleBadges) ? roles.flatMap(role=>teamKinds.flatMap(team=>
    [320,390].map(width=>[role,'members-toolbar',width,12,team]))) : process.argv.includes('--members') ? [
    ...roles.flatMap(role=>teamKinds.map(team=>[role,'members-retry',320,12,team])),
    ...(baseline ? roles.flatMap(role=>teamKinds.map(team=>[role,'members-healthy',320,12,team])) : []),
    ['admin','members-scope',390,12,'staff'], ['owner','members-account',390,12,'staff'],
    ['organization','members-denied',320,12,'locums'], ['admin','members-expired',320,12,'locums'],
    ['owner','members-empty',390,12,'locums'], ['owner','members-guest',320,12,'staff'],
  ] : process.argv.includes('--lists') ? [['admin','list-recovery',320,''],['owner','list-count',390,'']] : [
    ['owner', 'healthy', 390, 12], ['organization', 'healthy', 390, 28], ['admin', 'healthy', 390, 12],
    ['owner', 'temporary', 320, 12], ['organization','scope-race',390,12], ['admin','denied',390,12],
    ['admin','account',390,12], ['owner','mismatch',390,12], ['organization','missing',390,'missing'],
  ];
  for (const [role, scenario, width, id, team] of cases.filter(row => (!baseline || ['members-retry','members-healthy','members-toolbar','healthy','temporary','scope-race','list-recovery','list-count'].includes(row[1]))
      && (!process.env.CT_PHARMACY_CASE || [row[1], row[0]+':'+row[1], row[0]+':'+row[4]+':'+row[1]].includes(process.env.CT_PHARMACY_CASE)))) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const errors = [], remote = [], consoleErrors = [];
    const scale = width === 320 ? (team || ownerLegacy || scenario === 'list-recovery' ? 1.4 : 1.5) : 1;
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()),route.abort()));
    await page.goto(base + (ownerLegacy ? '/owner/pharmacy' : ownerIndex ? '/owner/'+team : '/' + role + '/pharmacies' + (id === '' ? '' : '/' + id) + (team ? '/' + team : '')) + '?scenario=' + scenario + '&scale=' + scale,
      { waitUntil: 'domcontentloaded', timeout: 45000 });
    const capture = async suffix => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await delay(450);
      if (scenario === 'healthy' || suffix.startsWith('healthy')) await page.evaluate(() => document.activeElement?.blur?.());
      await page.screenshot({ path: resolve(evidence, role + (team ? '-' + team : '') + '-' + scenario + '-' + suffix + '.png'), animations: 'disabled' });
    };
    const get = name => page.getByText(name, { exact: true });
    const values = () => page.evaluate(() => window.pharmacyCalls);
    const waitCalls = (n, pharmacy, actor) => page.waitForFunction(({n, pharmacy, actor}) =>
      window.pharmacyCalls?.filter(c => c.endpoint === 'pharmacies' && c.pharmacy===pharmacy && (!actor || c.actor===actor)).length===n,
      {n,pharmacy,actor});
    const retryButton = page.getByRole('button',{name:'Try again',exact:true});
    const press = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const staff = (n) => page.getByRole('radio',{ name: 'Staff ('+n+')', exact:true });
    const noOverview = async () => {
      assert.equal(await get('Staff Request Publishing').count(),0);
      assert.equal(await page.getByRole('button',{name:'Edit details'}).count(),0);
    };
    const leave = async () => {
      await press(page.getByRole('button',{name:'Back to pharmacies',exact:true}));
      await get('Fixture navigation destination: /'+role+'/pharmacies').waitFor();
    };
    const teamCalls = () => page.evaluate(() => window.pharmacyCalls.filter(c=>c.endpoint==='memberships').map(c=>[c.method,c.endpoint,c.pharmacy,c.actor,c.authorised]));
    const countTeam = async n => page.waitForFunction(n=>window.pharmacyCalls?.filter(c=>c.endpoint==='memberships').length===n,n);
    const inTeam = (pharmacy) => get('Synthetic ' + (team==='locums' && role!=='admin' ? 'Locum' : 'Staff') + ' ' + pharmacy);
    const noRow = async pharmacy => assert.equal(await page.getByText(new RegExp('Synthetic (Staff|Locum) '+pharmacy)).count(),0);
    if (ownerIndex) {
      const action=page.getByRole('button',{name:team==='staff'?'Invite Staff':'Invite Locum',exact:true});
      if (scenario==='owner-team-retry') {
        const status=page.getByRole('alert').filter({hasText:'We couldn’t load '+team});
        await status.waitFor();
        assert.equal(await action.count(),0);
        assert.deepEqual(await teamCalls(),[['GET','memberships',12,77,true]]);
        const bounds=await retryButton.boundingBox();
        assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width+1);
        await press(retryButton);
        await countTeam(2);
        assert.equal(await action.count(),0);
        await page.evaluate(()=>window.releasePharmacyRetry());
        await inTeam(12).waitFor();
        await action.waitFor();
        const unexpectedRole = await get('Synthetic '+(team==='staff'?'Locum':'Staff')+' 12').count();
        assert.equal(unexpectedRole,0);
        assert.deepEqual(await teamCalls(),Array(2).fill(['GET','memberships',12,77,true]));
      } else {
        await get('Choose a pharmacy to view '+team+'.').waitFor();
        assert.equal(await action.count(),0);
        assert.equal(await retryButton.count(),0);
        assert.deepEqual(await values(),[]);
        await press(page.getByRole('button',{name:'My pharmacies',exact:true}));
        await page.waitForURL(url=>url.pathname==='/owner/pharmacies');
        await get('Banksia Pharmacy').waitFor();
      }
      await capture('owner-team-index');
    } else if (scenario==='members-toolbar') {
      await inTeam(12).waitFor();
      await page.evaluate(() => document.fonts.ready);
      const invite = page.getByRole('button', {name: role==='admin' || team==='staff' ? 'Invite Staff' : 'Invite Locum', exact:true});
      const generate = page.getByRole('button', {name:'Generate Link', exact:true});
      const first = await invite.boundingBox();
      const second = await generate.boundingBox();
      const fits = bounds => Boolean(bounds && bounds.x>=0 && bounds.x+bounds.width<=width+1);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(fits(first), JSON.stringify(first));
      assert.ok(second, 'Generate Link button is present');
      if (baseline && width===320) {
        assert.ok(!fits(second) && scrollWidth>width+1, JSON.stringify({second,scrollWidth}));
      } else {
        assert.ok(fits(second) && scrollWidth<=width+1, JSON.stringify({second,scrollWidth}));
        if (width===320) assert.ok(second.y>=first.y+first.height, JSON.stringify({first,second}));
        else assert.ok(Math.abs(first.y-second.y)<=2, JSON.stringify({first,second}));
      }
      if (roleBadges) {
        const roleLabel = team === 'staff' ? 'ASSISTANT' : 'PHARMACIST';
        const badge = get(roleLabel).first();
        await badge.waitFor();
        const {foreground, fill} = await badge.evaluate(node => {
          const foreground = getComputedStyle(node).color;
          for (let parent = node; parent; parent = parent.parentElement) {
            const fill = getComputedStyle(parent).backgroundColor;
            if (fill !== 'rgba(0, 0, 0, 0)' && fill !== 'transparent') return {foreground, fill};
          }
          throw new Error('Role badge fill must be visible');
        });
        const luminance = rgb => {
          const channels = rgb.match(/\d+/g).slice(0,3).map(Number).map(x => x/255);
          return channels.map(x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4)
            .reduce((sum, x, i) => sum + x*[0.2126,0.7152,0.0722][i], 0);
        };
        const [low, high] = [luminance(foreground), luminance(fill)].sort((a,b) => a-b);
        const ratio = (high+0.05)/(low+0.05);
        assert.equal(fill, team === 'staff' ? 'rgb(138, 75, 0)' : 'rgb(23, 102, 58)');
        assert.ok(originalBadges ? ratio < 4.5 : ratio >= 4.5, JSON.stringify({role,team,foreground,fill,ratio}));
        if (!originalBadges) assert.equal(foreground, 'rgb(255, 255, 255)');
        console.log('BADGE', role, team, width, roleLabel, ratio.toFixed(2));
      }
      assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true]]);
      await capture('healthy-' + width);

    } else if (scenario==='members-healthy') {
      await inTeam(12).waitFor();
      assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true]]);
      await capture('healthy');
    } else if (scenario==='members-retry') {
      if (baseline) {
        await get(role==='admin' ? 'Failed to load ' + team : 'Unable to load team').waitFor();
        assert.equal(await retryButton.count(),0);
        assert.equal(await page.getByRole('button',{name:'Retry',exact:true}).count(),role==='admin' ? 0 : 1);
        await capture('original-outage');
      } else {
        await get('Could not load this team').waitFor();
        const box = await retryButton.boundingBox();
        assert.ok(box && box.height>=44 && box.x>=0 && box.x+box.width<=width+1, JSON.stringify(box));
        assert.equal(await get('Private diagnostics').count(),0);
        await noRow(12);
        assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true]]);
        assert.equal((await values()).length,1);
        await capture('outage');
        await press(retryButton);
        await countTeam(2);
        await page.keyboard.press('Enter');
        await noRow(12);
        assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true],['GET','memberships',12,77,true]]);
        assert.equal(await page.getByRole('progressbar',{name: team==='staff' ? 'Loading staff' : 'Loading locums'}).count(),1);
        await page.evaluate(()=>window.releasePharmacyRetry());
        await inTeam(12).waitFor();
        if (role!=='admin') assert.equal(await get('Synthetic ' + (team==='locums' ? 'Staff' : 'Locum') + ' 12').count(),0);
        assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true],['GET','memberships',12,77,true]]);
        await capture('healthy');
      }
    } else if (scenario==='members-scope') {
      await countTeam(1);
      await page.evaluate(() => window.visitFixturePharmacy(28));
      await inTeam(28).waitFor();
      await page.evaluate(() => window.releaseOldPharmacy());
      await delay(200);
      await noRow(12);
      assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true],['GET','memberships',28,77,true]]);
    } else if (scenario==='members-account') {
      await countTeam(1);
      await page.evaluate(() => window.beginPharmacySwitch());
      await noRow(12);
      await page.evaluate(() => window.commitPharmacySwitch());
      await get('Team unavailable').waitFor();
      await page.evaluate(() => window.releaseOldPharmacy());
      await delay(200);
      await noRow(12);
      assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true],['GET','memberships',12,88,true]]);
    } else if (scenario==='members-denied' || scenario==='members-expired') {
      await get(scenario==='members-denied' ? 'Team unavailable' : 'Sign in to view this team').waitFor();
      await noRow(12);
      assert.equal(await get('Private diagnostics').count(),0);
      assert.equal(await retryButton.count(),0);
      if (scenario==='members-denied') {
        await leave();
      } else {
        await press(page.getByRole('button',{name:'Sign in',exact:true}));
        const path = new URL(page.url());
        assert.equal(path.pathname,'/login');
        assert.equal(path.searchParams.get('returnTo'),'/admin/pharmacies/12/locums');
        assert.equal(await page.evaluate(()=>window.sanitizedTeamReturn()),'/admin/pharmacies/12/locums');
      }
      assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true]]);
    } else if (scenario==='members-guest') {
      await get('Sign in to view this team').waitFor();
      assert.equal(await get('Your session has ended.').count(),0);
      await press(page.getByRole('button',{name:'Sign in',exact:true}));
      assert.equal(new URL(page.url()).searchParams.has('sessionEnded'),false);
      assert.equal(await page.evaluate(()=>window.sanitizedTeamReturn()),'/owner/pharmacies/12/staff');
      assert.deepEqual(await teamCalls(),[]);
    } else if (scenario==='members-empty') {
      await get('No locums yet. Use "Invite Locum" to add members.').waitFor();
      await noRow(12);
      assert.equal(await retryButton.count(),0);
      assert.deepEqual(await teamCalls(), [['GET','memberships',12,77,true]]);
    } else if (scenario==='list-recovery') {
      const button = page.getByRole('button',{name:'Try again',exact:true});
      if (baseline) {
        await get('No pharmacies yet').waitFor();
        assert.equal(await button.count(),0);
        await capture('false-empty');
      } else {
        await get('We couldn’t load your pharmacies').waitFor();
        assert.equal(await get('No pharmacies yet').count(),0);
        assert.equal(await get('Banksia Pharmacy').count(),0);
        const box = await button.boundingBox();
        assert.ok(box && box.height>=44 && box.x>=0 && box.x+box.width<=width+1, JSON.stringify(box));
        await capture('retry');
        await press(button);
        await page.waitForFunction(() => window.pharmacyCalls?.filter(c=>c.endpoint==='pharmacies').length===2);
        assert.equal(await get('No pharmacies yet').count(),0);
        await page.evaluate(() => window.releasePharmacyListRetry());
        await get('Banksia Pharmacy').waitFor();
        await get('Staff: 1').waitFor();
        assert.ok((await values()).filter(c=>['memberships','pharmacy-admins'].includes(c.endpoint)).every(c=>c.pharmacy===12));
        assert.equal((await values()).filter(c=>c.endpoint==='pharmacies').length,2);
      }
    } else if (scenario==='list-count') {
      const button = page.getByRole('button',{name:'Retry staff count for Banksia Pharmacy',exact:true});
      await get('Banksia Pharmacy').waitFor();
      await page.getByRole('button',{name:'Open',exact:true}).waitFor();
      if (baseline) {
        assert.equal(await get('Staff count unavailable').count(),0);
        assert.equal(await button.count(),0);
        await capture('silent-count');
      } else {
        await get('Staff count unavailable').waitFor();
        assert.equal(await get('Staff: 0').count(),0);
        await capture('unavailable-count');
        await press(button);
        await page.waitForFunction(() => window.pharmacyCalls?.filter(c=>c.endpoint==='memberships').length===2);
        await get('Checking staff count…').waitFor();
        await page.evaluate(() => window.releasePharmacyListRetry());
        await get('Staff: 1').waitFor();
        assert.equal(await get('Staff count unavailable').count(),0);
        const calls = await values();
        if (ownerLegacy) {
          assert.equal(await get('Owner - Pharmacy').count(),0);
          assert.equal(await page.getByRole('button',{name:'Add Pharmacy',exact:true}).count(),1);
          const textFits=await get('Banksia Pharmacy').evaluate(node => {
            const content=node.firstChild;
            const [start,end]=[content.textContent.indexOf('Pharmacy'),content.length];
            const range=document.createRange();
            range.setStart(content,start);range.setEnd(content,end);
            const boxes=[...range.getClientRects()].filter(box=>box.width>0);
            return boxes.length===1 && boxes[0].right<=innerWidth;
          });
          assert.ok(textFits,'the pharmacy name must wrap between words, not through Pharmacy');
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
        }
        assert.equal(calls.filter(c=>c.endpoint==='pharmacies').length,1);
        assert.equal(calls.filter(c=>c.endpoint==='pharmacy-claims').length,1);
        assert.deepEqual(calls.filter(c=>c.endpoint==='memberships').map(c=>c.pharmacy),[12,12]);
      }
    } else if (scenario === 'healthy') {
      await get('Staff Request Publishing').waitFor();
      await staff(id===12 ? 1 : 2).waitFor();
      assert.equal(await page.getByRole('button',{name:'Edit details'}).count(),0);
      assert.ok((await values()).some(c => c.endpoint==='memberships' && c.pharmacy===id));
      assert.ok((await values()).some(c => c.endpoint==='pharmacy-admins' && c.pharmacy===id));
      await capture('form');
    } else if (baseline && scenario === 'temporary') {
      await get('Failed to load pharmacy details').waitFor();
      assert.equal(await retryButton.count(),0);
      await capture('dead-end');
    } else if (baseline && scenario === 'scope-race') {
      await waitCalls(1,12);
      await page.evaluate(() => window.visitFixturePharmacy(28));
      await staff(2).waitFor();
      await page.evaluate(() => window.releaseOldPharmacy());
      await staff(1).waitFor();
      await capture('wrong-pharmacy');
    } else if (scenario === 'temporary') {
      await get('Could not load this pharmacy').waitFor(); await noOverview();
      const box=await retryButton.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=width+1 && box.height>=44, JSON.stringify(box));
      await capture('retry');
      await press(retryButton);
      await waitCalls(2,12);
      await noOverview();
      await page.evaluate(() => window.releasePharmacyRetry());
      await staff(1).waitFor();
      assert.equal((await values()).filter(c=>c.endpoint==='pharmacies').length,2);
    } else if (scenario==='scope-race') {
      await waitCalls(1,12);
      await page.evaluate(() => window.visitFixturePharmacy(28));
      await staff(2).waitFor();
      await page.evaluate(() => window.releaseOldPharmacy());
      await waitCalls(1,28);
      assert.equal(await staff(1).count(),0);
      assert.equal(await staff(2).count(),1);
      assert.equal((await values()).filter(c=>c.pharmacy===12 && c.endpoint!=='pharmacies').length,0);
    } else if (scenario==='account') {
      await staff(1).waitFor();
      await page.evaluate(() => window.beginPharmacySwitch());
      await noOverview();
      await page.evaluate(() => window.commitPharmacySwitch());
      await waitCalls(1,12,88);
      await get('Pharmacy unavailable').waitFor();
      await noOverview();
      assert.equal(await retryButton.count(),0);
      await leave();
    } else if (scenario==='denied') {
      await get('Pharmacy unavailable').waitFor(); await noOverview();
      assert.equal(await retryButton.count(),0);
      assert.equal(await get('Private diagnostics').count(),0);
      assert.equal((await values()).filter(c=>c.endpoint!=='pharmacies').length,0);
      await leave();
    } else if (scenario==='mismatch') {
      await get('Could not load this pharmacy').waitFor(); await noOverview();
      await press(retryButton);
      await staff(1).waitFor();
    } else if (scenario==='missing') {
      await get('Pharmacy unavailable').waitFor();
      await noOverview();
      assert.equal((await values()).length,0);
      await leave();
    }
    assert.deepEqual(await page.evaluate(() => window.pharmacyUnexpected), []);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    if (!baseline) assert.deepEqual(consoleErrors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', role, scenario, width, id, team ?? '');
    await page.close();
  }
} catch (error) { console.error(logs); throw error; } finally { await browser?.close(); server.kill(); }
