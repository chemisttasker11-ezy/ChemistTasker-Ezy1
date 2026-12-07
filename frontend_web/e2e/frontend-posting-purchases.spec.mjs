import {test,expect} from '@playwright/test';
import {installApiFixture,json,roleUsers} from './support/apiFixture.mjs';

test.describe.configure({retries:0});
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const clone=value=>JSON.parse(JSON.stringify(value));
const policy={version:'synthetic-reviewed-v1',amount_cents:12345,currency:'aud',charging_unit:'One synthetic posting',entitlement:{postings:1},
  later_fee_terms:'Synthetic later fees reviewed separately.',publication_terms:'Synthetic publication after verified payment.',
  refund_resolution_terms:'Synthetic refund and resolution terms.',lifecycle_terms:'Synthetic lifecycle terms.',subscriber_trial_terms:'Synthetic subscriber and trial terms.'};
const retainedPayload={pharmacy:101,employment_type:'FULL_TIME',role_needed:'PHARMACIST',description:'Retained immutable posting',slots:[],visibility:'PLATFORM'};
const status=()=>({id:id(2),pharmacy_id:101,draft_id:id(1),draft_revision:1,payload_hash:'a'.repeat(64),
  billing_account:{billing_scope:'owner',owner_id:1,organization_id:null},policy,policy_hash:'b'.repeat(64),amount_cents:12345,currency:'aud',
  payment_state:'unpaid',publication_state:'pending',shift_id:null,reconciliation_reason:null,
  attempt:{id:id(3),state:'prepared',expires_at:null},posting_payload:clone(retainedPayload)});

