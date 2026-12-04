import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

if (!process.env.CT_SOURCE_ROOT || !process.env.CT_CHROMIUM || !process.env.CT_AXE_JS) {
  throw new Error('Set CT_SOURCE_ROOT, CT_CHROMIUM and CT_AXE_JS. The preview can only be loopback.');
}
const e2e = path => pathToFileURL(resolve(process.env.CT_SOURCE_ROOT, 'frontend_web/e2e', path)).href;
const { chromium } = await import(e2e('node_modules/playwright/index.mjs'));
const { installApiFixture, json, roleUsers } = await import(e2e('support/apiFixture.mjs'));
const [version, scenario, widthArg, port, theme = 'light'] = process.argv.slice(2);
const supplement = ['mine-denied', 'calendar-loading', 'calendar-manual', 'calendar-recovered'].includes(scenario);
const suffix = theme === 'dark' ? '-dark' : '';
const calendarScenarios = ['calendar-fault', 'calendar-loading', 'calendar-manual', 'calendar-recovered'];
let calendarReads = 0;
let releaseCalendar;
const calendarGate = new Promise(resolve => { releaseCalendar = resolve; });
const width = Number(widthArg);
const origin = 'http://127.0.0.1:' + port;
const browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM, args: ['--single-process', '--no-sandbox', '--disable-setuid-sandbox', '--no-zygote'] });
const user = roleUsers.explorer;
const trace = [];
const writes = [];
const file = name => fileURLToPath(new URL(name, import.meta.url));

try {
  const context = await browser.newContext({ viewport: { width, height: 960 }, locale: 'en-AU', timezoneId: 'Australia/Brisbane' });
  const page = await context.newPage();
  await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), theme);
  await page.route('**/*', route => new URL(route.request().url()).origin === origin && route.request().method() === 'GET' ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', ws => ws.close());
  await installApiFixture(page, user, async (route, { path, method, url }) => {
    if (path.endsWith('/users/ws-ticket/')) { await route.abort(); return true; }
    if (method !== 'GET' && method !== 'OPTIONS' && !path.endsWith('/users/token/refresh/')) {
      writes.push([method, path]);
      await route.abort();
      return true;
    }
    if (path.endsWith('/user-availability/') && method === 'GET') {
      calendarReads += 1;
      const fault = calendarScenarios.includes(scenario) && calendarReads === 1;
      trace.push(['calendar', fault ? 503 : 200]);
      if (fault) return json(route, { detail: 'Synthetic calendar unavailable' }, 503);
      if (calendarScenarios.includes(scenario)) {
        if (scenario === 'calendar-manual' || scenario === 'calendar-loading') await calendarGate;
        return json(route, [{ id: 501, date: '2099-01-01', start_time: '09:00:00', end_time: '17:00:00', notes: 'Synthetic calendar only' }]);
      }
      return json(route, []);
    }
    if (path.endsWith('/explorer-posts/') && method === 'GET' && url.searchParams.get('mine')) {
      const status = scenario === 'mine-fault' ? 503 : scenario === 'mine-denied' ? 403 : 200;
      trace.push(['mine', status]);
      return status === 200 ? json(route, []) : json(route, { detail: 'Synthetic saved pitch unavailable' }, status);
    }
  });
  await page.goto(origin + '/dashboard/explorer/interests?pitch=1');
  const dialog = page.getByRole('dialog', { name: 'Pitch Yourself' });
  await dialog.waitFor();
  let actionHeight = null;
  let scopedAxe = null;
  if (scenario === 'mine-denied') {
    await dialog.getByRole('button', { name: 'Back to Talent Board' }).waitFor();
  } else if (scenario === 'mine-fault') {
    if (version === 'before') await dialog.getByText('Request failed with status 503').waitFor();
    else { await dialog.getByRole('alert').getByText(/couldn’t load your saved pitch/).waitFor(); }
  } else {
    await dialog.getByRole('tab', { name: 'Time Availability' }).click();
    await dialog.getByText('Your Time Slots', { exact: true }).waitFor();
    if (scenario === 'no-slots') {
      await dialog.getByText('No time slots added yet.', { exact: true }).evaluate(el => el.scrollIntoView({ block: 'end' }));
    } else {
      if (supplement) {
        await dialog.getByRole('button', { name: 'Reload calendar' }).click();
        if (scenario === 'calendar-manual') {
          await dialog.getByLabel('Date', { exact: true }).fill('2099-01-02');
          await dialog.getByLabel('Notes', { exact: true }).fill('Manual synthetic slot');
          await dialog.getByRole('button', { name: 'Add Availability' }).click();
          releaseCalendar();
          await dialog.getByRole('status').getByText(/The times you added are unchanged/).waitFor();
        } else if (scenario === 'calendar-loading') {
          await dialog.getByRole('status').getByText(/Loading your private calendar/).waitFor();
        } else {
          await dialog.getByRole('button', { name: 'Use calendar times' }).waitFor();
        }
      }
      await dialog.locator('.MuiDialogContent-root').evaluate(el => { el.scrollTop = 0; });
    }
  }
  await page.screenshot({ path: file(`./${scenario}-${width}${suffix}-${version}.png`), animations: 'disabled' });
  const viewport = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.equal(viewport.width, viewport.scroll);
  if (version === 'after' && (scenario === 'mine-fault' || scenario === 'calendar-fault')) {
    const action = dialog.getByRole('button', { name: scenario === 'mine-fault' ? 'Reload pitch' : 'Reload calendar', exact: true });
    actionHeight = (await action.boundingBox()).height;
    assert.ok(actionHeight >= 44, 'recovery action target');
    await page.addScriptTag({ path: process.env.CT_AXE_JS });
    scopedAxe = await page.evaluate(async () => {
      const result = await window.axe.run('[role="dialog"] [role="alert"]', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
      return result.violations.map(({ id, impact }) => ({ id, impact }));
    });
    assert.deepEqual(scopedAxe, []);
  }
  if (scenario === 'calendar-loading') { releaseCalendar(); await dialog.getByRole('button', {name:'Use calendar times'}).waitFor(); }
  assert.deepEqual(writes, []);
  writeFileSync(file(`./${scenario}-${width}${suffix}-${version}.json`), JSON.stringify({ version, scenario, width, theme, trace, writes, actionHeight, scopedAxe, viewport }, null, 2)+'\n');
  console.log(version, scenario, width, theme, JSON.stringify(trace), actionHeight, scopedAxe, 'zero business writes');
} finally { await browser.close(); }
