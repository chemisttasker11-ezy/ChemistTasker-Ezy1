import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const port = process.env.CT_CONTACT_FIXTURE_PORT ?? '4688';
const origin = `http://127.0.0.1:${port}`;
const evidence = process.env.CT_CONTACT_EVIDENCE;
const baseline = process.argv.includes('--baseline');
const denied = process.argv.includes('--access-denied');
const profile = process.argv.find(arg => arg.startsWith('--profile='))?.split('=')[1];
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore','pipe','pipe'] });
let logs = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { logs = (logs + data).slice(-18000); });
const serverReady = () => new Promise(resolve => {
  const request = get(origin, response => {
    response.resume();
    resolve(response.statusCode === 200);
  });
  request.on('error', () => resolve(false));
});
let browser;
try {
  for (let i = 0; ; i++) {
    assert.equal(server.exitCode, null, logs);
    if (await serverReady()) break;
    assert.ok(i < 100, logs);
    await delay(100);
  }
  if (evidence) await mkdir(evidence, { recursive: true });
  browser = await chromium.launch({
    executablePath: process.env.CT_CHROMIUM_PATH || undefined,
    args: ['--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1'],
  });
  async function check(name, width, scale, params, test) {
    if (profile && profile !== name) return;
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await context.newPage();
    const unexpected = [], errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.stack); });
    await page.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
      unexpected.push([request.method(), request.url()]);
      return route.abort('blockedbyclient');
    });
    await page.routeWebSocket('**/*', socket => socket.close());
    const entry = name.startsWith('denied-') ? '/access-denied' : '/contact';
    await page.goto(origin + entry + '?' + new URLSearchParams({ scale: String(scale), ...params }), { waitUntil: 'domcontentloaded' });
    page.setDefaultTimeout(10000);
    const label = text => page.getByRole('textbox', { name: text, exact: true });
    const button = text => page.getByRole('button', { name: text, exact: true });
    const capture = async () => {
      await page.evaluate(() => document.fonts.ready);
      if (evidence) await page.screenshot({ path: resolve(evidence, `contact-${name}.png`), animations: 'disabled' });
    };
    await test({ page, label, button, capture });
    assert.deepEqual(await page.evaluate(() => window.contactRequests), [], 'No form transport');
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`PASS ${baseline ? 'baseline' : 'candidate'} ${name} ${entry} ${width} ${scale}`);
  }
  if (denied) {
    await check('denied-contact', 320, 1.4, { persona:'1',reason:'permission',page:'/workforce/leave-requests' }, async ({ page, label, button, capture }) => {
      await page.getByText(/Your current workspace does not have the permission/).waitFor();
      const request=button('Request access');
      await request.waitFor();
      const bounds=await request.boundingBox();
      assert.ok(bounds&&bounds.height>=44&&bounds.x>=0&&bounds.x+bounds.width<=320);
      await request.press('Enter');
      await page.waitForURL(url=>url.pathname==='/contact'&&url.searchParams.get('request')==='access');
      await label('Your message').waitFor();
      assert.equal(await label('Subject').inputValue(),'Access request');
      assert.match(await label('Your message').inputValue(), /workforce\/leave-requests/);
      await button('Submit access request').waitFor();
      await capture();
    });
    await check('denied-workspace', 390, 1, { persona:'2',page:'/workforce/leave-requests' }, async ({ page, button, capture }) => {
      await page.getByText(/You can return to your workspace/).waitFor();
      await capture();
      await button('Return to my workspace').press('Enter');
      assert.deepEqual(await page.evaluate(()=>window.contactNavigation), ['/owner/dashboard']);
    });
  } else await check('guest', 320, 1.4, {}, async ({ page, label, button, capture }) => {
    await page.getByText('What can we help with?', { exact: true }).waitFor();
    const send = button('Send message');
    await send.waitFor();
    await capture();
    const fields = ['Subject', 'Your message', 'Full name', 'Email address', 'Phone (optional)'];
    if (baseline) {
      for (const field of fields) assert.equal(await label(field).count(), 0);
      assert.equal(await page.getByRole('textbox').count(), fields.length);
      return;
    }
    for (const field of fields) await label(field).waitFor();
    assert.equal(await page.locator('body').evaluate(body => body.scrollWidth), 320);
    assert.ok((await send.boundingBox()).height >= 44);
    const back = button('Go back');
    await back.focus();
    await back.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.contactNavigation), ['/welcome']);
    const topic = button('Messages or notifications');
    await topic.focus();
    await topic.press('Enter');
    assert.equal(await label('Subject').inputValue(), 'Messages or notifications');
    await label('Your message').fill('Synthetic draft, never sent.');
    assert.equal(await label('Your message').inputValue(), 'Synthetic draft, never sent.');
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      const violations = await page.evaluate(async () => (await window.axe.run('#root', { runOnly: ['label','button-name','nested-interactive'] })).violations.map(v => v.id));
      assert.deepEqual(violations, []);
    }
  });
  if (!baseline && !denied) {
    await check('access', 320, 1.4, { request:'access',path:'/workforce/leave-requests?ticket=fixture-secret#details' },
      async ({ page, label, button, capture }) => {
        await page.getByText('Request access',{ exact:true }).waitFor();
        assert.equal(await label('Subject').inputValue(), 'Access request');
        const message = await label('Your message').inputValue();
        assert.match(message, /workforce\/leave-requests/);
        assert.doesNotMatch(message, /ticket|fixture-secret|#details/);
        await button('Submit access request').waitFor();
        await capture();
      });
    await check('account-switch', 390, 1, { persona:'1' }, async ({ label, button, page, capture }) => {
      await button('Invoice').waitFor();
      assert.equal(await label('Email address').inputValue(), 'worker@fixture.invalid');
      await capture();
      await label('Your message').fill('Private synthetic draft');
      await button('Invoice').press('Enter');
      await page.evaluate(() => window.switchContactFixtureAccount(2));
      await button('Staff and roster').waitFor();
      assert.equal(await label('Email address').inputValue(), 'owner@fixture.invalid');
      assert.equal(await label('Your message').inputValue(), '');
      assert.equal(await label('Subject').inputValue(), '');
      await page.evaluate(() => window.switchContactFixtureAccount(0));
      await button('Technical issue').waitFor();
      assert.equal(await label('Email address').inputValue(), '');
      assert.equal(await button('Staff and roster').count(), 0);
    });
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
