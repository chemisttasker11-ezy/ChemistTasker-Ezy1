import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {get} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin = 'http://127.0.0.1:'+(process.env.CT_CHAT_INBOX_PORT ?? '4556');
const server = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs',import.meta.url))], {stdio:['ignore','pipe','pipe']});
let logs = '', browser;
for (const stream of [server.stdout,server.stderr]) stream.on('data', chunk => { logs = (logs+chunk).slice(-4000); });
const ready = () => new Promise(resolve => get(origin, res => {res.resume();resolve(res.statusCode===200);}).on('error',()=>resolve(false)));
const plates = process.env.CT_CHAT_INBOX_EVIDENCE;
const profiles = [
  ['explorer',109,320,1.4],
  ['pharmacist',107,390,1],
  ['admin',111,320,1.4],
  ['organization',113,390,1],
  ['otherstaff',115,320,1.4],
  ['owner',117,390,1],
  ['shared',119,320,1.4],
];
const profileFilter = process.env.CT_CHAT_INBOX_PROFILE;
const selected = profiles.filter(([alias]) => !profileFilter || alias === profileFilter);
assert.ok(selected.length, 'Expected at least one mounted chat inbox alias');
try {
  for (let i=0; !(await ready()); i++) {
    if (i>120 || server.exitCode!==null) throw new Error(logs);
    await delay(100);
  }
  if (plates) await mkdir(plates,{recursive:true});
  browser = await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true,args:['--disable-dev-shm-usage','--disable-gpu','--disk-cache-size=1']});
  for (const [alias,account,width,scale] of selected) {
    const page = await browser.newPage({viewport:{width,height:880},reducedMotion:'reduce'});
    const remote=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.routeWebSocket('**/*',socket=>{
      const url = new URL(socket.url());
      // Vite's loopback module server may attempt its own socket even with HMR disabled.
      if (url.origin!==origin.replace(/^http:/,'ws:') || url.pathname!=='/' || !url.searchParams.has('token')) remote.push('unexpected websocket');
      socket.close();
    });
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin===origin && route.request().method()==='GET') return route.continue();
      remote.push(route.request().url()); return route.abort();
    });
    const plot = async state => { if (plates) { await page.evaluate(()=>document.fonts.ready); await page.screenshot({path:join(plates,alias+'-'+state+'.png')}); } };
    await page.goto(origin+'/'+alias+'/chat?scale='+scale);
    await page.getByText('We couldn’t load your conversations.',{exact:true}).waitFor({timeout:8000}).catch(error=>{throw new Error(JSON.stringify(errors)+' '+logs,{cause:error});});
    assert.equal(await page.getByText('No conversations found',{exact:true}).count(),0);
    const retry = page.getByRole('button',{name:'Try again',exact:true});
    const box = await retry.boundingBox();
    assert.ok(box && box.height>=44 && box.x>=0 && box.x+box.width<=width+1,JSON.stringify(box));
    await plot('unavailable');
    const roomReads = () => page.evaluate(()=>window.inboxReads.filter(([,path])=>path==='/api/v1/rooms/'));
    const initial = await roomReads();
    assert.ok(initial.length);
    assert.deepEqual(initial,initial.map(()=>['GET','/api/v1/rooms/',account,initial[0][3]]));
    await page.evaluate(()=>window.restoreInbox());
    await retry.focus();
    await page.keyboard.press('Enter');
    await page.getByText(alias==='explorer'?'No conversations found':'Synthetic team '+alias,{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Try again',exact:true}).count(),0);
    assert.deepEqual(await roomReads(),[...initial,initial[0]]);
    assert.deepEqual(await page.evaluate(()=>window.inboxUnexpected),[]);
    await plot('recovered');
    if (process.argv.includes('--layout-baseline') && width===320) {
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)>width);
    } else {
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      const shifts = page.getByRole('button',{name:'Shifts',exact:true});
      const filterBox = await shifts.boundingBox();
      assert.ok(filterBox && filterBox.x>=0 && filterBox.x+filterBox.width<=width+1);
      await shifts.focus();
      await page.keyboard.press('Enter');
      await page.getByText('No conversations found',{exact:true}).waitFor();
      assert.deepEqual(await roomReads(),[...initial,initial[0]]);
    }
    assert.equal(new URL(page.url()).pathname,'/'+alias+'/chat');
    assert.deepEqual(await page.evaluate(()=>window.inboxUnexpected),[]);
    assert.deepEqual(remote,[]); assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS','/'+alias+'/chat',width,scale,'account',account);
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
