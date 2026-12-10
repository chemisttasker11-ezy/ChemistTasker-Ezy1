import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_MARKETPLACE_COMPLETION !== '1', 'Use an isolated Next production build and the local fixture.');

const route = '/marketplace/exchanges';
const title = 'Riverside workbench swap';
const id = 'c32502b1-b269-494c-8e3a-dbc86db68608';
const sibling = 'c32502b1-b269-494c-8e3a-dbc86db68609';
const root = '/api/platform/marketplace/exchanges/';
const collection = '/api/platform/marketplace/me/exchanges/';
const endpoint = root + id + '/';
const writePath = endpoint + 'confirm-completion/';
const terms = { schema_version: 1, mode: 'SWAP', amount: '0.00', desired_swap: 'A freestanding display unit', quantity: 1, notes: '',
  delivery: { method: 'PICKUP', postage_payer: '', postage_organiser: '', known_cost: null, quote_required: false, notes: 'Both bring the agreed items. Collect in daylight.' } };
const access = { role_code: 'PHARMACIST', role_label: 'Pharmacist', can_trade_personally: true, can_trade_for_pharmacy: false, blockers: [], eligible_pharmacies: [] };
const article = (page, name = title) => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
const confirm = page => article(page).getByRole('button', { name: 'Confirm completion', exact: true });
const recover = page => article(page).getByRole('button', { name: 'Check exchange status', exact: true });
const delivery = page => article(page).getByText(/Delivery confirmation:/);
const fixtureNote = 'Only the former participant may see these synthetic terms';
function response(body, http = 200) { return { body, http }; }
function deferred() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

async function fixture(page, info, { actor = 'buyer', width = 390 } = {}) {
  const origin = new URL(info.project.use.baseURL).origin;
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  const trace = [], writes = [], external = [], errors = [], unexpected = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', req => {
    const url = new URL(req.request().url());
    if (url.origin === origin) return req.fallback();
    external.push(url.origin);
    return req.abort();
  });
  let account = actor === 'buyer' ? roleUsers.pharmacist : roleUsers.owner;
  let canonical = exchange(id, actor === 'buyer' ? 20 : 21, actor === 'seller', false);
  const initial = canonical;
  const other = exchange(sibling, 3, false, false, 'Separate shelf pickup');
  let list = () => [canonical, other], onWrite = () => {
    canonical = exchange(id, initial.version + 1, true, actor === 'seller');
    return response({ id, state: canonical.state, version: canonical.version });
  };
  const reads = [];
  function exchange(recordId, version, buyerConfirmed, sellerConfirmed, name = title, exactTerms = terms) {
    return { id: recordId, listing: '6b3df3c0-5155-4acb-9735-506cc6c73c05', listing_title: name, listing_mode: 'SWAP', buying_pharmacy: null,
      proposed_terms: exactTerms, agreed_terms: exactTerms, quantity: 1, state: buyerConfirmed && sellerConfirmed ? 'COMPLETED' : 'ACCEPTED', version,
      seller_confirmed: sellerConfirmed, buyer_confirmed: buyerConfirmed, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-04T00:00:00Z',
      messages: [], allowed_actions: ['message', ...((actor === 'buyer' ? buyerConfirmed : sellerConfirmed) ? [] : ['confirm-completion'])],
      terms_defaults: null, acceptance_blocker: null,
      delivery_legs: [{ id: 56, direction: 'SELLER_TO_BUYER', method: 'PICKUP', payer: '', organiser: '', agreed_cost: null, quote_required: false,
        confirmed_by_buyer: buyerConfirmed, confirmed_by_seller: sellerConfirmed }] };
  }
  await installApiFixture(page, account, async (req, { path, method }) => {
    if (path.endsWith('/users/me/')) return json(req, account);
    if (path.endsWith('/marketplace/me/access/')) return json(req, access);
    if (path.endsWith('/marketplace/me/listing-options/') && method === 'GET') return json(req, {
      ...access, role_guidance: [], personal_categories: [], pharmacy_categories: [], new_listings_enabled: false,
    });
    if (path === collection && method === 'GET') {
      trace.push({ path, method });
      return json(req, list());
    }
    if (path === endpoint && method === 'GET') {
      trace.push({ path, method });
      const next = await (reads.shift() ?? (() => response(canonical)))();
      return json(req, next.body, next.http);
    }
    if (path === writePath && method === 'POST') {
      const body = req.request().postDataJSON();
      writes.push(body);
      trace.push({ path, method });
      const next = await onWrite();
      return json(req, next.body, next.http);
    }
    if (path.endsWith('/users/token/refresh/')) trace.push({ path, method });
    if (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path)) {
      unexpected.push({ path, method });
      return json(req, {}, 405);
    }
  });
  return { initial, other, trace, reads, writes, external, errors, unexpected, exchange,
    account: () => account, setAccount: next => { account = next; },
    keepStaleList: () => { list = () => [initial, other]; },
    newAccountList: () => { list = () => [other]; },
    setWrite: handler => { onWrite = handler; }, setCanonical: next => { canonical = next; }, getCanonical: () => canonical };
}
const detailReads = calls => calls.filter(({ path, method }) => path === endpoint && method === 'GET');
const metadata = (page, accountId) => page.evaluate(user => JSON.parse(sessionStorage.getItem(`ct:goods-completion:v1:${user}`) || '[]'), accountId);
async function clean(state, count = 1) {
  expect(state.writes).toHaveLength(count);
  expect(state.external).toEqual([]);
  expect(state.errors).toEqual([]);
  expect(state.unexpected).toEqual([]);
}

