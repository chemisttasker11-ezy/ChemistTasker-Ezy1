import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR??'./contracted-hours');mkdirSync(d,{recursive:true});
const source=resolve(process.env.CT_SOURCE_ROOT??'.');
const {chromium}=await import(pathToFileURL(source+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers}=await import(pathToFileURL(source+'/frontend_web/e2e/support/apiFixture.mjs'));
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const app=process.env.CT_APP_ORIGIN??'http://127.0.0.1:46952';
const exact='/dashboard/workforce/settings?pharmacy_id=101&workspace=internal';
const record={membership_id:701,worker_id:41,worker_name:'Jordan Sample',role:'PHARMACIST',employment_type:'PART_TIME',contracted_weekly_minutes:1920,work_pattern:{}};
const payroll={pharmacy_id:101,pharmacy_name:'Smoke Pharmacy',use_chemisttasker_payroll:false,requirements:{}};
let payrollHealthy=scenario!=='mixed-failure';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Australia/Brisbane',locale:'en-AU'});
 const reads=[],writes=[],external=[],pageErrors=[];
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
 await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
 await page.routeWebSocket('**/*',ws=>ws.close());
 await installApiFixture(page,roleUsers.owner,(r,{path,method,url})=>{
  const q=Object.fromEntries(url.searchParams);
  if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({path,method});return json(r,{detail:'Probe blocked application write'},405);}
  if(path.endsWith('/pharmacies/'))return json(r,roleUsers.owner.pharmacies);
  if(path.endsWith('/workforce/work-settings/')||path.endsWith('/workforce/payroll-configuration/')||path.endsWith('/workforce/coverage-requirements/')||path.endsWith('/attendance/manager/kiosk-devices/')){
    assert.equal(q.pharmacy_id,'101');
    if(path.endsWith('/workforce/work-settings/')){
      const rows=scenario==='ordinary-empty'?[]:[record];reads.push({path,method,q,status:200,staffRows:rows});
      return json(r,rows);
    }
    if(path.endsWith('/workforce/payroll-configuration/')){
      const status=payrollHealthy?200:503;reads.push({path,method,q,status});
      return payrollHealthy?json(r,payroll):json(r,{detail:'Synthetic temporary payroll configuration outage.'},503);
    }
    reads.push({path,method,q,status:200});
    return json(r,path.endsWith('/kiosk-devices/')?{devices:[]}:[]);
  }
 });
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();external.push(u.origin);return r.abort('blockedbyclient');});
 await page.goto(app+exact);
 const tab=page.getByRole('tab',{name:'Contracted hours',exact:true});
 await tab.press('Enter'); // selection only, never touch blur-to-save employee inputs.
 assert.equal(await tab.getAttribute('aria-selected'),'true');
 const message='Request failed with status 503';
 const alert=page.getByRole('alert').filter({hasText:message});
 const hours=page.getByRole('textbox',{name:'Contracted h/week',exact:true});
 const worker=page.getByText(record.worker_name,{exact:true});
 const helper=page.getByText(/Contracted hours are displayed for comparison in timesheets/);
 const retry=page.getByRole('button',{name:/retry|try again|reload|refresh/i});
 const key=theme+'-'+width+'-'+scenario;
 let failure=null;
 await helper.waitFor();
 if(scenario==='mixed-failure'){
   await alert.waitFor();
   await page.waitForLoadState('networkidle');
   assert.ok(reads.some(r=>r.path.endsWith('/work-settings/')&&r.status===200&&r.staffRows[0]?.contracted_weekly_minutes===1920));
   assert.equal(await worker.count(),0);assert.equal(await hours.count(),0);assert.equal(await retry.count(),0);
   failure={alert:await alert.innerText(),actions:await alert.getByRole('button').allTextContents(),canRetry:await retry.count()>0,healthyStaffHidden:await worker.count()===0,scope:reads.slice()};
   await page.screenshot({path:resolve(d,key+'-failure.png'),animations:'disabled'});
   await alert.getByRole('button',{name:'Close'}).click(); // dismiss only, never submit.
   assert.equal(await helper.isVisible(),true);assert.equal(await worker.count(),0);
   await page.screenshot({path:resolve(d,key+'-dismissed.png'),animations:'disabled'});
   payrollHealthy=true;
   await page.reload();
   await tab.press('Enter');
   await worker.waitFor();
 }else if(scenario==='ordinary-empty'){
   await page.waitForLoadState('networkidle');
   assert.equal(await worker.count(),0);
 }else await worker.waitFor();
 if(scenario!=='ordinary-empty'){
   assert.equal(await hours.inputValue(),'32.00');
 }
 assert.equal(await alert.count(),0);
 assert.equal(await tab.getAttribute('aria-selected'),'true');
 assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,exact);
 assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(pageErrors,[]);
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:resolve(d,key+'-settled.png'),animations:'disabled'});
 writeFileSync(resolve(d,key+'.json'),JSON.stringify({source:'7b81834734bfb766bcea26c58eca0f654aac313f',exact,actorRole:roleUsers.owner.role,width,theme,scenario,failure,reads,writes,external,pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)},null,2));
}finally{await browser.close();}
