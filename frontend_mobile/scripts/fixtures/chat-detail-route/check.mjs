import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {get} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_CHAT_DETAIL_PORT??'4967');
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-9000);});
const ready=()=>new Promise(resolve=>get(origin,res=>{res.resume();resolve(res.statusCode===200);}).on('error',()=>resolve(false)));
const plates=process.env.CT_CHAT_DETAIL_EVIDENCE;
const selected=Object.entries({pharmacist:107,explorer:109,admin:111,organization:113,otherstaff:115,owner:117,shared:119})
  .filter(([alias])=>!process.env.CT_CHAT_DETAIL_PROFILE || process.env.CT_CHAT_DETAIL_PROFILE===alias);
assert.ok(selected.length,'Expected at least one exact message detail route');
const press=async(page,button)=>{await button.focus();await page.keyboard.press('Enter');};
try {
  for(let i=0;!(await ready());i++){if(i>120||server.exitCode!==null)throw Error(logs);await delay(100);}
  if(plates)await mkdir(plates,{recursive:true});
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true,args:['--disable-dev-shm-usage','--disable-gpu','--disk-cache-size=1']});
  for(const [alias,account] of selected)for(const scenario of ['invalid','retry']){
    const page=await browser.newPage({viewport:{width:320,height:880},reducedMotion:'reduce'});
    const unwanted=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.routeWebSocket('**/*',socket=>{
      const url=new URL(socket.url());
      if(url.origin!==origin.replace(/^http:/,'ws:')||url.pathname!=='/'||!url.searchParams.has('token'))unwanted.push('unexpected websocket');
      socket.close();
    });
    await page.route('**/*',route=>{
      if(new URL(route.request().url()).origin===origin&&route.request().method()==='GET')return route.continue();
      unwanted.push(route.request().url());return route.abort();
    });
    const key='/'+alias+'/messages/'+(scenario==='retry'?'71':'bad-link');
    try {
      await page.goto(origin+key+'?scale=1.4&case='+scenario+'&name=Synthetic+private+link+label');
      const title=page.getByText(scenario==='retry'?'Couldn’t load this conversation':'This conversation link is invalid',{exact:true});
      await title.waitFor({timeout:8000});
      const roomReads=()=>page.evaluate(()=>window.inboxReads.filter(([,path])=>path.startsWith('/api/v1/rooms/71/')));
      const asserted=['/api/v1/rooms/71/','/api/v1/rooms/71/messages/'].sort();
      const back=page.getByRole('button',{name:'Back to messages',exact:true});
      const retry=page.getByRole('button',{name:'Try again',exact:true});
      const box=await (scenario==='retry'?retry:back).boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=321,JSON.stringify(box));
      assert.equal(await page.getByText('Synthetic private link label',{exact:true}).count(),0);
      assert.equal(await page.getByText('Synthetic private room detail',{exact:true}).count(),0);
      assert.equal(await page.getByRole('textbox').count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
      if(scenario==='retry'){
        const first=await roomReads();
        assert.deepEqual(first.map(([,path])=>path).sort(),asserted);
        await press(page,retry);
        await page.getByText('Conversation unavailable',{exact:true}).waitFor({timeout:5000});
        assert.equal(await retry.count(),0);
        assert.equal(await page.getByRole('textbox').count(),0);
        const second=await roomReads();
        assert.deepEqual(second,[...first,...first]);
      }else{
        assert.equal(await retry.count(),0);
        assert.deepEqual(await roomReads(),[]);
      }
      if(plates){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:join(plates,alias+'-'+scenario+'.png')});}
      await press(page,back);
      await page.getByText(alias==='explorer'?'No conversations found':'Synthetic team '+alias,{exact:true}).waitFor({timeout:8000});
      assert.equal(new URL(page.url()).pathname,'/'+alias+'/chat');
      const reads=await page.evaluate(()=>window.inboxReads);
      assert.ok(reads.some(([,path])=>path==='/api/v1/rooms/'));
      assert.ok(reads.every(([method,,subject])=>method==='GET'&&subject===account));
      assert.deepEqual(await page.evaluate(()=>[window.inboxUnexpected,window.roomForbidden]),[[],[]]);
      assert.deepEqual(unwanted,[]);
      assert.deepEqual(errors,[]);
      console.log('PASS exact Expo '+key.replace(/\/[^/]+$/,'/:id'),'case='+scenario,'320px/140%','account='+account);
    }catch(error){throw new Error(JSON.stringify({key,scenario,errors})+'\n'+logs,{cause:error});}
    finally{await page.close();}
  }
}finally{
  await browser?.close();server.kill('SIGTERM');
}
