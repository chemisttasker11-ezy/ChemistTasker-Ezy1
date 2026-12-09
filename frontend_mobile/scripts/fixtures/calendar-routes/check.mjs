import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_EXPO_CALENDAR_PORT ?? '4629');
const evidence = process.env.CT_EXPO_CALENDAR_EVIDENCE;
const baseline = process.argv.includes('--baseline');
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio:['ignore','pipe','pipe'] });
const available = () => new Promise(resolve => {
  const check = get(origin, response => { response.resume(); resolve(response.statusCode === 200); });
  check.on('error', () => resolve(false));
  check.setTimeout(1000, () => check.destroy());
});
let logs = '', browser;
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-12000); });
try {
  if (evidence) await mkdir(evidence, { recursive:true });
  for (let i=0; !(await available()); i++) {
    assert.equal(server.exitCode, null, logs);
    if (i>140) throw Error(logs);
    await delay(100);
  }
  browser = await chromium.launch({
    executablePath:process.env.CT_CHROMIUM_PATH,
    args:['--disable-dev-shm-usage','--disable-gpu','--renderer-process-limit=1','--disk-cache-size=1'],
  });
  const cases = [
    ['admin', 'retry', 320, 1.4, 202, '2026-12-07'],
    ['explorer', 'confirmed-day', 390, 1, 303, '2026-12-07'],
    ['explorer', 'outside-day', 390, 1, 303, '2026-12-08'],
    ['owner', 'retry', 320, 1.4, 202, '2026-12-07'],
    ['organization', 'retry', 320, 1.4, 202, '2026-12-07'],
    ...['pharmacist', 'otherstaff'].flatMap(role => [
      [role, 'confirmed-day', 390, 1, 303, '2026-12-07'],
      [role, 'outside-day', 390, 1, 303, '2026-12-08'],
    ]),
  ].filter(([role, scenario]) => !process.env.CT_EXPO_CALENDAR_CASE || [role, scenario].includes(process.env.CT_EXPO_CALENDAR_CASE));
  for (const [role, scenario, width, zoom, site, date] of cases) {
    const page = await browser.newPage({ viewport:{width,height:900}, timezoneId:'Australia/Brisbane', reducedMotion:'reduce' });
    const errors = [], outside = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      outside.push(request.url());
      return route.abort();
    });
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.clock.setFixedTime(new Date('2026-12-07T01:00:00Z'));
    await page.goto(origin+'/'+role+'/calendar?case='+scenario+'&date='+date+'&pharmacy_id='+site, { waitUntil:'commit' });
    if (zoom !== 1) await page.addStyleTag({ content:'body { zoom: 1.4; }' });
    const text = name => page.getByText(name, { exact:true });
    const button = name => page.getByRole('button', { name, exact:true });
    const empty = text('No items scheduled for this day');
    const selected = button(scenario === 'retry' ? 'Wattle Pharmacy' : 'Casuarina Pharmacy');
    await selected.waitFor();
    assert.equal(await button('Add Event').isDisabled(), true);
    assert.equal(await button('Add Work Note').isDisabled(), true);
    const reads = () => page.evaluate(() => window.calendarAudit.call);
    const scoped = ['/api/v1/calendar-feed/', '?pharmacy_id='+site+'&date_from=2026-12-01&date_to=2026-12-31', 'GET'];
    const capture = async label => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path:resolve(evidence,role+'-'+scenario+'-'+label+'.png'), animations:'disabled' });
    };
    if (scenario === 'retry') {
      const retry = button('Retry calendar');
      await retry.waitFor();
      if (baseline) await empty.waitFor();
      else {
        assert.equal(await empty.count(), 0);
        const status = await text('Unable to load calendar data.').boundingBox();
        assert.ok(status && status.width >= 140 && status.x+status.width <= width+1, JSON.stringify(status));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      await retry.scrollIntoViewIfNeeded();
      const action = await retry.boundingBox();
      assert.ok(action && action.x >= 0 && action.x+action.width <= width+1 && action.height >= 44, JSON.stringify(action));
      await capture('failed');
      await retry.focus();
      await page.keyboard.press('Enter');
      await text('Loading calendar data...').waitFor();
      assert.equal(await empty.count(), 0);
      await page.evaluate(() => window.calendarAudit.release());
      await empty.waitFor();
      assert.equal(await retry.count(), 0);
      await text('Events are read-only. Work notes are read-only.').waitFor();
      assert.deepEqual(await reads(), [['/api/v1/calendar-scope/', '', 'GET'], scoped, scoped]);
    } else {
      const work = text('Scheduled orientation');
      await page.getByText(/Read-only calendar for your confirmed working days: 2026-12-07/).waitFor();
      if (scenario === 'confirmed-day') await work.waitFor();
      else { await empty.waitFor(); assert.equal(await work.count(), 0); }
      assert.equal(await text('Private coworker birthday').count(), 0);
      assert.equal(await text('Event outside confirmed assignment').count(), 0);
      assert.deepEqual(await reads(), [['/api/v1/calendar-scope/', '', 'GET'], scoped]);
      await capture('healthy');
    }
    assert.deepEqual(await page.evaluate(() => window.calendarAudit.unexpected), []);
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', role, scenario, width, zoom);
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