async function fixture(page,persona='owner',options={}) {
  const state={capability:true,purchase:null,denied:false,lost:false,...options};
  const calls={create:[],legacy:[],eligibility:[],quote:[],resume:[],expire:[],replace:[],sequence:[],persisted:[],draftWrites:[]};
  const drafts=new Map(),requests=new Map();
  await installApiFixture(page,roleUsers[persona],async(route,{path,method})=>{
    if(path.endsWith('/pharmacies/'))return json(route,[{id:101,name:'Synthetic Posting Pharmacy',timezone:'Australia/Brisbane',software:[],has_chain:false,claimed:false}]);
    if(path.endsWith('/shift-posting-drafts/')&&method==='POST') {
      const body=route.request().postDataJSON();calls.draftWrites.push(body);const row={id:body.id,pharmacy_id:body.pharmacy_id,revision:body.expected_revision+1,payload:body.payload,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z'};
      drafts.set(row.id,row);return json(route,row);
    }
    if(path.includes('/shift-posting-drafts/')&&method==='GET') {
      const key=path.split('/').filter(Boolean).at(-1);return json(route,key==='shift-posting-drafts'?[...drafts.values()]:drafts.get(key));
    }
    if(path.endsWith('/billing/posting-purchases/capability/')) {
      if(state.capability==='error')return json(route,{detail:'Synthetic unavailable'},503);
      return json(route,{enabled:state.capability});
    }
    if(path==='/api/v1/billing/posting-purchases/eligibility/'&&method==='POST') {
      const body=route.request().postDataJSON();calls.eligibility.push(body);
      expect(body).toMatchObject({pharmacy_id:101,posting_payload:{pharmacy:101,employment_type:'FULL_TIME',
        role_needed:'PHARMACIST',visibility:'FULL_PART_TIME',vacancy_count:1,min_hourly_rate:'50',max_hourly_rate:'60'}});
      return json(route,{pharmacy_id:101,enabled:true,purchase_required:true,reason:'external_advertising'});
    }
    if(path.endsWith('/billing/posting-purchases/quote/')) {
      const body=route.request().postDataJSON();calls.quote.push(body);expect(drafts.get(body.draft_id)?.revision).toBe(body.draft_revision);
      expect(calls.eligibility.at(-1)).toEqual({pharmacy_id:body.pharmacy_id,posting_payload:body.posting_payload});
      return json(route,{quote_token:'synthetic-reviewed-quote',expires_at:'2099-01-01T00:00:00Z',pharmacy_id:101,draft_id:body.draft_id,
        draft_revision:body.draft_revision,payload_hash:'a'.repeat(64),billing_account:status().billing_account,policy,posting_payload:clone(body.posting_payload)});
    }
    if(path.endsWith('/billing/posting-purchases/')&&method==='POST') {
      const body=route.request().postDataJSON();calls.create.push(body);
      calls.persisted.push(await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('posting.purchase:v1:')).map(([,value])=>JSON.parse(value))));
      if(state.rejectExpiredQuote)return json(route,{code:'POSTING_QUOTE_CHANGED',detail:'Synthetic quote expired before creation.'},409);
      state.purchase={...status(),draft_id:body.draft_id,draft_revision:body.draft_revision,posting_payload:clone(body.posting_payload)};
      requests.set(body.request_key,state.purchase);
      if(state.lost){state.lost=false;await route.abort('failed');return true;}
      return json(route,state.purchase,201);
    }
    if(path.includes('/billing/posting-purchases/requests/')&&path.endsWith('/resolve/')) {
      const body=route.request().postDataJSON();expect(body).toEqual(calls.create.at(-1));
      if(!state.resolutionConfirmed)return json(route,{detail:'Request remains unresolved'},409);
      return json(route,{resolution:'not_committed',request_key:body.request_key,request_fingerprint:'e'.repeat(64),reason:'POSTING_QUOTE_EXPIRED',expires_at:'2099-01-01T00:00:00Z'});
    }
    if(path.includes('/billing/posting-purchases/requests/')) {
      if(state.denied)return json(route,{detail:'Access denied'},403);
      const key=path.split('/').filter(Boolean).at(-1);return requests.has(key)?json(route,requests.get(key)):json(route,{detail:'Not found'},404);
    }
    if(path.endsWith('/billing/posting-purchases/')&&method==='GET') {
      if(state.denied)return json(route,{detail:'Access denied'},403);
      const {posting_payload:_snapshot,...row}=state.purchase??status();
      return json(route,{results:state.purchase?[row]:[],next_before:null});
    }
    if(path.endsWith(`/billing/posting-purchases/${id(2)}/`)) {
      calls.sequence.push('get');if(state.denied)return json(route,{detail:'Access denied'},403);return json(route,state.purchase??status());
    }
    if(path.endsWith('/resume/')) {
      calls.sequence.push('resume');calls.resume.push(route.request().postDataJSON());
      return json(route,{...state.purchase,attempt:{...state.purchase.attempt,state:'open',checkout_url:'https://checkout.stripe.com/c/synthetic-acceptance'}});
    }
    if(path.endsWith('/expire/')) {
      calls.expire.push(route.request().postDataJSON());state.purchase.attempt.state='expired';return json(route,state.purchase);
    }
    if(path.endsWith('/attempts/')) {
      const body=route.request().postDataJSON();calls.replace.push(body);state.purchase.attempt={id:id(4),state:'prepared',expires_at:null};requests.set(body.request_key,state.purchase);return json(route,state.purchase,201);
    }
    if(path==='/api/v1/shifts/'&&method==='POST') {calls.legacy.push(route.request().postDataJSON());return json(route,{id:901,...calls.legacy.at(-1)},201);}
  });
  await page.route('https://checkout.stripe.com/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<h1>Synthetic checkout destination</h1>'}));
  return {state,calls};
}

