import { chromium } from '../../../ct-wave20-shell-dark/frontend_web/e2e/node_modules/playwright/index.mjs';
import { installApiFixture, json, roleUsers } from '../../../ct-wave20-shell-dark/frontend_web/e2e/support/apiFixture.mjs';

const stage = process.env.STAGE ?? 'before';
const port = stage === 'before' ? 45440 : 45441;
for (const [contextName, role, area, theme, width] of [
  ['owner','owner','owner','dark',1440], ['admin','admin','admin/101','dark',1440],
  ['owner','owner','owner','light',1440], ['admin','admin','admin/101','dark',390],
]) {
  const browser = await chromium.launch({executablePath:'/tmp/chromium',args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
  try {
    const page = await browser.newPage({viewport:{width,height:920},timezoneId:'Australia/Brisbane',locale:'en-AU',colorScheme:theme});
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.addInitScript(value=>localStorage.setItem('ct-theme-mode',value),theme);
    await installApiFixture(page,roleUsers[role],(route,{path,method}) =>
      method === 'GET' && path.endsWith('/shifts/active/51/') ? json(route,{detail:'Unavailable fixture'},404) : undefined);
    const url=new URL('/dashboard/'+area+'/shifts/51?workspace=internal&pharmacy_id=101','http://127.0.0.1:'+port);
    await page.goto(url.href);
    const masthead=page.locator('[data-ct-dashboard-masthead]');
    await page.getByText('This shift isn’t available',{exact:true}).waitFor();
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForLoadState('networkidle');
    const metrics=await masthead.evaluate(header=>{
      const nodes=[...header.querySelectorAll('[data-ct-tokens] .MuiTypography-root')];
      const dims=node=>{const {x,y,width,height}=node.getBoundingClientRect(); return{x,y,width,height};};
      return {bg:getComputedStyle(header).backgroundColor, masthead:dims(header),
        labels:nodes.map(n=>({text:n.textContent.trim(),colour:getComputedStyle(n).color,rect:dims(n)}))};
    });
    const name=contextName+'-'+width+'-'+theme;
    console.log(JSON.stringify({name,...metrics}));
    await page.screenshot({path:new URL('./'+stage+'/'+name+'.png',import.meta.url).pathname});
  } finally { await browser.close(); }
}
