import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:' + (process.env.CT_OFFLINE_CHANGES_FIXTURE_PORT ?? 4828);
const baseline = process.argv.includes('--baseline');
const receipt = process.env.CT_OFFLINE_CHANGES_EVIDENCE;
const ready = () => new Promise(resolve => {
  const request = get(base, response => {
    response.resume();
    resolve(response.statusCode === 200);
  });
  request.on('error', () => resolve(false));
  request.setTimeout(1000, () => request.destroy());
});
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', value => { logs = (logs + value).slice(-15000); });
let browser;
const exact = (page, text) => page.getByText(text, { exact: true });
try {
  if (receipt) await mkdir(receipt, { recursive: true });
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || i >= 160) throw new Error(logs);
    if (await ready()) break;
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, headless: true,
    args: ['--disable-dev-shm-usage', '--disable-gpu', '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=127.0.0.1;localhost;[::1]'] });
  const open = async (route, width = 390) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(8000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.stack));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base && route.request().method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue();
      remote.push(url.href);
      return route.abort();
    });
    await page.goto(base + route);
    return { page, async finish() {
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
      assert.deepEqual(await page.evaluate(() => window.unexpected), []);
      await page.close();
    } };
  };

  {
    const { page, finish } = await open('/?platform=android&scenario=draft');
    await page.getByRole('button', { name: 'Review', exact: true }).press('Enter');
    assert.equal(new URL(page.url()).pathname, '/offline-changes');
    await exact(page, 'Saved changes on this phone').waitFor();
    await exact(page, 'Personal shift note · 2027-01-13').waitFor();
    await exact(page, 'Synthetic handover reminder.').waitFor();
    await exact(page, 'Waiting to sync. Keep this draft until the server acknowledges it.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Retry pending changes', exact: true }).isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.panelOptions), [true, false]);
    if (receipt) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(receipt, 'healthy-saved-changes.png'), animations: 'disabled' });
    }
    await finish();
    console.log('Actual Offline Banner Review opens the saved changes route and shows an inert pending draft');
  }
  {
    const { page, finish } = await open('/offline-changes?platform=android&scenario=empty');
    await exact(page, 'No changes waiting to sync.').waitFor();
    assert.equal(await page.getByRole('alert').count(), 0);
    await finish();
    console.log('Signed-in native genuine empty is still reported');
  }
  {
    const { page, finish } = await open('/offline-changes?platform=android&scenario=read-error&scale=1.4', 320);
    await page.getByRole('alert').filter({ hasText: 'Saved changes could not be read.' }).waitFor();
    assert.equal(await exact(page, 'No changes waiting to sync.').count(), baseline ? 1 : 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await finish();
    console.log('Unreadable saved changes remain distinct from a verified empty list' + (baseline ? ' (baseline showed both)' : ''));
  }
  {
    const { page, finish } = await open('/offline-changes?scenario=empty&scale=1.4', 320);
    if (baseline) {
      await page.waitForFunction(() => window.panelOptions?.includes(false));
      assert.equal(await exact(page, 'Saved changes are on your mobile device').count(), 0);
    } else {
      await exact(page, 'Saved changes are on your mobile device').waitFor();
      await exact(page, 'To review them, open ChemistTasker on the phone where you made the changes.').waitFor();
      assert.deepEqual(await page.evaluate(() => window.panelOptions), []);
    }
    assert.equal(await page.getByRole('button', { name: 'Retry pending changes', exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await finish();
    console.log('Browser does not read the device queue' + (baseline ? ' (baseline gave no explanation)' : ' and gives a direct next step'));
  }
  {
    const { page, finish } = await open('/offline-changes?platform=android&scenario=signed-out');
    await page.waitForURL(url => url.pathname === '/');
    assert.equal(await exact(page, 'Saved changes on this phone').count(), 0);
    assert.equal(await page.evaluate(() => window.panelOptions.includes(false)), false);
    await finish();
    console.log('Signed-out visitor does not mount the saved changes panel');
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
