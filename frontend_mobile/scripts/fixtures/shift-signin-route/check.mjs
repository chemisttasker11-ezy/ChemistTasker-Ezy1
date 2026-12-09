import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const token = '837c52a2-c53a-4361-8983-c34576998734';
const origin = 'http://127.0.0.1:' + (process.env.CT_SHIFT_SIGNIN_PORT ?? '4691');
const exactLink = '/shifts/link?token=' + token;
const evidence = process.env.CT_SHIFT_SIGNIN_EVIDENCE;
const applicationOnly = process.env.CT_SHIFT_APPLICATION_ONLY === '1';
const sharedEndpoint = '/api/v1/view-shared-shift/';
const detailEndpoint = '/api/v1/shifts/314/';
const boardEndpoint = '/api/v1/public-job-board/';
let logs = '', browser;
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const out of [server.stdout, server.stderr]) out.on('data', chunk => { logs = (logs + chunk).slice(-7500); });
try {
  if (evidence) await mkdir(evidence, {recursive:true});
  for (let attempt = 0; ; attempt++) {
    assert.equal(server.exitCode, null, logs);
    if (await fetch(origin).then(r => r.ok).catch(() => false)) break;
    if (attempt > 120) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH,
    args: ['--no-sandbox', '--renderer-process-limit=1', '--disable-gpu'] });
  if (!applicationOnly) for (const [scenario, width] of [['open', 390], ['denied', 320]]) {
    const page = await browser.newPage({ viewport: {width, height: 900}, reducedMotion:'reduce' });
    page.setDefaultTimeout(20000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', request => new URL(request.request().url()).origin === origin
      ? request.continue() : (remote.push(request.request().url()), request.abort()));
    await page.goto(origin + exactLink + '&scenario=' + scenario, {waitUntil:'domcontentloaded'});
    const byText = name => page.getByText(name, {exact:true});
    const button = name => page.getByRole('button', {name, exact:true});
    const keyPress = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const capture = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:resolve(evidence, name + '.png'), animations:'disabled'});
    };
    await byText(scenario === 'open' ? 'Ready to apply?' : 'Sign in to check access').waitFor();
    assert.equal(await byText('Fixture private diagnostic').count(), 0);
    await capture(scenario + '-signed-out');
    await keyPress(button('Sign in'));
    await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('returnTo') === exactLink);
    await page.getByLabel('Email', {exact:true}).fill('fixture-worker@example.invalid');
    await page.getByLabel('Password', {exact:true}).fill('synthetic-only');
    await keyPress(button('Sign in'));
    if (scenario === 'open') {
      await page.waitForURL(origin + '/pharmacist/shifts/314');
      // The actual worker detail card must load, not merely the matching route.
      await byText('Bayside Mock Pharmacy').first().waitFor();
      await byText('Shift Details').waitFor();
      await page.waitForFunction(() => window.calls.some(call => call.path === '/api/v1/shifts/counter-offers-batch/'));
      await capture('open-worker-detail');
    } else {
      await byText('This shared shift is unavailable').waitFor();
      assert.equal(await button('Sign in').count(), 0);
      assert.equal(await byText('Fixture private diagnostic').count(), 0);
      await capture('denied-signed-in');
      await keyPress(button('Browse available shifts'));
      await page.waitForURL(url => url.pathname === '/shifts/public-board');
      await byText('No open shifts right now').waitFor();
      await button('Refresh').waitFor();
      assert.equal(await button('Clear filters').count(), 0);
      await capture('denied-board-recovery');
    }
    const receipt = await page.evaluate(() => ({ calls: window.calls, unexpected: window.unexpected,
      navigation: window.navigationReceipts, attempts: window.loginAttempts }));
    assert.deepEqual(receipt.unexpected, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    assert.equal(receipt.attempts, 1);
    assert.deepEqual(receipt.calls.filter(call => call.path === sharedEndpoint), [
      { method:'GET', path:sharedEndpoint, query:{token}, auth:false },
      { method:'GET', path:sharedEndpoint, query:{token}, auth:true },
    ]);
    assert.equal(receipt.calls.filter(call => call.path === detailEndpoint).length, scenario === 'open' ? 1 : 0);
    assert.equal(receipt.calls.every(call => call.method === 'GET'), true);
    assert.deepEqual(receipt.navigation.slice(0,2), [
      ['pushState','/login',{returnTo:exactLink,...(scenario === 'open' ? {referral_shift_id:'314'} : {})}],
      ['replaceState','/shifts/link',{token}],
    ]);
    console.log('PASS', scenario, width, JSON.stringify({calls:receipt.calls.map(({method,path,auth})=>[method,path,auth]), destinations:receipt.navigation.map(([,path])=>path)}));
    await page.close();
  }
  if (!applicationOnly) for (const [scenario, width] of [['board-default', 390], ['board-filtered', 320]]) {
    const page = await browser.newPage({ viewport: {width, height:900}, reducedMotion:'reduce' });
    page.setDefaultTimeout(20000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', request => new URL(request.request().url()).origin === origin
      ? request.continue() : (remote.push(request.request().url()), request.abort()));
    const scoped = scenario === 'board-filtered';
    await page.goto(origin + '/shifts/public-board?scenario=' + scenario + (scoped ? '&organization=42' : ''), {waitUntil:'domcontentloaded'});
    const heading = name => page.getByRole('heading', {name, exact:true});
    const button = name => page.getByRole('button', {name, exact:true});
    const search = page.getByRole('textbox', {name:'Search shifts', exact:true});
    const keyPress = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const capture = async name => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:resolve(evidence, name + '.png'), animations:'disabled'});
    };
    const assertNoOverflow = async () => assert.equal(await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth), true);
    if (scoped) {
      await button('Apply for shift').waitFor();
      await capture('board-scoped-healthy');
      await keyPress(page.getByRole('button', { name:/^Options, All roles,/ }));
      await page.getByRole('radio', {name:'Assistant', exact:true}).click();
      await heading('No shifts match your filters').waitFor();
      await search.fill('stale');
      await page.waitForFunction(() => typeof window.finishStaleBoardSearch === 'function');
      await page.getByText('Searching available shifts...').waitFor();
      assert.equal(await button('Clear filters').count(), 0, 'Do not show old empty result during a changed query');
      await search.fill('current');
      await heading('No shifts match your filters').waitFor();
      await page.evaluate(async () => {
        window.finishStaleBoardSearch();
        // Let the old transport response decode and the browser commit any late render.
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.equal(await button('Apply for shift').count(), 0, 'Late matching shift must not replace the current empty result');
      assert.equal(await button('Refresh').count(), 0);
      await assertNoOverflow();
      await capture('board-scoped-filtered-empty');
      await keyPress(button('Clear filters'));
      await button('Apply for shift').waitFor();
      assert.equal(await search.inputValue(), '');
      await page.getByRole('button', { name:/^Options, All roles,/ }).waitFor();
      await capture('board-scoped-cleared');
    } else {
      await heading('No open shifts right now').waitFor();
      assert.equal(await button('Clear filters').count(), 0);
      await capture('board-default-empty');
      await search.fill('   ');
      assert.equal(await button('Refresh').count(), 1, 'Whitespace is not an applied filter');
      await keyPress(button('Refresh'));
      await page.waitForFunction(() => typeof window.finishBoardRefresh === 'function');
      await page.getByText('Searching available shifts...').waitFor();
      assert.equal(await heading('No open shifts right now').count(), 0);
      await page.evaluate(() => window.finishBoardRefresh());
      await heading('Could not load shifts').waitFor();
      assert.equal(await heading('No open shifts right now').count(), 0);
      assert.equal(await page.getByText('Request failed with status 503', {exact:true}).count(), 0);
      await capture('board-default-unavailable');
      await keyPress(button('Try again'));
      await page.waitForFunction(() => window.calls.length === 3);
      await heading('Could not load shifts').waitFor();
      assert.equal(await button('Refresh').count(), 0, 'Malformed data is a load failure, not a confirmed empty board');
      await keyPress(button('Try again'));
      await button('Apply for shift').waitFor();
      await assertNoOverflow();
      await capture('board-default-recovered');
    }
    const receipt = await page.evaluate(() => ({ calls:window.calls, unexpected:window.unexpected, navigation:window.navigationReceipts }));
    assert.deepEqual(receipt.unexpected, []);
    assert.deepEqual(receipt.navigation, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    const scope = scoped ? { page:'1', organization:'42' } : { page:'1' };
    const expected = scoped ? [
      scope, {...scope, roles:'ASSISTANT'}, {...scope, roles:'ASSISTANT', search:'stale'},
      {...scope, roles:'ASSISTANT', search:'current'}, scope,
    ] : [scope, scope, scope, scope];
    assert.deepEqual(receipt.calls, expected.map(query => ({ method:'GET', path:boardEndpoint, query, auth:false })));
    console.log('PASS', scenario, width, JSON.stringify(receipt.calls));
    await page.close();
  }
  if (!applicationOnly) for (const [width, height, scale] of [[390, 780, 1], [320, 780, 2], [320, 780, 1], [390, 680, 2]]) {
    const page = await browser.newPage({
      ...devices['Pixel 5'], viewport: {width, height}, deviceScaleFactor: 1,
      locale:'en-AU', timezoneId:'Australia/Brisbane', reducedMotion:'reduce', serviceWorkers:'block',
    });
    page.setDefaultTimeout(20000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', request => new URL(request.request().url()).origin === origin
      ? request.continue() : (remote.push(request.request().url()), request.abort()));
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.goto(origin + '/shifts/public-board?scenario=board-filtered&organization=42'
      + '&referral_code=fixture-board&referral_event_id=7&scale=' + scale);
    const apply = page.getByRole('button', {name:'Apply for shift', exact:true});
    await apply.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const capture = async part => {
      if (evidence) await page.screenshot({path:resolve(evidence, 'board-' + width + '-' + scale + '-' + part + '.png'), animations:'disabled'});
    };
    const boardTitle = page.getByText(/^(Public Shift Board|Open pharmacy shifts across Australia)$/);
    const slot = page.getByLabel(/^Fri 2 Jan, 3pm-8pm,/);
    const reading = boardTitle.or(slot.getByText(/^(Fri 2 Jan|3pm-8pm|\$70\/hr)$/));
    const lines = await reading.evaluateAll(elements => elements.map(element => {
      const label = element.textContent;
      // The text node can measure wider/taller than a fixed-height header;
      // also check its visible bounds, not just the text element itself.
      const target = element.getBoundingClientRect();
      const header = /^(Public Shift Board|Open pharmacy shifts across Australia)$/.test(label)
        ? element.parentElement.parentElement.getBoundingClientRect() : target;
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = [...range.getClientRects()];
      return {label, inside:text.length > 0 && text.every(rect =>
        rect.left >= Math.max(target.left, header.left, 0) - 1
        && rect.right <= Math.min(target.right, header.right, innerWidth) + 1
        && rect.top >= Math.max(target.top, header.top) - 1
        && rect.bottom <= Math.min(target.bottom, header.bottom) + 1)};
    }));
    await capture('ready');
    assert.equal(lines.length, 5, JSON.stringify(lines));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await apply.tap();
    const create = page.getByRole('button', {name:'Create account', exact:true});
    const signIn = page.getByRole('button', {name:'Sign in', exact:true}).last();
    await create.waitFor();
    const actions = await Promise.all([create, signIn].map(action => action.evaluate(element => {
      const {left, top, right, bottom, height, width} = element.getBoundingClientRect();
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return {label:element.textContent, visible:element.contains(hit)
        && left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight, height, width};
    })));
    await capture('apply');
    assert.deepEqual({
      clipped: lines.filter(line => !line.inside),
      unreachable: actions.filter(action => !action.visible || action.height < 44 || action.width < 44),
    }, {clipped:[], unreachable:[]}, 'Board text or its next actions are not fully visible');
    if (width === 390 && scale === 2) {
      await create.focus();
      await page.keyboard.press('Tab');
      assert.equal(await signIn.evaluate(element => element === document.activeElement), true);
      await page.keyboard.press('Enter');
    } else {
      // Tap as a person would: locator.tap would auto-scroll and conceal an off-screen action.
      const box = await signIn.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    }
    await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('referral_shift_id') === '314');
    await page.getByLabel('Email', {exact:true}).waitFor();
    const receipt = await page.evaluate(() => ({calls:window.calls, unexpected:window.unexpected, navigation:window.navigationReceipts}));
    assert.deepEqual(receipt.navigation, [['pushState','/login',{
      referral_code:'fixture-board', referral_event_id:'7', referral_shift_id:'314',
    }]]);
    assert.deepEqual(receipt.calls, [{method:'GET', path:boardEndpoint, query:{page:'1', organization:'42'}, auth:false}]);
    assert.deepEqual(receipt.unexpected, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log('PASS board apply handoff', width, height, scale, JSON.stringify({lines, actions, navigation:receipt.navigation}));
    await page.close();
  }
  for (const scenario of ['application-success', 'application-retry', 'application-denied', 'application-otherstaff']) {
    const page = await browser.newPage({ viewport:{width:390,height:844}, reducedMotion:'reduce' });
    page.setDefaultTimeout(20000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { sessionStorage.fixtureSignedIn = '1'; });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    const button = name => page.getByRole('button', {name,exact:true});
    const capture = async part => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:resolve(evidence, scenario + '-' + part + '.png'), animations:'disabled'});
    };
    const suffix = '?scenario=' + scenario;
    const otherStaff = scenario === 'application-otherstaff';
    const workerId = otherStaff ? 72 : 71;
    const detailPath = (otherStaff ? '/otherstaff' : '/pharmacist') + '/shifts/817';
    await page.goto(origin + '/shifts/public-board' + suffix, {waitUntil:'domcontentloaded'});
    await page.getByText('Riverside Fixture Pharmacy', {exact:true}).waitFor();
    assert.equal(await button('View shift').count(), 2);
    await button('View shift').nth(1).click();
    await page.waitForURL(url => url.pathname === detailPath);
    await page.getByText('Shift Details', {exact:true}).waitFor();
    await page.getByText('Riverside Fixture Pharmacy', {exact:true}).first().waitFor();
    assert.equal(await page.getByText('Bayside Mock Pharmacy', {exact:true}).count(), 0);
    const apply = button('Apply now');
    await apply.waitFor();
    if (scenario === 'application-denied') {
      assert.equal(await apply.isDisabled(), true);
      await page.getByText("You can view this shift, but your account isn't eligible for this role.", {exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.applicationPosts), []);
      await capture('role-denied');
    } else {
      await apply.click();
      await page.waitForFunction(() => typeof window.finishApplicationPost === 'function');
      assert.equal(await apply.isDisabled(), true, 'A second tap cannot submit while the first is pending');
      assert.deepEqual(await page.evaluate(() => window.applicationPosts), [{slot_id:null}]);
      await capture('pending');
      if (scenario === 'application-retry') {
        await page.evaluate(() => window.finishApplicationPost(false));
        await page.getByText('Could not send your application. Try again.', {exact:true}).waitFor();
        assert.equal(await button('Applied').count(), 0);
        assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.fixtureApplicationInterests ?? '[]')), []);
        await capture('retry');
        await apply.click();
        await page.waitForFunction(() => typeof window.finishApplicationPost === 'function');
        assert.deepEqual(await page.evaluate(() => window.applicationPosts), [{slot_id:null}, {slot_id:null}]);
      }
      await page.evaluate(() => window.finishApplicationPost());
      await button('Applied').waitFor();
      assert.equal(await button('Applied').isDisabled(), true);
      assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.fixtureApplicationInterests)), [
        {id:2501,shift:817,slot:null,user:workerId},
      ]);
      // Full document revisit, not an optimistic UI assertion or reused React state.
      await page.goto(origin + detailPath + suffix, {waitUntil:'domcontentloaded'});
      await button('Applied').waitFor();
      assert.deepEqual(await page.evaluate(() => window.applicationPosts), []);
      const queries = await page.evaluate(() => window.calls.filter(call => call.path === '/api/v1/shift-interests/'));
      assert.equal(queries.length, 1);
      assert.equal(queries[0].auth, true);
      assert.equal(queries[0].query.user, String(workerId));
      await capture('applied-after-revisit');
    }
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log('PASS', scenario, 'signed-in mounted Expo board → selected worker detail');
    await page.close();
  }
  {
    const page = await browser.newPage({viewport:{width:320,height:844}, reducedMotion:'reduce'});
    page.setDefaultTimeout(20000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { sessionStorage.fixtureSignedIn = '1'; });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : (remote.push(route.request().url()), route.abort()));
    await page.goto(origin + '/explorer/shifts/817?scenario=application-explorer-community');
    await page.getByText('Community shifts are for pharmacy teams', {exact:true}).waitFor();
    assert.equal(await page.getByText('Riverside Fixture Pharmacy', {exact:true}).count(), 0);
    assert.equal(await page.getByRole('button', {name:'Apply now',exact:true}).count(), 0);
    if (evidence) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:resolve(evidence, 'application-explorer-community-denied.png'), animations:'disabled'});
    }
    await page.getByRole('button', {name:'Upgrade my account',exact:true}).click();
    await page.waitForURL(origin + '/explorer/profile');
    assert.deepEqual(await page.evaluate(() => window.applicationPosts), []);
    assert.deepEqual(await page.evaluate(() => window.unexpected), []);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log('PASS application-explorer-community', 'read-only role recovery from exact Explorer detail wrapper');
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
