import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const d=resolve(process.env.CT_EVIDENCE_DIR??'./calendar-switch');mkdirSync(d,{recursive:true});
const source=resolve(process.env.CT_SOURCE_ROOT??'.');
const {chromium}=await import(pathToFileURL(source+'/frontend_web/e2e/node_modules/playwright/index.mjs'));
const {installApiFixture,json,roleUsers,emptyCalendarDay}=await import(pathToFileURL(source+'/frontend_web/e2e/support/apiFixture.mjs'));
const [width,theme,kind]=[Number(process.argv[2]),process.argv[3],process.argv[4]];
const app=process.env.CT_APP_ORIGIN??'http://127.0.0.1:46914';
const today='2026-12-04',date=kind==='today-switch'?today:kind==='owner-natural'?'2026-12-13':'2027-01-13',initialSite=kind==='owner-direct'?102:101;
const suffix='?workspace=internal&pharmacy_id='+initialSite+'&date='+(kind==='owner-natural'?today:date);
const route='/dashboard/owner/calendar'+suffix;
const baseSite=(id,name)=>({id,pharmacy_id:id,name,timezone:'Australia/Brisbane',can_manage:true,can_write_notes:true,can_daily_overview:true,working_dates:null});
const alpha=baseSite(101,'Synthetic Alpha Pharmacy'),beta=baseSite(102,'Synthetic Beta Pharmacy');
const sites=[alpha,beta];
const adminRole={...roleUsers.admin,memberships:[],admin_assignments:sites.map(site=>({id:site.id+400,pharmacy_id:site.id,pharmacy_name:site.name,admin_level:'ROSTER_MANAGER',capabilities:['MANAGE_ROSTER','MANAGE_COMMUNICATIONS'],is_active:true}))};
const ownerRole={...roleUsers.owner,pharmacies:sites,memberships:sites.map(site=>({id:site.id+500,pharmacy_id:site.id,pharmacy_name:site.name,role:'OWNER',status:'ACCEPTED',is_active:true}))};
const actor=ownerRole;
const getMarker=id=>id===101?'Synthetic Alpha calendar item':'Synthetic Beta calendar item';
const browser=await chromium.launch({...(process.env.CT_CHROMIUM?{executablePath:process.env.CT_CHROMIUM}:{}),args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width,height:960},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Australia/Brisbane',locale:'en-AU'});
 const reads=[],writes=[],external=[],pageErrors=[]; let phase='initial';
 page.on('pageerror',e=>pageErrors.push(e.message));
 await page.clock.setFixedTime(new Date(today+'T02:00:00Z'));
 await page.addInitScript(mode=>{
  localStorage.setItem('ct-theme-mode',mode);
  const records=[];let phase='initial',previous='';
  Object.defineProperty(window,'__ctProbe',{value:{phase:(value)=>{phase=value;},records}});
  const route=()=>location.pathname+location.search;
  const record=(kind,value)=>{if(records.length<300)records.push({kind,phase,value,route:route()});};
  for(const name of ['pushState','replaceState']){
    const native=history[name].bind(history);
    history[name]=(...args)=>{const before=route();const result=native(...args);const after=route();if(before!==after)record(name,{before,after});return result;};
  }
  const check=()=>{
   if(!document.body)return;
   const seen=document.body.innerText;
   const visible={alpha:seen.includes('Synthetic Alpha calendar item'),beta:seen.includes('Synthetic Beta calendar item'),
      hasCalendar:seen.includes('Pharmacy Calendar'),dailyDate:/Daily overview\s*·\s*(\d{4}-\d{2}-\d{2})/.exec(seen)?.[1]??null,displayMonth:/\b(January 2027|December 2026)\b/.exec(seen)?.[1]??null,
      picker:[...document.querySelectorAll('[role=combobox]')].find(x=>x.getAttribute('aria-labelledby')?.includes('pharmacy-select-label'))?.innerText??null};
   const view=JSON.stringify(visible);
   if(view!==previous){previous=view;record('committed-body',visible);}
  };
  document.addEventListener('DOMContentLoaded',()=>{new MutationObserver(check).observe(document.body,{subtree:true,childList:true,characterData:true});check();},{once:true});
 },theme);
 await page.routeWebSocket('**/*',ws=>ws.close());
 await installApiFixture(page,actor,(r,{path,method,url})=>{
  const q=Object.fromEntries(url.searchParams);
  if(method!=='GET'&&!/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)){writes.push({path,method});return json(r,{detail:'Read-only fixture, writes disabled.'},405);}
  if(path.endsWith('/pharmacies/'))return json(r,sites);
  if(path.endsWith('/calendar-scope/')){reads.push({path,method,q,phase,activePath:new URL(page.url()).pathname+new URL(page.url()).search});return json(r,sites);}
  if(path.endsWith('/calendar-feed/')||path.endsWith('/calendar-daily/')||path==='/api/v1/memberships/'){
    const id=Number(q.pharmacy_id);
    assert.ok([101,102].includes(id));
    reads.push({path,method,q,phase,activePath:new URL(page.url()).pathname+new URL(page.url()).search});
    if(reads.length>170)return json(r,{detail:'Probe loop guard.'},429);
    if(path.endsWith('/calendar-daily/'))return json(r,emptyCalendarDay(id,q.date));
    if(path==='/api/v1/memberships/')return json(r,{count:0,results:[],next:null,previous:null});
    return json(r,{events:date >= q.date_from && date <= q.date_to ? [{id:id+500,title:getMarker(id),date,all_day:true,source:'manual',description:'Synthetic fixture only.'}] : [],work_notes:[]});
  }
 });
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===app||u.origin==='http://127.0.0.1:8000'&&u.pathname.startsWith('/api/'))return r.fallback();external.push(u.origin);return r.abort('blockedbyclient');});
 await page.goto(app+route);
 await page.getByRole('combobox',{name:'Pharmacy',exact:true}).waitFor({timeout:5500});
 await page.waitForTimeout(190);
 await page.evaluate(()=>document.fonts.ready);
 const key=theme+'-'+width+'-'+kind+(process.env.CT_TODAY ? '-off-current-date' : '');
 const combo=page.getByRole('combobox',{name:'Pharmacy',exact:true});
 if(kind==='owner-natural'){
   phase='choose-date';
   await page.evaluate(()=>window.__ctProbe.phase('choose-date'));
   const naturalTarget = await page.getByText('December 2026',{exact:true}).evaluate(heading=>{
   if(heading.textContent.trim()!=='December 2026') return false;
   const cells=[...heading.closest('.MuiPaper-root').querySelectorAll('p.MuiTypography-root')];
   const number=cells.find(node=>node.textContent.trim()==='13');
   if (!number) return false;
   number.parentElement.click(); // invoke the real date-cell click handler atomically in the December calendar.
   return true;
   });
   assert.equal(naturalTarget,true);
   await page.waitForTimeout(260);
 }
 const screens={before:await combo.innerText(),beforeRoute:new URL(page.url()).pathname+new URL(page.url()).search};
 await page.screenshot({path:resolve(d,key+'-before.png'),animations:'disabled'});
 if(kind!=='owner-direct'){
  phase='switch';
  await page.evaluate(()=>window.__ctProbe.phase('switch'));
  await combo.click();
  const option=page.getByRole('option',{name:'Synthetic Beta Pharmacy',exact:true});
  await option.click();
  // Observe route reconciliation/rendering including momentary replacements without issuing writes or synthetic focus changes.
  await page.waitForTimeout(700);
 }
 if(kind==='owner-direct') await page.waitForTimeout(720);
 const final=new URL(page.url());
 screens.after=await combo.innerText({timeout:2000}).catch(()=>null);
 screens.alphaAfter=await page.getByText(getMarker(101),{exact:true}).first().isVisible();
 screens.betaAfter=await page.getByText(getMarker(102),{exact:true}).first().isVisible();
 const records=await page.evaluate(()=>window.__ctProbe.records);
 await page.screenshot({path:resolve(d,key+'-after.png'),animations:'disabled'});
 assert.deepEqual(writes,[]);assert.deepEqual(external,[]);

 assert.equal(final.searchParams.get('workspace'),'internal');
 writeFileSync(resolve(d,key+'.json'),JSON.stringify({testedSource:'13a178b9ca40ed162fba54d53c31f7767fedba00',date,today,width,theme,kind,route,final:final.pathname+final.search,screens,records,reads,writes,external,pageErrors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)},null,2));
}finally{await browser.close();}
