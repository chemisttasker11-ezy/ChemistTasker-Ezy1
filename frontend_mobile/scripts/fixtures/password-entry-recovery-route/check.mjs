import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_PASSWORD_ENTRY_PORT??'47845');
const ready=()=>new Promise(done=>{
  const request=get(origin,response=>{response.resume();done(response.statusCode===200);});
  request.on('error',()=>done(false));
  request.setTimeout(1000,()=>request.destroy());
});
const baseline=process.argv.includes('--baseline');
const entry=process.argv.includes('--welcome-register');
const verification=process.argv.includes('--verification');
const evidence=process.env.CT_PASSWORD_ENTRY_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe'],env:{...process.env,...(entry?{CT_AUTH_ENTRY_ROLE_FIXTURE:'yes'}:{})}});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++){
    assert.equal(server.exitCode,null,logs);assert.ok(i<180,logs);await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu','--no-zygote','--renderer-process-limit=1','--disk-cache-size=1']});
  const profiles=entry ? [['root-selected','/',320,1.4],['welcome-retry','/welcome',390,1]]
    : verification ? [['email-cold','/verify-otp',320,1.4],['mobile-profile','/mobile-verify',320,1.4],
      ['mobile-otherstaff','/mobile-verify',320,1.4],['mobile-request-held','/mobile-verify',320,1.4],
      ['mobile-resend-held','/mobile-verify',320,1.4]]
    : [['stable-forgot','/forgot-password',390,1],['missing-reset','/reset-password',320,1.4]];
  for(const [name,start,width,scale] of profiles.filter(([label])=>!process.env.CT_PASSWORD_ENTRY_CASE||process.env.CT_PASSWORD_ENTRY_CASE===label)){
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[],blocked=[];
    page.setDefaultTimeout(18000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(request.method()==='GET'&&url.origin===origin&&!url.pathname.startsWith('/api/'))return route.continue();
      blocked.push(request.method()+' '+url.pathname);
      return route.abort();
    });
    const heading=name=>page.getByRole('heading',{name,exact:true});
    const link=name=>page.getByRole('link',{name,exact:true});
    const button=name=>page.getByRole('button',{name,exact:true});
    const action=async target=>{
      await target.waitFor(); const box=await target.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width,JSON.stringify(box));
      await target.focus();await page.keyboard.press('Enter');
    };
    const snap=async name=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);await delay(250);
      await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'});
    };
    await page.goto(origin+start+'?scale='+scale+(entry||verification?'&scenario='+name:'')+(verification&&name.startsWith('mobile')?'&source=profile':''),{waitUntil:'commit'});
    if(verification){
      const code=page.getByRole('textbox',{name:'6-digit code',exact:true});
      const readFixture=()=>page.evaluate(()=>({blocked:window.fixtureForbidden,attempts:window.fixtureMobileAttempts,writes:window.fixtureStorageWrites}));
      if(name==='email-cold'){
        await heading('Verify your email').waitFor();
        const email=page.getByRole('textbox',{name:'Email',exact:true});
        assert.equal(await email.inputValue(),'');
        await code.fill('12');
        assert.equal(await button('Verify').isDisabled(),true);
        await code.press('Enter');
        await page.getByText('Please enter your email',{exact:true}).waitFor();
        await email.fill('fixture@example.invalid');
        await code.press('Enter');
        await page.getByText('Please enter the complete 6-digit code',{exact:true}).waitFor();
        await snap('email-cold-local-code-error');
        await action(link('Back to sign in'));
        await page.waitForURL(origin+'/login');
        await heading('Welcome back').waitFor();
        assert.deepEqual(await readFixture(),{blocked:[],attempts:[],writes:[]});
      }else{
        await heading('Verify your mobile').waitFor();
        const mobile=page.getByRole('textbox',{name:'Mobile number',exact:true});
        const legal=page.getByRole('textbox',{name:'First legal name',exact:true});
        await page.waitForFunction(()=>document.querySelector('[aria-label="First legal name"]')?.value==='First Fixture');
        assert.equal(await code.count(),0);
        if(name==='mobile-profile'||name==='mobile-otherstaff'){
          assert.equal(await mobile.inputValue(),'');
          assert.equal(await button('Send code').isDisabled(),true);
          await mobile.press('Enter');
          await page.getByText('Please enter your first name, last name, username, and mobile number.',{exact:true}).waitFor();
          assert.equal(await code.count(),0);
          await snap(name+'-incomplete');
          await action(link('Back to profile'));
          const role=name==='mobile-otherstaff'?'otherstaff':'pharmacist';
          await page.waitForURL(origin+'/'+role+'/profile');
          await page.getByText('Fixture profile destination: /'+role+'/profile',{exact:true}).waitFor();
          assert.deepEqual(await readFixture(),{blocked:[],attempts:[],writes:[]});
        }else{
          await action(button('Send code'));
          if(name==='mobile-resend-held'){
            await page.getByText('We sent a code to your mobile.',{exact:true}).waitFor();
            await code.fill('12');
            assert.equal(await button('Verify').isDisabled(),true);
            await code.press('Enter');
            await page.getByText('Please enter the complete 6-digit code.',{exact:true}).waitFor();
            await action(link('Resend code'));
          }
          await page.waitForFunction(()=>typeof window.releaseFixtureMobile==='function');
          await page.evaluate(()=>window.switchFixtureAccount());
          await page.waitForFunction(()=>document.querySelector('[aria-label="First legal name"]')?.value==='Second Fixture');
          await page.evaluate(()=>window.releaseFixtureMobile());
          await page.waitForFunction(()=>!document.querySelector('[aria-label="6-digit code"]'));
          assert.equal(await legal.inputValue(),'Second Fixture');
          assert.equal(await mobile.inputValue(),'');
          assert.equal(await button('Send code').isDisabled(),true);
          assert.equal(await page.getByText(/code has been sent to your mobile|We sent a code to your mobile/).count(),0);
          const expected=[{kind:'request',userId:77,payload:{first_name:'First Fixture',last_name:'Private Fixture',
            username:'fixture-one',mobile_number:'0410000000'}}];
          if(name==='mobile-resend-held')expected.push({kind:'resend',userId:77,payload:{}});
          assert.deepEqual(await readFixture(),{blocked:[],attempts:expected,writes:[]});
          await snap(name+'-new-account');
        }
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }else if(entry){
      const hero=page.getByLabel('Pharmacy professional in a bright community pharmacy');
      const landing=page.getByRole('heading',{name:/Locum shifts[\s\S]*Better together/});
      const radio=label=>page.getByRole('radio',{name:label});
      const checked=(target,wanted)=>target.getAttribute('aria-checked').then(value=>assert.equal(value,String(wanted)));
      const terms=page.getByRole('checkbox',{name:'I accept the Terms of Service and Privacy Policy'});
      const bytes=()=>page.evaluate(()=>window.fixtureLegalReads);
      await landing.waitFor();
      await hero.waitFor();
      assert.ok(await hero.evaluate(async el=>{
        const img=el.tagName==='IMG'?el:el.querySelector('img');
        await img?.decode();
        return img?.complete&&img.naturalWidth>0;
      }), 'actual community pharmacy photograph rendered');
      await checked(radio('New to pharmacy'),false);
      assert.deepEqual(await bytes(),[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await snap(name+'-welcome');
      if(name==='root-selected'){
        await action(radio('New to pharmacy'));
        await checked(radio('New to pharmacy'),true);
        await page.getByText('Find a starting point in pharmacy.',{exact:true}).waitFor();
        await snap(name+'-role');
      }else{
        await action(radio('Owner'));
        await checked(radio('Owner'),true);
        await action(radio('Owner'));
        await checked(radio('Owner'),false);
      }
      await action(button('Create account'));
      await page.waitForURL(origin+'/register'+(name==='root-selected'?'?role=EXPLORER':''));
      await heading('Create account').waitFor();
      const newcomer=radio(/^New to pharmacy/);
      await checked(newcomer,name==='root-selected');
      if(name==='root-selected'){
        await heading('Which describes you best?').waitFor();
      }else{
        await page.getByText('Legal documents could not be loaded. Please try again.',{exact:true}).waitFor();
        assert.equal(await terms.isDisabled(),true);
        assert.equal(await link('Terms of Service').isDisabled(),true);
        await snap(name+'-unconfirmed');
        await action(button('Retry legal documents'));
      }
      await page.waitForFunction(()=>document.querySelector('[role=checkbox]')?.getAttribute('aria-disabled')!=='true');
      await checked(terms,false);
      assert.equal(await link('Terms of Service').isEnabled(),true);
      const legal={path:'/api/v1/users/legal/documents/',method:'GET',auth:false};
      assert.deepEqual(await bytes(),name==='root-selected'?[legal]:[legal,legal]);
      assert.ok((await page.locator('input').evaluateAll(inputs=>inputs.every(node=>!node.value))));
      await snap(name+'-register');
      if(name==='welcome-retry'){
        await action(button('Back'));
        await page.waitForURL(url=>url.pathname==='/welcome');
        await landing.waitFor();
        await action(button('Sign in'));
        await page.waitForURL(origin+'/login');
        await heading('Welcome back').waitFor();
      }
      assert.deepEqual(await page.evaluate(()=>window.fixtureForbidden),[]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
    }else if(name==='missing-reset'){
      if(baseline){
        await heading('Set a new password').waitFor();
        assert.equal(await button('Reset password').count(),1);
        assert.equal(await button('Request a new reset link').count(),0);
      }else{
        await heading('This reset link is incomplete').waitFor();
        assert.equal(await button('Reset password').count(),0);
        assert.equal(await page.locator('input').count(),0);
        await snap('missing-reset-recovery');
        await action(button('Request a new reset link'));
        await page.waitForURL(origin+'/forgot-password');
        await heading('Reset your password').waitFor();
        assert.equal(await button('Send reset link').count(),1);
        assert.equal(new URL(page.url()).search,'');
        await link('Back to login').click();
        await page.waitForURL(origin+'/login');
        await heading('Welcome back').waitFor();
        assert.equal(new URL(page.url()).search,'');
      }
    }else{
      await heading('Reset your password').waitFor();
      assert.equal(await button('Send reset link').count(),1);
      await snap('stable-forgot');
      await link('Back to login').click();
      await page.waitForURL(origin+'/login');
      await heading('Welcome back').waitFor();
    }
    assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
    console.log('PASS',baseline?'baseline':'candidate',name,width,scale);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}finally{await browser?.close();server.kill();}
