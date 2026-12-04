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
const [width,theme,scenario]=[Number(process.argv[2]),process.argv[3],'loaded'];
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
 const key=theme+'-'+width;
 const month=page.getByText('December 2026',{exact:true});
 await month.waitFor();
 await page.getByText('Synthetic December cover preferred',{exact:true}).waitFor();
 const mini=month.locator('xpath=../..');
 const dates=mini.locator('button.MuiButton-root');
 assert.equal(await dates.count(),42);
 const inputs=page.getByLabel('Date',{exact:true});
 assert.equal(await inputs.inputValue(),'');
 const measure=async()=>{
   return await mini.evaluate(el=>{
     const vars=getComputedStyle(document.documentElement);
     const tokenList=['--ct-input-bg','--ct-surface-bg','--ct-elevated-bg','--ct-text-primary','--ct-text-secondary','--ct-text-muted','--ct-accent-strong','--ct-tone-violet-bg','--ct-tone-violet-fg','--ct-status-green-bg','--ct-status-green-fg','--ct-border-color','--ct-hover-bg'];
     const parse=s=>{
       const n=s.match(/[\d.]+/g)?.map(Number)??[];
       return n.length===3?[...n,1]:n.length===4?n:[0,0,0,0];
     };
     const over=(top,bottom)=>top.slice(0,3).map((v,i)=>Math.round(v*top[3]+bottom[i]*(1-top[3])));
     const backdrop=(node)=>{
       const top=parse(getComputedStyle(node).backgroundColor);
       return top[3]===1||!node.parentElement?top.slice(0,3):over(top,backdrop(node.parentElement));
     };
     const linear=x=>{const s=x/255;return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4};
     const luma=rgb=>rgb.map(linear).reduce((l,c,i)=>l+c*[.2126,.7152,.0722][i],0);
     const cr=(a,b)=>{
       const [hi,lo]=[luma(a),luma(b)].sort((x,y)=>y-x);
       return +( (hi+.05)/(lo+.05) ).toFixed(2);
     };
     const one=node=>{
       const css=getComputedStyle(node), parent=backdrop(node.parentElement);
       const background=backdrop(node), rawFG=over(parse(css.color),background), opacity=Number(css.opacity);
       const renderBG=over([...background,opacity],parent),renderFG=over([...rawFG,opacity],parent);
       const borderColor=over(parse(css.borderTopColor),background);
       const renderBorder=over([...borderColor,opacity],parent);
       const rect=node.getBoundingClientRect();
       return {text:node.textContent.trim(),title:node.getAttribute('title'),color:css.color,background:css.backgroundColor,parent,opacity,renderBG,renderFG,contrast:cr(renderFG,renderBG),
         renderBorder,borderContrast:cr(renderBorder,parent),borderStyle:css.borderTopStyle,borderWidth:css.borderTopWidth,focus:node===document.activeElement,focusVisible:node.matches(':focus-visible'),outline:css.outline,boxShadow:css.boxShadow,
         w:rect.width,h:rect.height,disabled:node.disabled??null,ariaDisabled:node.getAttribute('aria-disabled'),ariaCurrent:node.getAttribute('aria-current'),ariaPressed:node.getAttribute('aria-pressed'),ariaLabel:node.getAttribute('aria-label'),className:node.className};
     };
     const buttons=Array.from(el.querySelectorAll('.MuiButton-root')); const [past,jan]=[buttons[0],buttons[41]];
     return {tokens:Object.fromEntries(tokenList.map(k=>[k,vars.getPropertyValue(k).trim()])), frame:one(el), header:one(Array.from(el.querySelectorAll('.MuiTypography-root')).find(n=>n.textContent.trim()==='December 2026')), weekday:one(el.querySelector('span.MuiTypography-caption')),monthControls:Array.from(el.querySelectorAll('button.MuiIconButton-root')).map(one),
       dates:{previousMonth:one(past),normal:one(buttons[2]),today:one(buttons[4]),selectedTarget:one(buttons[8]),saved:one(buttons[18]),dateOff:one(buttons[22]),nextMonth:one(jan)},disabledDateCount:buttons.filter(b=>b.disabled||b.getAttribute('aria-disabled')==='true').length,overflow:document.documentElement.scrollWidth-innerWidth};
   });
 };
 await mini.scrollIntoViewIfNeeded();
 const base=await measure();
 await mini.screenshot({path:resolve(d,key+'-base-calendar.png'),animations:'disabled'});
 await dates.nth(8).click(); // synthetic local date selection alone; no write/Save.
 assert.equal(await inputs.inputValue(),'2026-12-08');
 await page.mouse.move(1,130);
 await page.waitForTimeout(320);
 // Build focus-visible using keyboard navigation, retaining selected date independently.
 await dates.nth(2).focus();
 await page.keyboard.press('Tab');
 await page.keyboard.press('Shift+Tab');
 assert.equal(await dates.nth(2).evaluate(e=>e.matches(':focus-visible')),true);
 await page.waitForTimeout(300);
 const selectedFocus=await measure();
 const beforeEnter=await inputs.inputValue();
 await page.keyboard.press('Enter');
 const afterEnter=await inputs.inputValue();
 await mini.screenshot({path:resolve(d,key+'-selected-focus-calendar.png'),animations:'disabled'});
 await page.screenshot({path:resolve(d,key+'-selected-focus-viewport.png'),animations:'disabled'});
 await dates.nth(41).click(); // prove trailing adjacent date is actionable, still only a local unsaved draft.
 const selectedSubset=await page.evaluate(()=>Array.from(document.querySelectorAll('button.MuiButton-contained')).filter(el=>el.textContent.trim()==='10').length);
 assert.equal(selectedSubset,1);
 assert.equal(base.disabledDateCount,0);
 assert.equal(new URL(page.url()).pathname,exact);
 assert.ok(reads.every(r=>r.method==='GET' && r.query.page==='1'));
 assert.deepEqual(writes,[]);
 assert.deepEqual(pageErrors,[]);
 assert.deepEqual([...new Set(externals)].filter(origin=>origin!=='https://maps.googleapis.com'),[]);
 writeFileSync(resolve(d,key+'-facts.json'),JSON.stringify({exact,width,theme,source:'87800f5b9d1ed1dc3524131e512bc2c02dea44f4',timezone:'Australia/Brisbane',month:'December 2026',currentDate:'2026-12-04',reads,writes,blockedExternalAttempts:[...new Set(externals)],pageErrors,base,selectedFocus,keyboard:{beforeEnter,afterEnter},adjacentLocalSelection:{date:'2027-01-10',selectedSubset}},null,2));
} finally {await browser.close()}
