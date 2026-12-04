import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const publicPath = '/dashboard/pharmacist/shifts/public?workspace=platform&tab=accepted';
const activePublic = /\/dashboard\/pharmacist\/shifts\/public\?workspace=platform&tab=accepted$/;
const empty = { count: 0, results: [], next: null, previous: null };
const hold = () => { let release; const until = new Promise(resolve => { release = resolve; }); return { until, release }; };
function boardReads(path, publicReads, communityReads, url) {
  if (path.endsWith('/public-shifts/')) { publicReads.push(url.href); return true; }
  if (path.endsWith('/community-shifts/')) { communityReads.push(url.searchParams.get('pharmacy')); return true; }
  return false;
}

test('a worker with a pharmacy keeps the cold Public link while verification is held', async ({page}) => {
  const verification = hold(), requested = hold();
  const publicReads = [], communityReads = [];
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (method === 'GET' && path === '/api/v1/pharmacist/onboarding/me/') {
      requested.release();
      await verification.until;
      return json(route, { verified: true, ahpra_verified: true });
    }
    if (method === 'GET' && boardReads(path, publicReads, communityReads, url)) return json(route, empty);
  });
  try {
    await page.goto(publicPath);
    await requested.until;
    // The real outer registration guard also uses this endpoint. Hold it on a
    // cold load; the focused hook tests separately hold workspace verification.
    await expect(page.getByText('Verifying account registration…', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(activePublic);
    await expect(page.getByRole('tablist', { name: 'Shift lists' })).toHaveCount(0);
    expect(publicReads).toEqual([]);
    expect(communityReads).toEqual([]);
    verification.release();
    await expect(page.getByRole('tab', { name: 'Public', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab', { name: 'Offers', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(activePublic);
    expect(communityReads).toEqual([]);
  } finally {
    verification.release();
  }
});

test('a failed Public verification is retriable without selecting Internal or loading either board', async ({page}) => {
  let verifyAllow = false;
  const publicReads = [], communityReads = [];
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (method === 'GET' && path === '/api/v1/pharmacist/onboarding/me/') {
      // Hold this real browser request through the app gate; never replace a
      // failed 503 with an ineligible user to get the same-looking screen.
      return verifyAllow ? json(route, { verified: false, ahpra_verified: false }) : json(route, { detail: 'Synthetic outage' }, 503);
    }
    if (method === 'GET' && boardReads(path, publicReads, communityReads, url)) return json(route, empty);
  });
  await page.goto(publicPath);
  await expect(page.getByRole('heading', { name: 'We couldn’t check your access to Public shifts.' })).toBeVisible();
  await expect(page).toHaveURL(activePublic);
  expect(publicReads).toEqual([]);
  expect(communityReads).toEqual([]);
  verifyAllow = true;
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account can’t open the Public work workspace yet.' })).toBeVisible();
  await expect(page).toHaveURL(activePublic);
  expect(publicReads).toEqual([]);
  expect(communityReads).toEqual([]);
  await page.getByRole('button', { name: 'Open Community shifts', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/community\?workspace=internal$/);
  await expect(page.getByRole('tab', { name: 'Community', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => communityReads).toContain(null);
  expect(publicReads).toEqual([]);
});

test('worker index and Shift Centre tabs preserve both exact-site and aggregate Community work', async ({page}) => {
  const publicReads = [], communityReads = [];
  const peer = { id:900, role_needed:'PHARMACIST', employment_type:'LOCUM', visibility:'OWNER_CHAIN',
    description:'Fictional chain peer cover', pharmacy_detail:{id:109,name:'Eligible Chain Peer Pharmacy'},
    slots:[{id:901,date:'2027-01-15',start_time:'09:00:00',end_time:'15:00:00',rate:'65.00'}] };
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (method === 'GET' && boardReads(path, publicReads, communityReads, url)) {
      const aggregate = path.endsWith('/community-shifts/') && !url.searchParams.has('pharmacy');
      return json(route, aggregate ? {...empty,count:1,results:[peer]} : empty);
    }
  });
  const shiftTabs = page.getByRole('tablist', {name:'Shift Centre sections'});
  const community = shiftTabs.getByRole('tab', {name:'Community',exact:true});
  const publicTab = shiftTabs.getByRole('tab', {name:'Public',exact:true});
  const internalPath = /\/dashboard\/pharmacist\/shifts\/community\?workspace=internal&pharmacy_id=101$/;
  await page.goto('/dashboard/pharmacist/shifts?workspace=internal&pharmacy=101');
  await expect(page).toHaveURL(internalPath);
  await expect(community).toHaveAttribute('aria-selected','true');
  await expect.poll(()=>communityReads).toContain('101');
  expect(publicReads).toHaveLength(0);
  await publicTab.click();
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/public\?workspace=platform$/);
  await expect(publicTab).toHaveAttribute('aria-selected','true');
  await expect.poll(()=>publicReads.length).toBeGreaterThan(0);
  const priorCommunity = communityReads.length;
  await community.click();
  const aggregatePath = /\/dashboard\/pharmacist\/shifts\/community\?workspace=internal$/;
  await expect(page).toHaveURL(aggregatePath);
  await expect(community).toHaveAttribute('aria-selected','true');
  await expect.poll(()=>communityReads.slice(priorCommunity)).toContain(null);
  await expect(page.getByText('Eligible Chain Peer Pharmacy', {exact:true})).toBeVisible();
  const sitePicker = page.getByRole('button', {name:/Select pharmacy workspace\./});
  await sitePicker.click();
  await page.getByRole('menuitem',{name:/Smoke Pharmacy/}).click();
  await expect(page).toHaveURL(internalPath);
  await expect.poll(()=>communityReads.at(-1)).toBe('101');
  await expect(page.getByText('Eligible Chain Peer Pharmacy',{exact:true})).toHaveCount(0);
  await sitePicker.click();
  await page.getByRole('menuitem',{name:'All eligible Community shifts',exact:true}).click();
  await expect(page).toHaveURL(aggregatePath);
  await expect(page.getByText('Eligible Chain Peer Pharmacy',{exact:true})).toBeVisible();
});

test('known-denied worker opens the existing public browse board without an application write', async ({page}) => {
  let publicListReads=0, applicationWrites=0;
  const posting = { id: 918, role_needed:'PHARMACIST', employment_type:'LOCUM', visibility:'PLATFORM',
    description:'Browseable fixture',
    pharmacy_detail:{id:919,name:'Fictional Browse Pharmacy'},
    slots:[{ id:920, date:'2027-01-15', start_time:'09:00:00', end_time:'15:00:00'}] };
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (path === '/api/v1/pharmacist/onboarding/me/' && method === 'GET') return json(route,{verified:false,ahpra_verified:false});
    if (method === 'GET' && path.endsWith('/public-job-board/')) {
      publicListReads++;
      return json(route,{...empty,count:1,results:[posting]});
    }
    if (method !== 'GET' && (/\/public-shifts\/[^/]+\/express_interest\/$/.test(path)
        || /\/(?:shift-interests|shift-counter-offers)\/$/.test(path))) {
      applicationWrites++;
      return json(route,{detail:'Not verified'},403);
    }
  });
  await page.goto(publicPath);
  await expect(page.getByRole('heading',{name:'Your account can’t open the Public work workspace yet.'})).toBeVisible();
  const browse = page.getByRole('link',{name:'Browse public listings',exact:true});
  await expect(browse).toHaveAttribute('href','/shifts/public-board');
  expect(publicListReads).toBe(0);
  await browse.click();
  await expect(page).toHaveURL(/\/shifts\/public-board$/);
  await expect(page.getByRole('heading',{name:'Fictional Browse Pharmacy'})).toBeVisible();
  await page.getByRole('button',{name:'Apply Now',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('before applying for public shifts');
  expect(publicListReads).toBeGreaterThan(0);
  expect(applicationWrites).toBe(0);
});
