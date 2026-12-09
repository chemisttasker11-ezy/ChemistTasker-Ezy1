import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const baseline = process.argv.includes('--baseline');
const port = Number(process.env.CT_BIO_PORT ?? 5648);
const base = 'http://127.0.0.1:' + port;
const evidence = process.env.CT_BIO_EVIDENCE;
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
  const cases = [
    ['explorer', 'healthy', 390, 1], ['pharmacist', 'healthy', 390, 1], ['otherstaff', 'healthy', 390, 1],
    ['explorer', 'temporary', 320, 1.5], ['pharmacist', 'denied', 390, 1], ['otherstaff', 'invalid', 390, 1],
    ['explorer', 'switch', 390, 1], ['otherstaff', 'draft-switch', 390, 1], ['explorer', 'hold-picker', 390, 1],
    ['pharmacist', 'hold-save', 390, 1], ['otherstaff', 'wrong-role', 390, 1],
    ['explorer', 'empty', 390, 1], ['explorer', 'save', 390, 1],
  ];
  for (const [role, scenario, width, scale] of cases.filter(row => (!baseline || ['healthy', 'temporary', 'draft-switch'].includes(row[1]))
      && (!process.env.CT_BIO_CASE || [row[1], row[0] + ':' + row[1]].includes(process.env.CT_BIO_CASE)))) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const errors = [], remote = [];
    page.setDefaultTimeout(22000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : (remote.push(route.request().url()), route.abort()));
    await page.goto(base + '/' + role + '/profile-bio?scenario=' + scenario + '&scale=' + scale, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const capture = async suffix => {
      if (!evidence) return;
      await page.evaluate(() => document.fonts.ready);
      // Settle Paper field-label transitions before taking matched visual evidence.
      await delay(450);
      await page.screenshot({ path: resolve(evidence, role + '-' + scenario + '-' + suffix + '.png'), animations: 'disabled' });
    };
    const calls = () => page.evaluate(() => window.bioCalls);
    const waitCalls = (n, method = 'GET', id) => page.waitForFunction(({n, method, id}) => window.bioCalls?.filter(c => c.method === method && (!id || c.id === id)).length === n, {n, method, id});
    const note = page.getByPlaceholder('Add a short note about you...');
    const waitValue = value => page.waitForFunction(v => document.querySelector('textarea')?.value === v, value);
    const save = page.getByRole('button', { name: 'Save Profile', exact: true });
    const resume = page.getByRole('button', { name: 'View current resume', exact: true });
    const pick = page.getByRole('button', { name: /^(Upload|Change) resume$/ });
    const noForm = async () => {
      assert.equal(await [note, save, resume, pick].reduce(async (sum, control) => await sum + await control.count(), Promise.resolve(0)), 0);
    };
    const press = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
    const fits = async locator => {
      const box = await locator.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44, JSON.stringify(box));
    };
    const nextAccount = async () => {
      await page.evaluate(() => window.beginBioSwitch());
      await noForm();
      await page.evaluate(() => window.commitBioSwitch());
    };
    if (scenario === 'healthy') {
      await waitValue('First account bio'); await resume.waitFor(); await save.waitFor();
      if (role === 'pharmacist') await page.waitForFunction(() => [...document.querySelectorAll('input')].some(el => el.value === 'First account cover'));
      else assert.equal(await page.getByText('Professional indemnity cover', {exact:true}).count(), 0);
      await capture('form');
    } else if (baseline && scenario === 'temporary') {
      await save.waitFor();
      assert.equal(await note.inputValue(), '');
      assert.equal(await page.getByText('Request failed with status 503', { exact: true }).isVisible(), true);
      await capture('false-editable');
    } else if (baseline && scenario === 'draft-switch') {
      await waitValue('First account bio'); await resume.waitFor();
      await note.fill('Unsubmitted first draft'); await pick.click();
      await page.getByText('unsaved-fixture.pdf').waitFor();
      await page.evaluate(() => { window.beginBioSwitch(); window.commitBioSwitch(); });
      await waitValue('Unsubmitted first draft');
      assert.equal(await page.getByText('unsaved-fixture.pdf').isVisible(), true);
      assert.deepEqual((await calls()).map(c => c.id), [77]);
      await capture('stale-draft');
    } else if (scenario === 'temporary' || scenario === 'invalid') {
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      const exit = page.getByRole('button', { name: 'Back to profile', exact: true });
      await retry.waitFor(); await noForm();
      assert.equal(await page.getByText('Synthetic private server detail').count(), 0);
      await fits(retry); await fits(exit); await capture('recovery');
      await press(retry);
      if (scenario === 'temporary') {
        await page.keyboard.press('Enter'); await waitCalls(2); await noForm();
        await page.evaluate(() => window.releaseRetry());
      }
      await waitValue('First account bio'); await resume.waitFor(); await save.waitFor();
      assert.deepEqual((await calls()).map(c => c.id), [77,77]);
    } else if (scenario === 'denied') {
      const exit = page.getByRole('button', { name: 'Back to profile', exact: true });
      await exit.waitFor(); await noForm(); await fits(exit);
      assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 0);
      assert.equal(await page.getByText('Synthetic private server detail').count(), 0);
      assert.equal((await calls()).length, 1);
      await press(exit);
      await page.waitForURL('**/pharmacist/profile');
    } else if (scenario === 'switch') {
      await waitCalls(1); await noForm();
      await nextAccount(); await waitValue('Second account bio');
      await page.evaluate(() => window.releaseOld());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await note.inputValue(), 'Second account bio');
      assert.equal(await resume.count(), 0);
      assert.deepEqual((await calls()).map(c => c.id), [77,88]);
    } else if (scenario === 'draft-switch' || scenario === 'hold-picker' || scenario === 'hold-save') {
      await waitValue('First account bio'); await resume.waitFor();
      await note.fill('Unsubmitted first draft');
      if (scenario === 'hold-save') {
        await save.click(); await waitCalls(1,'PATCH',77);
        assert.deepEqual((await calls()).find(c => c.method === 'PATCH').payload, { tab: 'profile', short_bio: 'Unsubmitted first draft' });
      } else {
        await pick.click();
        if (scenario === 'draft-switch') await page.getByText('unsaved-fixture.pdf').waitFor();
      }
      await nextAccount(); await waitCalls(1,'GET',88); await noForm();
      await page.evaluate(() => { window.releaseSecond(); window.releasePicker(); window.releaseSave(); });
      await waitValue('Second account bio');
      assert.equal(await resume.count(), 0);
      assert.equal(await page.getByText('unsaved-fixture.pdf').count(), 0);
      assert.equal((await calls()).filter(c=>c.method === 'PATCH' && c.id === 88).length, 0);
      if (scenario === 'hold-save') {
        assert.equal(await page.locator('input').evaluateAll(els => els.filter(el => el.value === 'Second account cover').length),1);
        assert.equal(await page.locator('input').evaluateAll(els => els.filter(el => el.value === 'First account cover').length),0);
      }
    } else if (scenario === 'wrong-role') {
      await page.getByText('Bio unavailable', {exact:true}).waitFor(); await noForm();
      assert.equal((await calls()).length,0);
    } else if (scenario === 'empty') {
      await save.waitFor(); assert.equal(await note.inputValue(),''); assert.equal(await resume.count(),0);
    } else {
      await waitValue('First account bio');
      await note.fill('Synthetic updated bio'); await save.click(); await waitCalls(1,'PATCH',77);
      await waitValue('Synthetic updated bio');
      assert.deepEqual((await calls()).find(c => c.method==='PATCH').payload,{tab:'profile',short_bio:'Synthetic updated bio'});
    }
    for (const c of await calls()) {
      assert.equal(c.authorised,true); assert.equal(c.path,`/api/v1/${role}/onboarding/me/`);
      assert.ok(c.method === 'GET' || ((scenario === 'save' || scenario === 'hold-save') && c.method==='PATCH'));
    }
    assert.deepEqual(await page.evaluate(() => window.bioUnexpected), []);
    assert.deepEqual(remote, []); assert.deepEqual(errors, []);
    console.log('PASS', baseline ? 'baseline' : 'candidate', role, scenario, width, scale);
    await page.close();
  }
} catch (error) { console.error(logs); throw error; } finally { await browser?.close(); server.kill(); }
