import {expect,test} from '@playwright/test';

const origin=process.env.CT_MARKETPLACE_BUYER_ORIGIN;
const axeScript=process.env.CT_MARKETPLACE_BUYER_AXE;
const directory='/marketplace';
const fixture={
 id:17,slug:'dispensing-reference-guide',title:'Australian dispensing reference guide',category:{name:'Books & study',slug:'books-study'},
 description:'Well looked after. Includes the original index cards and a soft cover.',mode:'SELL',item_amount:'45.00',currency:'AUD',
 condition:'Good',seller_role_label:'Pharmacist',coarse_location:'Gold Coast, QLD',delivery_options:['Pickup','Postage'],
 postage_payer:'Buyer',postage_organiser:'Seller',permitted_buyer_labels:['Pharmacist','Intern'],
};
const photo='/assets/marketplace/pharmacy-workwear-reference.jpg';
const photographed={...fixture,slug:'purple-pharmacy-scrub-top',title:'Purple pharmacy scrub top',category:{name:'Workwear',slug:'workwear'},images:[{url:photo,alt:'Purple pharmacy scrub top'}]};

test.skip(process.env.CT_RUN_MARKETPLACE_BUYER!=='1','Requires exact local Next production build.');

async function wire(page, listing=fixture, {codes=[200]}={}){
 const detail=[], collection=[], writes=[];
 await page.route('**/*', async route=>{
  const request=route.request(), u=new URL(request.url()), method=request.method();
  if(u.origin!==origin)return route.abort();
  if(u.pathname.startsWith('/api/')&&method!=='GET'){
   writes.push(u.pathname);
   return route.abort();
  }
  if(u.pathname==='/api/platform/marketplace/listings/17/'){
   detail.push(method);
   const status=codes[Math.min(detail.length-1,codes.length-1)];
   return route.fulfill({status,json:status===200?listing:{detail:'Synthetic backend detail'}});
  }
  if(u.pathname==='/api/platform/marketplace/listings/'){
   collection.push(method);
   return route.fulfill({json:{results:[listing],count:1,next:null}});
  }
  if(u.pathname.startsWith('/api/')) return route.fulfill({status:401,json:{detail:'No active account'}});
  return route.continue();
 });
 return {detail,collection,writes};
}
const item=page=>page.locator('.marketplace-item-page');
const contact=page=>item(page).getByRole('link',{name:'Sign in to contact seller'});
const report=page=>item(page).getByRole('button',{name:'Report listing'});

async function enterFromBrowse(page,listing){
 await page.goto(origin+directory+'#browse');
 await page.locator('#browse').getByRole('heading',{level:3,name:listing.title,exact:true}).getByRole('link').click();
 await expect(item(page).getByRole('heading',{level:1,name:listing.title})).toBeVisible();
 await page.evaluate(()=>document.fonts.ready);
}

async function checkReadableActions(page,width){
 // Real pointer actionability at the original position catches an on-top Report button.
 const intent=contact(page);
 await expect(intent).toBeVisible();
 await intent.click({trial:true});
 const target=await intent.boundingBox(), secondary=await report(page).boundingBox();
 expect(target.height).toBeGreaterThanOrEqual(44);
 expect(secondary.height).toBeGreaterThanOrEqual(44);
 expect(target.y+target.height).toBeLessThanOrEqual(secondary.y);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await expect(page.locator('main')).toHaveCount(1);
 if(axeScript){
  await page.addScriptTag({path:axeScript});
  const findings=await page.evaluate(()=>window.axe.run('.marketplace-item-page'));
  expect(findings.violations.map(({id,nodes})=>[id,nodes.map(n=>n.target)])).toEqual([]);
 } else throw new Error('Set CT_MARKETPLACE_BUYER_AXE for this suite');
}

