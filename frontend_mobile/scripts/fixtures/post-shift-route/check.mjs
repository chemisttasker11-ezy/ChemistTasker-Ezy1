import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const modes = process.argv.slice(2);
assert.ok(modes.length <= 1 && modes.every(m => ['--draft', '--review', '--legacy', '--delegated'].includes(m)), 'Use no option, --draft, --review, --legacy or --delegated');
const port = process.env.CT_POST_SHIFT_FIXTURE_PORT ?? '4429';
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_POST_SHIFT_EVIDENCE ? resolve(process.env.CT_POST_SHIFT_EVIDENCE) : undefined;
let serverLogs = '';
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const output of [server.stdout, server.stderr]) output.on('data', text => { serverLogs = (serverLogs + text).slice(-12000); });
let browser;
try {
  for (let attempt = 0; ; attempt++) {
    assert.equal(server.exitCode, null, serverLogs);
    if (await fetch(base).then(res => res.ok).catch(() => false)) break;
    if (attempt >= 100) throw Error('Local fixture did not start: ' + serverLogs);
    await delay(100);
  }
  if (evidence) await mkdir(evidence, {recursive:true});
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH || undefined, headless:true, args: modes.includes('--legacy') ? ['--disable-dev-shm-usage','--renderer-process-limit=1','--disable-gpu'] : [] });
  async function pageFor(route, width, scenario, query='') {
    const page = await browser.newPage({viewport:{width,height:960},reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', error => {errors.push(error.message); console.error(error.stack);});
    const remote = [];
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === base) return route.continue();
      remote.push(route.request().url());
      return route.abort();
    });
    if (scenario === 'review') await page.clock.setFixedTime(new Date('2027-01-15T00:20:00Z'));
    await page.goto(`${base}/${route}?scale=${width===320?1.4:1}&scenario=${scenario}${query}`, {timeout:60000,waitUntil:'domcontentloaded'});
    page.setDefaultTimeout(modes.includes('--legacy') ? 12000 : 25000);
    return {page, async finish() {
      assert.deepEqual(errors, [], 'no errors from mounted route');
      assert.deepEqual(remote, [], 'no production or provider requests');
      assert.deepEqual(await page.evaluate(() => window.unexpected), [], 'only allowed fixture requests');
      await page.close();
    }};
  }
  const getWrites = page => page.evaluate(() => window.calls.filter(call=>call.method !== 'GET'));
  const save = page => page.getByRole('button',{name:'Save private draft',exact:true});
  const input = page => page.getByPlaceholder('For example: busy community pharmacy, Webster packs on Tuesdays.');
  const saved = page => page.getByText('Draft saved privately until you delete it.',{exact:true});
  const frame = async (page, name) => {
    if (!evidence) return;
    await page.evaluate(async()=>{await document.fonts.ready;});
    await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});
  };

  if (modes.includes('--delegated')) {
    const current = {method:'GET',path:'/api/v1/pharmacies/',query:{page:'1'},body:null};
    const calls = page => page.evaluate(() => window.calls);
    const activate = async button => { await button.focus(); await button.press('Enter'); };
    for (const [site,scenario] of [[9,'delegated-read'],[17,'delegated-wrong-scope']]) {
      const {page,finish}=await pageFor('admin/'+site+'/post-shift',320,scenario);
      if (site===9) {
        await page.getByText('Could not load pharmacies',{exact:true}).waitFor();
        assert.equal(await input(page).count(),0);
        assert.equal(await page.getByText('Synthetic private diagnostic',{exact:true}).count(),0);
        assert.deepEqual(await calls(page),[current]);
        await activate(page.getByRole('button',{name:'Try again',exact:true}));
        await page.getByText(/^(Pharmacy: )?Synthetic pharmacy 9$/).first().waitFor().catch(async error => {
          console.error(await page.evaluate(() => ({text:document.body.innerText,calls:window.calls,unexpected:window.unexpected})));
          throw error;
        });
        assert.equal(await page.getByText(/^Pharmacy: Synthetic pharmacy 17$/).count(),0);
        await input(page).fill('Synthetic only: do not save');
        await page.waitForFunction(() => window.calls.some(call => call.path.endsWith('/shift-description-templates/')));
        const observed=await calls(page);
        assert.deepEqual(observed.slice(0,2),[current,current]);
        assert.ok(observed.every(call => call.method==='GET'));
        assert.ok(observed.some(call=>call.query?.pharmacy==='9'));
        assert.equal(await page.evaluate(()=>window.fixtureStorageWrites.length),0);
      } else {
        await page.getByText('No access',{exact:true}).waitFor();
        assert.equal(await input(page).count()+await save(page).count(),0);
        await activate(page.getByRole('button',{name:'Go back',exact:true}));
        assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),['/admin']);
        assert.deepEqual(await calls(page),[]);
      }
      await frame(page,scenario);
      await finish();
      console.log('PASS exact Expo delegated post-shift site',site,scenario);
    }
  }

  if (modes.includes('--legacy')) {
    for (const [scenario, width, site, query] of [
      ['legacy-default',390,7,''], ['legacy-scoped',320,17,'&pharmacy_id=17'],
    ].filter(([profile]) => !process.env.CT_POST_SHIFT_LEGACY_PROFILE || process.env.CT_POST_SHIFT_LEGACY_PROFILE === profile)) {
      const {page,finish} = await pageFor('owner/shifts/create',width,scenario,query);
      await page.waitForURL(url => url.pathname === '/owner/post-shift');
      assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams),
        { ...(site === 17 ? {pharmacyId:'17'} : {}), scenario, scale:width === 320 ? '1.4' : '1' });
      const pharmacyRead = {method:'GET',path:'/api/v1/pharmacies/',query:{page:'1'},body:null};
      const calls = () => page.evaluate(() => window.calls);
      if (site === 17) {
        await page.getByText('Could not load pharmacies',{exact:true}).waitFor();
        assert.equal(await input(page).count(),0);
        assert.deepEqual(await calls(),[pharmacyRead]);
        await frame(page, scenario+'-retry');
        await page.getByRole('button',{name:'Try again',exact:true}).press('Enter');
      }
      await page.getByText('Synthetic pharmacy '+site,{exact:true}).waitFor().catch(async error => {
        console.error(await page.evaluate(() => ({text:document.body.innerText,calls:window.calls,unexpected:window.unexpected})));
        throw error;
      });
      await page.getByText('Create a New Shift',{exact:true}).waitFor();
      await page.getByText('Step 1 of 6',{exact:true}).waitFor();
      await input(page).waitFor();
      assert.equal(await input(page).inputValue(),'');
      assert.equal(await saved(page).count(),0);
      assert.equal(await page.getByRole('button',{name:'Post Shift',exact:true}).count(),0);
      await page.waitForFunction(() => window.calls.some(call => call.path.endsWith('/shift-description-templates/')));
      assert.deepEqual(await calls(), [
        pharmacyRead, ...(site === 17 ? [pharmacyRead] : []),
        {method:'GET',path:'/api/v1/shift-description-templates/',query:{pharmacy:String(site),role_needed:'PHARMACIST'},body:null},
      ]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
      await frame(page, scenario+'-signed-in-entry');
      await finish();
      console.log('PASS legacy Expo /owner/shifts/create → exact existing Post Shift entry',scenario,width,site);
    }
  }
  if (!modes.includes('--review') && !modes.includes('--legacy') && !modes.includes('--delegated')) {
  for (const [who,site,width] of [['owner',7,390],['owner',7,320],['organization',8,390],['admin',9,390]]) {
    const {page,finish} = await pageFor(who+'/post-shift',width,'normal');
    await page.getByText('Pharmacy: Synthetic pharmacy '+site,{exact:true}).waitFor();
    await input(page).fill('Synthetic draft from '+who);
    const box = await save(page).boundingBox();
    assert.ok(box && box.x >= 0 && box.x+box.width <= width+1, 'primary save control fits viewport');
    assert.deepEqual(await getWrites(page), [], 'mount or typing does not save, post or buy');
    await frame(page, who+'-'+width+'-before-save');
    await save(page).click();
    await saved(page).waitFor();
    assert.deepEqual((await getWrites(page)).map(call=>[call.method,call.path,call.body.pharmacy_id,call.body.expected_revision,call.body.payload.description]), [
      ['POST','/api/v1/shift-posting-drafts/',site,0,'Synthetic draft from '+who],
    ]);
    await frame(page, who+'-'+width+'-saved');
    await finish();
    console.log(`PASS /${who}/post-shift ${width}px authorized → private save at the selected pharmacy`);
  }

  for (const [scenario, destination] of [['denied','/admin'],['denied-history','back']]) {
    const {page,finish} = await pageFor('admin/post-shift',320,scenario);
    await page.getByText('No access',{exact:true}).waitFor();
    assert.equal(await save(page).count(),0, 'no draft action for delegated staff without roster capability');
    await page.getByRole('button',{name:'Go back',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[destination]);
    await frame(page,'admin-320-'+scenario);
    assert.deepEqual(await page.evaluate(()=>window.calls),[],'blocked scope reads and writes nothing');
    await finish();
    console.log('PASS /admin/post-shift delegated out of scope → '+destination+', zero API reads or writes');
  }

  {
    const {page,finish} = await pageFor('admin/post-shift',320,'loading');
    await page.getByText('Opening your pharmacy workspace…',{exact:true}).waitFor();
    assert.equal(await save(page).count(),0);
    assert.deepEqual(await page.evaluate(()=>window.calls),[],'pending workspace scope reads and writes nothing');
    await frame(page,'admin-320-loading');
    await page.evaluate(()=>window.completeAdminWorkspace());
    await page.getByText('Pharmacy: Synthetic pharmacy 9',{exact:true}).waitFor();
    assert.equal(await save(page).isEnabled(),true);
    assert.equal((await page.evaluate(()=>window.calls.filter(call=>call.path==='/api/v1/pharmacies/'))).length,1);
    assert.deepEqual(await getWrites(page),[]);
    await finish();
    console.log('PASS /admin/post-shift waits for delegated scope, then reads exactly once and enables draft action');
  }

  {
    const {page,finish} = await pageFor('owner/post-shift',320,'lost');
    await page.getByText('Pharmacy: Synthetic pharmacy 7',{exact:true}).waitFor();
    await input(page).fill('Initial draft');
    await save(page).click();
    await page.waitForFunction(()=>typeof window.releaseLostResponse==='function');
    assert.equal(await save(page).isDisabled(),true, 'pending save blocks another press');
    await input(page).fill('Newer draft edits');
    await page.evaluate(()=>window.releaseLostResponse());
    await page.getByText('Choose Save private draft to retry the earlier save.',{exact:true}).waitFor();
    assert.equal(await saved(page).count(),0,'unverified save is not labeled saved');
    await frame(page,'owner-320-unconfirmed');
    await save(page).click();
    await page.getByText('The earlier draft was saved. Your newer edits are still unsaved; choose Save private draft again to save them.',{exact:true}).waitFor();
    const writes=await getWrites(page);
    assert.deepEqual(writes[1],writes[0], 'retry preserves exact id, pharmacy, revision and payload');
    assert.equal(await input(page).inputValue(),'Newer draft edits');
    await frame(page,'owner-320-newer-unsaved');
    await save(page).click();
    await saved(page).waitFor();
    const newer=(await getWrites(page))[2];
    assert.equal(newer.method,'POST');
    assert.equal(newer.path,'/api/v1/shift-posting-drafts/');
    assert.equal(newer.body.id,writes[0].body.id);
    assert.equal(newer.body.pharmacy_id,7);
    assert.equal(newer.body.expected_revision,1);
    assert.equal(newer.body.payload.description,'Newer draft edits');
    await finish();
    console.log('PASS /owner/post-shift holds newer inputs, replays exact unconfirmed draft, then saves newer revision separately');
  }
  }
  if (!modes.includes('--draft') && !modes.includes('--legacy') && !modes.includes('--delegated')) {
    for (const [who, site, width] of [['owner', 7, 320], ['organization', 8, 390], ['admin', 9, 320]]) {
      const {page,finish} = await pageFor(who+'/post-shift', width, 'review');
      const next = page.getByRole('button', { name: 'Next', exact: true });
      const back = page.getByRole('button', { name: 'Back', exact: true });
      await page.getByText('Pharmacy: Synthetic pharmacy '+site,{exact:true}).waitFor();
      await input(page).fill('Synthetic test shift '+who);
      for (let i=0; i<3; i++) await next.click();
      await page.getByText('Your dates',{exact:true}).waitFor();
      await next.click();
      await page.getByText('Add at least one date before you continue.',{exact:true}).waitFor();
      assert.deepEqual(await getWrites(page), [], 'no rate estimate before an actual date is added');
      const visibleAlert = async text => {
        const alert = page.getByRole('alert').filter({hasText:text});
        await alert.waitFor();
        assert.ok(await alert.evaluate(node => {
          const r = node.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.top >= 0 && r.bottom <= innerHeight && node.contains(hit);
        }), 'date validation is visible without scrolling behind the sticky actions');
      };
      await visibleAlert('Add at least one date before you continue.');
      const dateField = page.getByPlaceholder('Select date(s)', { exact:true });
      const dateBounds = await dateField.boundingBox();
      if (width === 320) {
        const startBounds = await page.getByPlaceholder('09:00',{exact:true}).boundingBox();
        assert.ok(dateBounds.width > width * .48 && dateBounds.y < startBounds.y, 'compact date has its own full row');
      }
      await frame(page, who+'-'+width+'-review-no-date');
      const day = page.getByRole('button',{name:'Mon, 18th of January 2027', exact:true});
      assert.equal(await day.getAttribute('aria-pressed'), 'false');
      await day.press('Space');
      assert.equal(await day.getAttribute('aria-pressed'), 'true');
      await page.getByPlaceholder('09:00',{exact:true}).last().fill('09:15');
      await page.getByPlaceholder('17:00',{exact:true}).last().fill('09:15');
      await page.getByRole('button',{name:'Add all',exact:true}).click();
      await visibleAlert('The start and finish times cannot be the same.');
      assert.deepEqual(await getWrites(page), [], 'invalid times never trigger a synthetic estimate');
      await page.getByPlaceholder('17:00',{exact:true}).last().fill('17:45');
      await page.getByRole('button',{name:'Add all',exact:true}).click();
      const slot = page.getByText(/18th of January 2027.*09:15 to 17:45/);
      await slot.waitFor();
      assert.equal(await slot.count(), 1);
      await frame(page, who+'-'+width+'-review-dates');
      await next.click(); // rates
      await next.click(); // review (without posting)
      await page.getByRole('heading',{name:'Candidate board preview',exact:true}).waitFor();
      await page.getByText('Synthetic estimate for one selected day',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Post Shift',exact:true}).waitFor();
      await frame(page, who+'-'+width+'-review');
      await page.getByLabel('Shift details',{exact:true}).click();
      await page.getByText('Monday, 18 January',{exact:true}).waitFor();
      await page.getByText(/^09:15 - 17:45/).scrollIntoViewIfNeeded();
      await frame(page, who+'-'+width+'-review-expanded');
      assert.deepEqual((await getWrites(page)).map(call => call.path), [
        '/api/v1/shifts/calculate-rates/', '/api/v1/billing/posting-fee-preview/'+site+'/'
      ], 'only synthetic calculation and fee estimate, never publication, save or charge');
      await back.click(); await back.click();
      await slot.waitFor();
      assert.equal(await slot.count(), 1, 'back preserves the exact selected slot');
      await finish();
      console.log('PASS /'+who+'/post-shift '+width+'px slot validation, exact preview, Back preserves date, no publication');
    }
  }
} finally {
  await browser?.close();
  server.kill();
}
