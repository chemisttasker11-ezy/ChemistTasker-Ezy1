import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { financeApi } from './support/financeFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const baseline = process.env.CT_FINANCE_LEGACY_BASELINE === '1';
const result = rows => ({results: rows, count: rows.length, next: null, previous: null});
const site = {...pharmacyRecord, id:202, name:'Fixture Lakeside pharmacy', organization:301};
const scope = 'workspace=internal&pharmacy_id=202';
const historyApi = '/api/v1/my-history-shifts/';
const received = '/api/v1/finance/received-invoices/';
const internalSources = '/api/v1/finance/invoices/internal-sources/';

test.use({viewport:{width:390,height:930},reducedMotion:'reduce',timezoneId:'UTC'});
test.beforeEach(async ({page,baseURL}) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Read-only invoice fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin===origin.origin ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

async function install(page, actor, respond) {
  const writes = [], reads = [];
  await installApiFixture(page,actor,(route,ctx) => {
    if (ctx.method!=='GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(ctx.path)) {
      writes.push([ctx.method,ctx.path]);
      return json(route,{},405);
    }
    if (ctx.method==='GET' && /\/(?:my-history-shifts|finance|invoices)(?:\/|$)/.test(ctx.path)) reads.push([ctx.path,ctx.url.search]);
    return respond(route,ctx);
  });
  return {writes,reads};
}

for (const role of ['owner','organization']) {
  test(`${role} legacy new-invoice link leads to received invoices in the same pharmacy without issuance`,async ({page}) => {
    const source = roleUsers[role];
    const actor = role==='owner' ? {
      ...source, memberships:[...source.memberships,{...source.memberships[0],id:2021,pharmacy_id:site.id,pharmacy_name:site.name}],
      pharmacies:[...source.pharmacies,{id:site.id,name:site.name}],
    } : {
      ...source, memberships:source.memberships.map(row=>({...row,pharmacies:[...row.pharmacies,{id:site.id,name:site.name}]})),
    };
    const fallback = reviewApi();
    const facts = await install(page,actor,(route,ctx) => {
      if (ctx.path==='/api/v1/pharmacies/') return json(route,result([{...pharmacyRecord,organization:301},site]));
      if (ctx.path==='/api/v1/owner/onboarding/me/') return json(route,{completed:true,id:44});
      if ([received,historyApi].includes(ctx.path)) return json(route,result([]));
      return fallback(route,ctx);
    });
    const base = `/dashboard/${role}/invoice`;
    await page.goto(`${base}/new?${scope}&shiftId=56&invoice=41`);
    await expect(page.getByText(/Invoices are issued by pharmacists and other staff/)).toBeVisible();
    await expect(page.getByRole('button',{name:'Generate Invoice',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Save invoice',exact:true})).toHaveCount(0);
    const action = page.getByRole('link',{name:'View received invoices',exact:true});
    if (baseline) {
      await expect(action).toHaveCount(0);
      await expect.poll(()=>facts.reads.map(([path])=>path)).toContain(historyApi);
      expect(facts.writes).toEqual([]);
      return;
    }
    await expect(action).toHaveAttribute('href',`${base}?${scope}`);
    await action.focus();
    await expect(action).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url=>url.pathname===base && url.searchParams.get('workspace')==='internal'
      && url.searchParams.get('pharmacy_id')==='202' && !url.searchParams.has('invoice') && !url.searchParams.has('shiftId'));
    await expect(page.getByRole('heading',{name:'Received invoices',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:/^Select pharmacy workspace\. Fixture Lakeside pharmacy\./i})).toBeVisible();
    expect(facts.reads).toEqual([[received,'']]);
    expect(facts.writes).toEqual([]);
  });
}

test('delegated admin legacy new-invoice link returns to received invoices for the same pharmacy', async ({page}) => {
  const fallback = reviewApi();
  const base = '/dashboard/admin/101/invoice';
  const query = 'workspace=internal&pharmacy_id=101';
  const facts = await install(page, roleUsers.admin, (route, ctx) => {
    if (ctx.path === '/api/v1/pharmacies/') return json(route, result([pharmacyRecord]));
    if (ctx.path === received) return json(route, result([]));
    return fallback(route, ctx);
  });
  await page.goto(`${base}/new?${query}&shiftId=56&invoice=41`);
  await expect(page.getByRole('heading', {name:'This workspace receives invoices', exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:/generate invoice|save invoice/i})).toHaveCount(0);
  const action = page.getByRole('link', {name:'View received invoices', exact:true});
  await expect(action).toHaveAttribute('href', `${base}?${query}`);
  await action.focus();
  await expect(action).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === base && url.searchParams.toString() === query);
  await expect(page.getByRole('heading', {name:'Received invoices', exact:true})).toBeVisible();
  expect(facts.reads).toEqual([[received, '']]);
  expect(facts.writes).toEqual([]);
});

test('pharmacist legacy new-invoice link preserves the exact linked shift without creating an invoice',async ({page}) => {
  const fallback=financeApi();
  const facts=await install(page,roleUsers.pharmacist,(route,ctx)=>{
    if (ctx.path===internalSources) return json(route,[]);
    return fallback(route,ctx);
  });
  const base='/dashboard/pharmacist/invoice';
  await page.goto(`${base}/new?shiftId=56`);
  await expect(page).toHaveURL(url=>url.pathname===base && url.searchParams.get('shift')==='56' && !url.searchParams.has('shiftId'));
  await expect(page.getByRole('heading',{name:'This shift isn’t available to invoice',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Save invoice',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Back to Invoices',exact:false})).toBeVisible();
  expect(facts.reads).toContainEqual([internalSources,'']);
  expect(facts.writes).toEqual([]);
});
