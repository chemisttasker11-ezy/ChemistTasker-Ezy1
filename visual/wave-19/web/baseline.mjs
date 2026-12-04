import { chromium } from '../../../ct-wave19-posted-web/frontend_web/e2e/node_modules/playwright/index.mjs';
import { installApiFixture, json, roleUsers } from '../../../ct-wave19-posted-web/frontend_web/e2e/support/apiFixture.mjs';
import { mkdirSync } from 'node:fs';
const out = new URL(process.env.AFTER ? './after/' : './before/', import.meta.url).pathname; mkdirSync(out, {recursive:true});
for (const [width, theme, kind] of [[390,'light','denied'],[1440,'dark','unavailable'],[390,'light','loaded'],[390,'light','empty'],[320,'dark','malformed'],[390,'light','transient']]) {
  const browser = await chromium.launch({executablePath:'/tmp/chromium', args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
  const context = await browser.newContext({ viewport: {width,height:920}, timezoneId:'Australia/Brisbane',locale:'en-AU',colorScheme:theme });
  const page = await context.newPage();
  await page.route('**/*',route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode),theme);
  await installApiFixture(page, roleUsers.owner, (route, {path,method}) => {
    if (method === 'GET' && path.endsWith('/shifts/active/')) return json(route, []);
    if (method !== 'GET' || !path.endsWith('/shifts/active/51/')) return;
    if (kind === 'loaded') return json(route, {
      id: 51, pharmacy: 101, pharmacy_detail: { id:101, name:'Smoke Pharmacy', timezone:'Australia/Brisbane' },
      visibility:'PLATFORM', allowed_escalation_levels:['PLATFORM'], role_needed:'PHARMACIST', employment_type:'LOCUM',
      slots:[{id:61,date:'2026-12-30',start_time:'09:00:00',end_time:'17:00:00',rate:'65.00'}],
    });
    return json(route, { detail: 'Fixture knows no record field' }, kind === 'denied' ? 403 : kind === 'unavailable' ? 404 : 503);
  });
  page.on('response',r=>{if(r.status()>=400 && new URL(r.url()).pathname.startsWith('/api/')) console.log(r.status(),r.url());});
  await page.goto(`http://127.0.0.1:${process.env.AFTER ? 45435 : 45434}/dashboard/owner/${kind === 'empty' ? 'shift-center/active' : 'shifts/' + (kind === 'malformed' ? 'missing' : '51')}?workspace=internal&pharmacy_id=101`);
  await page.waitForLoadState('networkidle');
  await page.locator('main').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  console.log(kind, await page.locator('main').innerText());
  await page.screenshot({path:`${out}/${kind}-${width}-${theme}.png`});
  await browser.close();
}
