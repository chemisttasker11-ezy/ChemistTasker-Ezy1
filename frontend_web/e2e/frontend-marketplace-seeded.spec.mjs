import { test as base, expect } from '@playwright/test';

const API = '/api/platform/marketplace/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const next = () => process.env.CT_SEEDED_NEXT_ORIGIN;
const test = base.extend({
  actor: async ({ browser }, use) => {
    const contexts = [];
    try {
      await use(async (name, destination) => {
        const context = await browser.newContext(); contexts.push(context);
        const page = await context.newPage();
        await page.goto(`${next()}/login?next=${encodeURIComponent(destination)}`);
        await page.getByLabel('Email', { exact: true }).fill(`marketplace-${name}@browser-acceptance.example.test`);
        await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
        const login = page.waitForResponse(response => new URL(response.url()).origin === next()
          && new URL(response.url()).pathname === '/api/platform/users/login/' && response.request().method() === 'POST');
        await page.getByRole('button', { name: 'Login', exact: true }).click();
        expect((await login).status()).toBe(200);
        await page.waitForURL(url => url.origin === next() && url.pathname === destination);
        expect((await context.cookies()).find(cookie => cookie.name === 'ct_refresh')?.httpOnly).toBe(true);
        return page;
      });
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  },
});

test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable real Django/Next/Vite stack.');
test.beforeEach(() => {
  test.setTimeout(180_000);
  expect(process.env.E2E_SEEDED_MARKETPLACE).toBe('1');
});

// These helpers make authenticated requests to the real isolated backend. No
// route fulfilment, API interception, direct database mutation or provider call.
async function read(page, path, expected = 200) {
  const result = await page.evaluate(async path => {
    const response = await fetch(path, { credentials: 'include' });
    return { status: response.status, body: await response.json() };
  }, API + path);
  expect(result.status).toBe(expected);
  return result.body;
}

async function postControl(page, path, body, expected, headers = {}) {
  const result = await page.evaluate(async ({ path, body, headers }) => {
    const csrf = await fetch('/api/platform/users/csrf/', { credentials: 'include' });
    if (csrf.status !== 200) throw new Error(`CSRF setup failed: ${csrf.status}`);
    const { csrfToken } = await csrf.json();
    const response = await fetch(path, { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken, ...headers },
      body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, { path: API + path, body, headers });
  expect(result.status).toBe(expected);
  return result.body;
}

async function clickMutation(page, path, button, status = 200, method = 'POST') {
  const pending = page.waitForResponse(response => new URL(response.url()).origin === next()
    && new URL(response.url()).pathname === API + path && response.request().method() === method);
  await button.click();
  const response = await pending;
  expect(response.status()).toBe(status);
  return { body: await response.json(), payload: response.request().postDataJSON(), headers: response.request().headers() };
}

const article = (page, title) => page.locator('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
async function ownedListing(page, title) {
  const rows = await read(page, 'me/listings/dashboard/');
  const selected = rows.filter(row => row.title === title);
  expect(selected).toHaveLength(1);
  return selected[0];
}
async function proof(testInfo, name, data) {
  await testInfo.attach(name, { body: Buffer.from(JSON.stringify(data, null, 2)), contentType: 'application/json' });
}

test('real marketplace enquiry snapshots goods terms and seller acceptance protects the stock', async ({ actor }, testInfo) => {
  const buyer = await actor('buyer', '/marketplace');
  const catalogue = await read(buyer, 'listings/?search=Acceptance%20request%20cabinet');
  const matches = (catalogue.results ?? catalogue).filter(row => row.title === 'Acceptance request cabinet');
  expect(matches).toHaveLength(1);
  const listing = matches[0];
  expect(listing.currency).toBe('AUD');
  expect(listing.item_amount).toBe('125.00');
  expect(listing.availability_status).toBe('AVAILABLE');
  await buyer.goto(`${next()}/marketplace/items/${listing.id}/${listing.slug}`);
  await expect(buyer.getByRole('heading', { name: listing.title, exact: true })).toBeVisible();
  await buyer.getByRole('button', { name: 'Check eligibility and enquire', exact: true }).click();
  await buyer.getByRole('combobox', { name: 'Buying context, if this is a pharmacy asset', exact: true }).selectOption({ label: 'Acceptance marketplace buyer' });
  await buyer.getByLabel('Message', { exact: true }).fill('Please arrange collection of the cabinet.');
  const enquiry = await clickMutation(buyer, `listings/${listing.id}/enquiries/`, buyer.getByRole('button', { name: 'Send gated enquiry', exact: true }), 201);
  expect(enquiry.payload).not.toHaveProperty('terms');
  expect(enquiry.payload.client_request_id).toMatch(UUID);
  expect(enquiry.body.state).toBe('ENQUIRY');
  await expect(buyer.getByText('Enquiry sent. The conversation is now in My marketplace.', { exact: true })).toBeVisible();
  const initial = await read(buyer, `exchanges/${enquiry.body.id}/`);
  const expectedTerms = { schema_version: 1, mode: 'SELL', amount: '125.00', desired_swap: '', quantity: 1, notes: '',
    delivery: { method: 'PICKUP', postage_payer: '', postage_organiser: '', known_cost: null, quote_required: false, notes: 'Collect by agreement' } };
  expect(initial.proposed_terms).toEqual(expectedTerms);
  expect(initial.buying_pharmacy).toBe(enquiry.payload.buying_pharmacy);
  expect(initial.allowed_actions).toContain('cancel');
  expect((await read(buyer, `listings/${listing.id}/`)).availability_status).toBe('AVAILABLE');

  const seller = await actor('seller', '/marketplace/mine');
  const priceEditor = article(seller, listing.title);
  await priceEditor.getByLabel('Price (AUD)', { exact: true }).fill('150.00');
  const repriced = await clickMutation(seller, `listings/${listing.id}/`, priceEditor.getByRole('button', { name: 'Save price', exact: true }), 200, 'PATCH');
  expect(repriced.body.amount).toBe('150.00');
  expect((await read(buyer, `listings/${listing.id}/`)).item_amount).toBe('150.00');
  expect((await read(buyer, `exchanges/${initial.id}/`)).proposed_terms).toEqual(expectedTerms);
  await seller.goto(`${next()}/marketplace/exchanges`);
  const exchange = article(seller, listing.title);
  await expect(exchange.getByRole('heading', { name: 'Proposed terms', exact: true })).toBeVisible();
  await expect(exchange.getByText('Payment and handover are arranged between the parties. The platform charges no goods fee.', { exact: true })).toBeVisible();
  const accepted = await clickMutation(seller, `exchanges/${initial.id}/accept/`, exchange.getByRole('button', { name: 'Accept terms', exact: true }));
  expect(accepted.body.state).toBe('ACCEPTED');
  expect(accepted.payload.expected_version).toBe(initial.version);
  expect(accepted.payload.client_request_id).toMatch(UUID);
  await expect(exchange.getByRole('heading', { name: 'Agreed terms', exact: true })).toBeVisible();
  await expect(exchange.getByRole('button', { name: 'Decline offer', exact: true })).toHaveCount(0);
  await expect(exchange.getByText('Propose updated terms', { exact: true })).toHaveCount(0);
  const replay = await postControl(seller, `exchanges/${initial.id}/accept/`, accepted.payload, 200);
  expect(replay).toEqual(accepted.body);
  const saved = await read(buyer, `exchanges/${initial.id}/`);
  expect(saved.version).toBe(initial.version + 1);
  expect(saved.agreed_terms).toEqual(expectedTerms);
  expect(saved.allowed_actions).not.toContain('cancel');
  const refused = await postControl(buyer, `exchanges/${initial.id}/cancel/`, { expected_version: saved.version, client_request_id: crypto.randomUUID() }, 409);
  expect(refused.code).toBe('INVALID_TRANSITION');
  const stock = await ownedListing(seller, listing.title);
  expect(stock.availability_status).toBe('RESERVED');
  expect(stock.amount).toBe('150.00');
  expect(stock.allowed_actions).toEqual([]);
  await proof(testInfo, 'real-enquiry-and-accepted-stock', { enquiry: enquiry.body, accepted: accepted.body, replay, agreed_terms: saved.agreed_terms, stock: { id: stock.id, amount: stock.amount, availability_status: stock.availability_status }, cancel_refusal: refused.code });
});

test('real seller withdrawal and relist preserves audience and refuses committed stock', async ({ actor }, testInfo) => {
  const seller = await actor('seller', '/marketplace/mine');
  const initial = await ownedListing(seller, 'Acceptance relist shelving');
  expect([initial.current_circle, initial.maximum_circle]).toEqual(['PLATFORM', 'PLATFORM']);
  const row = article(seller, initial.title);
  const withdrawn = await clickMutation(seller, `listings/${initial.id}/withdraw/`, row.getByRole('button', { name: 'Withdraw', exact: true }));
  expect(withdrawn.body.publication_status).toBe('WITHDRAWN');
  expect(withdrawn.payload.expected_version).toBe(initial.version);
  await expect(row.getByRole('button', { name: 'Relist and make available', exact: true })).toBeVisible();
  await read(seller, `listings/${initial.id}/`, 404);
  const relisted = await clickMutation(seller, `listings/${initial.id}/relist/`, row.getByRole('button', { name: 'Relist and make available', exact: true }));
  expect(relisted.headers['idempotency-key']).toMatch(UUID);
  expect(relisted.payload.expected_version).toBe(initial.version + 1);
  await expect(row.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible();
  const current = await ownedListing(seller, initial.title);
  expect(current.version).toBe(initial.version + 2);
  expect([current.publication_status, current.availability_status]).toEqual(['PUBLISHED', 'AVAILABLE']);
  expect([current.current_circle, current.maximum_circle]).toEqual([initial.current_circle, initial.maximum_circle]);
  expect((await read(seller, `listings/${initial.id}/`)).id).toBe(initial.id);
  const replay = await postControl(seller, `listings/${initial.id}/relist/`, relisted.payload, 200, { 'Idempotency-Key': relisted.headers['idempotency-key'] });
  expect(replay).toEqual(relisted.body);
  expect((await ownedListing(seller, initial.title)).version).toBe(current.version);

  const committed = await ownedListing(seller, 'Acceptance committed cabinet');
  const protectedRow = article(seller, committed.title);
  expect(committed.availability_status).toBe('RESERVED');
  await expect(protectedRow.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
  await expect(protectedRow.getByRole('button', { name: 'Relist and make available', exact: true })).toHaveCount(0);
  for (const action of ['withdraw', 'relist']) {
    const refused = await postControl(seller, `listings/${committed.id}/${action}/`, { expected_version: committed.version }, 409);
    expect(refused.code).toBe('LISTING_COMMITTED');
  }
  const after = await ownedListing(seller, committed.title);
  expect([after.availability_status, after.version, after.amount]).toEqual(['RESERVED', committed.version, '75.00']);
  await proof(testInfo, 'real-relist-and-commitment-refusal', { listing: current.id, version: current.version, current_circle: current.current_circle, maximum_circle: current.maximum_circle, replay, protected_listing: { id: after.id, availability_status: after.availability_status, version: after.version } });
});

test('real receiving manager approves and receives while source dispatch and unrelated scope stay enforced', async ({ actor }, testInfo) => {
  const seller = await actor('seller', '/marketplace/mine');
  const listing = await ownedListing(seller, 'Acceptance transfer trolley');
  const row = article(seller, listing.title);
  await row.getByRole('combobox', { name: 'Transfer to an owned pharmacy', exact: true }).selectOption({ label: 'Acceptance marketplace receiving' });
  await row.getByLabel('Transport instructions', { exact: true }).fill('Synthetic receiving desk handover.');
  const proposed = await clickMutation(seller, `listings/${listing.id}/internal-transfers/`, row.getByRole('button', { name: 'Propose internal transfer', exact: true }), 201);
  expect(proposed.body.state).toBe('PROPOSED');
  expect(proposed.headers['idempotency-key']).toMatch(UUID);
  const id = proposed.body.id;

  const outsider = await actor('outsider', '/marketplace/transfers');
  await expect(outsider.getByText('No transfers are available in your current pharmacy scope.', { exact: true })).toBeVisible();
  expect((await read(outsider, 'me/internal-transfers/')).count).toBe(0);
  await read(outsider, `internal-transfers/${id}/`, 404);
  await postControl(outsider, `internal-transfers/${id}/authorise/`, { expected_version: proposed.body.version }, 404);
  expect((await read(seller, `internal-transfers/${id}/`)).state).toBe('PROPOSED');

  const receiver = await actor('receiver', '/marketplace/transfers');
  const receivedRow = article(receiver, listing.title);
  await expect(receivedRow.getByRole('button', { name: 'Approve receiving', exact: true })).toBeVisible();
  await expect(receivedRow.getByRole('button', { name: 'Confirm dispatched', exact: true })).toHaveCount(0);
  const approved = await clickMutation(receiver, `internal-transfers/${id}/authorise/`, receivedRow.getByRole('button', { name: 'Approve receiving', exact: true }));
  expect(approved.body.state).toBe('AUTHORISED');
  await postControl(receiver, `internal-transfers/${id}/dispatch/`, { expected_version: approved.body.version }, 404);
  expect((await ownedListing(seller, listing.title)).availability_status).toBe('RESERVED');

  await seller.goto(`${next()}/marketplace/transfers`);
  const dispatched = await clickMutation(seller, `internal-transfers/${id}/dispatch/`, article(seller, listing.title).getByRole('button', { name: 'Confirm dispatched', exact: true }));
  expect(dispatched.body.state).toBe('IN_TRANSIT');
  await receiver.reload();
  const received = await clickMutation(receiver, `internal-transfers/${id}/receive/`, receivedRow.getByRole('button', { name: 'Confirm received', exact: true }));
  expect(received.body.state).toBe('RECEIVED');
  expect((await ownedListing(seller, listing.title)).availability_status).toBe('COMPLETED');
  const final = await read(receiver, `internal-transfers/${id}/`);
  expect(final.allowed_actions).toEqual([]);
  expect(final.transport_terms).toEqual({ instructions: 'Synthetic receiving desk handover.' });
  await expect(receivedRow.getByRole('heading', { name: listing.title, exact: true })).toBeVisible();
  await expect(receivedRow.getByText('received', { exact: true })).toBeVisible();
  await expect(receivedRow.getByRole('button')).toHaveCount(0);
  await proof(testInfo, 'real-receiving-manager-custody', { proposed: proposed.body.state, approved: approved.body.state, dispatched: dispatched.body.state, received: final.state, id, version: final.version, unrelated_scope_status: 404, receiver_dispatch_status: 404 });
});
