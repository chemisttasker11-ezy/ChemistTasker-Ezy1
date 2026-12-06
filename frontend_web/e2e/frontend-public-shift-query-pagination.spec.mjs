import {test,expect} from '@playwright/test';
import {installApiFixture,json} from './support/apiFixture.mjs';

const origin=process.env.CT_PUBLIC_SHIFT_RECOVERY_ORIGIN;
const url='/shifts/public-board?organization=301';
const getSearch=page=>page.getByRole('textbox',{name:'Search shifts'});
const heading=page=>page.getByRole('heading',{name:'Browse shifts',exact:true});
const shifts={
 first:{id:701,name:'Fictional Harbourview Pharmacy',slot:711},
 second:{id:702,name:'Fictional Redcliffe Pharmacy',slot:712},
 filtered:{id:703,name:'Fictional Brisbane Pharmacy',slot:713},
};
const listing=value=>({
 id:value.id, role_needed:'PHARMACIST',employment_type:'LOCUM',rate_type:'FIXED',fixed_rate:65,visibility:'PLATFORM',can_apply:true,
 pharmacy_detail:{id:value.id+40,name:value.name,suburb:value.name.includes('Brisbane')?'Brisbane':'Redcliffe',state:'QLD'},
 slots:[{id:value.slot,date:'2099-02-15',start_time:'09:00:00',end_time:'17:00:00',rate:65}],
});
const hasCard=(page,record)=>page.getByRole('heading',{name:record.name,exact:true});

test.skip(process.env.CT_RUN_PUBLIC_SHIFT_QUERY_PAGINATION!=='1','Run against the exact local Next public site');

async function open(page,{holdPreviousPage}={}){
 const reads=[],writes=[];
 await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(origin).origin?route.fallback():route.abort());
 await installApiFixture(page,null,async (route,{path,method,url})=>{
  if(path.endsWith('/users/me/')||path.endsWith('/users/token/refresh/')||path==='/api/v1/auth/session'){
   return json(route,{detail:'No active account'},401);
  }
  if(method!=='GET'&&method!=='HEAD'){
   writes.push({method,path});
   return route.abort();
  }
  if(!path.endsWith('/public-job-board/'))return;
  const criteria=Object.fromEntries(url.searchParams);
  reads.push(criteria);
  const isSecond=criteria.page==='2';
  if(isSecond&&holdPreviousPage)await holdPreviousPage;
  const record=criteria.search?shifts.filtered:isSecond?shifts.second:shifts.first;
  return json(route,{count:criteria.search?1:11,results:[listing(record)]});
 });
 await page.goto(url);
 await expect(heading(page)).toBeVisible();
 await expect(hasCard(page,shifts.first)).toBeVisible();
 return {reads,writes};
}

function pageTwo(page) {
 return page.getByRole('navigation',{name:'Shift result pages'}).getByRole('button',{name:'Go to page 2'});
}

const sequence=[
 {organization:'301',search:'',page:'1',page_size:'10'},
 {organization:'301',search:'',page:'2',page_size:'10'},
 {organization:'301',search:'Brisbane',page:'1',page_size:'10'},
];

test('changing search from public results page two reads only the new scoped page one',async({page})=>{
 const audit=await open(page);
 await pageTwo(page).press('Enter');
 await expect(hasCard(page,shifts.second)).toBeVisible();
 await getSearch(page).fill('Brisbane');
 await expect(hasCard(page,shifts.filtered)).toBeVisible();
 await expect(hasCard(page,shifts.first)).toHaveCount(0);
 await expect(hasCard(page,shifts.second)).toHaveCount(0);
 expect(audit.reads).toEqual(sequence);
 expect(audit.writes).toEqual([]);
 await expect(page).toHaveURL(/\/shifts\/public-board\?organization=301$/);
});

test('late unfiltered page two cannot overwrite the refined results or its login return',async({page})=>{
 let release;
 const held=new Promise(resolve=>{release=resolve;});
 const audit=await open(page,{holdPreviousPage:held});
 const pending=page.waitForResponse(response=>response.url().includes('/public-job-board/')&&new URL(response.url()).searchParams.get('page')==='2');
 await pageTwo(page).click();
 await expect.poll(()=>audit.reads.length).toBe(2);
 try{
  await getSearch(page).fill('Brisbane');
  await expect(hasCard(page,shifts.filtered)).toBeVisible();
 }finally{release();}
 await pending;
 await expect(hasCard(page,shifts.second)).toHaveCount(0);
 await expect(hasCard(page,shifts.filtered)).toBeVisible();
 await page.getByRole('button',{name:'Apply Now',exact:true}).click();
 const login=page.getByRole('dialog').getByRole('link',{name:'Log in',exact:true});
 await expect(login).toHaveAttribute('href','/login?next='+encodeURIComponent(url));
 expect(audit.reads).toEqual(sequence);
 expect(audit.writes).toEqual([]);
});