const panel=page=>page.getByTestId('posting-purchase-panel');
async function fillPosting(page,persona='owner') {
  const path=persona==='admin'?'/dashboard/admin/101/post-shift':`/dashboard/${persona}/post-shift`;
  await page.goto(path+'?pharmacy_id=101&employment_type=FULL_TIME');
  await expect(page.getByRole('heading',{name:'Create a New Shift',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Full-time',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('radio',{name:'Pharmacist',exact:true}).click();
  await page.getByRole('textbox',{name:'Description',exact:true}).fill('Original paid posting draft');
  for(let step=0;step<3;step++)await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('spinbutton',{name:'From',exact:true}).fill('50');
  await page.getByRole('spinbutton',{name:'Up to',exact:true}).fill('60');
  await page.getByRole('button',{name:'Next',exact:true}).click();
}
async function reviewQuote(page) {
  await page.getByRole('button',{name:'Review purchase',exact:true}).click();
  await expect(panel(page).getByText('$123.45 AUD',{exact:true})).toBeVisible();
  await expect(panel(page).getByRole('button',{name:'Save purchase and continue',exact:true})).toBeDisabled();
  await panel(page).getByRole('checkbox',{name:'I have reviewed this retained posting, price and all purchase terms.'}).check();
}

test('owner retains an uncertain exact request across reload, then explicitly reauthorizes before checkout',async({page})=>{
  const {state,calls}=await fixture(page,'owner',{lost:true});await fillPosting(page);await reviewQuote(page);
  const lostCreate = page.waitForEvent('requestfailed', request =>
    request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/billing/posting-purchases/');
  await panel(page).getByRole('button',{name:'Save purchase and continue',exact:true}).click();
  await expect(panel(page).getByText(/An earlier request needs verification/)).toBeVisible();
  const failed = await lostCreate;
  expect(calls.create).toHaveLength(1);
  expect(failed.postDataJSON()).toEqual(calls.create[0]);
  expect(calls.persisted).toHaveLength(1);
  expect(calls.persisted[0]).toHaveLength(1);
  expect(calls.persisted[0][0].pending.body).toEqual(calls.create[0]);expect(calls.create[0]).toMatchObject({platform:'web',surface:'owner'});
  expect(calls.resume).toHaveLength(0);await page.reload();
  await expect(panel(page).getByText(/Your posting purchase is saved/)).toBeVisible();expect(calls.create).toHaveLength(1);expect(calls.resume).toHaveLength(0);
  await panel(page).getByText('Review retained posting details',{exact:true}).click();
  await expect(panel(page).getByText('Original paid posting draft',{exact:true})).toBeVisible();expect(state.purchase.posting_payload.description).toBe('Original paid posting draft');
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  calls.sequence.length=0;await panel(page).getByRole('button',{name:'Open secure payment',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Synthetic checkout destination'})).toBeVisible();expect(calls.sequence).toEqual(['get','resume']);
});

test('retained purchase terms and the immutable snapshot remain readable on desktop and phone',async({page},testInfo)=>{
  const {state,calls}=await fixture(page,'owner',{purchase:status()});
  const originalPayload=JSON.stringify(state.purchase.posting_payload);
  await page.goto(`/dashboard/owner/post-shift?pharmacy_id=101&posting_purchase_id=${id(2)}`);
  await expect(panel(page).getByText('$123.45 AUD',{exact:true})).toBeVisible();
  await panel(page).getByText('Review retained posting details',{exact:true}).click();
  await expect(panel(page).getByText('Retained immutable posting',{exact:true})).toBeVisible();
  for(const label of ['Full-time','Pharmacist','ChemistTasker'])await expect(panel(page).getByText(label,{exact:true})).toBeVisible();
  await expect(panel(page).getByText(/^(FULL_TIME|PHARMACIST|PLATFORM)$/)).toHaveCount(0);
  for(const [name,viewport] of [['desktop',{width:1440,height:960}],['phone',{width:390,height:844}]]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(panel(page).getByRole('button',{name:'Open secure payment',exact:true})).toBeEnabled();
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:testInfo.outputPath(`posting-recovery-${name}-page.png`),fullPage:true});
  }
  expect(JSON.stringify(state.purchase.posting_payload)).toBe(originalPayload);
  expect(calls.create).toHaveLength(0);expect(calls.resume).toHaveLength(0);
});

test('only explicit disabled capability permits the existing FTPT posting path',async({page})=>{
  const {calls}=await fixture(page,'owner',{capability:false});await fillPosting(page);await page.getByRole('main').getByRole('button',{name:'Post Shift',exact:true}).click();
  await expect.poll(()=>calls.legacy.length).toBe(1);expect(calls.create).toHaveLength(0);expect(calls.quote).toHaveLength(0);
});

test('an unavailable purchase check can be retried without saving or charging',async({page})=>{
  const {state,calls}=await fixture(page,'owner',{capability:'error'});
  await fillPosting(page);
  await page.getByRole('button',{name:'Review purchase',exact:true}).click();
  await expect(panel(page).getByText(/We couldn’t check whether posting purchases are available/)).toBeVisible();
  const retry=panel(page).getByRole('button',{name:'Retry availability check',exact:true});
  await expect(retry).toBeEnabled();
  const noWrites=()=>{for(const operation of ['draftWrites','legacy','create','quote','resume'])expect(calls[operation]).toHaveLength(0);};
  noWrites();
  state.capability=true;
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('button',{name:'Review posting price and terms',exact:true})).toBeEnabled();
  await expect(retry).toHaveCount(0);
  noWrites();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(page.getByRole('spinbutton',{name:'From',exact:true})).toHaveValue('50');
  noWrites();
});

test('a returned URL is only a locator and permission loss removes purchase details',async({page})=>{
  const {state,calls}=await fixture(page,'owner',{purchase:status()});
  await page.goto(`/dashboard/owner/post-shift?pharmacy_id=101&posting_purchase_id=${id(2)}&posting_checkout=returned`);
  await expect(panel(page).getByText(/Payment has not been confirmed/)).toBeVisible();expect(calls.resume).toHaveLength(0);
  state.denied=true;await panel(page).getByRole('button',{name:'Open secure payment',exact:true}).click();
  await expect(panel(page).getByText('Access denied',{exact:true})).toBeVisible();await expect(panel(page).getByText(policy.refund_resolution_terms,{exact:true})).toHaveCount(0);expect(calls.resume).toHaveLength(0);
});

test('an explicitly reviewed expired purchase replaces only its exact unpaid attempt',async({page})=>{
  const purchase=status();purchase.attempt.state='expired';const {calls}=await fixture(page,'owner',{purchase});
  await page.goto(`/dashboard/owner/post-shift?pharmacy_id=101&posting_purchase_id=${id(2)}&posting_checkout=cancelled`);
  const replace=panel(page).getByRole('button',{name:'Start another payment attempt',exact:true});await expect(replace).toBeDisabled();
  await panel(page).getByRole('checkbox',{name:'I have reviewed this retained posting, price and all purchase terms.'}).check();await replace.click();
  await expect(panel(page).getByRole('button',{name:'Open secure payment',exact:true})).toBeVisible();expect(calls.replace).toHaveLength(1);
  expect(calls.replace[0]).toMatchObject({expired_attempt_id:id(3),reviewed_policy_hash:'b'.repeat(64)});expect(calls.resume).toHaveLength(0);
});

for(const persona of ['admin','organization'])test(`${persona} uses its actual posting route surface and retains the same terms`,async({page})=>{
  const {calls}=await fixture(page,persona);await fillPosting(page,persona);await reviewQuote(page);
  await panel(page).getByRole('button',{name:'Save purchase and continue',exact:true}).click();
  await expect(panel(page).getByText(/Your posting purchase is saved/)).toBeVisible();expect(calls.create).toHaveLength(1);
  expect(calls.create[0]).toMatchObject({surface:persona,platform:'web',pharmacy_id:101});expect(calls.resume).toHaveLength(0);
});

test('an expired uncertain create requires an explicit authoritative resolution before a fresh review',async({page})=>{
  const {state,calls}=await fixture(page,'owner',{rejectExpiredQuote:true});await fillPosting(page);await reviewQuote(page);
  await panel(page).getByRole('button',{name:'Save purchase and continue',exact:true}).click();
  await expect(panel(page).getByText(/An earlier request needs verification/)).toBeVisible();expect(calls.create).toHaveLength(1);
  await panel(page).getByRole('button',{name:'Resolve saved request',exact:true}).click();
  await expect(panel(page).getByText('Request remains unresolved',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('posting.purchase:v1:')).map(([,value])=>JSON.parse(value))[0].pending!==null)).toBe(true);
  state.resolutionConfirmed=true;await panel(page).getByRole('button',{name:'Resolve saved request',exact:true}).click();
  await expect(panel(page).getByText(/server confirmed that the expired request did not create a purchase/i)).toBeVisible();
  expect(calls.create).toHaveLength(1);expect(calls.quote).toHaveLength(1);expect(calls.resume).toHaveLength(0);
  await panel(page).getByRole('button',{name:'Review posting price and terms',exact:true}).click();
  await expect.poll(()=>calls.quote.length).toBe(2);expect(calls.create).toHaveLength(1);
});

test('saved purchases remain discoverable without a local locator and detail uses the retained snapshot',async({page})=>{
  const {calls}=await fixture(page,'owner',{purchase:status()});await fillPosting(page);
  await panel(page).getByRole('button',{name:'Review purchase',exact:true}).click();
  await expect(panel(page).getByText(/Your posting purchase is saved/)).toBeVisible();
  await panel(page).getByText('Review retained posting details',{exact:true}).click();await expect(panel(page).getByText('Retained immutable posting',{exact:true})).toBeVisible();
  expect(calls.create).toHaveLength(0);expect(calls.resume).toHaveLength(0);
});

for (const resumedAs of ['same account', 'different account', 'same account without pharmacy access', 'same account with read-only pharmacy access']) {
  test(`expired posting keeps unsaved inputs scoped to their account and pharmacy (${resumedAs})`, async ({ page }) => {
    const destination = '/dashboard/owner/post-shift?pharmacy_id=101&employment_type=FULL_TIME&workspace=internal';
    const owner = roleUsers.owner;
    const newOwner = { ...owner, id: 601, email: 'second-owner@example.test' };
    const originalSite = { id: 101, name: 'Synthetic Posting Pharmacy', timezone: 'Australia/Brisbane' };
    const anotherSite = { ...originalSite, id: 102, name: 'Other Posting Pharmacy' };
    const draftText = 'Unsaved details from a synthetic posting';
    let current = owner;
    let sites = [originalSite];
    let expired = false;
    let refreshes = 0;
    const writes = [];
    await installApiFixture(page, owner, (route, { path, method }) => {
      if (path.endsWith('/users/login/')) {
        expired = false;
        if (resumedAs === 'different account') current = newOwner;
        if (resumedAs === 'same account without pharmacy access') sites = [anotherSite];
        if (resumedAs === 'same account with read-only pharmacy access') {
          current = { ...owner, memberships: [], pharmacies: [] };
        }
        return json(route, { access: 'synthetic-access', user: current });
      }
      if (path.endsWith('/users/me/')) return expired ? json(route, { detail: 'Expired.' }, 401) : json(route, current);
      if (expired && path.endsWith('/users/token/refresh/')) {
        refreshes++;
        return json(route, { detail: 'Token is invalid or expired.' }, 401);
      }
      if (path.endsWith('/pharmacies/')) return json(route, sites);
      if (method === 'POST' && /\/(shift-posting-drafts|posting-purchases|shifts)\/$/.test(path)) writes.push(path);
    });

    await page.goto(destination);
    const description = page.getByRole('textbox', { name: 'Description', exact: true });
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await page.getByRole('radio', { name: 'Pharmacist', exact: true }).click();
    await description.fill(draftText);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(description).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem('ct:expired-form'))).toBeNull();

    expired = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('Your session ended. Sign in to carry on where you left off.')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('next')).toBe(destination);
    expect(refreshes).toBe(1);
    await page.getByLabel('Email', { exact: true }).fill(resumedAs === 'different account' ? newOwner.email : owner.email);
    await page.getByLabel('Password', { exact: true }).fill('synthetic-only');
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname + url.search === destination);

    if (resumedAs === 'same account') {
      await expect(description).toHaveCount(0);
      await back.click();
      await expect(description).toHaveValue(draftText);
      await expect(page.getByRole('radio', { name: 'Pharmacist', exact: true })).toBeChecked();
    } else {
      await expect(description).toHaveValue('');
    }
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ct:expired-form'))).toBeNull();
    expect(writes).toEqual([]);
  });
}

