import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_MARKETPLACE_EDITOR_FIXTURE_PORT??'4674');
const evidence=process.env.CT_MARKETPLACE_EDITOR_EVIDENCE;
const read={method:'GET',path:'/api/v1/marketplace/me/listing-options/'};
const steps={
 seller:['Who is selling?','Continue'],
 category:['Choose category','Continue'],
 details:['Item details','Continue'],
 photos:['Photos','Add photos'],
 audience:['Audience & delivery','Review'],
 review:['Review listing','Save private draft'],
};
const ready=()=>new Promise(done=>{
 const request=get(base,r=>{r.resume();done(r.statusCode===200);});
 request.on('error',()=>done(false));request.setTimeout(750,()=>request.destroy());
});
let logs='',browser;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-10000);});
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let count=0;!(await ready());count++){assert.equal(server.exitCode,null,logs);if(count>120)throw Error(logs);await delay(100);}
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true,args:['--disable-dev-shm-usage','--disable-gpu','--disk-cache-size=1']});
 async function run(scenario,step,script){
   const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});
   page.setDefaultTimeout(6000);
   const errors=[],remote=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>new URL(route.request().url()).origin===base&&route.request().method()==='GET'
     ?route.continue():(remote.push(route.request().url()),route.abort()));
   await page.routeWebSocket('**/*',socket=>{
     if(new URL(socket.url()).origin!==base.replace(/^http:/,'ws:'))remote.push(socket.url()); socket.close();
   });
   const button=name=>page.getByRole('button',{name,exact:true});
   const heading=name=>page.getByRole('heading',{name,exact:true});
   const keyboard=async(target)=>{await target.focus();await page.keyboard.press('Enter');};
   const bounded=async(target)=>{
     await target.scrollIntoViewIfNeeded();
     const box=await target.boundingBox();
     assert.ok(box&&box.x>=0&&box.x+box.width<=320&&box.height>=44,JSON.stringify(box));
   };
   const calls=()=>page.evaluate(()=>window.calls);
   const screenshot=async name=>{if(!evidence)return;await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});};
   await page.goto(base+'/marketplace/new/'+step+'?scenario='+scenario+'&scale=1.4');
   try {
     await script({page,button,heading,keyboard,bounded,calls,screenshot});
     assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
     assert.deepEqual(errors,[]);
     assert.deepEqual(remote,[]);
   } catch(error) {
     console.error('BODY', (await page.locator('body').innerText()).slice(0,2000));
     console.error('INPUTS',await page.locator('input,textarea').evaluateAll(nodes=>nodes.map(n=>({type:n.type,aria:n.getAttribute('aria-label'),id:n.id}))));
     throw error;
   } finally {await page.close();}
   console.log('PASS',scenario,'/marketplace/new/'+step,'320px/140%');
 }
 if(!process.argv.includes("--journey-only"))for(const [step,[title,action]] of Object.entries(steps)){
   await run('retry',step,async({page,button,heading,keyboard,bounded,calls,screenshot})=>{
     await heading(title).waitFor();
     await page.getByText('We couldn’t open the listing editor. Try again to check it.',{exact:true}).waitFor();
     assert.equal(await page.getByText('Private synthetic diagnostic',{exact:true}).count(),0);
     assert.equal(await button(action).count(),0);
     assert.equal(await page.getByRole('textbox').count(),0);
     assert.deepEqual(await calls(),[read]);
     const retry=button('Try again');await bounded(retry);
     if(step==='review')await screenshot('review-retry');
     await keyboard(retry);
     await button(action).waitFor();
     assert.equal(new URL(page.url()).pathname,'/marketplace/new/'+step);
     assert.deepEqual(await calls(),[read,read]);
   });
   await run('closed',step,async({page,button,heading,keyboard,bounded,calls})=>{
     await heading("New listings aren't open yet").waitFor();
     assert.equal(await button(action).count(),0);
     assert.equal(await page.getByRole('textbox').count(),0);
     assert.deepEqual(await calls(),[read]);
     const browse=button('Browse Marketplace');await bounded(browse);await keyboard(browse);
     await page.waitForURL(url=>url.pathname==='/marketplace');
     await heading('Marketplace').waitFor();
     await page.getByText('No listings yet',{exact:true}).waitFor();
     assert.deepEqual(await calls(),[read,{method:'GET',path:'/api/v1/marketplace/listings/'},{method:'GET',path:'/api/v1/marketplace/categories/'}]);
   });
 }
 await run('journey','seller',async({page,button,heading,keyboard,calls,screenshot})=>{
   const to=async step=>{await page.waitForURL(url=>url.pathname==='/marketplace/new/'+step);await heading(steps[step][0]).waitFor();await button(steps[step][1]).waitFor();};
   await to('seller'); await keyboard(button('Continue'));await to('category');
   assert.ok(await button('Continue').isDisabled());
   const category=page.getByText('Books',{exact:true});
   await keyboard(category.locator('xpath=ancestor::*[@role="button"][1]'));
   await page.waitForFunction(()=>window.fixtureStorageWrites.includes('set'));
   await keyboard(button('Continue'));await to('details');
   assert.ok(await button('Continue').isDisabled());
   const fill=async(name,value)=>{
     const input=page.getByRole('textbox',{name,exact:true});
     await input.fill(value);
   };
   await fill('Title','Desk reference book');
   await fill('Description','Ordinary non-medicine reference book');
   await fill('Suburb','Southport');
   await keyboard(button('Continue'));await to('photos');
   await keyboard(button('Continue'));await to('audience');
   assert.match(await page.getByText('PHARMACIST',{exact:false}).first().innerText(),/pharmacist/i);
   await keyboard(button('Review'));await to('review');
   await heading('Desk reference book').waitFor();
   await page.getByText('Free',{exact:false}).first().waitFor();
   await page.getByText('Southport, QLD',{exact:false}).waitFor();
   await page.getByText('0 selected',{exact:true}).waitFor();
   assert.ok(await button('Save private draft').isEnabled());
   assert.ok(await button('Publish listing').isEnabled());
   assert.deepEqual(await calls(),Object.keys(steps).map(()=>read));
   await screenshot('review-local-draft');
 });
}finally{await browser?.close();server.kill();}
