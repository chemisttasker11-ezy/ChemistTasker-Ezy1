import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const base='http://127.0.0.1:'+(process.env.CT_TALENT_ROLE_PORT??4623);
const evidence=process.env.CT_TALENT_ROLE_EVIDENCE;
const selected=process.env.CT_TALENT_ROLE_CASE;
const baseline=process.argv.includes('--baseline');
let logs='',browser;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
for(const out of [server.stdout,server.stderr])out.on('data',chunk=>{logs=(logs+chunk).slice(-20000);});
const cases=[
 ['owner-retry','/owner/talent-board','retry',77,320,1.4],
 ['owner-switch','/owner/talent-board','switch',77,390,1],
 ['owner-later-page','/owner/talent-board','later-page',77,390,1],
 ['organisation-read','/organization/talent-board','healthy',88,390,1],
 ['organisation-denied','/organization/talent-board','denied',88,320,1.4],
 ['explorer-read','/explorer/talent-board','healthy',99,390,1],
 ['explorer-compose','/explorer/talent-board?compose=1','healthy',99,390,1],
 ['pharmacist-publish','/pharmacist/publish-availability','healthy',66,390,1],
 ['pharmacist-profile-gate','/pharmacist/publish-availability','ineligible',66,320,1.4],
 ['otherstaff-read','/otherstaff/talent-board','healthy',55,390,1],
 ['otherstaff-publish','/otherstaff/publish-availability','healthy',55,390,1],
 ['otherstaff-blocked','/otherstaff/publish-availability','ineligible',55,320,1.4],
 ['otherstaff-legacy','/otherstaff/interests?publish_availability=1&source=saved-link','healthy',55,390,1],
 ['pharmacist-legacy','/pharmacist/interests?publish_availability=1&source=saved-link','healthy',66,390,1],
];
try{
 if(evidence)await mkdir(evidence,{recursive:true});
 for(let i=0;;i++){
  assert.equal(server.exitCode,null,logs);
  if(logs.includes(base))break;
  if(i>120)throw Error(logs);
  await delay(100);
 }
 browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true,args:['--disable-gpu']});
 const chosen=cases.filter(([name])=>baseline?name==='owner-retry':!selected||name===selected||(selected==='otherstaff'&&name.startsWith('otherstaff-')));
 assert.ok(chosen.length,'Expected at least one mounted Talent case');
 for(const [name,path,scenario,account,width,scale]of chosen){
  const page=await browser.newPage({viewport:{width,height:900}, reducedMotion:'reduce',timezoneId:'Australia/Brisbane'});
  page.setDefaultTimeout(16000);
  const errors=[],external=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  if(process.env.CT_TALENT_ROLE_DEBUG==='1'){
   page.on('response',response=>{if(response.status()>=400)console.error(response.status(),response.url());});
   page.on('console',message=>console.error(message.type(),message.text()));
  }
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():(external.push(route.request().url()),route.abort()));
  await page.clock.install({time:new Date('2027-01-13T03:00:00Z')});
  const url=new URL(path,base);
  url.searchParams.set('scenario',scenario);
  url.searchParams.set('scale',String(scale));
  await page.goto(url.toString(),{waitUntil:'domcontentloaded'});
  const text=value=>page.getByText(value,{exact:true});
  const button=value=>page.getByRole('button',{name:value,exact:true});
  const visible=async locator=>{
   try { await locator.waitFor({state:'visible'}); }
   catch(error){
    if(process.env.CT_TALENT_ROLE_DEBUG==='1') console.error(await page.locator('body').innerText(),await page.evaluate(()=>window.calls));
    throw error;
   }
  };
  const keypress=async locator=>{await locator.focus();await page.keyboard.press('Enter');};
  const fed=()=>page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/explorer-posts/feed/'));
  const frame=async key=>{
   if(evidence){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(evidence,name+'-'+key+'.png'),animations:'disabled'});}
  };
  const editor=text('Pitch Yourself');
  if(name==='owner-retry'){
   if(baseline){
    await page.waitForFunction(()=>window.calls?.some(c=>c.path==='/api/v1/explorer-posts/feed/'));
    console.log('Old feed response UI:',await page.locator('body').innerText());
    await visible(text('Request failed with status 503'));
    await visible(text('No candidates found'));
    assert.equal(await button('Try again').count(),0);
    await frame('old-failure');
   }else{
    await visible(text('Could not load talent'));
    assert.equal(await text('No candidates found').count(),0);
    assert.equal(await page.getByText(/Synthetic private transport diagnostic|Request failed with status/).count(),0);
    const retry=button('Try again');await visible(retry);
    const box=await retry.boundingBox();
    assert.ok(box.x>=0&&box.width+box.x<=width&&box.height>=44);
    assert.ok(await retry.getByText('Try again',{exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth));
    await frame('retry');
    await keypress(retry);
    await visible(text('Synthetic Talent 77'));
    await visible(button('Request Booking'));
    assert.deepEqual((await fed()).map(c=>[c.account,c.search]),[[77,'?page=1&page_size=10'],[77,'?page=1&page_size=10']]);
    await frame('recovered');
   }
  }else if(name==='owner-later-page'){
   await visible(text('Synthetic Talent 77 page 1'));
   await keypress(button('Next'));
   await visible(text('Could not load talent'));
   assert.equal(await text('No candidates found').count(),0);
   assert.equal(await text('Synthetic Talent 77 page 1').count(),0);
   await keypress(button('Try again'));
   await visible(text('Synthetic Talent 77 page 2'));
   assert.deepEqual((await fed()).map(c=>[c.account,c.search]),[
    [77,'?page=1&page_size=10'],[77,'?page=2&page_size=10'],[77,'?page=2&page_size=10'],
   ]);
   await frame('restored-page');
  }else if(name==='owner-switch'){
   await visible(text('Synthetic Talent 77'));
   await page.evaluate(()=>window.beginTalentSwitch());
   await visible(text('Checking your account'));
   assert.equal(await text('Synthetic Talent 77').count(),0);
   assert.deepEqual((await fed()).map(c=>c.account),[77]);
   await page.evaluate(()=>window.commitTalentSwitch());
   await visible(text('Synthetic Talent 81'));
   assert.equal(await text('Synthetic Talent 77').count(),0);
   assert.deepEqual((await fed()).map(c=>c.account),[77,81]);
   await frame('new-account');
  }else if(name==='organisation-read'){
   await visible(text('Synthetic Talent 88')); await visible(button('Request Booking'));
   assert.equal(await editor.count(),0);
   await frame('read');
  }else if(name==='organisation-denied'){
   await visible(text('Talent Board is unavailable'));
   assert.equal(await page.getByText(/Synthetic forbidden diagnostic|Request failed with status/).count(),0);
   assert.equal(await text('No candidates found').count(),0);
   assert.equal(await button('Try again').count(),0);
   await frame('denied');
   await keypress(button('Go to dashboard'));
   await page.waitForURL(url=>url.pathname==='/');
  }else if(name==='explorer-read'||name==='explorer-compose'){
   if(name==='explorer-compose'){
    await visible(editor);
    await visible(text('Please do not add contact details or identifying information.'));
    await button('Cancel').click();
    await editor.waitFor({state:'hidden'});
   }
   await visible(text('Synthetic Talent 99'));
   assert.equal(await button('Request Booking').count(),0);
   assert.equal(await editor.count(),0);
   await frame('read-only');
  }else if(name==='otherstaff-read'){
   await visible(text('Synthetic Talent 55'));
   const openPitch=button('Pitch yourself');
   await visible(openPitch);
   assert.equal(await openPitch.count(),1);
   assert.equal(await editor.count(),0);
   const box=await openPitch.boundingBox();
   assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width);
   assert.equal(await page.evaluate(()=>window.calls.some(c=>c.path==='/api/v1/user-availability/')),false);
   await frame('board');
   await keypress(openPitch);
   await visible(editor);
   await visible(text('Please do not add contact details or identifying information.'));
   await button('Cancel').click();
   await editor.waitFor({state:'hidden'});
   assert.equal(await button('Request Booking').count(),0);
   assert.ok(await page.evaluate(()=>window.calls.some(c=>c.path==='/api/v1/user-availability/')));
  }else if(name==='pharmacist-profile-gate'||name==='otherstaff-blocked'){
   await visible(text('Verify your profile to publish'));
   assert.equal(await editor.count(),0);
   assert.equal(await page.evaluate(()=>window.calls.some(c=>c.path==='/api/v1/user-availability/')),false);
   await frame('profile-gate');
   await keypress(button('Open public profile'));
   await page.waitForURL(url=>url.pathname===(name.startsWith('otherstaff')?'/otherstaff/profile':'/pharmacist/profile'));
  }else{
   if(name.endsWith('-legacy')){
    await page.waitForURL(url=>url.pathname===(name.startsWith('otherstaff')?'/otherstaff/talent-board':'/pharmacist/talent-board'));
    assert.equal(new URL(page.url()).searchParams.get('source'),'saved-link');
    assert.equal(new URL(page.url()).searchParams.get('publish_availability'),'1');
   }
   await visible(editor);
   await visible(text('Please do not add contact details or identifying information.'));
   await frame('eligible-editor');
   await button('Cancel').click();
   await editor.waitFor({state:'hidden'});
   if(name.endsWith('-legacy'))await visible(text('Synthetic Talent '+account));
   else{
    // The publish route is its own page: no candidate list behind the form, and it reopens from there.
    assert.equal(await text('Synthetic Talent '+account).count(),0);
    await frame('publish-page');
    await keypress(button('Publish availability'));
    await visible(editor);
    await button('Cancel').click();
    await editor.waitFor({state:'hidden'});
   }
   assert.equal(await button('Request Booking').count(),0);
   assert.equal(await editor.count(),0);
   assert.ok(await page.evaluate(()=>window.calls.some(c=>c.path==='/api/v1/user-availability/')));
  }
  const calls=await page.evaluate(()=>window.calls);
  assert.ok(calls.length>0);
  if(name.startsWith('otherstaff')){
   assert.ok(calls.some(c=>c.path==='/api/v1/otherstaff/onboarding/me/'));
   assert.ok(calls.every(c=>c.path!=='/api/v1/pharmacist/onboarding/me/'));
  }
  assert.ok(calls.every(c=>c.method==='GET'&&c.authenticated&&(c.account===account||(name==='owner-switch'&&c.account===81))));
  assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('PASS',baseline?'baseline':'candidate',name,width,scale,calls.length);
  await page.close();
 }
}catch(error){ console.error(logs);throw error; }
finally{await browser?.close();server.kill();}
