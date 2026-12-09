import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const chains = '/api/v1/chains/';
const chainPharmacies = '/api/v1/chains/41/pharmacies/';
const memberships = '/api/v1/memberships/';
const scope = '?workspace=internal&pharmacy_id=101';
const location = { ...pharmacyRecord, organization: 301, name: 'Fixture Harbour pharmacy' };
const chain = { id: 41, name: 'Fixture Harbour chain', primary_contact_email: null, logo: null };
const collection = results => ({ results, count: results.length, next: null, previous: null });
const selectedWorkspace = page => page.getByRole('button', { name: /^Select pharmacy workspace\. Fixture Harbour pharmacy\./i });

test.use({ viewport: { width: 390, height: 930 }, timezoneId: 'UTC', reducedMotion: 'reduce' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Chain fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

async function fixture(page, role, { readChain, readStaff }) {
  const facts = { chains: [], locations: [], staff: [], unexpected: [], writes: [] };
  const source = roleUsers[role];
  const actor = role === 'owner' ? {
    ...source,
    memberships: source.memberships.map(item => ({ ...item, pharmacy_name: location.name })),
    pharmacies: [{ id: 101, name: location.name }],
  } : {
    ...source,
    memberships: source.memberships.map(item => ({
      ...item, pharmacies: item.pharmacies.map(pharmacy => ({ ...pharmacy, name: location.name })),
    })),
  };
  const fallback = reviewApi();
  await installApiFixture(page, actor, (route, request) => {
    const { method, url, path } = request;
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/owner/onboarding/me/') return json(route, { completed: true, id: 44 });
    if (path === '/api/v1/pharmacies/') return json(route, collection([location]));
    if (path === chains) {
      facts.chains.push([method, url.search]);
      return readChain(route);
    }
    if (path === chainPharmacies && role === 'owner') {
      facts.locations.push([method, path, url.search]);
      return json(route, collection([location]));
    }
    if (path === memberships && role === 'owner') {
      facts.staff.push([method, Object.fromEntries(url.searchParams)]);
      return readStaff(route);
    }
    if (path.startsWith(chains) || path === memberships) {
      facts.unexpected.push([method, path]);
      return json(route, {}, 400);
    }
    return fallback(route, request);
  });
  return facts;
}

test('owner My chain keeps the verified pharmacy card during same-pharmacy staff recovery', async ({ page }, testInfo) => {
  let staffReady = false;
  const facts = await fixture(page, 'owner', {
    readChain: route => json(route, collection([chain])),
    readStaff: route => staffReady ? json(route, collection([])) : json(route, {}, 503),
  });
  const entry = '/dashboard/owner/manage-pharmacies/my-chain';
  await page.goto(entry + scope);
  await expect(page.getByRole('heading', { name: 'My chain', exact: true })).toBeVisible();
  const cardTitle = page.getByRole('heading', { name: chain.name, exact: true });
  await expect(cardTitle).toBeVisible();
  await expect(selectedWorkspace(page)).toBeVisible();
  const staff = page.getByRole('region', { name: 'Staff by pharmacy', exact: true });
  const summary = staff.getByRole('button', { name: /Fixture Harbour pharmacy.*Staff not loaded/ });
  await summary.press('Enter');
  await expect(staff.getByRole('alert')).toContainText("We couldn't load staff for this pharmacy.");
  await expect(staff.getByText('No staff at this pharmacy yet.', { exact: true })).toHaveCount(0);
  const retry = staff.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  staffReady = true;
  await page.keyboard.press('Enter');
  await expect(staff.getByText('No staff at this pharmacy yet.', { exact: true })).toBeVisible();
  await expect(cardTitle).toBeVisible();
  await expect(selectedWorkspace(page)).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname + url.search === entry + scope);
  expect(facts).toEqual({
    chains: [['GET', '']], locations: [['GET', chainPharmacies, '']],
    staff: [['GET', { pharmacy_id: '101', page: '1' }], ['GET', { pharmacy_id: '101', page: '1' }]],
    unexpected: [], writes: [],
  });
  await cardTitle.screenshot({ path: testInfo.outputPath('verified-chain-heading.png'), animations: 'disabled' });
});

test('organisation My chain shows no chain only after successful recovery of the actual list', async ({ page }) => {
  let chainReady = false;
  const facts = await fixture(page, 'organization', {
    readChain: route => chainReady ? json(route, collection([])) : json(route, { detail: 'Synthetic chain diagnostic' }, 503),
  });
  const entry = '/dashboard/organization/manage-pharmacies/my-chain';
  await page.goto(entry + scope);
  await expect(page.getByRole('heading', { name: "We couldn't load your chain", exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: "You haven't set up a chain yet", exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create chain', exact: true })).toHaveCount(0);
  await expect(page.getByText('Synthetic chain diagnostic')).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  chainReady = true;
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: "You haven't set up a chain yet", exact: true })).toBeVisible();
  await expect(selectedWorkspace(page)).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname + url.search === entry + scope);
  expect(facts).toEqual({ chains: [['GET', ''], ['GET', '']], locations: [], staff: [], unexpected: [], writes: [] });
});
