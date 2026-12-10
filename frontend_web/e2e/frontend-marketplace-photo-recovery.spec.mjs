import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_MARKETPLACE_PHOTO !== '1', 'Run against an isolated local Next production build.');
const id='d7ebb2b2-08f6-493c-82cf-28d5582024be';
const listing={
 id,slug:'riverside-display-cabinet',title:'Riverside display cabinet',mode:'FREE',amount:'0.00',seller_context:'PERSONAL',
 category:{slug:'equipment',name:'Equipment'},publication_status:'DRAFT',availability_status:'AVAILABLE',version:13,
 allowed_actions:['submit'],allowed_buyer_roles:[],images:[],escalation_steps:[],
};
const access={role_code:'OWNER',role_label:'Pharmacy owner',can_trade_personally:true,can_trade_for_pharmacy:false,blockers:[],eligible_pharmacies:[]};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRjQAAAAASUVORK5CYII=','base64');
const imageFixture={name:'fixture-cabinet.png',mimeType:'image/png',buffer:png};
const releaseGate=()=>{let release;const wait=new Promise(resolve=>{release=resolve;});return {wait,release};};
const count=(calls,method,suffix)=>calls.filter(call=>call.method===method&&call.path.endsWith(suffix)).length;
const dashboard='/marketplace/me/listings/dashboard/';
const imagePath='/marketplace/listings/'+id+'/images/';

