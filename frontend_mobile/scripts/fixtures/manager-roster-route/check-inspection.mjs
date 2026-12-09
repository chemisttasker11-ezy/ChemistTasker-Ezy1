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
const baseline = process.argv.includes('--baseline');
const selected = process.env.CT_MANAGER_ROSTER_INSPECTION_CASE;
const readiness = () => new Promise(done => {
  const req = get(origin, response => { response.resume(); done(response.statusCode === 200); });
  req.on('error', () => done(false));
  req.setTimeout(1000, () => req.destroy());
});
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '', browser;
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-12000); });
const scenarios = (baseline ? ['audit-direct', 'audit-malformed', 'ack-malformed', 'audit-healthy', 'ack-healthy'] :
  ['audit-direct', 'audit-malformed', 'audit-healthy', 'ack-healthy', 'audit-denied', 'audit-scope', 'audit-empty', 'ack-retry', 'ack-malformed', 'ack-unpublished'])
  .filter(name => !selected || name === selected || name.startsWith(selected + '-'));
const periodPath = '/api/v1/attendance/roster/period/';
const auditPath = '/api/v1/attendance/roster/audits/';
const ackPath = '/api/v1/attendance/roster/acknowledgements/101/';
assert.ok(scenarios.length);
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (let attempt = 0; !(await readiness()); attempt++) {
    assert.equal(server.exitCode, null, logs);
    assert.ok(attempt < 170, logs);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM_PATH, args: ['--disable-dev-shm-usage', '--disable-gpu'] });
  for (const name of scenarios) {
    const isAudit = name.startsWith('audit');
    const route = '/manager/roster/' + (isAudit ? 'audit' : 'acknowledgements');
    const width = name.endsWith('malformed') || name === 'ack-retry' ? 320 : 390;
    const page = await browser.newPage({ viewport: { width, height: 940 }, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' });
    const errors = [], remote = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(17000);
    await page.route('**/*', request => new URL(request.request().url()).origin === origin
      ? request.continue() : (remote.push(request.request().url()), request.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T00:00:00Z'));
    await page.goto(origin + route + '?scenario=inspection-' + name + '&scale=' + (width === 320 ? 1.4 : 1), { waitUntil: 'domcontentloaded' });
    const label = value => page.getByText(value, {exact:true});
    const button = value => page.getByRole('button', { name:value, exact:true });
    const press = async value => {
      const control = button(value);
      const box = await control.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44, JSON.stringify(box));
      await control.focus();
      await page.keyboard.press('Enter');
    };
    const snap = async state => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(evidence, name + '-' + state + '.png'), animations:'disabled' });
    };
    const calls = () => page.evaluate(() => window.calls.map(row => ({ path:row.path, query:row.query, method:row.method })));
    const paths = async () => (await calls()).map(row => row.path);
    const empty = label(isAudit ? 'No audit activity' : 'No acknowledgement data');
    const confirmed = label(isAudit ? /^Sydney fixture manager/ : 'Jordan fixture');
    if (name.endsWith('-healthy')) {
      await confirmed.waitFor();
      await snap('healthy');
      assert.deepEqual(await paths(), isAudit ? (baseline ? [periodPath,auditPath] : [auditPath]) : [periodPath,ackPath]);
    } else if (baseline && name === 'audit-direct') {
      await label('Unable to load').waitFor();
      assert.deepEqual(await paths(), [periodPath]);
    } else if (baseline) {
      await empty.waitFor();
      assert.equal(await label('Unable to load').count(), 0);
    } else if (name === 'audit-direct') {
      await confirmed.waitFor();
      assert.deepEqual(await paths(), [auditPath]);
      await snap('healthy');
    } else if (name === 'audit-scope') {
      await page.waitForFunction(path => (window.calls??[]).some(row=>row.path===path), auditPath);
      assert.equal(await empty.count(), 0);
      await page.evaluate(() => window.selectInspectionPharmacy());
      await label(/^Brisbane fixture manager/).waitFor();
      await page.evaluate(() => window.releaseInspectionRead());
      await delay(200);
      assert.equal(await confirmed.count(), 0);
      assert.deepEqual((await calls()).filter(row=>row.path===auditPath).map(row=>row.query.pharmacy_id), ['11', '12']);
    } else if (name === 'audit-denied') {
      await label('Roster access unavailable').waitFor();
      assert.equal(await empty.count(), 0);
      assert.equal(await button('Retry roster').count(), 0);
      assert.equal(await label('Private audit authority diagnostic').count(), 0);
      await press('Open your dashboard');
      await page.waitForURL('**/admin-invitations');
      assert.deepEqual(await paths(), [auditPath]);
    } else if (name === 'audit-empty' || name === 'ack-unpublished') {
      await empty.waitFor();
      await snap('empty');
      assert.deepEqual(await paths(), [isAudit ? auditPath : periodPath]);
      await press('Open this pharmacy’s roster');
      await page.waitForURL('**/manager/roster?pharmacyId=11');
    } else {
      await label('Roster not confirmed').waitFor();
      assert.equal(await empty.count(), 0);
      assert.equal(await label('Private acknowledgement diagnostic').count(), 0);
      assert.equal(await confirmed.count(), 0);
      await snap('retry');
      await press('Retry roster');
      await confirmed.waitFor();
      const reads = await calls();
      assert.deepEqual(reads.map(row=>row.path), isAudit ? [auditPath,auditPath] : [periodPath,ackPath,periodPath,ackPath]);
      assert.deepEqual(reads.filter(row=>row.path===periodPath).map(row=>row.query), isAudit ? [] : [reads[0].query,reads[0].query]);
      if (!isAudit) await label('Drew fixture').waitFor();
      await snap('healthy');
    }
    assert.ok((await calls()).every(row=>row.method==='GET'));
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    assert.deepEqual(await page.evaluate(()=>window.unexpected), []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', name, route);
    await page.close();
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
