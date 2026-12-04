import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR??'./w42-admin-pharmacy');mkdirSync(d,{recursive:true});
const source=resolve(process.env.CT_SOURCE_ROOT??'.');
const {chromium}=await import(pathToFileURL(source+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers}=await import(pathToFileURL(source+'/frontend_web/e2e/support/apiFixture.mjs'));
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const app=process.env.CT_APP_ORIGIN??'http://127.0.0.1:46941';
const exact='/dashboard/admin/101/manage-pharmacies/my-pharmacies?workspace=internal&pharmacy_id=101';
const key=theme+'-'+width+'-'+scenario;
const pharmacy={id:101,name:'Synthetic Orchard Pharmacy',street_address:'99 Fictional Test Road',suburb:'Brisbane',state:'QLD',postcode:'4000',timezone:'Australia/Brisbane',can_edit:true};
const actor={...roleUsers.admin,memberships:[],admin_assignments:roleUsers.admin.admin_assignments.map(row=>({...row,pharmacy_name:pharmacy.name,is_active:true}))};
let applicationHealthy=scenario==='loaded';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Australia/Brisbane',locale:'en-AU'});
 const reads=[],writes=[],external=[],pageErrors=[];
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
 await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
 await page.routeWebSocket('**/*',ws=>ws.close());
 await installApiFixture(page,actor,(r,{path,method,url})=>{
   const q=Object.fromEntries(url.searchParams);
   if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({path,method});return json(r,{detail:'Probe permits no writes.'},405);}
   if(path==='/api/v1/pharmacies/')return json(r,[pharmacy]);
   if(/^\/api\/v1\/pharmacies\/\d+\/$/.test(path)){
     assert.equal(path,'/api/v1/pharmacies/101/');
     const status=applicationHealthy?200:scenario==='unavailable'?404:503;
     reads.push({path,method,q,status});
     return status===200?json(r,pharmacy):json(r,{detail:status===404?'Not found.':'Temporary connection failure.'},status);
   }
   if(path==='/api/v1/memberships/'||path==='/api/v1/pharmacy-admins/'){
     reads.push({path,method,q,status:200});
     assert.equal(q.pharmacy_id??q.pharmacy,'101');
     return json(r,{count:0,results:[],next:null,previous:null});
   }
 });
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();external.push(u.origin);return r.abort('blockedbyclient');});
 await page.goto(app+exact);
 const error=page.getByRole('alert').filter({hasText:'Unable to load pharmacy details for this admin assignment.'});
 const content=page.getByRole('heading',{name:pharmacy.name,exact:true});
 const sections=page.getByRole('tablist',{name:'Pharmacy sections'});
 const tryAction=page.getByRole('button',{name:/try again|retry|refresh pharmacy|reload pharmacy/i});
 let failed=null;
 if(scenario!=='loaded'){
   await error.waitFor();assert.equal(await error.getByRole('button').count(),0);assert.equal(await tryAction.count(),0);assert.equal(await sections.count(),0);
   assert.equal(await content.count(),0);
   assert.equal(reads.filter(x=>x.path.endsWith('/memberships/')||x.path.endsWith('/pharmacy-admins/')).length,0);
   await page.evaluate(()=>document.fonts.ready);
   failed={message:await error.innerText(),retry:await tryAction.count(),reading:[...reads],mainBodyEmpty:await sections.count()===0};
   await page.screenshot({path:resolve(d,key+'-blocked.png'),animations:'disabled'});
   await error.screenshot({path:resolve(d,key+'-alert.png'),animations:'disabled'});
   if(scenario==='transient'){
     applicationHealthy=true;
     await page.waitForTimeout(240);
     assert.equal(await error.isVisible(),true);
     assert.equal(reads.filter(x=>x.path==='/api/v1/pharmacies/101/').length,1);
     await page.reload();
   }
 }
 if(scenario!=='unavailable'){
    await content.waitFor();await sections.waitFor();
    assert.equal(await sections.getByRole('tab',{name:'Overview',exact:true}).getAttribute('aria-selected'),'true');
    assert.equal(await error.count(),0);
 }
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:resolve(d,key+'-settled.png'),animations:'disabled'});
 assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,exact);
 assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(pageErrors,[]);
 writeFileSync(resolve(d,key+'.json'),JSON.stringify({source:'13a178b9ca40ed162fba54d53c31f7767fedba00',exact,actor:actor.admin_assignments[0],width,theme,scenario,failed,reads,writes,external,pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)},null,2));
}finally{await browser.close();}