async function install(page, baseURL, variant) {
 const origin=new URL(baseURL).origin;
 await page.route('**/*', route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
 const calls=[], post=releaseGate(), first=releaseGate();
 let received=false, currentUser=roleUsers.owner, check=0;
 await installApiFixture(page,roleUsers.owner,(route,{path,method})=>{
  if(path.endsWith('/users/me/'))return json(route,currentUser);
  if(!path.includes('/marketplace/'))return undefined;
  const key=route.request().headers()['idempotency-key'];
  calls.push({path,method,key,user:currentUser.id});
  if(path.endsWith('/marketplace/me/access/'))return json(route,access);
  if(path.endsWith(dashboard)){
   if(currentUser.id!==roleUsers.owner.id)return json(route,[{...listing,id:'4a05d40d-e93a-4162-a337-66e2f846cc2c',title:'Different account cabinet'}]);
   if(received&&variant==='refresh-error')return json(route,{detail:'Synthetic upstream outage'},503);
   return json(route,[{...listing,images:received?[{id:815,status:'APPROVED',position:0}]:[]}]);
  }
  if(path.endsWith(imagePath)&&method==='GET'){
   if(variant!=='unknown'&&variant!=='invalid-receipt')throw new Error('Unexpected check');
   check++;
   received=check>1;
   return json(route,{status:received?'applied':'not_observed'});
  }
  if(path.endsWith(imagePath)&&method==='POST'){
   const body=route.request().postDataBuffer();
   expect(body.includes(Buffer.from('filename="fixture-cabinet.png"'))).toBe(true);
   expect(body.includes(png)).toBe(true);
   if(!process.env.CT_PHOTO_BASELINE)expect(key).toMatch(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i);
   first.release();
   if(variant==='slow'||variant==='switch')return post.wait.then(async()=>{received=true;await json(route,{id:815,moderation_status:'APPROVED'},201);return true;});
   if(variant==='unknown'||(variant==='retry'&&count(calls,'POST',imagePath)===1))return json(route,{detail:'Synthetic upstream outage'},503);
   if(variant==='invalid-receipt')return json(route,{id:815,moderation_status:'UNKNOWN'},201);
   if(variant==='invalid-file')return json(route,{image:'Invalid image'},400);
   received=true;
   return json(route,{id:815,moderation_status:'APPROVED'},201);
  }
  return json(route,{detail:'Unexpected marketplace request'},500);
 });
 await page.goto('/marketplace/mine');
 const main=page.getByRole('main');
 const row=main.getByRole('article').filter({has:page.getByRole('heading',{name:listing.title})});
 const input=row.locator('input[type=file]');
 await input.setInputFiles(imageFixture);
 return {main,row,input,add:row.getByRole('button',{name:'Add photo',exact:true}),calls,post,first,
  switchAccount(){currentUser={...roleUsers.owner,id:99,username:'different-owner',email:'different-owner@example.test'};},
 };
}

for(const [width,height] of [[390,844],[1440,960]]){
 test(`approved photo receives a truthful scoped receipt at ${width}px`,async({page,baseURL})=>{
  await page.setViewportSize({width,height});
  const {main,row,input,add,calls}=await install(page,baseURL,'success');
  await add.click();
  if(process.env.CT_PHOTO_BASELINE){
   const alert=main.getByRole('alert');
   await expect(alert).toContainText("Cannot read properties of null (reading 'reset')");
   await expect(input).toHaveValue(/fixture-cabinet.png/);
   expect(count(calls,'GET',dashboard)).toBe(1);
  }else {
   await expect(row.getByRole('status')).toHaveText('Photo uploaded.');
   await expect(row.getByRole('status')).toBeFocused();
   await expect(input).toHaveValue('');
   expect(count(calls,'GET',dashboard)).toBe(2);
   expect((await add.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  expect(count(calls,'POST',imagePath)).toBe(1);
  if(process.env.CT_PHOTO_EVIDENCE){
   await page.evaluate(()=>document.fonts.ready);
   await page.evaluate(()=>window.scrollTo(0,0));
   await page.screenshot({path:resolve(process.env.CT_PHOTO_EVIDENCE,`photo-${process.env.CT_PHOTO_BASELINE?'before':'after'}-${width}.png`),animations:'disabled'});
  }
  if(!process.env.CT_PHOTO_BASELINE&&process.env.CT_PHOTO_AXE){
   await page.addScriptTag({path:process.env.CT_PHOTO_AXE});
   const issues=await page.evaluate(async()=>(await axe.run({include:[['.transfer-list']]},{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(x=>({id:x.id,nodes:x.nodes.map(node=>node.target)})));
   expect(issues).toEqual([]);
  }
 });
}

test('pending upload fences repeated submissions immediately',async({page,baseURL})=>{
 const {row,add,calls,post,first}=await install(page,baseURL,'slow');
 await add.click();
 await first.wait;
 await expect(add).toBeDisabled();
 await expect(row.getByRole('status')).toHaveText('Uploading photo…');
 await row.locator('form').first().dispatchEvent('submit');
 post.release();
 await expect(row.getByRole('status')).toHaveText('Photo uploaded.');
 expect(count(calls,'POST',imagePath)).toBe(1);
});

for(const variant of ['unknown','invalid-receipt'])test(`uncertain ${variant} uses the same scoped read-only status key`,async({page,baseURL})=>{
 if(variant==='unknown')await page.setViewportSize({width:390,height:844});
 const {row,input,add,calls}=await install(page,baseURL,variant);
 await add.click();
 const check=row.getByRole('button',{name:'Check photo status'});
 await expect(check).toBeVisible();
 await expect(add).toBeDisabled();
 if(variant==='unknown'&&process.env.CT_PHOTO_EVIDENCE){
  await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:resolve(process.env.CT_PHOTO_EVIDENCE,'photo-unconfirmed-390.png'),animations:'disabled'});
 }
 await check.press('Enter');
 await expect(row.getByRole('status')).toContainText('isn’t confirmed yet');
 await expect(input).toHaveValue(/fixture-cabinet.png/);
 await expect(add).toBeDisabled();
 await row.locator('form').first().dispatchEvent('submit');
 await check.press('Enter');
 await expect(row.getByRole('status')).toHaveText('Photo received.');
 await expect(row.getByRole('status')).toBeFocused();
 await expect(input).toHaveValue('');
 const operations=calls.filter(call=>call.path.endsWith(imagePath));
 expect(operations.map(call=>call.method)).toEqual(['POST','GET','GET']);
 expect(new Set(operations.map(call=>call.key)).size).toBe(1);
 expect(count(calls,'GET',dashboard)).toBe(2);
});

test('unobserved upload retries the same photo with the same key, never a fresh one',async({page,baseURL})=>{
 const {row,input,add,calls}=await install(page,baseURL,'retry');
 await add.click();
 const retry=row.getByRole('button',{name:'Retry upload',exact:true});
 await expect(retry).toBeVisible();
 await expect(add).toBeDisabled();
 await expect(input).toBeDisabled();
 await retry.press('Enter');
 await expect(row.getByRole('status')).toHaveText('Photo uploaded.');
 await expect(input).toHaveValue('');
 const posts=calls.filter(call=>call.method==='POST'&&call.path.endsWith(imagePath));
 expect(posts).toHaveLength(2);
 expect(posts[1].key).toBe(posts[0].key);
 expect(count(calls,'GET',imagePath)).toBe(0);
});

test('confirmed receipt stays truthful when the listings read fails',async({page,baseURL})=>{
 const {main,add,calls}=await install(page,baseURL,'refresh-error');
 await add.click();
 await expect(main.getByRole('alert')).toHaveText('The photo was received, but your listings didn’t refresh. Check your listings again; don’t re-upload the photo.');
 await expect(add).toHaveCount(0);
 await main.getByRole('button',{name:'Retry loading listings'}).click();
 await expect(main.getByRole('alert')).toContainText('The photo was received');
 expect(count(calls,'POST',imagePath)).toBe(1);
 expect(count(calls,'GET',dashboard)).toBe(3);
});

test('late receipt cannot update a replacement account or refresh it again',async({page,baseURL})=>{
 const {main,add,calls,post,first,switchAccount}=await install(page,baseURL,'switch');
 await add.click(); await first.wait;
 switchAccount();
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(main.getByRole('heading',{name:'Different account cabinet'})).toBeVisible();
 expect(count(calls,'GET',dashboard)).toBe(2);
 const response=page.waitForResponse(res=>res.request().method()==='POST'&&res.url().endsWith(imagePath));
 post.release();
 await response;
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await expect(main.getByText('Photo uploaded.')).toHaveCount(0);
 await expect(main.getByRole('heading',{name:listing.title})).toHaveCount(0);
 expect(count(calls,'GET',dashboard)).toBe(2);
 expect(count(calls,'POST',imagePath)).toBe(1);
});

test('definitive upload validation does not look like a receipt or unknown outcome',async({page,baseURL})=>{
 const {row,add,calls}=await install(page,baseURL,'invalid-file');
 await add.click();
 await expect(row.getByRole('status')).toContainText('This photo wasn’t added.');
 await expect(row.getByRole('button',{name:'Check photo status'})).toHaveCount(0);
 await expect(add).toBeEnabled();
 expect(count(calls,'POST',imagePath)).toBe(1);
 expect(count(calls,'GET',dashboard)).toBe(1);
});
