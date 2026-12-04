import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR??'./w38-candidates');mkdirSync(d,{recursive:true});
const source=resolve(process.env.CT_SOURCE_ROOT??'.');
const {chromium}=await import(pathToFileURL(source+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers}=await import(pathToFileURL(source+'/frontend_web/e2e/support/apiFixture.mjs'));
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const app=process.env.CT_APP_ORIGIN??'http://127.0.0.1:46892';
const route='/dashboard/admin/101/shifts/active?workspace=internal&pharmacy_id=101';
const pharmacy={id:101,name:'Smoke Pharmacy',timezone:'Australia/Brisbane',suburb:'Brisbane',state:'QLD'};
const actor={...roleUsers.admin,admin_assignments:roleUsers.admin.admin_assignments.map(a=>({...a,admin_level:'ROSTER_MANAGER',capabilities:['MANAGE_ROSTER','MANAGE_COMMUNICATIONS'],is_active:true}))};
const firstDate='2026-12-16',secondDate='2026-12-17';
const shift={id:51,pharmacy:pharmacy.id,pharmacy_detail:pharmacy,role_needed:'PHARMACIST',employment_type:'LOCUM',single_user_only:false,visibility:'LOCUM_CASUAL',allowed_escalation_levels:['FULL_PART_TIME','LOCUM_CASUAL'],
  min_hourly_rate:'70.00',max_hourly_rate:'70.00',rate_type:'FIXED',fixed_rate:'70.00',slots:[{id:61,date:firstDate,start_time:'09:00:00',end_time:'17:00:00'},{id:62,date:secondDate,start_time:'10:00:00',end_time:'18:00:00'}]};
const applicant=(id,first,last)=>({user_id:id,name:first+' '+last,role:'PHARMACIST',employment_type:'LOCUM',status:'interested',is_member:true,user_detail:{id,first_name:first,last_name:last,role_label:'Pharmacist'}});
const first=applicant(81,'Taylor','First'),second=applicant(82,'Casey','Second');
let canReadSecond=scenario!=='partial';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width,height:960},reducedMotion:'reduce',deviceScaleFactor:1,timezoneId:'Australia/Brisbane',locale:'en-AU'});
 const reads=[],writes=[],external=[],publicTraffic=[],pageErrors=[];
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
 await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
 await page.routeWebSocket('**/*',ws=>ws.close());
 await installApiFixture(page,actor,(r,{path,method,url})=>{
  const query=Object.fromEntries(url.searchParams);
  if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({path,method});return json(r,{detail:'Read-only synthetic fixture.'},405);}
  if(/\/shift-interests\/$|\/public-shifts\//.test(path))publicTraffic.push({path,method,query});
  if(path.endsWith('/pharmacies/')) return json(r,[pharmacy]);
  if(path.endsWith('/shifts/active/')) {reads.push({path,method,query,status:200});return json(r,[shift]);}
  if(path.endsWith('/shifts/51/member_status/')){
   assert.ok(['61','62'].includes(query.slot_id));assert.ok(['FULL_PART_TIME','LOCUM_CASUAL'].includes(query.visibility));
   const status=query.visibility==='LOCUM_CASUAL'&&query.slot_id==='62'&&!canReadSecond?503:200;
   reads.push({path,method,query,status});
   if(status===503)return json(r,{detail:'Synthetic second date response unavailable.'},503);
   const rows=query.visibility==='FULL_PART_TIME'?[]:query.slot_id==='61'?[first]:scenario==='true-empty'?[]:[second];
   return json(r,rows);
  }
  if(path.includes('/counter-offers'))return json(r,[]);
 });
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();external.push(u.origin);return r.abort('blockedbyclient');});
 await page.goto(app+route);
 await page.getByRole('button',{name:'Manage candidates',exact:true}).click();
 const dates=page.getByRole('group',{name:'Choose a shift date'});
 const firstDay=dates.getByRole('button',{name:/16 Dec/});
 const secondDay=dates.getByRole('button',{name:/17 Dec/});
 await page.getByText(first.name,{exact:true}).waitFor();
 assert.equal(await firstDay.getAttribute('aria-pressed'),'true');
 const initialSecondLabel=await secondDay.getAttribute('aria-label');
 const key=theme+'-'+width+'-'+scenario;
 await secondDay.press('Enter'); // local selector only; never click Review/assign/payment.
 assert.equal(await secondDay.getAttribute('aria-pressed'),'true');
 const empty=page.getByText('No one has responded yet.',{exact:true});
 const candidate=page.getByText(second.name,{exact:true});
 if(scenario==='loaded'){
   await candidate.waitFor();
   assert.equal(await empty.count(),0);
 } else {
   await empty.waitFor();
   assert.equal(await candidate.count(),0);
   assert.match(initialSecondLabel,/No responses yet/);
   assert.equal(await page.getByRole('button',{name:/try again|retry|refresh candidates/i}).count(),0);
   assert.equal(await page.getByText('Could not load all applicants.',{exact:false}).count(),0);
 }
 const focused=await secondDay.evaluate(el=>document.activeElement===el);
 const beforeRefresh=reads.filter(x=>x.path.endsWith('/member_status/'));
 await page.evaluate(()=>document.fonts.ready);
 const top=await dates.evaluate(el=>el.getBoundingClientRect().top+scrollY);
 await page.evaluate(y=>scrollTo(0,Math.max(y-125,0)),top);
 await page.screenshot({path:resolve(d,key+'-selected.png'),animations:'disabled'});
 const captureFacts={secondLabel:initialSecondLabel,focused,empty:await empty.count()>0,
   firstVisibleWhileSecondSelected:await page.getByText(first.name,{exact:true}).count()>0,
   secondVisible:await candidate.count()>0,scopedRetry:await page.getByRole('button',{name:/try again|retry|refresh candidates/i}).count()>0,
   targetReadStatus:beforeRefresh.filter(x=>x.query.slot_id==='62'&&x.query.visibility==='LOCUM_CASUAL').map(x=>x.status)};
 if(scenario==='partial'){
   assert.deepEqual(captureFacts.targetReadStatus,[503]);
   canReadSecond=true;
   await page.reload();
   await page.getByRole('button',{name:'Manage candidates',exact:true}).click();
   await page.getByText(first.name,{exact:true}).waitFor();
   const pair=page.getByRole('group',{name:'Choose a shift date'});
   await pair.getByRole('button',{name:/17 Dec/}).press('Enter');
   await candidate.waitFor();
   const y=await pair.evaluate(el=>el.getBoundingClientRect().top+scrollY);
   await page.evaluate(height=>scrollTo(0,Math.max(height-125,0)),y);
   await page.screenshot({path:resolve(d,key+'-after-document-reload.png'),animations:'disabled'});
 }
 assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,route);
 assert.deepEqual(publicTraffic,[]);
 assert.deepEqual(external,[]);
 assert.deepEqual(writes,[]);
 assert.deepEqual(pageErrors,[]);
 const facts={source:'5d8b425388b8520123cf1cd9355369205a7b761c',route,actor:actor.admin_assignments[0],width,theme,scenario,shiftId:shift.id,destinationDate:secondDate,slots:[61,62],captureFacts,reads,writes,external,publicTraffic,pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)};
 writeFileSync(resolve(d,key+'.json'),JSON.stringify(facts,null,2));
}finally{await browser.close();}
