import assert from 'node:assert/strict';
import { chromium } from '../../../phase4-readiness/tools/web-qa/node_modules/playwright/index.mjs';
const [phase,w,variant] = process.argv.slice(2), width=Number(w), port=44319, origin='http://127.0.0.1:'+port;
const browser=await chromium.launch({executablePath:'/tmp/chromium',args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
const page=await browser.newPage({viewport:{width,height:width>=1000?960:844},colorScheme:'light',reducedMotion:'reduce'});
const title=variant==='photo'?'Purple pharmacy scrub top':'Australian dispensing reference guide', photo='/assets/marketplace/pharmacy-workwear-reference.jpg';
const listing={id:17,slug:variant==='photo'?'purple-pharmacy-scrub-top':'dispensing-reference-guide',title,description:variant==='photo'?'Lightly worn. Two pockets, no visible marks.':'Well looked after. Includes the original index cards and a soft cover.',summary:variant==='photo'?'Lightly worn with two pockets.':'Well looked after, with original index cards.',mode:'SELL',item_amount:'45.00',currency:'AUD',category:variant==='photo'?{name:'Workwear',slug:'workwear'}:{name:'Books & study',slug:'books-study'},condition:'Good',seller_role_label:'Pharmacist',coarse_location:'Gold Coast, QLD',delivery_options:['Pickup','Postage'],postage_payer:'Buyer',postage_organiser:'Seller',permitted_buyer_labels:['Pharmacist','Intern'],images:variant==='photo'?[{url:photo,alt:'Purple pharmacy scrub top'}]:[]};
const operations=[];
await page.route('**/*',async r=>{
 const request=r.request(), u=new URL(request.url());
 if(u.origin!==origin){operations.push('external blocked');return r.abort();}
 if(u.pathname.match(/^\/api\/platform\/marketplace\/listings\/17\/?$/)){
   operations.push(request.method()+' detail'); assert.equal(request.method(),'GET');
   return r.fulfill({json:listing});
 }
 if(u.pathname.match(/^\/api\/platform\/marketplace\/listings\/?$/)){
   operations.push(request.method()+' collection'); assert.equal(request.method(),'GET');
   return r.fulfill({json:{results:[listing],count:1,next:null}});
 }
 if(u.pathname.startsWith('/api/')){operations.push(request.method()+' '+u.pathname);return r.fulfill({json:{detail:'No active account'},status:401});}
 return r.continue();
});
try {
 await page.goto(origin+'/marketplace#browse');
 const catalogue=page.locator('#browse');
 await catalogue.getByRole('heading',{level:3,name:title,exact:true}).getByRole('link').click();
 const heading=page.getByRole('heading',{name:title,exact:true});
 await heading.waitFor();
 await page.evaluate(()=>document.fonts.ready);
 if(variant==='photo')await page.locator('.marketplace-item-gallery img').first().evaluate(el=>el.decode());
 const main=page.locator('.marketplace-item-page'), contact=main.getByRole('link',{name:'Sign in to contact seller'});
 await contact.waitFor();
 const metric=await main.evaluate((el)=>({heading:el.querySelector('h1').getBoundingClientRect().top,photo:el.querySelector('.marketplace-item-gallery')?.getBoundingClientRect().height,price:el.querySelector('.marketplace-item-price').getBoundingClientRect().bottom,contact:el.querySelector('.marketplace-item-action').getBoundingClientRect().bottom,scrollWidth:document.documentElement.scrollWidth}));
 await page.screenshot({path:new URL(`./${phase}-${variant}-${width}.png`,import.meta.url).pathname,animations:'disabled'});
 console.log(JSON.stringify({phase,variant,width,operation:operations,metric}));
} finally {await browser.close();}
