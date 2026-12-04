import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR ?? './my-hours-proof');mkdirSync(d,{recursive:true});
const source=resolve(process.env.CT_SOURCE_ROOT ?? '.');
const {chromium}=await import(pathToFileURL(source+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers}=await import(pathToFileURL(source+'/frontend_web/e2e/support/apiFixture.mjs'));
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const app=process.env.CT_APP_ORIGIN ?? 'http://127.0.0.1:46881';
const exact='/dashboard/my-hours?timesheet=81';
const currentActor=roleUsers.pharmacist;
const worker={id:currentActor.id,name:'Casey Sample'};
const iso=d=>d.toISOString().slice(0,10);
const before=(d,n)=>new Date(d.getTime()-n*86400000);
const row=(i,date)=>{
  const minutes=405,i0=i===81;
  return {id:i,worker,pharmacy:{id:101,name:i0?'Harbour View Pharmacy':'Fictional North Bay Pharmacy'},membership_id:702,period_id:i+800,start_date:iso(date),end_date:iso(before(date,-6)),status:'APPROVED',
    needs_rebuild:false,revision_number:3,rostered_minutes:450,worked_minutes:minutes,reviewed_minutes:minutes,planned_break_minutes:30,approved_leave_minutes:0,contracted_minutes:null,blocking_checks:0,warning_checks:0,generated_blocking_checks:0,generated_warning_checks:0,comments_count:0};
};
const older=row(81,new Date('2025-11-17T00:00:00Z'));
const recent=Array.from({length:50},(_,i)=>row(301-i,before(new Date('2026-11-23T00:00:00Z'),i*7)));
const detail={...older,period_status:'OPEN',period_timezone:'Australia/Brisbane',snapshot:{
  period:{start_date:older.start_date,end_date:older.end_date,timezone:'Australia/Brisbane'},
  pharmacy:older.pharmacy,days:[{date:older.start_date,assignment_id:1101,session_id:515,rostered_start:older.start_date+'T09:00:00+10:00',rostered_end:older.start_date+'T16:30:00+10:00',actual_start:older.start_date+'T09:00:00+10:00',actual_end:older.start_date+'T16:15:00+10:00',worked_minutes:405,planned_break_minutes:30,recorded_break_minutes:30}],leave:[],
},checks:[],comments:[],effective_blocking_checks:0,effective_warning_checks:0};
let exactHealthy=scenario!=='transient';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width,height:960},reducedMotion:'reduce',deviceScaleFactor:1,timezoneId:'Australia/Brisbane'});
 const reads=[],writes=[],external=[],pageErrors=[];
 page.on('pageerror',error=>pageErrors.push(error.message));
 await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
 await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
 await page.routeWebSocket('**/*',ws=>ws.close());
 await installApiFixture(page,currentActor,(route,{path,method,url})=>{
   if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({method,path});return json(route,{detail:'Probe blocks writes.'},405);}
   const query=Object.fromEntries(url.searchParams);
   if(path==='/api/v1/workforce/my-hours/'){
     assert.equal(query.history,'1');
     if(query.timesheet_id){
       assert.equal(query.timesheet_id,'81');assert.equal(query.cursor,undefined);
       const status=exactHealthy?200:503;
       reads.push({path,method,query,status});
       return exactHealthy?json(route,{items:scenario==='unavailable'?[]:[older],next_cursor:null}):json(route,{detail:'Temporarily unavailable'},503);
     }
     reads.push({path,method,query,status:200});
     if(query.cursor) return json(route,{items:[],next_cursor:null});
     return json(route,{items:recent,next_cursor:'fixture-opaque-history-cursor'});
   }
   if(path==='/api/v1/workforce/timesheets/81/'){
     assert.equal(query.own_only,'1');assert.ok(exactHealthy&&scenario!=='unavailable');
     reads.push({path,method,query,status:200});
     return json(route,detail);
   }
   if(path==='/api/v1/workforce/timesheets/81/correction-requests/'){
     reads.push({path,method,query,status:200});
     return json(route,{timesheet_id:81,contexts:[],requests:[]});
   }
 });
 await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();
   external.push(u.origin);return r.abort('blockedbyclient');
 });
 await page.goto(app+exact);
 const key=theme+'-'+width+'-'+scenario;
 const checkLink=page.getByRole('alert').filter({hasText:'Unable to check this timesheet link. Try again later.'});
 const missing=page.getByRole('alert').filter({hasText:'That timesheet is not available in your own history.'});
 const review=page.getByRole('button',{name:'Review details',exact:true});
 const version=page.getByText('Version 3',{exact:true});
 let failedSnapshot=null;
 if(scenario==='transient'){
   await checkLink.waitFor();
   await review.first().waitFor();
   assert.equal(await review.count(),50);
   assert.deepEqual(await checkLink.getByRole('button').allTextContents(),['']); // close, no retry.
   assert.equal(await page.getByRole('button',{name:/try again|retry timesheet/i}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Load earlier timesheets'}).count(),1);
   assert.equal(await page.getByRole('button',{name:'Close timesheet'}).count(),0);
   assert.equal(await reads.filter(r=>r.path.includes('/timesheets/81/')).length,0);
   const alert=await checkLink.innerText();
   failedSnapshot={alert,closeButtonLabel:await checkLink.getByRole('button').getAttribute('aria-label'),listCount:await review.count(),reads:[...reads]};
   await page.screenshot({path:resolve(d,key+'-blocked.png'),animations:'disabled'});
   await checkLink.screenshot({path:resolve(d,key+'-alert.png'),animations:'disabled'});
   // Show that a plain document reload can work, without treating reload as a product affordance.
   exactHealthy=true;
   await page.reload();
   await version.waitFor();
 } else if(scenario==='unavailable'){
   await missing.waitFor();
   assert.equal(await page.getByRole('button',{name:'Close timesheet'}).count(),0);
   assert.equal(await reads.filter(r=>r.path.includes('/timesheets/81/')).length,0);
   assert.equal(await missing.getByRole('button',{name:/retry|try again/i}).count(),0);
 } else {
   await version.waitFor();
 }
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:resolve(d,key+'-settled.png'),animations:'disabled'});
 if(scenario!=='unavailable'){
   assert.equal(await page.getByRole('heading',{name:'Casey Sample',exact:true}).count(),1);
   await page.getByText(/Harbour View Pharmacy/).first().waitFor();
   assert.equal(await page.getByRole('button',{name:'Recalculate',exact:true}).count(),0);
   assert.ok(reads.some(r=>r.path==='/api/v1/workforce/timesheets/81/'&&r.query.own_only==='1'));
 }
 assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,exact);
 assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(pageErrors,[]);
 const stats={exact,width,theme,scenario,workerId:worker.id,firstListRows:recent.length,targetNotInList:!recent.some(r=>r.id===older.id),failedSnapshot,reads,writes,external,pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)};
 writeFileSync(resolve(d,key+'.json'),JSON.stringify(stats,null,2));
} finally{await browser.close()}
