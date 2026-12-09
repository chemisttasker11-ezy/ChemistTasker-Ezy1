import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:' + (process.env.CT_MANAGER_ROSTER_FIXTURE_PORT ?? '4466');
const evidence = process.env.CT_MANAGER_ROSTER_EVIDENCE;
const selected = process.env.CT_MANAGER_ROSTER_INSPECTION_CASE;
const baseline = process.argv.includes('--baseline');
const scenarios = (baseline ? ['audit-nsw','ack-nsw']
  : ['audit-nsw','ack-nsw','ack-nsw-compact','audit-brisbane','ack-brisbane','audit-absent','ack-null','ack-invalid','audit-wall','audit-scope','ack-scope'])
  .filter(name => !selected || name === selected);
const readiness = () => new Promise(done => {
  const req = get(origin, response => { response.resume(); done(response.statusCode === 200); });
  req.on('error', () => done(false));
  req.setTimeout(1000, () => req.destroy());
});
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '', browser;
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-12000); });
const periodPath = '/api/v1/attendance/roster/period/';
const auditPath = '/api/v1/attendance/roster/audits/';
const ackPath = id => `/api/v1/attendance/roster/acknowledgements/${id}/`;
const dates = {
  nsw: [/4 Apr 2027.*2:30\s*am AEDT/i,/4 Apr 2027.*2:30\s*am AEST/i,/3 Oct 2027.*1:59\s*am AEST/i,
    /3 Oct 2027.*3:00\s*am AEDT/i,/4 Dec 2026.*12:30\s*am AEDT/i],
  brisbane: [/4 Apr 2027.*1:30\s*am AEST/i,/4 Apr 2027.*2:30\s*am AEST/i,/3 Oct 2027.*1:59\s*am AEST/i,
    /3 Oct 2027.*2:00\s*am AEST/i,/3 Dec 2026.*11:30\s*pm AEST/i],
};
const rowTitles = ['First autumn hour','Second autumn hour','Before spring jump','After spring jump','Summer midnight'];
assert.ok(scenarios.length);
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let attempt = 0; !(await readiness()); attempt++) {
    assert.equal(server.exitCode, null, logs);
    assert.ok(attempt < 170, logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, args: ['--disable-dev-shm-usage','--disable-gpu','--no-zygote','--renderer-process-limit=1','--disk-cache-size=1'] });
  for (const scenario of scenarios) {
    const [kind, zone] = scenario.split('-');
    const isAudit = kind === 'audit';
    const width = zone === 'absent' || zone === 'null' || scenario.endsWith('-compact') ? 320 : 390;
    const route = '/manager/roster/' + (isAudit ? 'audit' : 'acknowledgements');
    const page = await browser.newPage({viewport:{width,height:940}, timezoneId:'America/Los_Angeles', reducedMotion:'reduce'});
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(16000);
    await page.route('**/*', handler => new URL(handler.request().url()).origin === origin
      ? handler.continue() : (remote.push(handler.request().url()), handler.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T00:00:00Z'));
    await page.goto(origin + route + '?scenario=inspection-' + kind + '-clock-' + zone + '&scale=' + (width===320?1.4:1),
      {waitUntil:'commit'});
    const label = value => page.getByText(value,{exact:true});
    const clockIsUnavailable = label(isAudit ? /· Pharmacy time unavailable$/ : 'Pharmacy time unavailable');
    const calls = () => page.evaluate(() => window.calls);
    const paths = async () => (await calls()).map(row => row.path);
    if (zone === 'scope') {
      await page.waitForFunction(path => (window.calls??[]).some(row=>row.path===path), isAudit?auditPath:ackPath(101));
      await page.evaluate(() => window.selectInspectionPharmacy());
      await label(isAudit ? /Brisbane fixture manager.*11:15\s*am AEST/i : /13 Jan 2027.*11:15\s*am AEST/i).waitFor();
      await page.evaluate(() => window.releaseInspectionRead());
      await delay(220);
      assert.equal(await label(isAudit ? /Sydney fixture manager/ : 'Jordan fixture').count(), 0);
      assert.equal(await label(/12:15\s*pm AEDT/i).count(), 0);
      assert.deepEqual(await paths(),isAudit ? [auditPath,auditPath] : [periodPath,ackPath(101),periodPath,ackPath(102)]);
      assert.deepEqual((await calls()).filter(row=>row.path===(isAudit?auditPath:periodPath)).map(row=>row.query.pharmacy_id),['11','12']);
    } else {
      for (const title of rowTitles) await label(isAudit ? new RegExp(title) : title).scrollIntoViewIfNeeded();
      assert.deepEqual(await paths(),isAudit ? [auditPath] : [periodPath,ackPath(zone==='brisbane'?102:101)]);
      if (!isAudit) {
        await label('Drew fixture').waitFor();
        await label('Awaiting acknowledgement').waitFor();
        await label('5').waitFor();
      }
      if (baseline) {
        assert.equal(await label(/AEDT|AEST/).count(),0);
        await label(/3 Apr 2027.*8:30\s*am/i).scrollIntoViewIfNeeded();
      } else if (dates[zone]) {
        for (const date of dates[zone]) await label(date).scrollIntoViewIfNeeded();
        assert.equal(await clockIsUnavailable.count(),0);
      } else {
        assert.equal(await clockIsUnavailable.count(),rowTitles.length);
        assert.equal(await label(/AEDT|AEST/).count(),0);
      }
    }
    if (!baseline && !isAudit && width === 320) {
      const row = label('First autumn hour');
      const clamp = await row.evaluate(node => getComputedStyle(node).getPropertyValue('-webkit-line-clamp'));
      assert.ok(!clamp || clamp === 'none');
      const clock = dates[zone] ? label(dates[zone][0]) : clockIsUnavailable.first();
      const chip = clock.locator('..').getByText('Acknowledged', {exact:true});
      const [clockBox, chipBox] = await Promise.all([clock.boundingBox(), chip.boundingBox()]);
      assert.ok(clockBox && chipBox && chipBox.y >= clockBox.y + clockBox.height - 1 && clockBox.x + clockBox.width <= width + 1);
    }
    if (evidence) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:resolve(evidence,scenario+'.png'),animations:'disabled'});
    }
    assert.ok((await calls()).every(row=>row.method==='GET'));
    assert.deepEqual(errors,[]);
    assert.deepEqual(remote,[]);
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    console.log('PASS',baseline?'baseline':'candidate',scenario,route,width);
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
