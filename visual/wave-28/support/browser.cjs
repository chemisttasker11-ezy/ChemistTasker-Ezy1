const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict'), http=require('node:http');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const [LIST,EXPORT]=fs.readFileSync(path.join(__dirname,'urls.txt'),'utf8').trim().split('\n');
const statics=process.env.DJANGO_STATIC_ADMIN;
const reqs=[];
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');
 reqs.push([req.method,u.pathname]);
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
 let file;
 if (u.pathname===LIST||u.pathname===EXPORT)
  file=path.join(__dirname,u.pathname===LIST?(u.searchParams.has('q')?'source.html':'list.html'):'export.html');
 else if(/^\/static\/admin\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(u.pathname))
  file=path.join(statics,u.pathname.slice('/static/admin/'.length));
 if(!file||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 const mime={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.html':'text/html; charset=utf-8'};
 res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
 fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const rows=[];
 for(const width of [320,390,1440]){
  const browser=await chromium.launch({executablePath:'/tmp/chromium',args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']});
  try{
   const page=await browser.newPage({viewport:{width,height:920},colorScheme:'light'});
   const external=[];
   await page.route('**/*',route=>{
    if(route.request().url().startsWith(origin+'/'))return route.continue();
    external.push(route.request().url());return route.abort();
   });
   const listUrl=origin+LIST+'?q=fictional-case';
   assert.equal((await page.goto(listUrl)).status(),200);
   assert.equal(await page.locator('#searchbar').inputValue(),'fictional-case');
   const anchor=page.getByRole('link',{name:"Export an affected account's case history"});
   const href=await anchor.getAttribute('href');
   assert.equal(href,EXPORT);
   await anchor.focus();
   await Promise.all([page.waitForURL(origin+EXPORT),page.keyboard.press('Enter')]);
   assert.equal(await page.getByRole('heading',{level:1}).textContent(),'Export affected account case history');
   const b=await page.evaluate(({list})=>{
    const box=el=>{const r=el.getBoundingClientRect();return {x:Math.round(r.x),right:Math.round(r.right),width:Math.round(r.width),height:Math.round(r.height),visible:!!(r.width&&r.height)}};
    const content=document.querySelector('#content');
    return {viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      title:content?.querySelector('h1')?.textContent, 
      backLinks:[...document.querySelectorAll('a[href]')].filter(a=>new URL(a.href).pathname===list).map(a=>({name:a.textContent.trim(),href:a.getAttribute('href'),where:a.closest('#nav-sidebar')?'global model sidebar':(a.closest('#content')?'main content':'external to main'),...box(a)})),
      trail:[...document.querySelectorAll('.breadcrumbs a')].map(a=>({name:a.textContent.trim(),href:a.getAttribute('href')})),
      controls:[...content.querySelectorAll('select,input:not([type=hidden])')].map(el=>({id:el.id,type:el.tagName==='SELECT'?'select':el.type,name:el.labels?.[0]?.textContent||el.value||'',...box(el)}))};
   },{list:LIST});
   b.originalListQuery=listUrl.endsWith('?q=fictional-case');b.entryHref=href;b.externalRequests=external;
   await page.screenshot({path:path.join(__dirname,'case-export-'+width+'.png'),fullPage:true});
   await page.addScriptTag({path:process.env.AXE_MODULE});
   b.scopedAxe=await page.evaluate(async()=>(await axe.run('#content',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
   await page.goBack();
   assert.equal(page.url(),listUrl);
   b.browserBackKeepsOriginalQuery=true;
   await anchor.focus();
   await Promise.all([page.waitForURL(origin+EXPORT),page.keyboard.press('Enter')]);
   const activity=page.locator('#content').getByRole('link',{name:'View the case activity list'});
   assert.equal(await activity.count(),1);
   assert.equal(await activity.getAttribute('href'),LIST);
   const hit=await activity.boundingBox();
   assert.ok(hit && hit.height >=44 && hit.width >=44);
   assert.ok(hit.x >=0 && hit.x + hit.width <= width);
   assert.equal(b.scrollWidth,width);
   assert.deepEqual(b.scopedAxe,[]);
   await activity.focus();
   assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()),'View the case activity list');
   await Promise.all([page.waitForURL(origin+LIST),page.keyboard.press('Enter')]);
   assert.equal(page.url(),origin+LIST);
   assert.equal(await page.locator('#searchbar').inputValue(),'');
   assert.deepEqual(external,[]);
   b.explicitActivityLink={sameSite:true,queryPreserved:false,keyboardEnter:true,touchHeight:hit.height};
   rows.push(b);
  } finally {await browser.close();}
 }
 assert(reqs.every(([method])=>method==='GET'||method==='HEAD'));
 fs.writeFileSync(path.join(__dirname,'render-checks.json'),JSON.stringify({list:LIST,export:EXPORT,rows,requests:reqs.length,nonReads:0},null,2)+'\n');
 server.close();
})().catch(err=>{console.error(err);server.close(()=>process.exit(1));});