for(const width of [320,390,768,1440]){
 test(`read the no-photo listing and contact independently of safety actions at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  const audit=await wire(page);
  await enterFromBrowse(page,fixture);
  await expect(item(page).getByText('No photo available',{exact:true})).toBeVisible();
  await expect(item(page).locator('.marketplace-item-gallery')).toHaveCount(0);
  await expect(item(page).getByText('$45',{exact:true})).toBeVisible();
  await expect(item(page).getByText('Gold Coast, QLD')).toBeVisible();
  await expect(item(page).getByText('Pickup, Postage')).toBeVisible();
  await expect(item(page).getByText('Pharmacist, Intern')).toBeVisible();
  const h=await item(page).getByRole('heading',{level:1}).boundingBox();
  expect(h.y).toBeLessThan(280);
  await checkReadableActions(page,width);
  expect(audit).toEqual({detail:['GET'],collection:['GET'],writes:[]});
 });
}

test('a real photo does not push Report over sign-in; keyboard tab and direct catalogue return still work',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const audit=await wire(page,photographed);
 await enterFromBrowse(page,photographed);
 const image=item(page).getByRole('img',{name:'Purple pharmacy scrub top'});
 await expect(image).toBeVisible();
 expect(await image.evaluate(el=>el.decode().then(()=>el.naturalWidth))).toBeGreaterThan(0);
 await expect(item(page).getByText('No photo available')).toHaveCount(0);
 await checkReadableActions(page,390);
 const login=new URL(await contact(page).getAttribute('href'),origin);
 expect(login.origin).toBe(origin);
 expect(login.pathname).toBe('/login');
 expect([...login.searchParams.values()]).toContain('/marketplace/items/17/listing');
 await contact(page).focus();
 await page.keyboard.press('Tab');
 await expect(report(page)).toBeFocused();
 await page.keyboard.press('Enter');
 const reason=item(page).getByRole('textbox',{name:'Why are you reporting this listing?'});
 await expect(reason).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(report(page)).toBeFocused();
 await expect(reason).toHaveCount(0);
 await expect(report(page)).toHaveAttribute('aria-expanded','false');
 await item(page).getByRole('link',{name:'Back to marketplace'}).click();
 await expect(page).toHaveURL(url=>url.origin===origin&&url.pathname===directory&&url.search===''&&['','#browse'].includes(url.hash));
 await expect(page.locator('#browse').getByRole('heading',{name:'Browse approved listings.'})).toBeVisible();
 expect(audit.writes).toEqual([]);
});

test('a 503 stays distinct from withdrawal and keyboard retry reads exactly the same listing',async({page})=>{
 const audit=await wire(page,fixture,{codes:[503,200]});
 await page.goto(origin+directory+'/items/17/'+fixture.slug);
 await expect(item(page).getByRole('alert')).toContainText("The listing can't load right now.");
 await expect(item(page).getByText('Synthetic backend detail')).toHaveCount(0);
 await expect(contact(page)).toHaveCount(0);
 const retry=item(page).getByRole('button',{name:'Try again'});
 await retry.focus();
 await page.keyboard.press('Enter');
 await expect(item(page).getByRole('heading',{name:fixture.title})).toBeVisible();
 expect(audit).toEqual({detail:['GET','GET'],collection:[],writes:[]});
});

test('withdrawal offers catalogue return with no contact or futile retry',async({page})=>{
 const audit=await wire(page,fixture,{codes:[404]});
 await page.goto(origin+directory+'/items/17/'+fixture.slug);
 await expect(item(page).getByRole('heading',{name:'This listing is no longer public.'})).toBeVisible();
 await expect(contact(page)).toHaveCount(0);
 await expect(report(page)).toHaveCount(0);
 await expect(item(page).getByRole('button')).toHaveCount(0);
 await item(page).getByRole('link',{name:'Browse marketplace'}).click();
 await expect(page).toHaveURL(url=>url.origin===origin&&url.pathname===directory&&url.search===''&&['','#browse'].includes(url.hash));
 await expect(page.locator('#browse').getByRole('heading',{name:'Browse approved listings.'})).toBeVisible();
 expect(audit.detail).toEqual(['GET']);
 expect(audit.writes).toEqual([]);
});
