import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.env.CT_SOURCE_ROOT || !process.env.CT_CHROMIUM) throw Error('Set CT_SOURCE_ROOT and CT_CHROMIUM');
const e2e = resolve(process.env.CT_SOURCE_ROOT,'frontend_web/e2e');
const { chromium } = await import(pathToFileURL(resolve(e2e,'node_modules/playwright/index.mjs')).href);
const { installApiFixture, json, roleUsers } = await import(pathToFileURL(resolve(e2e,'support/apiFixture.mjs')).href);

const bases = process.argv.slice(2).map(v=>new URL(v));
if (bases.length===0 || bases.some(url=>url.hostname !== '127.0.0.1')) throw Error('Loopback fixture only');
const name='Harbour Health Pharmacy and Wellness Centre';
const pharmacy = {id:101, name};
const owner = {...roleUsers.owner, first_name:'Morgan', last_name:'Harper',
  memberships:[{...roleUsers.owner.memberships[0],pharmacy_name:name}],pharmacies:[pharmacy]};
const data={selected_pharmacy:pharmacy,
  shift_summary:{open_count:3,confirmed_count:9,upcoming_confirmed_count:5,all_count:9},
  upcoming_stats:{today:12,week:20,month:25},workspace_upcoming_stats:{today:2,week:6,month:11},
  invoice_summary:{unpaid_count:2,unpaid_total:'$12,740.50'},
  shifts:[{id:401,pharmacy_name:name,date:'2027-01-12'},{id:402,pharmacy_name:name,date:'2027-01-13'}],
  activity:[{title:'Booked cover',description:name,kind:'shift',time:'Today'}]};
const samples=[];
for (let trial=0;trial<5;trial++) {
 for (const i of (trial%2===0 ? bases.map((_,i)=>i) : bases.map((_,i)=>i).reverse())) {
  const base=bases[i];
  const browser = await chromium.launch({executablePath:process.env.CT_CHROMIUM,args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
  try {
    const page = await browser.newPage({viewport:{width:390,height:960},deviceScaleFactor:1});
    const ownerReads=[];
    await installApiFixture(page,owner,(route,{path,method,url})=>{
      if (path.endsWith('/dashboard/owner/') && method==='GET') {ownerReads.push({workspace:url.searchParams.get('workspace'), pharmacy:url.searchParams.get('pharmacy_id')});return json(route,data);}
      if (path.endsWith('/pharmacies/')) return json(route,[pharmacy]);
      if (path.endsWith('/pill-rewards/balance/')) return json(route,{balance:46});
    });
    await page.route('**/*', route=>{
      const url=new URL(route.request().url());
      if (url.origin===base.origin) return route.fallback();
      if (url.origin==='http://127.0.0.1:8000' && url.pathname.startsWith('/api/')) return route.fallback();
      return route.abort();
    });
    await page.addInitScript(() => localStorage.setItem('ct-theme-mode','light'));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    const start=performance.now();
    await page.goto(new URL('/dashboard/owner/overview?workspace=internal&pharmacy_id=101',base).href,{waitUntil:'domcontentloaded'});
    const upcoming=page.getByRole('heading',{name:'Upcoming shifts'});
    await upcoming.waitFor({state:'visible'});
    const amount=page.getByText('$12,740.50',{exact:true});
    await amount.waitFor({state:'visible'});
    const ready=Math.round(performance.now()-start);
    const bound=await upcoming.boundingBox();
    samples.push({variant:i,trial:trial+1,contentReadyMs:ready,upcomingHeadingY:Math.round(bound.y),
      ownerReads, scrollWidth:await page.evaluate(()=>document.documentElement.scrollWidth)});
  } finally {await browser.close();}
}
}
console.log(JSON.stringify(samples,null,2));
