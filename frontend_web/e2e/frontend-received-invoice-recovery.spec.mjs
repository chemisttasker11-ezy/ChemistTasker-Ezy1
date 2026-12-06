import {expect,test} from '@playwright/test';
import {installApiFixture,json,roleUsers} from './support/apiFixture.mjs';
import {reviewApi,reviewInvoice} from './support/reviewFixture.mjs';

const axe=process.env.CT_AXE_PATH;
const first={id:101,name:'Harbourview Pharmacy'}, second={id:102,name:'Riverside Pharmacy'};
const member=site=>({...roleUsers.owner.memberships[0],id:1000+site.id,pharmacy_id:site.id,pharmacy_name:site.name});
const sample={...reviewInvoice,payload:{...reviewInvoice.payload,issuer_name:'Lara Chen'}};
const approved={...sample,id:42,number:'INV-0042',review_status:'APPROVED_FOR_PAYMENT',payload:{...sample.payload,issuer_name:'Avery Patel'}};
const fresh={...sample,version:2,calculation:{...sample.calculation,payable:'120.00'},balance:'120.00'};
const route='/dashboard/owner/invoice?workspace=internal&pharmacy_id=101';
const canned=rows=>({results:rows,count:rows.length,next:null,previous:null});
const workspace=page=>page.getByRole('tabpanel');
const reload=page=>workspace(page).getByRole('button',{name:'Reload received invoices',exact:true});
const stateNotice=page=>workspace(page).getByRole('region',{name:'Received invoice update'});
const review=page=>workspace(page).getByRole('button',{name:'Review INV-0041 from Lara Chen'});
const refresh=page=>page.getByRole('button',{name:'Refresh',exact:true});
const raw='Synthetic private failure details';

async function wire(page,steps,{multi=false,theme='light'}={}){
 const sites=multi?[first,second]:[first];
 const user={...roleUsers.owner,pharmacies:sites,memberships:sites.map(member)};
 const reads=[], writes=[];
 const fallback=reviewApi();
 await page.addInitScript(value=>localStorage.setItem('ct-theme-mode',value),theme);
 await page.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
 await installApiFixture(page,user,async(r,ctx)=>{
  if(ctx.path.endsWith('/pharmacies/'))return json(r,sites);
  if(ctx.path.includes('/finance/')&&ctx.method!=='GET'){writes.push(ctx.path);return r.abort();}
  if(!ctx.path.endsWith('/finance/received-invoices/'))return fallback(r,ctx);
  const spec=steps[Math.min(reads.length,steps.length-1)];
  reads.push([ctx.method,ctx.url.pathname,ctx.url.search]);
  if(spec.hold)await spec.hold;
  return json(r,spec.rows?canned(spec.rows):{detail:raw},spec.rows?200:spec.status);
 });
 return {reads,writes};
}

