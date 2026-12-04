import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = process.env.CT_ROOT;
const app = resolve(root, 'ct-phase4-polish-20261203/frontend_web');
const { chromium } = await import(resolve(app, 'e2e/node_modules/playwright/index.mjs'));
const { installApiFixture, json, roleUsers } = await import(resolve(app, 'e2e/support/apiFixture.mjs'));
const args = ['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote'];
const matrix = [[390, 'light', 'posted'], [320, 'dark', 'empty'], [1440, 'light', 'posted'], [390, 'light', 'photo'], [390, 'dark', 'broken-cover']];
const text = 'Weekend cover update: the handover checklist has been refreshed.';
const initial = { pharmacies: [], organizations: [], community_groups: [], organization_groups: [],
  chemisttasker_hubs: [{ key: 'public', label: 'Everyone Hub', audience_type: 'PUBLIC' }, { key: 'pharmacist', label: 'Pharmacist Hub', audience_type: 'PHARMACIST' }] };
for (const [name, port] of [['original',45741], ['current',45742], ['refined',45743]]) {
 for (const [width, theme, state] of matrix) {
  if (name === 'original' && ['photo','broken-cover'].includes(state)) continue;
  const browser = await chromium.launch({executablePath:'/tmp/chromium', args});
  try {
   const page = await browser.newPage({viewport:{width,height:900}, deviceScaleFactor:1, colorScheme:theme});
   page.setDefaultTimeout(7000);
   await page.route('**/*', route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.fallback() : route.abort());
   await page.addInitScript(value => localStorage.setItem('ct-theme-mode', value), theme);
   await page.clock.setFixedTime(new Date('2026-12-03T10:00:00Z'));
   const pharmacy = ['photo','broken-cover'].includes(state);
   const title = pharmacy ? 'Seaside Pharmacy' : 'Pharmacist Hub';
   const coverPath = new URL(state === 'photo' ? '/synthetic-pharmacy-cover.jpg' : '/synthetic-missing-cover.jpg', 'http://127.0.0.1:'+port).href;
   if (pharmacy) await page.route(coverPath, route => state === 'photo'
    ? route.fulfill({path: resolve(app,'landing_next/public/images/editorial/regional_pharmacy_community.jpg'),contentType:'image/jpeg'})
    : route.fulfill({status:404,body:''}));
   const context = pharmacy ? {...initial, pharmacies:[{id: 101,name:title,about:'Synthetic team',cover_image_url:coverPath,can_manage_profile:true}],default_pharmacy_id:101} : initial;
   const post = {id:85, scope_type:pharmacy?'pharmacy':'platform', scope_target_id:pharmacy?101:'pharmacist', platform_hub:pharmacy?null:'pharmacist',
    body:text,allow_comments:true,comment_count:0,reaction_summary:{},author:{id:719,user_details:{id:77,first_name:'Avery',last_name:'Example',username:'avery-example'},role:'PHARMACIST'},
    is_pinned:true,recent_comments:[],attachments:[],created_at:'2026-12-03T09:30:00Z'};
   const reads=[];
   await installApiFixture(page, {...(pharmacy ? roleUsers.owner : roleUsers.pharmacist), public_community_enabled:true}, (route, {path, method, url}) => {
    if (!path.startsWith('/api/v1/hub/')) return;
    assert.equal(method,'GET','visual fixtures are read-only'); reads.push([path,url.search]);
    if (path === '/api/v1/hub/context/') return json(route, context);
    if (path === '/api/v1/hub/posts/') return json(route, state === 'empty' ? [] : [post]);
    if (path === '/api/v1/hub/polls/') return json(route, []);
    return json(route, []);
   });
   await page.goto('http://127.0.0.1:'+port+'/dashboard/pharmacy-hub?'+(pharmacy?'scope=pharmacy&pharmacy_id=101':'scope=platform&platform_hub=pharmacist'));
   const heading=page.getByRole('heading',{name:title,exact:true}); await heading.waitFor();
   const content=state==='empty'?page.getByRole('heading',{name:'No posts yet'}):page.getByText(text,{exact:true});
   await content.waitFor(); await page.evaluate(() => document.fonts.ready);
   const action = page.getByRole('button',{name:/^Write (a post|something)/}).first();
   const image=page.locator('img').filter({hasNotText:/ZZZ/}).and(page.locator('img[src*="synthetic-"]'));
   if (state==='photo') {
    await image.waitFor(); assert.ok(await image.evaluate(el=>el.decode().then(()=>el.naturalWidth)));
   }
   if (state==='broken-cover') await image.waitFor({state:'detached'});
   const result={name,width,theme,state,headingY:Math.round((await heading.boundingBox()).y),contentY:Math.round((await content.boundingBox()).y),
    actionY:(await action.count()) ? Math.round((await action.boundingBox()).y) : null,
    actionHeight:(await action.count()) ? Math.round((await action.boundingBox()).height) : null,
    scrollWidth:await page.evaluate(()=>document.documentElement.scrollWidth),reads};
   if (name==='refined') {
    const main='main[aria-label="'+title+'"]';
    await page.addScriptTag({path:resolve(root,'phase4-readiness/tools/web-qa/node_modules/axe-core/axe.min.js')});
    result.violations=await page.evaluate(selector=>window.axe.run(selector,{runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}).then(r=>r.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])),main);
    assert.equal(result.scrollWidth,width);
   }
   console.log(JSON.stringify(result));
   await page.screenshot({path:`${name}-${state}-${width}-${theme}.png`,animations:'disabled'});
  } finally { await browser.close(); }
 }
}