for (const [actor, width] of [['buyer', 390], ['seller', 1440]]) {
  test(`${actor}: a recorded pickup confirmation survives stale summary reload and uses only exact reads at ${width}`, async ({ page }, info) => {
    const state = await fixture(page, info, { actor, width });
    state.keepStaleList();
    state.reads.push(() => response({ detail: 'Private fixture outage detail' }, 503), () => response(state.initial));
    await page.goto(route);
    await expect(confirm(page)).toBeVisible();
    await confirm(page).press('Enter');
    const status = article(page).getByText('Your confirmation was received. Check the exchange for the latest status.', { exact: true });
    await expect(status).toBeVisible();
    await expect(recover(page)).toBeFocused();
    await expect(delivery(page)).toHaveCount(0);
    await expect(confirm(page)).toHaveCount(0);
    await expect(article(page, 'Separate shelf pickup').getByRole('button', { name: 'Confirm completion', exact: true })).toBeEnabled();
    expect(await metadata(page, state.account().id)).toEqual([[id, {
      submittedVersion: state.initial.version, minimumVersion: state.initial.version + 1, outcome: 'recorded',
    }]]);
    await page.reload();
    await expect(status).toBeVisible();
    await expect(confirm(page)).toHaveCount(0);
    await recover(page).press('Enter'); // The first explicit exact GET is a stale summary version.
    await expect(recover(page)).toBeFocused();
    await expect(status).toBeVisible();
    await expect(confirm(page)).toHaveCount(0);
    await expect(delivery(page)).toHaveCount(0);
    expect(state.writes).toHaveLength(1);
    await recover(page).press('Enter');
    await expect(article(page).getByRole('heading', { name: title, exact: true })).toBeFocused();
    await expect(delivery(page)).toHaveText(actor === 'buyer'
      ? 'Delivery confirmation: buyer confirmed; seller pending.'
      : 'Delivery confirmation: buyer confirmed; seller confirmed.');
    await expect(confirm(page)).toHaveCount(0);
    await expect(recover(page)).toHaveCount(0);
    await expect(page.getByText('Private fixture outage detail')).toHaveCount(0);
    expect(await metadata(page, state.account().id)).toEqual([]);
    expect(detailReads(state.trace)).toHaveLength(3);
    expect(state.writes[0].expected_version).toBe(state.initial.version);
    expect(state.writes[0].client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await page.locator('.market-workspace').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
    await clean(state);
  });
}

test('lost confirmation response is not a rejection, even when a same-version status still shows a permitted action', async ({ page }, info) => {
  const state = await fixture(page, info);
  state.setWrite(() => response({ detail: 'Interrupted outgoing receipt' }, 503));
  await page.goto(route);
  const message = article(page).getByRole('textbox', { name: 'Private marketplace message', exact: true });
  await message.fill('A local draft that is never sent.');
  await confirm(page).press('Enter');
  await expect(recover(page)).toBeFocused();
  await expect(article(page).getByText(/couldn’t tell whether your confirmation was recorded/i)).toBeVisible();
  await expect(message).toHaveValue('A local draft that is never sent.');
  await expect(message).toBeDisabled();
  await recover(page).press('Enter');
  await expect(recover(page)).toBeFocused();
  await expect(confirm(page)).toHaveCount(0);
  await expect(delivery(page)).toHaveCount(0);
  expect(state.writes).toHaveLength(1);
  state.setCanonical(state.exchange(id, 21, true, false));
  await recover(page).press('Enter');
  await expect(delivery(page)).toHaveText('Delivery confirmation: buyer confirmed; seller pending.');
  expect(await metadata(page, state.account().id)).toEqual([]);
  expect(detailReads(state.trace)).toHaveLength(3);
  await clean(state);
});

test('an unobserved confirmation is retried with the same request key and version after a recheck and a return', async ({ page }, info) => {
  const state = await fixture(page, info);
  let lost = true;
  state.setWrite(() => {
    if (lost) { lost = false; return response({ detail: 'Interrupted before the write' }, 503); }
    const applied = state.exchange(id, state.initial.version + 1, true, false);
    state.setCanonical(applied);
    return response({ id, state: applied.state, version: applied.version });
  });
  const retry = () => article(page).getByRole('button', { name: 'Retry confirmation', exact: true });
  await page.goto(route);
  await confirm(page).press('Enter');
  await expect(article(page).getByText(/couldn’t tell whether your confirmation was recorded/i)).toBeVisible();
  await recover(page).press('Enter'); // Same-version read: still unknown, no write happened.
  await expect(recover(page)).toBeFocused();
  await expect(confirm(page)).toHaveCount(0);
  expect((await metadata(page, state.account().id))[0][1].requestId).toBe(state.writes[0].client_request_id);
  await page.reload();
  await retry().press('Enter');
  await expect(delivery(page)).toHaveText('Delivery confirmation: buyer confirmed; seller pending.');
  await expect(retry()).toHaveCount(0);
  expect(state.writes[1]).toEqual(state.writes[0]);
  expect(state.writes[0].expected_version).toBe(state.initial.version);
  expect(await metadata(page, state.account().id)).toEqual([]);
  await clean(state, 2);
});

test('a definitive rejection restores only the action still permitted by a fresh exact read', async ({ page }, info) => {
  const state = await fixture(page, info);
  state.setWrite(() => response({ code: 'INVALID_TRANSITION', detail: 'Synthetic rejection detail' }, 409));
  const held = deferred();
  state.reads.push(() => held.promise);
  await page.goto(route);
  await confirm(page).press('Enter');
  await expect(article(page).getByText('Checking this exchange…', { exact: true })).toBeVisible();
  await expect(confirm(page)).toHaveCount(0);
  held.release(response(state.initial));
  await expect(confirm(page)).toBeEnabled();
  await expect(delivery(page)).toHaveText('Delivery confirmation: buyer pending; seller pending.');
  expect(detailReads(state.trace)).toHaveLength(1);
  expect(await metadata(page, state.account().id)).toEqual([]);
  await clean(state);
});

test('revoked detail hides the prior private exchange while preserving a legitimate sibling', async ({ page }, info) => {
  const state = await fixture(page, info);
  state.keepStaleList();
  state.reads.push(() => response({ detail: 'Synthetic revoked private response' }, 403));
  await page.goto(route);
  await confirm(page).press('Enter');
  const unavailable = () => article(page, 'This exchange is no longer available');
  await expect(unavailable().getByRole('link', { name: 'Back to marketplace' })).toHaveAttribute('href', '/marketplace');
  await expect(article(page)).toHaveCount(0);
  await expect(page.getByText('Synthetic revoked private response')).toHaveCount(0);
  await expect(unavailable().getByRole('button')).toHaveCount(0);
  await expect(article(page, 'Separate shelf pickup').getByRole('button', { name: 'Confirm completion', exact: true })).toBeEnabled();
  await page.reload();
  await expect(unavailable()).toBeVisible();
  await expect(article(page)).toHaveCount(0);
  expect(detailReads(state.trace)).toHaveLength(1);
  await clean(state);
});

test('leaving and returning within Next cannot settle from a delayed old screen or stale list', async ({ page }, info) => {
  const state = await fixture(page, info);
  state.keepStaleList();
  const held = deferred();
  state.reads.push(() => held.promise);
  await page.goto(route);
  await page.evaluate(() => { window.fixtureDocumentMarker = true; });
  await confirm(page).press('Enter');
  await expect(article(page).getByText('Checking this exchange…', { exact: true })).toBeVisible();
  await expect.poll(() => detailReads(state.trace).length).toBe(1);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('navigation', {name: 'Mobile navigation'}).getByRole('link', { name: 'Add marketplace item', exact: true }).click();
  await expect(page).toHaveURL(/\/marketplace\/new$/);
  expect(await page.evaluate(() => window.fixtureDocumentMarker)).toBe(true);
  held.release(response({ ...state.getCanonical(), listing_title: fixtureNote }));
  await page.goBack();
  await expect(page).toHaveURL(/\/marketplace\/exchanges$/);
  await expect(recover(page)).toBeVisible();
  await expect(page.getByText(fixtureNote)).toHaveCount(0);
  await expect(confirm(page)).toHaveCount(0);
  await recover(page).press('Enter');
  await expect(delivery(page)).toHaveText('Delivery confirmation: buyer confirmed; seller pending.');
  expect(detailReads(state.trace)).toHaveLength(2);
  await clean(state);
});

test('changing the verified viewer while detail is pending discards the former account’s check and data', async ({ page }, info) => {
  const state = await fixture(page, info);
  const originalAccount = state.account().id;
  const held = deferred();
  state.reads.push(() => held.promise);
  await page.goto(route);
  await confirm(page).press('Enter');
  await expect.poll(() => detailReads(state.trace).length).toBe(1);
  expect(await metadata(page, originalAccount)).toHaveLength(1);
  const trigger = await page.context().newPage();
  try {
    const origin = new URL(info.project.use.baseURL).origin;
    await trigger.route(origin + '/fixture-session-change', req => req.fulfill({ contentType: 'text/html', body: '<title>Local session event</title>' }));
    await trigger.goto(origin + '/fixture-session-change');
    state.setAccount(roleUsers.owner);
    state.newAccountList();
    await trigger.evaluate(() => localStorage.setItem('ct:session-event', JSON.stringify({ action: 'login', at: Date.now() })));
    await expect(article(page, 'Separate shelf pickup')).toBeVisible();
    await expect(article(page)).toHaveCount(0);
    held.release(response({ ...state.getCanonical(), listing_title: fixtureNote }));
    await expect(page.getByText(fixtureNote)).toHaveCount(0);
    expect(await metadata(page, originalAccount)).toEqual([]);
    expect(await metadata(page, roleUsers.owner.id)).toEqual([]);
    expect(detailReads(state.trace)).toHaveLength(1);
    await clean(state);
  } finally { await trigger.close(); }
});

test('an expired completion submission never does a transport authentication replay', async ({ page }, info) => {
  const state = await fixture(page, info);
  state.setWrite(() => response({ detail: 'Synthetic expired session' }, 401));
  await page.goto(route);
  await confirm(page).press('Enter');
  await expect(page).toHaveURL(/\/login\?.*sessionEnded=1/);
  expect(detailReads(state.trace)).toHaveLength(0);
  expect(state.trace.filter(({ path }) => path.endsWith('/users/token/refresh/'))).toEqual([]);
  await clean(state);
});

test('storage write failure retains an unknown receipt across same-document route changes', async ({ page }, info) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('ct:goods-completion:v1:')) throw new DOMException('Local test quota', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  const state = await fixture(page, info);
  state.keepStaleList();
  state.setWrite(() => response({ detail: 'Interrupted outgoing receipt' }, 503));
  await page.goto(route);
  await page.evaluate(() => { window.fixtureDocumentMarker = true; });
  await confirm(page).press('Enter');
  await expect(recover(page)).toBeVisible();
  expect(await metadata(page, state.account().id)).toEqual([]);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('navigation', {name: 'Mobile navigation'}).getByRole('link', { name: 'Add marketplace item', exact: true }).click();
  await expect(page).toHaveURL(/\/marketplace\/new$/);
  expect(await page.evaluate(() => window.fixtureDocumentMarker)).toBe(true);
  await page.goBack();
  await expect(recover(page)).toBeVisible();
  await expect(confirm(page)).toHaveCount(0);
  await clean(state);
});
