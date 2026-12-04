import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const source = process.env.CT_SOURCE_ROOT;
const app = new URL(process.env.CT_APP_ORIGIN);
assert.equal(app.hostname, '127.0.0.1');
const support = file => pathToFileURL(resolve(source, 'frontend_web/e2e', file));
const { chromium } = await import(support('node_modules/playwright/index.mjs'));
const { installApiFixture, json, roleUsers } = await import(support('support/apiFixture.mjs'));
const [widthArg, type = 'pharmacist', state = 'populated', theme = 'light'] = process.argv.slice(2);
const width = +widthArg;
const user = {...roleUsers[type], first_name: 'Morgan', last_name: 'Taylor'};
const pharmacy = 'Harbourview Community Pharmacy and Wellness Centre';
user.memberships = user.memberships.map(m => ({...m, pharmacy_name: pharmacy}));
user.pharmacies = [{id: 101, name: pharmacy}];
const date = '2027-01-12';
const record = (id,name,start,end,status) => ({id, pharmacy_name:name, suburb:'Brisbane City',date, start_time:start, end_time:end,status});
const payload = {user, shifts: [record(38,'Rivergum Pharmacy','07:30:00','15:30:00','Applied'),record(37,pharmacy,'09:00:00','17:00:00','Confirmed')], recommended_shifts: [{...record(41,'Oceanview Pharmacy','16:00:00','21:00:00','Recommended'),reason:'Matches your availability and travel area'}], upcoming_stats:{today:0,week:0,month:2}, shift_summary:{open_count:1,all_count:2,upcoming_count:2,confirmed_count:1,community_count:8}, invoice_summary:{unpaid_count:1,unpaid_total:'$385.00',total_billed:'$1,420.00'}, activity:[{title:'Shift confirmed',description:pharmacy,time:'Today',kind:'confirmed',action_url:'/dashboard/'+type+'/shifts/37'}]};
const zeros={...payload, shifts:[], recommended_shifts:[], upcoming_stats:{today:0,week:0,month:0}, shift_summary:{open_count:0,all_count:0,upcoming_count:0,confirmed_count:0,community_count:0},invoice_summary:{unpaid_count:0,unpaid_total:'$0.00',total_billed:'$0.00'},activity:[]};
const partial={user, shifts:payload.shifts, invoice_summary:{unpaid_count:0}};
const reads=[], writes=[];
const browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM,args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try {
 const page=await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,reducedMotion:'reduce',locale:'en-AU',timezoneId:'Australia/Brisbane'});
 await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
 await page.routeWebSocket('**/*', ws=>ws.close());
 await installApiFixture(page,user, async(route,{path,method,url})=>{
   if(path.endsWith('/users/ws-ticket/')) {await route.abort();return true;}
   if(method!=='GET'&&method!=='OPTIONS'&&!path.endsWith('/users/token/refresh/')){writes.push({method,path});await route.abort();return true;}
   if(path.includes('/dashboard/') && path.endsWith('/'+type+'/')) {
     reads.push({workspace:url.searchParams.get('workspace'),pharmacy:url.searchParams.get('pharmacy_id')});
     return state==='outage'?json(route,{detail:'Synthetic unavailable'},503):json(route,state==='partial'?partial:state==='empty'?zeros:payload);
   }
   if(path.endsWith('/pharmacies/')) return json(route,user.pharmacies);
 });
 await page.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===app.origin?route.fallback():route.abort();});
 await page.goto(new URL('/dashboard/'+type+'/overview',app).href,{waitUntil:'networkidle'});
 if(state==='outage') await page.getByText(process.env.CT_PHASE==='before'?'Error loading dashboard.':'We couldn’t load your overview.').waitFor();
 else await page.getByRole('heading',{name:process.env.CT_PHASE==='before'||type==='explorer'?/Welcome back/:/My work/}).waitFor();
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({animations:'disabled',path: resolve(process.env.CT_EVIDENCE,type+'-'+state+'-'+width+'-'+theme+'.png')});
 assert.ok(reads.length);
 assert.deepEqual(writes,[]);
 const headings=await page.getByRole('heading').allTextContents();
 const next = page.getByRole('heading',{name:process.env.CT_PHASE==='before'?'My next shifts':'My shifts',exact:true});
 const nextY = (await next.count()) ? (await next.boundingBox())?.y : undefined;
 const current=process.env.CT_PHASE==='after';
 const key=type+'-'+state+'-'+width+'-'+theme;
 let axe;
 if(current && type!=='explorer' && process.env.CT_AXE_JS) {
   await page.addScriptTag({path: process.env.CT_AXE_JS});
   axe=await page.evaluate(async()=> (await window.axe.run('[data-worker-overview]', {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)})));
 }
 if(width===320 && state==='populated') {
   const invoices = current ? page.getByRole('region',{name:'Invoices',exact:true}) : page.getByText('Total income this month',{exact:true}).locator('..');
   await invoices.screenshot({animations:'disabled',path:resolve(process.env.CT_EVIDENCE,key+'-invoices.png')});
 }
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 assert.equal(overflow,false);
 writeFileSync(resolve(process.env.CT_EVIDENCE,type+'-'+state+'-'+width+'-'+theme+'.json'),JSON.stringify({width,type,state,theme,headings,nextY,overflow,reads,writes,axe},null,2));
 console.log(width,type,state,theme,nextY,'axe',axe?.length ?? 'not tested','PASS');
 if (axe) assert.deepEqual(axe,[]);
} finally {await browser.close();}
