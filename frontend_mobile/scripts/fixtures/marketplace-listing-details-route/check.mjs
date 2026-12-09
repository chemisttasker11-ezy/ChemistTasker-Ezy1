import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const base = 'http://127.0.0.1:' + (process.env.CT_MARKETPLACE_DETAILS_FIXTURE_PORT ?? '4534');
const evidence = process.env.CT_MARKETPLACE_DETAILS_EVIDENCE;
const ready = () => new Promise(done => {
  const request = get(base, response => { response.resume(); done(response.statusCode === 200); });
  request.on('error', () => done(false));
  request.setTimeout(750, () => request.destroy());
});
const filters = process.env.CT_MARKETPLACE_DETAILS_ID === 'filters';
const profiles = filters ? [{
  route: '/marketplace/filters', id: 'filters', width: 320, scale: 1.4,
}] : [
  { route: '/marketplace/items/stand', title: 'Timber display stand', id: 'stand', destination: '/marketplace',
    action: 'Browse listings', api: '/api/v1/marketplace/listings/stand/', auth: null, width: 320, scale: 1.4 },
  { route: '/marketplace/mine/private-stand', title: 'Waiting-room display stand', id: 'private-stand', destination: '/marketplace/mine',
    action: 'Back to my listings', api: '/api/v1/marketplace/me/listings/dashboard/', auth: 'Bearer synthetic-details', width: 390, scale: 1 },
];
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-10000); });
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let count = 0; !(await ready()); count++) {
    assert.equal(server.exitCode, null, logs);
    if (count > 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, headless: true,
    args: ['--disable-dev-shm-usage','--disable-gpu','--disk-cache-size=1'] });
  for (const profile of profiles.filter(p => !process.env.CT_MARKETPLACE_DETAILS_ID || p.id === process.env.CT_MARKETPLACE_DETAILS_ID)) {
    for (const scenario of (filters ? (baseline ? ['healthy','retry'] : ['healthy','retry','continue']) : baseline ? ['healthy','retry'] : ['healthy','retry','gone']).filter(s => !process.env.CT_MARKETPLACE_DETAILS_SCENARIO || s === process.env.CT_MARKETPLACE_DETAILS_SCENARIO)) {
      const { route, title, id, destination, action, api, auth, width, scale } = profile;
      const page = await browser.newPage({ viewport: {width, height:900}, reducedMotion: 'reduce' });
      const errors = [], remote = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.routeWebSocket('**/*', socket => {
        const url = new URL(socket.url());
        if (url.origin !== base.replace(/^http:/,'ws:') || url.pathname !== '/' || !url.searchParams.has('token')) remote.push('unexpected websocket');
        socket.close();
      });
      await page.route('**/*', request => new URL(request.request().url()).origin === base && request.request().method() === 'GET'
        ? request.continue() : (remote.push(request.request().url()), request.abort()));
      const frame = async name => {
        if (!evidence) return;
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: resolve(evidence, id + '-' + name + '.png'), animations: 'disabled' });
      };
      const exactReads = () => page.evaluate(() => window.calls.slice());
      if (filters) {
        const initial = { search: 'display stand', category: 'equipment', mode: 'FREE' };
        const categoriesRequest = {method:'GET',path:'/api/v1/marketplace/categories/',auth:null,query:{}};
        const query = new URLSearchParams({...initial, scenario, scale:String(scale)});
        await page.goto(base + route + '?' + query);
        const search = page.getByPlaceholder('Search Marketplace', {exact:true});
        const show = page.getByRole('button',{name:'Show results',exact:true});
        const error = page.getByText('Categories couldn’t load',{exact:true});
        const category = page.getByRole('button',{name:'Equipment',exact:true});
        const keyboard = async button => {
          await button.focus();
          await page.keyboard.press('Enter');
        };
        if (scenario === 'retry') {
          await page.waitForFunction(() => Boolean(window.releaseRead));
          if (baseline) {
            assert.deepEqual(await exactReads(), [
              {method:'GET',path:'/api/v1/marketplace/listings/',auth:null,query:initial}, categoriesRequest,
            ]);
            await page.getByText('Marketplace listings could not load.', {exact:true}).waitFor();
            await page.evaluate(() => window.releaseRead());
          } else {
            await search.fill('oak stand');
            await keyboard(page.getByRole('button',{name:'Swap',exact:true}));
            await show.waitFor();
            assert.deepEqual(await exactReads(), [categoriesRequest]);
            await page.evaluate(() => window.releaseRead());
            await error.waitFor();
            assert.equal(await search.inputValue(), 'oak stand');
            assert.equal(await page.getByText('Private synthetic diagnostic',{exact:true}).count(),0);
            await frame('error');
            const retry = page.getByRole('button',{name:'Try again',exact:true});
            const box = await retry.boundingBox();
            assert.ok(box && box.x>=0 && box.x+box.width<=width && box.height>=44);
            await keyboard(retry);
            await category.waitFor();
            assert.equal(await search.inputValue(), 'oak stand');
            assert.equal(await error.count(),0);
            assert.deepEqual(await exactReads(), [categoriesRequest, categoriesRequest]);
            await keyboard(show);
            await page.waitForURL(url => url.pathname === '/marketplace');
            await page.getByText('Timber display stand',{exact:true}).waitFor();
            assert.equal(new URL(page.url()).search, '?search=oak+stand&category=equipment&mode=SWAP');
          }
        } else if (scenario === 'continue') {
          await error.waitFor();
          assert.deepEqual(await exactReads(), [categoriesRequest]);
          await keyboard(show);
          await page.waitForURL(url => url.pathname === '/marketplace');
          await page.getByText('Timber display stand',{exact:true}).waitFor();
          assert.equal(new URL(page.url()).search, '?' + new URLSearchParams(initial));
        } else {
          await category.waitFor();
          await frame('healthy');
          if (baseline) {
            assert.deepEqual(await exactReads(), [
              {method:'GET',path:'/api/v1/marketplace/listings/',auth:null,query:initial}, categoriesRequest,
            ]);
          } else {
            assert.deepEqual(await exactReads(), [categoriesRequest]);
            await keyboard(page.getByRole('button',{name:'Clear filters',exact:true}));
            assert.equal(await search.inputValue(),'');
            await keyboard(show);
            await page.waitForURL(url => url.pathname === '/marketplace' && !url.search);
            await page.getByText('Timber display stand',{exact:true}).waitFor();
          }
        }
        if (!baseline) {
          const reads = await exactReads();
          const browseHistory = reads.slice(scenario === 'retry' ? 2 : 1);
          const expected = Object.fromEntries(new URL(page.url()).searchParams);
          assert.deepEqual(browseHistory, [
            {method:'GET',path:'/api/v1/marketplace/listings/',auth:null,query:expected}, categoriesRequest,
          ]);
        }
        assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
        assert.deepEqual(errors,[]);
        assert.deepEqual(remote,[]);
        console.log('PASS', baseline?'baseline':'candidate', scenario, route, width, scale);
        await page.close();
        continue;
      }
      const listing = page.getByText(title, {exact:true});
      const missing = page.getByText('Listing not found', {exact:true});
      await page.goto(base + route + '?id=' + id + '&scenario=' + scenario + '&scale=' + scale);
      if (scenario === 'retry') {
        await page.waitForFunction(() => Boolean(window.releaseRead));
        assert.equal(await missing.count(),0);
        assert.equal(await listing.count(),0);
        await page.evaluate(() => window.releaseRead());
        await page.getByText('Unable to load', {exact:true}).waitFor();
        assert.equal(await missing.count(), baseline ? 1 : 0, 'Only a confirmed missing result may show the missing state');
        assert.equal(await listing.count(),0);
        assert.equal(await page.getByText('Private synthetic diagnostic', {exact:true}).count(),0);
        await frame('error');
        if (!baseline) {
          const retry = page.getByRole('button',{name:'Try again',exact:true});
          const box = await retry.boundingBox();
          assert.ok(box && box.x>=0 && box.x+box.width<=width && box.height>=44);
          await retry.focus();
          await page.keyboard.press('Enter');
          await listing.waitFor();
          assert.equal(new URL(page.url()).pathname, route);
          assert.deepEqual(await exactReads(), [{method:'GET',path:api,auth},{method:'GET',path:api,auth}]);
        }
      } else if (scenario === 'gone') {
        await missing.waitFor();
        assert.equal(await page.getByRole('button',{name:'Try again',exact:true}).count(),0);
        const back = page.getByRole('button',{name:action,exact:true});
        await back.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(url => url.pathname === destination);
        await page.getByText(destination.endsWith('/mine') ? 'No listings yet' : 'New approved goods will appear here once published.', {exact:true}).waitFor();
      } else {
        await listing.waitFor();
        assert.equal(await missing.count(),0);
        await frame('healthy');
      }
      assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
      assert.deepEqual(errors,[]);
      assert.deepEqual(remote,[]);
      console.log('PASS', baseline?'baseline':'candidate', scenario, route, width, scale);
      await page.close();
    }
  }
} catch(error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
