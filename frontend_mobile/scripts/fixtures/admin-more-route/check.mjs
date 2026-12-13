import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../../frontend_web/e2e/node_modules/playwright/index.mjs';

const origin='http://127.0.0.1:'+(process.env.CT_ADMIN_MORE_PORT??'4598');
const selected=process.env.CT_ADMIN_MORE_PROFILE;
const manager=process.argv.includes('--manager-menus');
const dash=process.argv.includes('--role-homes');
const home=process.argv.includes('--worker-roots');
const worker=process.argv.includes('--learner-menus');
const library=process.argv.includes('--learning-direct');
const chain=process.argv.includes('--chain-read');
const otherstaff=process.argv.includes('--otherstaff-learning');
const target=process.env.CT_ADMIN_MORE_EVIDENCE;
const server=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{stdio:['ignore','pipe','pipe']});
let logs='',browser;
for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{logs=(logs+chunk).slice(-8000);});
const all=otherstaff ? [['otherstaff-menu',320,1.4,'otherstaff'],['otherstaff-direct',390,1,'otherstaff']] : chain ? [['chain-owner',390,1,'owner'],['chain-organization',320,1.4,'organization']] : library ? [['learning-resources',320,1.4,'explorer'],['learning-pathway',390,1,'pharmacist'],['learning-owner',390,1,'owner'],['learning-organization',320,1.4,'organization']] : dash ? [['owner-home',390,1,'owner'],['explorer-home',320,1.4,'explorer']] : home ? [['pharmacist-root',390,1,'pharmacist'],['otherstaff-root',320,1.4,'otherstaff']] : worker ? [['pharmacist-menu',390,1,'pharmacist'],['explorer-menu',320,1.4,'explorer']]
  : manager ? [['owner-menu',390,1,'owner'],['organization-menu',320,1.4,'organization']]
  : [['healthy',390,1,'admin'],['retry',390,1,'admin'],['unselected',320,1.4,'admin']];
