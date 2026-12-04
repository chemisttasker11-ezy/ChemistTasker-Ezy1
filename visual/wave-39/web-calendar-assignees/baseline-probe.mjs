import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR??'./w39-calendar-assignees');mkdirSync(d,{recursive:true});
const source=resolve(process.env.CT_SOURCE_ROOT??'.');
const {chromium}=await import(pathToFileURL(source+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers,emptyCalendarDay}=await import(pathToFileURL(source+'/frontend_web/e2e/support/apiFixture.mjs'));
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const app=process.env.CT_APP_ORIGIN??'http://127.0.0.1:46903';
const date='2026-12-04';const expected='/dashboard/admin/101/calendar?workspace=internal&pharmacy_id=101&date='+date;
const pharmacy={id:101,name:'Smoke Pharmacy',timezone:'Australia/Brisbane'};
const scope={...pharmacy,pharmacy_id:101,can_manage:true,can_write_notes:true,can_daily_overview:true,working_dates:null};
const actor={...roleUsers.admin,memberships:[],admin_assignments:roleUsers.admin.admin_assignments.map(a=>({...a,admin_level:'ROSTER_MANAGER',capabilities:['MANAGE_ROSTER','MANAGE_COMMUNICATIONS'],is_active:true}))};
const target={id:702, pharmacy:101, pharmacy_id:101, pharmacy_name:pharmacy.name,
   role:'PHARMACIST', employment_type:'PART_TIME', is_active:true,status:'ACCEPTED',
   user:{id:51,first_name:'Jordan',last_name:'Sample',full_name:'Jordan Sample'},
   user_details:{id:51,first_name:'Jordan',last_name:'Sample',full_name:'Jordan Sample'}};
let healthy=scenario!=='outage';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
  const page=await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Australia/Brisbane',locale:'en-AU'});
  const reads=[],writes=[],external=[],pageErrors=[];
  page.on('pageerror',e=>pageErrors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-04T02:00:00Z'));
  await page.addInitScript(mode=>localStorage.setItem('ct-theme-mode',mode),theme);
  await page.routeWebSocket('**/*',ws=>ws.close());
  await installApiFixture(page,actor,(r,{path,method,url})=>{
    const query=Object.fromEntries(url.searchParams);
    if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({path,method});return json(r,{detail:'Probe only; no application writes.'},405);}
    if(path.endsWith('/pharmacies/'))return json(r,[pharmacy]);
    if(path.endsWith('/calendar-scope/')) {reads.push({path,method,query,status:200});return json(r,[scope]);}
    if(path.endsWith('/calendar-feed/')){
      assert.equal(query.pharmacy_id,'101');
      reads.push({path,method,query,status:200});
      return json(r,{events:[{id:313,title:'Synthetic counter handover',date,all_day:true,source:'manual',description:'Fixture only'}],work_notes:[]});
    }
    if(path.endsWith('/calendar-daily/'))return json(r,emptyCalendarDay(101,date));
    if(path==='/api/v1/memberships/'){
      assert.equal(query.pharmacy_id,'101');assert.equal(query.page,'1');
      const status=healthy?200:503;reads.push({path,method,query,status});
      if(!healthy)return json(r,{detail:'Synthetic staff directory outage.'},503);
      const rows=scenario==='true-empty'?[]:[target];
      return json(r,{count:rows.length,next:null,previous:null,results:rows});
    }
  });
  await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();external.push(u.origin);return r.abort('blockedbyclient');});
  await page.goto(app+expected);
  await page.getByText('Synthetic counter handover',{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'Add Work Note',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:/work note/i});
  await dialog.waitFor();
  const title=dialog.getByRole('textbox',{name:'Title',exact:true});
  const details=dialog.getByRole('textbox',{name:'Details',exact:true});
  const members=dialog.getByRole('combobox',{name:'Assign to',exact:true});
  const empty=dialog.getByText('No staff found for this pharmacy.',{exact:true});
  const create=dialog.getByRole('button',{name:'Create Work Note',exact:true});
  const matchRetry=/retry|refresh (staff|assign)/i;
  const key=theme+'-'+width+'-'+scenario;
  await title.fill('Synthetic cold-chain handover');
  await details.fill('Local draft only. Please review the temperature log.');
  if(scenario!=='loaded')await empty.waitFor();
  else await dialog.getByText('Loading staff...', {exact:true}).waitFor({state:'hidden'});
  assert.equal(await members.isEnabled(),true);
  assert.equal(await dialog.getByRole('button',{name:matchRetry}).count(),0);
  await dialog.screenshot({path:resolve(d,key+'-dialog.png'),animations:'disabled'});
  await page.screenshot({path:resolve(d,key+'-viewport.png'),animations:'disabled'});
  if(scenario==='loaded'){
    await members.press('Enter');
    const dropdown=page.getByRole('listbox');
    await dropdown.getByRole('option',{name:/Jordan Sample/}).waitFor();
    await dropdown.getByRole('option',{name:/Jordan Sample/}).click(); // local selection only; no save.
    await page.keyboard.press('Escape');
    await dialog.getByText('Jordan Sample | Pharmacist | Part Time',{exact:true}).count().catch(()=>0);
    assert.match(await members.innerText(),/Jordan Sample/);
    assert.equal(await empty.count(),0);
  }else{
    await members.press('Enter');
    const list=page.getByRole('listbox');
    await list.waitFor();
    assert.equal(await list.getByRole('option').count(),0);
    await page.keyboard.press('Escape');
    await empty.waitFor();
  }
  const currentFacts={selectedPharmacy:pharmacy.id,matchingReadStatuses:reads.filter(r=>r.path==='/api/v1/memberships/').map(r=>r.status),empty:await empty.count()===1,
    scopedRetry:await dialog.getByRole('button',{name:matchRetry}).count(),canTypeTitle:(await title.inputValue()).includes('cold-chain'),canInitiateCreate:await create.isEnabled()};
  if(scenario==='outage'){
    assert.deepEqual(currentFacts.matchingReadStatuses,[503]);
    // After the server recovers, closing/reopening still can't recover the directory; no save clicked.
    healthy=true;
    await dialog.getByRole('button',{name:'Cancel'}).click();await dialog.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Add Work Note',exact:true}).click();
    await empty.waitFor();
    assert.equal(await title.inputValue(),'');
    assert.deepEqual(reads.filter(r=>r.path==='/api/v1/memberships/').map(r=>r.status),[503]);
  }
  const u=new URL(page.url());assert.equal(u.pathname,'/dashboard/admin/101/calendar');assert.equal(u.searchParams.get('pharmacy_id'),'101');assert.equal(u.searchParams.get('date'),date);
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(pageErrors,[]);
  writeFileSync(resolve(d,key+'.json'),JSON.stringify({source:'5d8b425388b8520123cf1cd9355369205a7b761c',route:u.pathname+u.search,width,theme,scenario,actor:actor.admin_assignments[0],currentFacts,reads,writes,external,pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)},null,2));
}finally{await browser.close();}