function canonical(audit,count){
 expect(audit.reads).toEqual(Array(count).fill(['GET','/api/v1/finance/received-invoices/','']));
 expect(audit.writes).toEqual([]);
}
async function accessible(page,width){
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 if(!axe)return;
 await page.addScriptTag({path:axe});
 const result=await page.evaluate(()=>window.axe.run('#finance-panel-received'));
 expect(result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
}

for(const [width,theme] of [[390,'light'],[1440,'light'],[390,'dark']]){
 test(`transient refresh freezes received invoices at ${width}px ${theme}`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const audit=await wire(page,[{rows:[sample,approved]},{status:503},{rows:[fresh,approved]}],{theme});
  await page.goto(route);
  await expect(review(page)).toBeEnabled();
  await expect(workspace(page).getByText('$100.00',{exact:true})).toHaveCount(2);
  await refresh(page).focus();
  await page.keyboard.press('Enter');
  await expect(stateNotice(page)).toBeFocused();
  await expect(stateNotice(page).getByRole('heading')).toHaveText('Couldn’t refresh received invoices');
  await expect(workspace(page).getByRole('heading',{name:'Last loaded invoices'})).toBeVisible();
  await expect(workspace(page).getByText('$100.00',{exact:true})).toHaveCount(2);
  await expect(page.getByText('1 to review',{exact:true})).toHaveCount(0);
  await expect(page.getByText(/Request failed|Synthetic private/)).toHaveCount(0);
  await expect(refresh(page)).toHaveCount(0);
  await expect(reload(page)).toHaveCount(1);
  await expect(review(page)).toBeDisabled();
  await expect(workspace(page).getByRole('button',{name:'View INV-0042 from Avery Patel'})).toBeDisabled();
  await expect(workspace(page).getByRole('button',{name:'Download INV-0041 PDF'})).toBeDisabled();
  expect(await reload(page).evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await accessible(page,width);
  await reload(page).press('Enter');
  await expect(workspace(page)).toBeFocused();
  await expect(review(page)).toBeEnabled();
  await expect(workspace(page).getByText('$120.00',{exact:true})).toBeVisible();
  canonical(audit,3);
 });
}

test('first read failure is neither empty nor a permission denial, and a successful retry can be genuinely empty',async({page})=>{
 const audit=await wire(page,[{status:503},{rows:[]}]);
 await page.goto(route);
 await expect(stateNotice(page).getByRole('heading')).toHaveText("Received invoices didn't load");
 await expect(refresh(page)).toHaveCount(0);
 await expect(workspace(page).getByText('No invoices yet')).toHaveCount(0);
 await expect(workspace(page).getByText(/503|Synthetic private/)).toHaveCount(0);
 await reload(page).press('Enter');
 await expect(workspace(page).getByText('No invoices yet',{exact:true})).toBeVisible();
 await expect(workspace(page)).toBeFocused();
 canonical(audit,2);
});

test('access denied after a prior read discards cached amounts and offers no retry loop',async({page})=>{
 const audit=await wire(page,[{rows:[sample]},{status:403}]);
 await page.goto(route);
 await expect(review(page)).toBeEnabled();
 await refresh(page).press('Enter');
 await expect(stateNotice(page).getByRole('heading')).toHaveText('You can’t access these invoices');
 await expect(workspace(page).getByText('$100.00',{exact:true})).toHaveCount(0);
 await expect(review(page)).toHaveCount(0);
 await expect(reload(page)).toHaveCount(0);
 await expect(refresh(page)).toHaveCount(0);
 await expect(workspace(page).getByText(raw)).toHaveCount(0);
 canonical(audit,2);
});

test('a failed read behind an invoice confirmation discards consent; recovery reopens only the fresh invoice',async({page})=>{
 const audit=await wire(page,[{rows:[sample]},{status:503},{rows:[fresh]}]);
 await page.goto(route);
 await review(page).click();
 let drawer=page.getByRole('dialog',{name:'INV-0041',exact:true});
 await drawer.getByRole('button',{name:'Approve for payment',exact:true}).click();
 const consent=page.getByRole('dialog',{name:'Approve INV-0041 for payment?'});
 await expect(consent).toBeVisible();
 await consent.getByRole('textbox',{name:'Note (optional)'}).fill('Synthetic note from the older version');
 // Deliver the same existing GET behind the modal to stress the transition, without approving or paying.
 await page.getByRole('button',{name:'Refresh',exact:true,includeHidden:true}).evaluate(el=>el.click());
 await expect(consent).toHaveCount(0);
 await expect(drawer).toHaveCount(0);
 await expect(stateNotice(page)).toBeVisible();
 await expect(review(page)).toBeDisabled();
 await expect(page).toHaveURL(/invoice=41/);
 await reload(page).press('Enter');
 drawer=page.getByRole('dialog',{name:'INV-0041',exact:true});
 await expect(drawer.getByText('$120.00',{exact:true}).last()).toBeVisible();
 await expect(consent).toHaveCount(0);
 await drawer.getByRole('button',{name:'Approve for payment',exact:true}).click();
 await expect(consent.getByRole('textbox',{name:'Note (optional)'})).toHaveValue('');
 canonical(audit,3);
});

test('a slower prior-pharmacy request does not repopulate the newly selected scope',async({page})=>{
 let release;
 const held=new Promise(resolve=>{release=resolve;});
 const audit=await wire(page,[{rows:[sample]},{rows:[sample],hold:held},{status:503}],{multi:true});
 await page.goto(route);
 await expect(review(page)).toBeEnabled();
 await refresh(page).press('Enter');
 await expect.poll(()=>audit.reads.length).toBe(2);
 await page.getByRole('button',{name:/Select pharmacy workspace.*Harbourview/}).click();
 await page.getByRole('menu',{name:'Available pharmacy workspaces'}).getByRole('menuitem',{name:/Riverside/}).click();
 await expect(page).toHaveURL(/pharmacy_id=102/);
 await expect(stateNotice(page).getByRole('heading')).toHaveText("Received invoices didn't load");
 expect(audit.reads.length).toBe(3);
 release();
 await expect(workspace(page).getByText('$100.00',{exact:true})).toHaveCount(0);
 await expect(review(page)).toHaveCount(0);
 canonical(audit,3);
});