const profiles=selected?all.filter(([scenario])=>scenario===selected):all;
assert.ok(profiles.length);
try{
  if(target) await mkdir(target,{recursive:true});
  for(let i=0;!(await fetch(origin).then(r=>r.ok).catch(()=>false));i++){
    assert.equal(server.exitCode,null,logs);
    if(i>140) throw Error(logs);
    await delay(100);
  }
  browser=await chromium.launch({executablePath:process.env.CT_CHROMIUM_PATH,headless:true,args:manager||worker||home||dash||library||chain||otherstaff?['--disable-dev-shm-usage','--disable-gpu','--renderer-process-limit=1','--disk-cache-size=1']:[]});
  for(const [scenario,width,scale,persona] of profiles){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    const errors=[],remote=[];
    page.on('pageerror',error=>errors.push(error.stack??error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():(remote.push(route.request().url()),route.abort()));
    await page.clock.setFixedTime(new Date('2027-01-13T12:00:00Z'));
    await page.goto(origin+'/'+persona+(chain?'/chain':library||scenario==='otherstaff-direct'?'/learning':dash?'/dashboard':home?'':'/more')+'?scenario='+scenario+'&scale='+scale,{waitUntil:'commit'});
    const frame=async label=>{
      if(!target) return;
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:resolve(target,`${scenario}-${label}.png`),animations:'disabled'});
    };
    const findReads=()=>page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/dashboard/owner/'));
    const keyboard=async target=>{await target.focus();await page.keyboard.press('Enter');};
    if(otherstaff){
      const text=name=>page.getByText(name,{exact:true});
      const button=name=>page.getByRole('button',{name,exact:true});
      const read=()=>page.evaluate(()=>window.calls);
      const resources=entry=>entry.path==='/api/v1/public-hub/articles/';
      const pathway=entry=>entry.path==='/api/v1/marketplace/me/listing-options/';
      if(scenario==='otherstaff-menu'){
        await text('Activity could not load.').waitFor();
        assert.equal(await text('Roster acknowledgement recorded').count(),0);
        const before=await read();
        const dashboard=before.filter(entry=>entry.path==='/api/v1/dashboard/otherstaff/');
        assert.deepEqual(dashboard,[{method:'GET',path:'/api/v1/dashboard/otherstaff/',search:'?workspace=internal&pharmacy_id=101',authorised:true}]);
        await page.evaluate(()=>window.releaseOtherStaffActivity());
        await keyboard(button('Try again'));
        await text('Roster acknowledgement recorded').waitFor();
        assert.deepEqual((await read()).slice(before.length),dashboard);
        await frame('activity-restored');
        const learning=button('Learning');
        await button('Public learning library').waitFor();
        assert.equal(await learning.count(),1);
        await learning.scrollIntoViewIfNeeded();
        const bounds=await learning.boundingBox();
        assert.ok(bounds&&bounds.height>=44&&bounds.x>=0&&bounds.x+bounds.width<=width+1,JSON.stringify(bounds));
        await keyboard(learning);
        await page.waitForURL('**/otherstaff/learning');
      }else{
        await text('Your role pathway could not be checked.').waitFor();
        await text('No learning resources yet').waitFor();
        const before=await read();
        const pathReads=before.filter(pathway);
        assert.equal(pathReads.length,1);
        await page.evaluate(()=>window.releaseLearningPathway());
        await keyboard(button('Retry pathway'));
        await button('Retry pathway').waitFor({state:'hidden'});
        assert.deepEqual((await read()).slice(before.length),pathReads);
      }
      await text('Dispensary workflow and workplace development').waitFor();
      await text('No learning resources yet').waitFor();
      assert.equal(await text('Clinical practice, career and professional development').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const calls=await read();
      assert.deepEqual(calls.filter(resources),[{method:'GET',path:'/api/v1/public-hub/articles/',search:'?topic=career',authorised:false}]);
      assert.ok(calls.filter(pathway).every(item=>item.method==='GET'&&item.search===''&&item.authorised));
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      await frame('technician-learning');
    }else if(chain){
      const text=name=>page.getByText(name,{exact:true});
      const button=name=>page.getByRole('button',{name,exact:true});
      const read=()=>page.evaluate(()=>window.calls);
      if(persona==='organization'){
        await text('Unable to load your chain').waitFor();
        assert.equal(await text('No pharmacies linked').count(),0);
        const retries=await read();
        await page.evaluate(()=>window.releaseChain());
        await keyboard(button('Try again'));
        await text('Fixture Pharmacy Group').waitFor();
        assert.equal((await read()).filter(item=>item.path==='/api/v1/chains/').length,retries.filter(item=>item.path==='/api/v1/chains/').length+1);
      }
      await text('Casuarina Pharmacy').waitFor();
      await text('Banksia Pharmacy').waitFor();
      if(persona==='owner'){
        await text('Staff unavailable').waitFor();
        assert.equal(await text('0 team members').count(),1);
        await frame('one-staff-unavailable');
        const before=await read();
        const scoped=before.filter(item=>item.path==='/api/v1/memberships/'&&item.search.includes('101'));
        assert.equal(scoped.length,1);
        await page.evaluate(()=>window.releaseChainStaff());
        await keyboard(button('Retry staff load'));
        await page.waitForFunction(n=>window.calls.length>n,before.length);
        if(!process.argv.includes('--chain-read-baseline')){
          await text('Loading staff...').waitFor();
          assert.equal(await text('0 team members').count(),1);
          await text('Banksia Pharmacy').waitFor();
        }
        await page.evaluate(()=>window.finishChainStaff());
        await text('Staff unavailable').waitFor({state:'hidden'});
        await text('0 team members').nth(1).waitFor();
        const after=(await read()).slice(before.length);
        if(process.argv.includes('--chain-read-baseline'))assert.ok(after.some(item=>item.path==='/api/v1/chains/'));
        else assert.deepEqual(after,scoped);
      }else await text('0 team members').nth(1).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[]);
      await frame('ready');
    }else if(library){
      const text=name=>page.getByText(name,{exact:true});
      const button=name=>page.getByRole('button',{name,exact:true});
      const read=()=>page.evaluate(()=>window.calls);
      const resources=entry=>entry.path==='/api/v1/public-hub/articles/';
      const pathway=entry=>entry.path==='/api/v1/marketplace/me/listing-options/';
      const expected={explorer:'Career discovery and pharmacy pathways',pharmacist:'Clinical practice, career and professional development',
        owner:'Business, leadership and pharmacy operations',organization:'Pharmacy leadership and team development'};
      await text('Learning materials').waitFor();
      if(scenario==='learning-resources'){
        await text('Learning resources are unavailable').waitFor();
        await text('Check your connection, then try again.').waitFor();
        assert.equal(await text('No learning resources yet').count(),0);
        assert.equal(await text('Request failed with status 503').count(),0);
        await frame('resources-unavailable');
        const before=await read();
        await page.evaluate(()=>window.releaseLearningResources());
        await keyboard(button('Try again'));
        await text('No learning resources yet').waitFor();
        assert.deepEqual((await read()).slice(before.length),before.filter(resources));
      }else if(scenario==='learning-pathway'){
        await text('Your role pathway could not be checked.').waitFor();
        await text('No learning resources yet').waitFor();
        const before=await read();
        await page.evaluate(()=>window.releaseLearningPathway());
        await keyboard(button('Retry pathway'));
        await button('Retry pathway').waitFor({state:'hidden'});
        await text(expected[persona]).waitFor();
        assert.deepEqual((await read()).slice(before.length),before.filter(pathway));
      }
      await text(expected[persona]).waitFor();
      await text('No learning resources yet').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok((await read()).filter(resources).every(item=>item.method==='GET'&&item.search==='?topic=career'&&!item.authorised));
      assert.ok((await read()).filter(pathway).every(item=>item.method==='GET'&&item.search===''&&item.authorised));
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      await frame('ready');
    }else if(dash){
      const text=name=>page.getByText(name,{exact:true});
      const reads=()=>page.evaluate(()=>window.calls);
      if(persona==='owner'){
        const hero=page.getByTestId('owner-home-next-action');
        await hero.getByText('1 attendance record to approve',{exact:true}).waitFor();
        await hero.getByRole('button',{name:'Review attendance',exact:true}).waitFor();
        assert.ok(await hero.locator('svg path').count()>0);
        await text('Banksia Pharmacy').waitFor();
        await text('No one is booked in the next 7 days.').waitFor();
        assert.equal(await text('Finish your owner profile').count(),0);
        await frame('owner-home');
      }else{
        const unavailable=text('We couldn’t load your matches. You can still browse open shifts.');
        await unavailable.waitFor();
        await text('We couldn’t load your shift activity. Try again to check your bookings.').waitFor();
        await text('Seeking a pharmacy placement').waitFor();
        await text('No open opportunities right now.').waitFor();
        assert.equal(await text('Confirmed shifts').count(),0);
        assert.equal(await text('Private fixture recommendation diagnostic').count(),0);
        assert.equal(await text('No availability-matched opportunities yet. Add your availability and travel preferences to improve matching.').count(),0);
        const action=page.getByRole('button',{name:'Try again',exact:true}).first();
        await action.scrollIntoViewIfNeeded();
        const box=await action.boundingBox();
        assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
        await frame('matches-unconfirmed');
        const before=await reads();
        await page.evaluate(()=>window.releaseExplorerDashboard());
        await keyboard(action);
        await text('Wattle Pharmacy').waitFor();
        await text('Confirmed shifts').waitFor();
        await text('No personal shift activity yet. Browse opportunities to get started.').waitFor();
        assert.equal(await unavailable.count(),0);
        const after=await reads();
        const dashboard=call=>call.path==='/api/v1/dashboard/explorer/';
        assert.equal(before.filter(dashboard).length,1);
        assert.deepEqual(after.slice(before.length).filter(dashboard),before.filter(dashboard));
        for(const title of ['Recommended for you','Your shift activity','Open opportunities','Your Talent Board posts']){
          const wrappedByWord=await text(title).evaluate(node=>{
            const content=[...node.childNodes].find(child=>child.nodeType===Node.TEXT_NODE);
            if(!content)return false;
            const words=[...content.textContent.matchAll(/\S+/g)];
            return words.length>0&&words.every(word=>{
              const range=document.createRange();
              range.setStart(content,word.index);
              range.setEnd(content,word.index+word[0].length);
              return range.getClientRects().length===1;
            });
          });
          assert.ok(wrappedByWord,'Heading splits a word: '+title);
        }
        await frame('matches-recovered');
      }
      const allowed=persona==='owner'?[
        '/owner/onboarding/me/','/attendance/manager/pending/','/attendance/manager/kiosk-review/pending/',
        '/workforce/timesheet-periods/','/shifts/active/','/shifts/confirmed/','/pharmacy-admins/my-pending-invitations/',
        '/shift-offers/','/pharmacies/','/dashboard/owner/',
      ]:['/explorer/onboarding/me/','/explorer-posts/','/public-shifts/','/dashboard/explorer/'];
      const allReads=await reads();
      assert.ok(allReads.every(call=>call.method==='GET'&&call.authorised));
      assert.deepEqual([...new Set(allReads.map(call=>call.path))].sort(),allowed.map(path=>'/api/v1'+path).sort());
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }else if(home){
      const text=name=>page.getByText(name,{exact:true});
      const reads=()=>page.evaluate(()=>window.calls);
      const destination='/'+persona+'/dashboard';
      await page.waitForURL(origin+destination);
      await text('Hours this period').waitFor({timeout:10000});
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[destination]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(persona==='otherstaff'){
        await text('Your roster could not load.').waitFor();
        assert.equal(await text('Nothing rostered in the next 7 days.').count(),0);
        assert.equal(await text('Private fixture roster diagnostic').count(),0);
        const action=page.getByRole('button',{name:'Try again',exact:true});
        const box=await action.boundingBox();
        assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));
        await frame('roster-unconfirmed');
        await page.evaluate(()=>window.releaseWorkerRoster());
        const before=await reads();
        await keyboard(action);
        await text('Your roster could not load.').waitFor({state:'hidden'});
        const after=await reads();
        const roster=call=>call.path==='/api/v1/attendance/roster/worker/';
        assert.equal(before.filter(roster).length,1);
        assert.deepEqual(after.slice(before.length).filter(roster),before.filter(roster));
      }
      await text('My roster').waitFor();
      assert.equal(await text('My week').count(),0);
      assert.equal(await text('Your roster could not load.').count(),0);
      await frame('dashboard-mounted');
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[destination]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      const allReads=await reads();
      assert.ok(allReads.every(call=>call.method==='GET'&&call.authorised));
      assert.deepEqual([...new Set(allReads.map(call=>call.path))].sort(),[
        '/api/v1/'+persona+'/onboarding/me/','/api/v1/attendance/worker/status/',
        '/api/v1/dashboard/'+persona+'/','/api/v1/leave-requests/',
        '/api/v1/my-confirmed-shifts/','/api/v1/attendance/roster/worker/','/api/v1/shift-offers/',
        '/api/v1/worker-shift-requests/','/api/v1/workforce/my-hours/',
      ].sort());
    }else if(worker){
      const button=name=>page.getByRole('button',{name,exact:true});
      const text=name=>page.getByText(name,{exact:true});
      const read=path=>page.evaluate(path=>window.calls.filter(call=>call.path===path),path);
      const dashboard='/api/v1/dashboard/pharmacist/';
      const explorer=persona==='explorer';
      await button('Availability').waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      let learning;
      if(explorer){
        for(const label of ['Invoices','Finance','Team roster','Attendance PIN','My next shifts and calendar']){
          assert.equal(await button(label).count(),0);
        }
        await button('Calendar').waitFor();
        const label=text('Learning materials');
        await label.waitFor();
        assert.ok(await label.evaluate(node=>{
          const range=document.createRange(); range.selectNodeContents(node);
          return getComputedStyle(node).webkitLineClamp==='none'&&range.getClientRects().length>1;
        }));
        assert.deepEqual(await read(dashboard),[]);
        learning=button('Learning materials');
      }else{
        await button('My roster').waitFor();
        await button('Invoices').waitFor();
        await button('My next shifts and calendar').waitFor();
        for(const label of ['Team roster','Timesheets','Employment terms'])assert.equal(await button(label).count(),0);
        await page.waitForFunction(path=>window.calls.some(call=>call.path===path),dashboard);
        const reads=await read(dashboard);
        assert.equal(reads.length,1);
        assert.equal(reads[0].search,'?workspace=internal&pharmacy_id=101');
        // The signed-in learning path and public library must be distinguishable in the menu.
        await button('Public learning library').waitFor();
        assert.equal(await button('Learning').count(),1);
        learning=button('Learning');
      }
      await learning.scrollIntoViewIfNeeded();
      const bounds=await learning.boundingBox();
      assert.ok(bounds&&bounds.height>=44&&bounds.x>=0&&bounds.x+bounds.width<=width+1,JSON.stringify(bounds));
      await frame('menu');
      await keyboard(learning);
      const destination='/'+persona+'/learning';
      await page.waitForURL(origin+destination);
      await text(explorer?'Career discovery and pharmacy pathways':'Clinical practice, career and professional development').waitFor();
      await text('No learning resources yet').waitFor();
      assert.equal(await button('Retry pathway').count(),0);
      await frame('role-learning');
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),[destination]);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
      assert.equal((await read('/api/v1/marketplace/me/listing-options/')).length,1);
      const publicReads=await read('/api/v1/public-hub/articles/');
      assert.equal(publicReads.length,1);
      assert.equal(publicReads[0].authorised,false);
      assert.equal(publicReads[0].search,'?topic=career');
    }else if(manager){
      const button=(name)=>page.getByRole('button',{name,exact:true});
      const text=(name)=>page.getByText(name,{exact:true});
      const dashboard=persona==='owner'?'/api/v1/dashboard/owner/':'/api/v1/dashboard/organization/31/';
      const dashboardReads=()=>page.evaluate(path=>window.calls.filter(call=>call.path===path),dashboard);
      await button('Invoices').waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      let destination;
      if(persona==='organization'){
        await text('Activity could not load.').waitFor();
        for(const label of ['Roster','Attendance approvals','Calendar','Invite staff','Workforce & Payroll']){
          assert.equal(await button(label).count(),0);
        }
        await button('My chain').waitFor();
        const learning=text('Learning materials');
        await learning.waitFor();
        const label=await learning.evaluate(node=>{
          const range=document.createRange();
          range.selectNodeContents(node);
          return {clamp:getComputedStyle(node).webkitLineClamp,lines:range.getClientRects().length,within:node.scrollWidth<=node.clientWidth+1};
        });
        assert.ok(label.clamp==='none'&&label.lines>1&&label.within,JSON.stringify(label));
        await button('Try again').scrollIntoViewIfNeeded();
        await frame('activity-unconfirmed');
        const starting=(await dashboardReads()).length;
        await page.evaluate(()=>window.releaseOrganizationActivity());
        await keyboard(button('Try again'));
        destination=button('Invoice ready for review, Banksia Pharmacy');
        await destination.waitFor();
        assert.equal((await dashboardReads()).length,starting+1);
        assert.equal(await text('Activity could not load.').count(),0);
      }else{
        await button('Roster').waitFor();
        await button('Calendar').waitFor();
        await button('Invoice ready for review, Banksia Pharmacy').waitFor();
        destination=button('Invoices');
        assert.equal((await dashboardReads()).length,1);
      }
      await destination.scrollIntoViewIfNeeded();
      const bounds=await destination.boundingBox();
      assert.ok(bounds&&bounds.height>=44&&bounds.x>=0&&bounds.x+bounds.width<=width+1,JSON.stringify(bounds));
      await frame('read-available');
      await keyboard(destination);
      await page.waitForURL(origin+'/'+persona+'/invoice');
      await text('No received invoices yet').waitFor();
      const allReads=await page.evaluate(()=>window.calls);
      assert.equal(allReads.filter(call=>call.path==='/api/v1/finance/received-invoices/').length,1);
      assert.ok((await dashboardReads()).every(call=>call.search==='?workspace=internal&pharmacy_id=101'));
      assert.deepEqual(await page.evaluate(()=>window.fixtureRoutes),['/'+persona+'/invoice']);
      assert.deepEqual(await page.evaluate(()=>window.fixtureStorageWrites),[]);
    }else if(scenario==='unselected'){
      await page.getByText('No pharmacy is selected. Activity is shown separately for each pharmacy.',{exact:true}).waitFor();
      const back=page.getByRole('button',{name:'Return to my workspace',exact:true});
      await back.scrollIntoViewIfNeeded();
      const fits=await back.evaluate(node=>{const b=node.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.height>=44});
      assert.equal(fits,true);
      await frame('fallback');
      assert.deepEqual(await findReads(),[]);
      await keyboard(back);
      await page.waitForURL('**/pharmacist/dashboard');
    } else {
      if(scenario==='retry'){
        await page.getByText('Activity could not load.',{exact:true}).waitFor();
        assert.equal((await findReads()).length,1);
        await frame('outage');
        await keyboard(page.getByRole('button',{name:'Try again',exact:true}));
      }
      const row=page.getByRole('button',{name:'Invoice ready for review, Banksia Pharmacy',exact:true});
      await row.scrollIntoViewIfNeeded();
      const reads=await findReads();
      assert.equal(reads.length,scenario==='retry'?2:1);
      assert.ok(reads.every(c=>c.authorised&&c.method==='GET'&&c.search==='?workspace=internal&pharmacy_id=101'));
      await frame('activity');
      await keyboard(row);
      await page.waitForURL('**/admin/invoice');
      await page.getByText('Received invoices',{exact:true}).waitFor();
      await page.getByText('No received invoices yet',{exact:true}).waitFor();
      const invoices=await page.evaluate(()=>window.calls.filter(c=>c.path==='/api/v1/finance/received-invoices/'));
      assert.equal(invoices.length,1);
      assert.ok(invoices[0].authorised&&invoices[0].method==='GET');
    }
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
    assert.ok(await page.evaluate(worker=>window.calls.every(c=>c.method==='GET'&&(c.authorised
      || worker&&c.path==='/api/v1/public-hub/articles/')),worker||library||otherstaff));
    assert.deepEqual(remote,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS',scenario,width,scale);
    await page.close();
  }
}catch(error){ console.error(logs);throw error; }
finally{await browser?.close();server.kill();}
