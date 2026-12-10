import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_FINANCE_LIST_PORT??'47835');
const ready=()=>new Promise(done=>{
  const request=get(origin,response=>{response.resume();done(response.statusCode===200);});
  request.on('error',()=>done(false));
  request.setTimeout(1000,()=>request.destroy());
});
const baseline=process.argv.includes('--baseline');
const evidence=process.env.CT_FINANCE_LIST_EVIDENCE;
const selected=process.env.CT_FINANCE_LIST_CASE;
const managerNew=process.argv.includes('--manager-invoice-entry');
const draftForms=process.argv.includes('--draft-forms');
const standalone=process.argv.includes('--received-detail');
const entry=process.argv.includes('--legacy-and-receipt');
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{logs=(logs+chunk).slice(-12000);});
const cases=(managerNew ? [
  ['manager-new-owner','owner','manager-new-owner'],
  ['manager-new-organization','organization','manager-new-organization'],
  ['manager-new-admin','admin','manager-new-admin'],
] : draftForms ? [
  ['customer-direct','customers/new','draft-customer'],['item-direct','items/new','draft-item'],
  ['expense-direct','expenses/new','draft-expense'],['bas-read','bas','bas-read'],
] : entry ? [
  ['receipt-entry-retry','expenses/44/receipt','receipt-entry-retry'],
  ...(baseline ? [] : [
    ['receipt-entry-missing','receipts/51','receipt-entry-missing'],
    ['legacy-invoice','','legacy-invoice'],
  ]),
] : standalone ? [
  ['received-retry','received','standalone-retry'],
  ...(baseline ? [] : [['received-open-finance','received/42','standalone-exit']]),
] : [
  ['customers-healthy','customers','healthy'],['items-healthy','items','healthy'],['expenses-healthy','expenses','healthy'],
  ['expenses-retry','expenses','retry'],['customers-switch','customers','ready-switch'],
  ...(baseline?[]:[
    ['items-malformed','items','malformed'],['customers-late','customers','late'],
    ['customers-empty','customers','empty'],['items-empty','items','empty'],['expenses-empty','expenses','empty'],
  ]),
]).filter(([name])=>!selected||selected===name);
assert.ok(cases.length);
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  for(let i=0;!(await ready());i++) {
    assert.equal(server.exitCode,null,logs);
    assert.ok(i<170,logs); await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,args:['--disable-dev-shm-usage','--disable-gpu','--no-zygote','--renderer-process-limit=1','--disk-cache-size=1']});
  for(const [name,kind,scenario] of cases){
    const width=(managerNew&&kind!=='organization')||['retry','empty','standalone-retry','receipt-entry-retry','draft-customer','draft-expense','bas-read'].includes(scenario)?320:390;
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    const errors=[],outside=[];
    page.setDefaultTimeout(18000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(outside.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2026-12-07T00:00:00Z'));
    await page.goto(origin+(scenario==='legacy-invoice'?'/invoices':managerNew?'/'+kind+'/invoice/new':'/finance/'+kind)+'?scenario='+scenario+'&scale='+(width===320?1.4:1)
      +(managerNew&&kind!=='owner'?'&shiftId=43&pharmacyId=42&invoice=51':'')
      +(scenario==='legacy-invoice'?'&invoice=43':''),{waitUntil:'commit'});
    const button=name=>page.getByRole('button',{name,exact:true});
    const text=name=>page.getByText(name,{exact:true});
    const readPath='/api/v1/finance/'+kind+'/';
    const waitReads=count=>page.waitForFunction(({path,count})=>(window.calls??[]).filter(call=>call.path===path).length===count,{path:readPath,count});
    const readIds=()=>page.evaluate(path=>window.calls.filter(call=>call.path===path).map(call=>call.id),readPath);
    const press=async action=>{
      await action.waitFor();const box=await action.boundingBox();
      assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
      await action.focus();await page.keyboard.press('Enter');
    };
    const snap=async stamp=>{
      if(!evidence)return;
      await page.evaluate(()=>document.fonts.ready);
      await delay(350);
      await writeFile(resolve(evidence,name+'-'+stamp+'.png'),await page.screenshot({animations:'disabled'}));
    };
    const old=text('Synthetic previous account'), fresh=text('Synthetic current account');
    if(managerNew){
      await page.getByRole('heading',{name:'This workspace receives invoices',exact:true}).waitFor();
      const action=button('Received invoices');
      await action.waitFor();
      const label=action.getByText('Received invoices',{exact:true});
      assert.ok(await label.evaluate(node=>node.scrollWidth<=node.clientWidth+1),
        'the recovery label remains complete at compact width and larger text');
      assert.deepEqual(await page.evaluate(()=>window.calls),[]);
      assert.equal(await page.getByRole('textbox').count(),0);
      assert.equal(await button('Save Invoice').count(),0);
      await snap('received-entry');
      await press(action);
      await page.waitForURL(url=>url.pathname==='/'+kind+'/invoice'&&!url.search);
      await page.getByRole('tab',{name:'Received',exact:true}).waitFor();
      await text('No received invoices yet').waitFor();
      const id={owner:12,organization:13,admin:14}[kind];
      assert.deepEqual(await page.evaluate(()=>window.calls),[
        {path:'/api/v1/finance/received-invoices/',id,method:'GET',authorised:true,query:''},
      ]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await snap('received-only-list');
    }else if(draftForms){
      const calls=()=>page.evaluate(()=>window.calls.map(c=>[c.path,c.query]));
      if(scenario==='bas-read'){
        const calculate=button('Calculate worksheet');
        await page.getByRole('heading',{name:'GST / BAS worksheet',exact:true}).waitFor();
        await text('Estimate only').waitFor();
        assert.equal(await text('Estimated GST net').count(),0);
        assert.deepEqual(await calls(),[]);
        await press(calculate);
        await text('Request failed with status 503').waitFor();
        assert.equal(await text('Estimated GST net').count(),0);
        await press(calculate);
        await text('Estimated GST net').waitFor();
        await text('$9.14').waitFor();
        await text('Synthetic incomplete evidence').waitFor();
        await text('1 legacy invoice(s) excluded. Review the warnings and evidence before any BAS lodgement.').waitFor();
        const cash=['/api/v1/finance/bas-worksheet/','?start=2026-01-01&end=2026-12-07&basis=cash'];
        assert.deepEqual(await calls(),[cash,cash]);
        await button('Accrual').press('Enter');
        await text('Estimated GST net').waitFor({state:'hidden'});
        assert.deepEqual(await calls(),[cash,cash]);
        await snap('draft-basis-changed');
      }else{
        const detail={
          'draft-customer':['New customer','Save customer','customers','Display name'],
          'draft-item':['New reusable item','Save item','items','Code'],
          'draft-expense':['New expense','Save & add receipt','expenses','Supplier'],
        }[scenario];
        await page.getByRole('heading',{name:detail[0],exact:true}).waitFor();
        await text(detail[3]).last().waitFor();
        const save=button(detail[1]);
        await save.waitFor();
        assert.equal(await save.isDisabled(),true);
        assert.equal(await page.getByRole('textbox').first().inputValue(),'');
        assert.equal(await text('Synthetic previous account').count(),0);
        assert.deepEqual(await calls(),[['/api/v1/finance/'+detail[2]+'/','']]);
        await snap('read-only-mounted');
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }else if(entry){
      const base='/api/v1/finance/', expense=base+'expenses/';
      const calls=()=>page.evaluate(()=>window.calls.map(c=>c.path));
      if(scenario==='legacy-invoice'){
        await page.waitForURL(url=>url.pathname==='/pharmacist/invoice' && url.searchParams.get('invoice')==='43');
        await text('FIXTURE-ISSUED-43').last().waitFor();
        await text('Synthetic shift').waitFor();
        await snap('actual-worker-invoice');
        await press(button('Back to invoices'));
        await button('View invoice').waitFor();
        await page.waitForURL(origin+'/pharmacist/invoice?scenario=legacy-invoice&scale=1');
        assert.deepEqual((await calls()).sort(),['customers','expenses','invoices','items'].map(k=>base+k+'/'));
        assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      }else if(scenario==='receipt-entry-missing'){
        await text('Receipt details aren’t listed').waitFor();
        assert.equal(await button('Open / share receipt').isEnabled(),true);
        await press(button('Open Expenses'));
        await page.waitForURL(origin+'/finance/expenses');
        await text('Synthetic previous account').waitFor();
        assert.deepEqual(await calls(),[expense,expense]);
      }else{
        const file='Synthetic training receipt.pdf';
        await text(file).waitFor();
        await page.getByRole('button',{name:/Synthetic training receipt/}).press('Enter');
        await page.waitForURL(origin+'/finance/receipts/51');
        const share=button('Open / share receipt');
        if(baseline){
          await text('Unable to load').waitFor();
          assert.equal(await share.isEnabled(),true);
          await snap('baseline-unconfirmed-open');
          assert.deepEqual(await calls(),[expense,expense]);
        }else{
          await text('Couldn’t check this receipt').waitFor();
          assert.equal(await share.isEnabled(),true);
          assert.equal(await text('Receipt details aren’t listed').count(),0);
          assert.equal(await text('Request failed with status 503').count(),0);
          await snap('read-unconfirmed');
          await press(button('Reload receipt details'));
          await text(file).waitFor();
          await share.waitFor();
          assert.equal(await share.isEnabled(),true);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          await snap('metadata-confirmed');
          assert.deepEqual(await calls(),[expense,expense,expense]);
        }
      }
    }else if(standalone){
      const base='/api/v1/finance/', received=base+'received-invoices/', detail=received+'42/';
      const calls=()=>page.evaluate(()=>window.calls.map(c=>c.path));
      const title=text('FIXTURE-RECEIVED-42');
      if(scenario==='standalone-retry'){
        await title.waitFor();
        await page.getByRole('button',{name:/FIXTURE-RECEIVED-42/}).press('Enter');
        await page.waitForURL(origin+'/finance/received/42');
        if(baseline){
          await text('Invoice not found').waitFor();
          assert.deepEqual(await calls(),[received,received]);
          await snap('baseline-false-missing');
        }else{
          await text('Couldn’t load this invoice').waitFor();
          assert.equal(await text('Invoice unavailable').count(),0);
          assert.equal(await text('Synthetic private diagnostic').count(),0);
          assert.equal(await title.count(),0);
          assert.equal(await button('Approve for payment').count(),0);
          assert.deepEqual(await calls(),[received,detail]);
          await snap('unconfirmed');
          await press(button('Reload invoice'));
          await title.waitFor();
          await text('Synthetic contractor').waitFor();
          await text('Paid').waitFor();
          for(const metric of [title,text('$128.00')]){
            assert.ok(await metric.evaluate(node=>getComputedStyle(node).webkitLineClamp==='none'
              && node.scrollWidth<=node.clientWidth+1),'invoice metrics remain complete at larger text');
          }
          assert.equal(await text('$128.00').evaluate(node=>{
            const range=document.createRange(); range.selectNodeContents(node);
            return range.getClientRects().length;
          }),1,'the payable figure reads on one line at larger text');
          assert.equal(await text('Couldn’t load this invoice').count(),0);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          assert.deepEqual(await calls(),[received,detail,detail]);
          await snap('confirmed');
        }
      }else{
        await text('Invoice unavailable').waitFor();
        assert.equal(await button('Reload invoice').count(),0);
        await press(button('Open received invoices'));
        await page.waitForURL(origin+'/finance/received');
        await text('No received invoices').waitFor();
        await press(button('Open Finance'));
        await page.waitForURL(origin+'/finance');
        await text('FIXTURE-ISSUED-43').waitFor();
        await button('View invoice').press('Enter');
        await text('Synthetic shift').waitFor();
        await button('Back to invoices').press('Enter');
        await button('View invoice').waitFor();
        const all=await calls();
        assert.deepEqual(all.slice(0,2),[detail,received]);
        assert.deepEqual(all.slice(2).sort(),['customers','expenses','invoices','items'].map(k=>base+k+'/'));
        await snap('finance-return');
      }
    }else if(scenario==='healthy'){
      await old.waitFor();await snap('healthy');assert.deepEqual(await readIds(),[77]);
    }else if(scenario==='retry'){
      if(baseline){
        await text('No expenses').waitFor();
        assert.equal(await button('Try again').count(),1);
      }else{
        await text('Expenses couldn’t load').waitFor();
        assert.equal(await text('No expenses').count(),0);
        assert.equal(await text('Evidence missing').count(),0);
        assert.equal(await text('Synthetic private service detail').count(),0);
        await snap('unavailable');
        await press(button('Reload expenses')); await page.keyboard.press('Enter');
        await waitReads(2);
        assert.equal(await text('No expenses').count(),0);
        assert.equal(await text('Evidence missing').count(),0);
        await page.evaluate(()=>window.releaseRead());
        await old.waitFor();await text('Evidence missing').waitFor();
        assert.deepEqual(await readIds(),[77,77]);
      }
    }else if(scenario==='ready-switch'){
      await old.waitFor();await page.evaluate(()=>window.startSwitch());
      if(baseline){await old.waitFor();assert.deepEqual(await readIds(),[77]);}
      else{
        await old.waitFor({state:'hidden'});
        assert.deepEqual(await readIds(),[77]);
        await page.evaluate(()=>window.finishSwitch());
        await text('Customers unavailable').waitFor();
        assert.equal(await old.count(),0);
        assert.equal(await button('Reload customers').count(),0);
        assert.equal(await text('No customers').count(),0);
        assert.deepEqual(await readIds(),[77,88]);
        await press(button('Open Finance'));
        await page.waitForURL('**/finance');
        await page.getByRole('tab',{name:'Invoices',exact:true}).waitFor();
      }
    }else if(scenario==='late'){
      await waitReads(1);await page.evaluate(()=>window.startSwitch());await page.evaluate(()=>window.finishSwitch());
      await fresh.waitFor();await page.evaluate(()=>window.releaseRead());await delay(200);
      assert.equal(await old.count(),0);
      await fresh.waitFor();assert.deepEqual(await readIds(),[77,88]);
    }else if(scenario==='malformed'){
      await text('Reusable items couldn’t load').waitFor();
      assert.equal(await text('No reusable items').count(),0);
      assert.equal(await button('Add recommended defaults').count(),0);
      await press(button('Reload items'));
      await old.waitFor();assert.deepEqual(await readIds(),[77,77]);
    }else{
      const details={customers:['No customers','Create customer','Save customer'],items:['No reusable items','Add item','Save item'],expenses:['No expenses','Add expense','Save & add receipt']}[kind];
      await text(details[0]).waitFor();
      await press(button(details[1]));
      await page.waitForURL('**/finance/'+kind+'/new');
      await button(details[2]).waitFor();await waitReads(2);
      assert.deepEqual(await readIds(),[77,77]);
    }
    const results=await page.evaluate(()=>({calls:window.calls,unexpected:window.unexpected}));
    assert.deepEqual(results.unexpected,[]);
    assert.ok(results.calls.every(call=>call.method==='GET'&&call.authorised));
    assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
    console.log('PASS',baseline?'baseline':'candidate',name,kind,width);
    await page.close();
  }
}catch(error){console.error(logs);throw error;}
finally{await browser?.close();server.kill();}