test('expired posting retains a different authorized pharmacy and its edited locum rate', async ({ page }) => {
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const destination = `/dashboard/owner/post-shift?pharmacy_id=101&employment_type=LOCUM&date=${date}&workspace=internal`;
  const owner = { ...roleUsers.owner, memberships: [
    ...roleUsers.owner.memberships,
    { ...roleUsers.owner.memberships[0], id: 1021, pharmacy_id: 102, pharmacy_name: 'Selected Pharmacy' },
  ], pharmacies: [...roleUsers.owner.pharmacies, { id: 102, name: 'Selected Pharmacy' }] };
  let expired = false;
  await installApiFixture(page, owner, (route, { path }) => {
    if (path.endsWith('/users/login/')) { expired = false; return json(route, { access: 'synthetic-access', user: owner }); }
    if (expired && /\/users\/(me|token\/refresh)\/$/.test(path)) return json(route, { detail: 'Token is invalid or expired.' }, 401);
    if (path.endsWith('/pharmacies/')) return json(route, [
      { id: 101, name: 'Original Pharmacy', timezone: 'Australia/Brisbane', default_rate_type: 'FLEXIBLE', rate_weekday: 60 },
      { id: 102, name: 'Selected Pharmacy', timezone: 'Australia/Brisbane', default_rate_type: 'FLEXIBLE', rate_weekday: 65 },
    ]);
  });
  await page.goto(destination);
  await page.getByRole('combobox', { name: 'Pharmacy', exact: true }).click();
  await page.getByRole('option', { name: 'Selected Pharmacy', exact: true }).click();
  await page.getByRole('radio', { name: 'Pharmacist', exact: true }).click();
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Synthetic locum draft');
  for (let step = 0; step < 4; step++) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('radio', { name: /Fixed rate/ }).click();
  const weekday = page.getByRole('spinbutton', { name: 'Weekday', exact: true });
  await weekday.fill('83');
  expired = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Your session ended. Sign in to carry on where you left off.')).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(owner.email);
  await page.getByLabel('Password', { exact: true }).fill('synthetic-only');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname + url.search === destination);
  await expect(page.getByRole('combobox', { name: 'Pharmacy', exact: true })).toHaveText('Original Pharmacy');
  await expect(page.getByText(/Saved inputs belong to another authorized pharmacy/)).toBeVisible();
  const confirmation = page.waitForEvent('dialog').then(dialog => dialog.accept());
  await page.getByRole('button', { name: 'Resume saved inputs' }).click();
  await confirmation;
  await expect(weekday).toHaveValue('83');
  await expect(page.getByRole('radio', { name: /Fixed rate/ })).toBeChecked();
  // The desktop step rail is hidden at this journey's 390px width; use the
  // same Back controls as an owner on a phone.
  for (let step = 0; step < 4; step++) await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('combobox', { name: /^Pharmacy/ })).toHaveText('Selected Pharmacy');
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('Synthetic locum draft');
});

test('paid and reconciliation receipts never offer another payment',async({page})=>{
  const {state,calls}=await fixture(page,'owner',{purchase:{...status(),payment_state:'paid',publication_state:'pending'}});
  await page.goto(`/dashboard/owner/post-shift?pharmacy_id=101&posting_purchase_id=${id(2)}&posting_checkout=returned`);
  await expect(panel(page).getByText(/Payment confirmed. Publication is pending/)).toBeVisible();
  await expect(panel(page).getByRole('button',{name:'Open secure payment',exact:true})).toHaveCount(0);
  state.purchase={...state.purchase,payment_state:'reconciliation',publication_state:'reconciliation'};
  await panel(page).getByRole('button',{name:'Check purchase status',exact:true}).click();await expect(panel(page).getByText(/This purchase needs review/)).toBeVisible();
  await expect(panel(page).getByRole('button',{name:'Start another payment attempt',exact:true})).toHaveCount(0);expect(calls.resume).toHaveLength(0);
});
