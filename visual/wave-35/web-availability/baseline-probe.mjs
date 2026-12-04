import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR ?? './w35-availability');
mkdirSync(d,{recursive:true});
const root=resolve(process.env.CT_SOURCE_ROOT ?? '.');
const {chromium}=await import(pathToFileURL(root+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers}=await import(pathToFileURL(root+'/frontend_web/e2e/support/apiFixture.mjs'));
const app=process.env.CT_APP_ORIGIN ?? 'http://127.0.0.1:46858';
const exact='/dashboard/pharmacist/availability';
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const expectedRows=[
  {id:1501,date:'2026-12-18',is_all_day:false,is_recurring:false,is_unavailable:false,
   start_time:'09:00:00',end_time:'15:00:00',notify_new_shifts:true,notes:'Synthetic December cover preferred',recurring_days:[],recurring_end_date:null,updated_at:'2026-12-03T06:22:00Z'},
  {id:1502,date:'2026-12-22',is_all_day:true,is_recurring:false,is_unavailable:true,
   start_time:'00:00:00',end_time:'23:59:00',notify_new_shifts:false,notes:'',recurring_days:[],recurring_end_date:null,updated_at:'2026-12-03T06:23:00Z'},
];
const collection=rows=>({count:rows.length,next:null,previous:null,results:rows});
let healthy = scenario !== 'outage';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Australia/Brisbane'});
 const reads=[],writes=[],externals=[],pageErrors=[];
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
 await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
 await page.routeWebSocket('**/*',ws=>ws.close());
 await installApiFixture(page,roleUsers.pharmacist,(route,{path,method,url})=>{
   if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({method,path});return json(route,{detail:'Probe does not permit writes.'},405);}
   if(path==='/api/v1/user-availability/'){
     const status=healthy?200:503; reads.push({path,method,query:Object.fromEntries(url.searchParams),status});
     return healthy?json(route,collection(scenario==='empty'?[]:expectedRows)):json(route,{detail:'Availability is temporarily unavailable.'},503);
   }
   if(path.endsWith('/personal-calendar/busy/')) return json(route,{account_id:4,busy:[]});
   if(path.endsWith('/personal-calendar/work/')) return json(route,{account_id:4,work:[]});
 });
 await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();
   externals.push(u.origin);return r.abort('blockedbyclient');
 });
 await page.goto(app+exact);
 const key=theme+'-'+width+'-'+scenario;
 await page.getByRole('heading',{name:'Set Your Availability',exact:true}).waitFor();
 const childError=page.getByText('Could not load your dates off. Refresh before making changes.',{exact:true});
 const toast=page.getByText('Failed to load availability',{exact:true});
 const empty=page.getByText('No time slots added yet.',{exact:true});
 const dateOff=page.getByText('2026-12-22',{exact:true});
 const stored=page.getByText('Synthetic December cover preferred',{exact:true});
 const notify=page.getByRole('checkbox',{name:'Notify me when new public shifts match my availability'});
 const add=page.getByRole('button',{name:'Add Time Slot',exact:true});
 const heading=page.getByRole('heading',{name:'Your Time Slots',exact:true});
 const refresh=page.getByRole('button',{name:'Refresh dates off',exact:true});
 const parentRetry=page.getByRole('button',{name:/Retry availability|Reload time slots|Refresh time slots|Try again/i});
 const capture=async(name, el)=>{
   const y=await el.evaluate(n=>n.getBoundingClientRect().top+scrollY);
   await page.evaluate(a=>scrollTo(0,Math.max(a-160,0)),y);
   await page.screenshot({path:resolve(d,key+'-'+name+'.png'),animations:'disabled'});
 };
 if(scenario==='outage'){
   await childError.waitFor(); await toast.waitFor();
   await empty.waitFor(); assert.equal(await add.isEnabled(),true);
   assert.equal(await notify.isChecked(),false);
   assert.deepEqual(reads.map(r=>r.status),[503,503]);
   await capture('transient-bottom',heading);
   await toast.waitFor({state:'hidden',timeout:7000});
   await capture('settled-bottom',heading);
   healthy=true;
   await refresh.click(); // solely existing read-only Dates off GET; local fixture, not a write.
   await dateOff.waitFor(); await childError.waitFor({state:'hidden'});
   assert.deepEqual(reads.map(r=>r.status),[503,503,200]);
   await empty.waitFor();
   assert.equal(await stored.count(),0);
   assert.equal(await notify.isChecked(),false);
 } else if(scenario==='empty'){
   await page.getByText('No dates off saved.',{exact:true}).waitFor();
   await empty.waitFor(); assert.equal(await notify.isChecked(),false);
 } else {
   await dateOff.waitFor();await stored.waitFor();
   assert.equal(await empty.count(),0);assert.equal(await notify.isChecked(),true);
 }
 await page.evaluate(()=>document.fonts.ready);
 await capture('end-dates-off',refresh);
 await capture('end-notify',notify);
 await capture('end-time-slots',heading);
 assert.equal(new URL(page.url()).pathname,exact);
 assert.ok(reads.every(r=>r.method==='GET'&&r.query.page==='1'));
 assert.deepEqual(writes,[]);
 assert.deepEqual(pageErrors,[]);
 assert.deepEqual([...new Set(externals)].filter(origin=>origin!=='https://maps.googleapis.com'),[]);
 assert.equal(await parentRetry.count(),0);
 const facts={source:'87fe5268f6a648174d8279ee76e012d00e7a8f19',exact,account:roleUsers.pharmacist.id,width,theme,scenario,
   falseEmptyOrTrueEmpty:await empty.count()>0,dateOffVisible:await dateOff.count()>0,regularSlotVisible:await stored.count()>0,
   matchingCheck:await notify.isChecked(),addEnabled:await add.isEnabled(),loadErrorStillVisible:await toast.count()>0,regularTimeSlotsRetry:await parentRetry.count()>0,
   reads,writes,blockedExternalAttempts:[...new Set(externals)],pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)};
 writeFileSync(resolve(d,key+'.json'),JSON.stringify(facts,null,2));
} finally {await browser.close()}
