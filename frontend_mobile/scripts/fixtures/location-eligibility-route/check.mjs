import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:' + (process.env.CT_LOCATION_PREFLIGHT_FIXTURE_PORT ?? 4827);
const baseline = process.argv.includes('--baseline');
const receipt = process.env.CT_LOCATION_PREFLIGHT_EVIDENCE;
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
const booking = ['GET', '/api/v1/attendance/worker/location-status/', '?assignment_id=88'];
const locationReads = async page => (await page.evaluate(() => window.calls)).filter(row => row[1] === booking[1]);
const exact = (page, text) => page.getByText(text, { exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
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
    const page = await browser.newPage({ viewport: { width, height: 940 }, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' });
    page.setDefaultTimeout(8000);
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.stack));
    page.on('response', response => { if (response.status() >= 400) console.error('fixture page response', response.status(), response.url()); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base) return route.continue();
      remote.push(url.href);
      return route.abort();
    });
    await page.clock.setFixedTime(new Date('2027-01-12T12:00:00Z'));
    await page.goto(base + route);
    return { page, async finish() {
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, []);
      assert.deepEqual(await page.evaluate(() => ({ unexpected: window.unexpected, provider: window.providerCalls })), { unexpected: [], provider: 0 });
      await page.close();
    } };
  };
  {
    const { page, finish } = await open('/next-shifts?platform=android&scenario=linked');
    await exact(page, 'Location clock-in / out').click();
    const url = new URL(page.url());
    assert.equal(url.pathname, '/attendance/location');
    assert.equal(url.searchParams.get('assignment_id'), '88');
    await exact(page, 'Synthetic Harbour Pharmacy').first().waitFor();
    assert.match(await page.getByRole('radio').first().innerText(), /9:15 am AEDT/i);
    assert.deepEqual(await locationReads(page), [booking]);
    assert.equal(await page.getByTestId('location-clock-submit').isEnabled(), true);
    if (receipt) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(receipt, 'healthy-native-branch.png'), animations: 'disabled' });
    }
    await finish();
    console.log('Actual Next Shifts opens the exact assignment and displays its read-only pharmacy-local preflight');
  }
  {
    const { page, finish } = await open('/attendance/location?assignment_id=88&platform=android&scenario=transient&scale=1.4', 320);
    const text = baseline
      ? 'Attendance could not be confirmed. Check your connection and retry the same request before starting another action.'
      : 'We couldn’t check location attendance for this booking. Check your connection and try again.';
    await exact(page, text).first().waitFor();
    assert.deepEqual(await locationReads(page), [booking]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await button(page, 'Try again').press('Enter');
    await exact(page, 'Synthetic Harbour Pharmacy').first().waitFor();
    assert.deepEqual(await locationReads(page), [booking, booking]);
    await finish();
    console.log('Temporary outage recovers on one exact keyboard-triggered scoped GET');
  }
  {
    const { page, finish } = await open('/attendance/location?assignment_id=88&platform=android&scenario=unavailable');
    await exact(page, 'No eligible confirmed shift').waitFor();
    assert.equal(await page.getByTestId('location-clock-submit').isEnabled(), false);
    assert.deepEqual(await locationReads(page), [booking]);
    if (baseline) assert.equal(await page.getByText('Open my next shifts', { exact: true }).count(), 0);
    else {
      await page.getByText('Open my next shifts', { exact: true }).click();
      await exact(page, 'No upcoming confirmed shifts').waitFor();
      assert.equal(new URL(page.url()).pathname, '/next-shifts');
      assert.deepEqual(await locationReads(page), [booking]);
    }
    await finish();
    console.log('No eligible assignment is a terminal preflight for clock action' + (baseline ? ' (baseline has no direct shift exit)' : ' and has a working confirmed-shift exit'));
  }
  for (const [route, copy] of [
    ['/attendance/location?assignment_id=88', 'Use the mobile app'],
    ['/attendance/location?assignment_id=88&assignment_id=89&platform=android', 'Booking unavailable'],
    ['/attendance/location?assignment_id=88&platform=android&scenario=explorer', 'Worker account required'],
  ]) {
    const { page, finish } = await open(route);
    await exact(page, copy).waitFor();
    assert.deepEqual(await locationReads(page), []);
    assert.equal(await page.getByTestId('location-clock-submit').count(), 0);
    if (copy === 'Booking unavailable' && !baseline) {
      await exact(page, 'Open my next shifts').click();
      await exact(page, 'Location clock-in / out').waitFor();
      assert.equal(new URL(page.url()).pathname, '/next-shifts');
      assert.deepEqual(await locationReads(page), []);
    }
    await finish();
  }
  console.log('Browser, invalid entry and Explorer display existing limits without a location request');
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
