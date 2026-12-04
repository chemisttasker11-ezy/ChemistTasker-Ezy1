const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), http = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE);
const route = fs.readFileSync(path.join(__dirname,'before','url.txt'),'utf8').trim();
const staticRoot = process.env.DJANGO_STATIC_ADMIN;
const reads = [];
const server = http.createServer((req,res) => {
  const u = new URL(req.url,'http://127.0.0.1');
  reads.push({method:req.method, path:u.pathname});
  if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
  let file;
  if (u.pathname === route) {
    const side = u.searchParams.get('side'), state = u.searchParams.get('fixture') || 'default';
    if (['before','after'].includes(side) && ['default','fallback'].includes(state)) {
      file = path.join(__dirname,side,state+'.html');
    }
  } else if (/^\/static\/admin\/(?:[-\w.]+\/)*[-\w.]+$/.test(u.pathname)) {
    file = path.join(staticRoot,u.pathname.slice('/static/admin/'.length));
  }
  if (!file || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  const mime={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.html':'text/html; charset=utf-8'};
  res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});

async function details(page, browserSide) {
  await page.evaluate(() => document.fonts.ready);
  return page.locator('#id_target_type').evaluate((select, side) => {
    const rect=select.getBoundingClientRect(), css=getComputedStyle(select), num=x=>parseFloat(x) || 0;
    const canvas=document.createElement('canvas'), context=canvas.getContext('2d');
    context.font=[css.fontWeight,css.fontSize,css.fontFamily].join(' ');
    // Conservatively reserve the runtime arrow and inset in addition to box-model paddings.
    const room=rect.width-[css.paddingLeft,css.paddingRight,css.borderLeftWidth,css.borderRightWidth].reduce((a,x)=>a+num(x),0)-20;
    const choices=[...select.options].map(o=>({value:o.value,label:o.textContent,
      textWidth:Math.round(context.measureText(o.textContent).width*10)/10}));
    return {side,viewport:innerWidth,documentScrollWidth:document.documentElement.scrollWidth,
      currentValue:select.value,currentLabel:select.selectedOptions[0].textContent,
      selectWidth:Math.round(rect.width),room:Math.round(room*10)/10,
      left:rect.left,right:rect.right,choices};
  }, browserSide);
}

(async () => {
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const receipts=[];
  for (const width of [320,390,1440]) {
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/tmp/chromium',
      args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
    try {
      const page=await browser.newPage({viewport:{width,height:920},colorScheme:'light'});
      const external=[], errors=[];
      page.on('pageerror', e=>errors.push(e.message));
      await page.route('**/*',r=>{
        if (r.request().url().startsWith(origin+'/')) return r.continue();
        external.push(r.request().url()); return r.abort();
      });
      const pairs = {};
      for (const side of ['before','after']) {
        assert.equal((await page.goto(origin+route+'?side='+side)).status(),200);
        await page.getByRole('heading',{name:'Export affected account case history',exact:true}).waitFor();
        const select=page.locator('#id_target_type');
        assert.equal(await select.count(),1);
        const initial=await details(page,side);
        assert.equal(initial.currentValue,'billing.FulfillmentCheckout');
        assert.equal(initial.choices.length,16);
        assert.equal(initial.documentScrollWidth,width);
        assert.ok(initial.right<=width && initial.left>=0);
        await page.screenshot({path:path.join(__dirname,side,'default-'+width+'.png'),fullPage:true});
        await select.selectOption('shifts.BookingCancellation');
        const cancellation=await details(page,side);
        assert.equal(cancellation.currentValue,'shifts.BookingCancellation');
        await page.screenshot({path:path.join(__dirname,side,'cancellation-'+width+'.png'),fullPage:true});
        if (side==='after') {
          for (const data of [initial,cancellation]) {
            assert.ok(data.choices.every(c=>c.textWidth<=data.room),
              JSON.stringify({width,room:data.room,longest:Math.max(...data.choices.map(c=>c.textWidth))}));
          }
          assert.equal(initial.currentLabel,'Shift booking checkout');
          assert.equal(cancellation.currentLabel,'Booking cancellation or no-show');
          await page.addScriptTag({path:process.env.AXE_MODULE});
          cancellation.scopedAxe=await page.evaluate(async()=>(await axe.run('#content',
            {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>v.id));
          assert.deepEqual(cancellation.scopedAxe,[]);
        }
        if (width === 320) {
          await select.selectOption('client_profile.PharmacyAdmin');
          const longest = await details(page,side);
          assert.equal(longest.currentValue,'client_profile.PharmacyAdmin');
          await page.screenshot({path:path.join(__dirname,side,'pharmacy-admin-320.png'),fullPage:true});
        }
        assert.equal((await page.goto(origin+route+'?side='+side+'&fixture=fallback')).status(),200);
        await select.selectOption('example.FutureCase');
        const fallback=await details(page,side);
        assert.equal(fallback.currentLabel,'Future case category');
        assert.equal(fallback.choices.length,17);
        await page.screenshot({path:path.join(__dirname,side,'fallback-'+width+'.png'),fullPage:true});
        pairs[side]={initial,cancellation,fallback};
      }
      for (const state of ['initial','cancellation','fallback']) {
        const values=x=>x.choices.map(c=>c.value);
        assert.deepEqual(values(pairs.before[state]),values(pairs.after[state]));
        assert.equal(pairs.before[state].currentValue,pairs.after[state].currentValue);
      }
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      receipts.push({width, externalRequests:0,pageErrors:0,...pairs});
    } finally { await browser.close(); }
  }
  assert.ok(reads.every(r=>['GET','HEAD'].includes(r.method)));
  fs.writeFileSync(path.join(__dirname,'render-checks.json'),JSON.stringify({
    route, widths:receipts, nonReads:0, requests:reads.length
  },null,2)+'\n');
  server.close();
})().catch(e=>{console.error(e);server.close(()=>process.exit(1));});
