import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
test('existing Talent pitch with no listed dates stays empty until its author explicitly adds dates', async ({page,baseURL})=>{
  const origin=new URL(baseURL).origin;
  await page.setViewportSize({width:390,height:960});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin&&route.request().method()==='GET'?route.continue():route.abort());
  await page.routeWebSocket('**/*',ws=>ws.close());
  const user=roleUsers.explorer, traces=[];
  await installApiFixture(page,user,(route,{path,method,url})=>{
    if(path.endsWith('/user-availability/')&&method==='GET'){
      traces.push('current-calendar');
      return json(route,[{id:501,date:'2099-01-01',start_time:'09:00:00',end_time:'17:00:00',notes:'Synthetic calendar note should not be on this existing pitch'}]);
    }
    if(path.endsWith('/explorer-posts/')&&method==='GET'&&url.searchParams.get('mine')){
      traces.push('existing-pitch');
      return json(route,[{id:100,author_user_id:user.id,headline:'Existing fictional pitch',post_kind:'AVAILABILITY',availability_days:[],work_types:['CASUAL']}]);
    }
    if(path.includes('/explorer-posts/')&&method!=='GET'&&method!=='OPTIONS') throw Error('Unexpected business write');
  });
  await page.goto('/dashboard/explorer/interests?pitch=1');
  const dialog=page.getByRole('dialog',{name:'Update Pitch'});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('tab',{name:'Time Availability'}).click();
  await expect(dialog.getByText('Your Time Slots',{exact:true})).toBeVisible();
  expect(traces).not.toContain('current-calendar');expect(traces).toContain('existing-pitch');
  await expect(dialog.getByText('No time slots added yet.',{exact:true})).toBeVisible();
  await expect(dialog.getByText(/2099-01-01|Synthetic calendar note/)).toHaveCount(0);
});
