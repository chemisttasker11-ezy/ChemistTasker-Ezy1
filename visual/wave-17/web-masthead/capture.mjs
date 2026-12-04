import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const source = process.env.CT_SOURCE_ROOT;
const app = new URL(process.env.CT_APP_ORIGIN);
assert.equal(app.hostname, '127.0.0.1');
const support = file => pathToFileURL(resolve(source, 'frontend_web/e2e', file));
const { chromium } = await import(support('node_modules/playwright/index.mjs'));
const { installApiFixture, json } = await import(support('support/apiFixture.mjs'));

const first = { id: 155, name: 'Harbourview Community Pharmacy and Wellness Centre' };
const second = { id: 166, name: 'Rivergum Pharmacy' };
const manager = {
  id: 91, username: 'manager-probe-only', first_name: 'Morgan', last_name: 'Taylor',
  email: 'synthetic-manager@example.test', role: 'PHARMACY_MANAGER', is_mobile_verified: true,
  memberships: [first, second].map(p => ({ pharmacy_id: p.id, pharmacy_name: p.name, role: 'CONTACT', status: 'ACCEPTED', is_active: true })),
  pharmacies: [first, second],
  admin_assignments: [
    { id: 911, pharmacy_id: first.id, pharmacy_name: first.name, admin_level: 'ROSTER_MANAGER', capabilities: ['MANAGE_ROSTER', 'MANAGE_COMMUNICATIONS'], is_active: true },
    { id: 912, pharmacy_id: second.id, pharmacy_name: second.name, admin_level: 'COMMUNICATION_MANAGER', capabilities: ['MANAGE_COMMUNICATIONS'], is_active: true }
  ],
};
const width = Number(process.argv[2]);
const state = process.argv[3];
if (state === 'dual') { manager.role = 'PHARMACIST'; manager.memberships = manager.memberships.slice(0, 1); }
const site = state === 'staff-only' ? second : first;
const empty = state === 'empty';
const rosterError = state === 'outage' || state === 'roster-outage';
const pillError = state === 'outage' || state === 'pills-outage';
const key = state + '-' + width;
const reads = [];
const writes = [];
const relevantResponses = [];
const seedDashboard = {
  selected_pharmacy: site,
  shift_summary: { open_count: empty ? 0 : 7, confirmed_count: empty ? 0 : 3, all_count: empty ? 0 : 11, upcoming_confirmed_count: empty ? 0 : 3 },
  upcoming_stats: empty ? { today: 0, week: 0, month: 0 } : { today: 0, week: 1, month: 2 },
  workspace_upcoming_stats: empty ? { today: 0, week: 0, month: 0 } : { today: 4, week: 9, month: 14 },
  upcoming_shifts_count: empty ? 0 : 9,
  activity: empty ? [] : [{ title: 'Roster cover confirmed', description: site.name, time: 'Today', kind: 'confirmed', action_url: '/dashboard/owner/shifts/401' }],
  shifts: empty ? [] : [{ id: 401, pharmacy_name: site.name, date: '2027-01-12' }],
};
const browser = await chromium.launch({ executablePath: process.env.CT_CHROMIUM, args: ['--single-process', '--no-sandbox', '--disable-setuid-sandbox', '--no-zygote'] });
try {
  const page = await browser.newPage({ viewport: { width, height: 960 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await page.addInitScript(theme => localStorage.setItem('ct-theme-mode', theme), process.env.CT_THEME || 'light');
  await page.routeWebSocket("**/*", ws => ws.close());
  await installApiFixture(page, state === 'staff-only' ? { ...manager, memberships: manager.memberships.slice(1), pharmacies: [second], admin_assignments: manager.admin_assignments.slice(1) } : manager, async (route, { path, method, url }) => {
    if (path.endsWith('/users/ws-ticket/')) { await route.abort(); return true; }
    if (method !== 'GET' && method !== 'OPTIONS' && !path.endsWith('/users/token/refresh/')) {
      writes.push({method,path}); await route.abort(); return true;
    }
    if (path.endsWith('/dashboard/owner/')) {
      reads.push({ method, workspace: url.searchParams.get('workspace'), pharmacy: url.searchParams.get('pharmacy_id') });
      return rosterError ? json(route, { detail: 'Synthetic service unavailable' }, 503) : json(route, seedDashboard);
    }
    if (path.endsWith('/pill-rewards/balance/')) return pillError ? json(route, { detail: 'Synthetic wallet unavailable' }, 503) : json(route, { balance: 38, shift_post_cost: 5 });
    if (path.endsWith('/pharmacies/')) return json(route, [first, second]);
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === app.origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))
      ? route.fallback() : route.abort();
  });
  page.on('response', response => {
    if (/\/dashboard\/owner\/|\/pill-rewards\/balance\//.test(response.url()))
      relevantResponses.push({ resource: new URL(response.url()).pathname, status: response.status() });
  });
  // Deliberately omit query parameters so the real layout must restore its assigned scope.
  await page.goto(new URL(`/dashboard/admin/${site.id}/overview`, app).href, { waitUntil: 'networkidle' });

  await page.getByRole('heading', { name: 'Pharmacy operations' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const profile = page.getByRole('button', { name: 'profile menu', exact: true }).filter({visible: true});
  const head = await profile.innerText();
  if (width >= 900) assert.match(head, /Roster Manager/);
  await page.screenshot({ path: resolve(process.env.CT_EVIDENCE, key + '-header.png'), animations: "disabled" });
  let legacy;
  const legacySwitch = page.getByRole('button', {name: 'Admin', exact: true});
  if (state === 'dual') {
    await legacySwitch.click();
    const menu = page.getByRole('menu').filter({visible: true});
    await menu.getByText('Communication Manager',{exact:true}).waitFor();
    await menu.evaluate(async (node) => Promise.allSettled(node.getAnimations({subtree:true}).map(a=>a.finished)));
    await page.waitForTimeout(320);
    legacy = await menu.innerText();
    assert.match(legacy, /Roster Manager/);
    await page.screenshot({path:resolve(process.env.CT_EVIDENCE,key+'-switcher.png')});
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
  }
  await profile.click();
  const roleMenu = page.getByRole('menu').filter({visible: true});
  await roleMenu.getByText('Roster Manager', {exact: true}).waitFor();
  await roleMenu.evaluate(async (node) => Promise.allSettled(node.getAnimations({subtree:true}).map(a=>a.finished)));
  await page.waitForTimeout(320);
  const friendly = await roleMenu.innerText();
  assert.match(friendly,/Communication Manager/);
  await page.screenshot({path:resolve(process.env.CT_EVIDENCE,key+'-profile.png')});

  let pharmacyOptions;
  if (state === 'dual') {
    await page.keyboard.press('Escape');
    await roleMenu.waitFor({state:'hidden'});
    await page.getByRole('button', {name:'Pharmacist',exact:true}).click();
    await page.waitForURL(/dashboard\/pharmacist\/overview/);
    await page.getByRole("button", {name:/Select pharmacy workspace/}).waitFor({state:"attached"});
    await page.evaluate(() => document.fonts.ready);
    const admin = page.getByRole('button', {name: 'Admin', exact: true});
    const geometry = await admin.evaluate(node => {
      const group=node.parentElement; const wrapper=group.parentElement;
      const row=getComputedStyle(wrapper).display==='contents' ? wrapper.parentElement : wrapper;
      const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height,top:r.top,bottom:r.bottom,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth};};
      return {viewport:innerWidth,row:rect(row),group:rect(group),admin:rect(node),scopeButtons:[...node.closest('[data-ct-dashboard-masthead]').querySelectorAll('button')].filter(el=>el.getClientRects().length).map(el=>({label:el.getAttribute('aria-label')||el.textContent,box:rect(el)})),overflow:getComputedStyle(row).overflowX,scrollLeft:row.scrollLeft};
    });
    await page.screenshot({path:resolve(process.env.CT_EVIDENCE,key+'-personal.png')});
    if (process.env.CT_AXE_JS) {
      await page.addScriptTag({path:process.env.CT_AXE_JS});
      const violations=await page.evaluate(async () => {
        const result=await window.axe.run('[data-ct-dashboard-masthead]',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});
        return result.violations.map(({id,impact})=>({id,impact}));
      });
      writeFileSync(resolve(process.env.CT_EVIDENCE,key+'-personal-axe.json'),JSON.stringify(violations,null,2));
    }
    await admin.focus();
    const onFocus = await admin.evaluate(node=>{
      const panel=node.parentElement.parentElement;
      return { scrollLeft:panel.scrollLeft, adminRight:node.getBoundingClientRect().right, rowRight:panel.getBoundingClientRect().right };
    });
    writeFileSync(resolve(process.env.CT_EVIDENCE,key+'-personal.json'),JSON.stringify({geometry,onFocus},null,2));

  }
  assert.deepEqual(writes,[]);
  writeFileSync(resolve(process.env.CT_EVIDENCE,key+'.json'),JSON.stringify({width, role:manager.role, path:new URL(page.url()).pathname, head, legacy, friendly, pharmacyOptions, reads,writes},null,2));
  console.log(key, 'PASS');
} finally { await browser.close(); }
