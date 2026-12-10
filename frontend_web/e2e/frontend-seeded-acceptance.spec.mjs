import { test, expect } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

test('seeded Next login preserves the return destination and real candidate work profiles', async ({ page }) => {
  test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable seeded backend and live Next/Vite servers.');
  test.setTimeout(120_000);
  let serializedInterests;
  page.on('response', async response => {
    if (response.url().includes('/shift-interests/') && response.status() === 200) serializedInterests = await response.json();
  });
  const next = process.env.CT_SEEDED_NEXT_ORIGIN;
  const destination = '/dashboard/owner/shift-center/active?workspace=internal&pharmacy_id=1';
  await page.goto(`${next}/login?next=${encodeURIComponent(destination)}`);
  await page.getByLabel('Email', { exact: true }).fill(process.env.CT_SEEDED_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
  const login = page.waitForResponse(response => response.url().includes('/users/login/') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  expect((await login).status()).toBe(200);
  await page.waitForURL(url => url.origin === process.env.CT_SEEDED_VITE_ORIGIN && url.pathname === '/dashboard/owner/shift-center/active');
  expect(new URL(page.url()).searchParams.get('pharmacy_id')).toBe('1');
  expect(new URL(page.url()).searchParams.get('workspace')).toBe('internal');
  const refresh = (await page.context().cookies()).find(cookie => cookie.name === 'ct_refresh');
  expect(refresh?.httpOnly).toBe(true);
  await page.getByRole('button', { name: 'Manage candidates', exact: true }).click();
  await expect.poll(() => Boolean(serializedInterests)).toBe(true);
  const payload = serializedInterests;
  const interests = payload.results ?? payload;
  const hassan = interests.find(interest => interest.user_detail?.first_name === 'Hassan');
  expect(hassan.user_detail.role_label).toBe('Pharmacy Student');
  expect(hassan.user_detail.skills).toContain('PRESCRIPTION_DISPENSING');
  expect(hassan.user_detail.skills).toContain('CORUM_LOTS');
  expect(hassan.user_detail.skills).not.toContain('VACCINATION');
  expect(hassan.user_detail.verification.badges).toContainEqual({ code: 'ID', state: 'verified' });
  expect(hassan.user_detail).not.toHaveProperty('email');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Hassan Haddad', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Pharmacy Student/)).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Photo ID: Verified. Photo ID checked against their name.', exact: true })).toBeVisible();
  await expect(dialog.getByText('3 years experience', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText('Counter Haddad', { exact: true })).toHaveCount(0);
  const reveal = page.waitForResponse(response => response.url().includes('/reveal_profile/') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Reveal offer', exact: true }).click();
  const revealed = await reveal;
  expect(revealed.status()).toBe(200);
  const revealedProfile = await revealed.json();
  expect(revealedProfile.skills).toContain('PRESCRIPTION_DISPENSING');
  expect(revealedProfile.skills).toContain('CORUM_LOTS');
  expect(revealedProfile.verification.badges).toContainEqual({ code: 'ID', state: 'verified' });
  expect(revealedProfile).not.toHaveProperty('email');
  expect(revealedProfile).not.toHaveProperty('resume');
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Counter Haddad', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Pharmacy Student/)).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Photo ID: Verified. Photo ID checked against their name.', exact: true })).toBeVisible();
  await expect(dialog.getByText('3 years experience', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Bendigo, VIC/)).toBeVisible();
});


test('Next public board preserves server ranking and sends organisation, search, role and urgency filters', async ({ page }) => {
  test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires a live isolated Next server.');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1080 });
  const calls = [];
  const shifts = [
    ['Server First Pharmacy', 91, '2030-11-05'],
    ['Server Second Pharmacy', 92, '2030-11-01'],
  ].map(([name, id, date]) => ({ id, role_needed: 'PHARMACIST', role_label: 'Pharmacist', employment_type: 'LOCUM', visibility: 'PLATFORM', pharmacy_detail: { id, name, suburb: 'Bendigo', state: 'VIC' }, slots: [{ id, date, start_time: '09:00', end_time: '15:00', rate: 80 }] }));
  await installApiFixture(page, null, (route, { path, url }) => {
    if (path.endsWith('/public-job-board/')) {
      calls.push(Object.fromEntries(url.searchParams));
      return json(route, { results: shifts, count: 2, next: null, previous: null });
    }
  });
  await page.goto(`${process.env.CT_SEEDED_NEXT_ORIGIN}/shifts/public-board?organization=17`);
  await expect(page.getByText(/^Server (?:First|Second) Pharmacy$/)).toHaveText(['Server First Pharmacy', 'Server Second Pharmacy']);
  await page.getByPlaceholder('Role, pharmacy or suburb').fill('Bendigo');
  const filters = page.getByRole('complementary', { name: 'Shift filters' });
  const urgent = filters.getByRole('button', { name: 'Urgent only', exact: true });
  await urgent.click();
  await expect(urgent).toHaveAttribute('aria-pressed', 'true');
  const pharmacist = filters.getByRole('button', { name: 'Pharmacist', exact: true });
  await pharmacist.click();
  await expect(pharmacist).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => calls.some(call => call.organization === '17' && call.search === 'Bendigo' && call.only_urgent === 'true' && call.roles === 'PHARMACIST')).toBe(true);
});

test('seeded Public Shift Board saves one scoped application and keeps it private', async ({ page, browser }) => {
  test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable seeded Django backend and live Next server.');
  test.setTimeout(120_000);
  const origin = new URL(process.env.CT_SEEDED_NEXT_ORIGIN).origin;
  expect(new URL(origin).hostname).toBe('127.0.0.1');
  const board = '/shifts/public-board?organization=93001';
  const responseIs = (response, method, suffix) => {
    const url = new URL(response.url());
    return url.origin === origin && url.pathname.endsWith(suffix) && response.request().method() === method;
  };
  const readRows = payload => Array.isArray(payload) ? payload : payload.results;
  const applied = tab => tab.getByRole('button', { name: 'Applied', exact: true });
  const apply = tab => tab.getByRole('button', { name: 'Apply Now', exact: true });
  const pharmacy = tab => tab.getByRole('heading', { name: 'Acceptance Public Board Pharmacy', exact: true });
  const posts = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/express_interest/')) posts.push(request);
  });

  // Real same-origin requests are not replaced by any fixture. External
  // widgets are blocked so provider traffic cannot be part of the run.
  const allowLocalOnly = tab => tab.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());

  async function logInAndRead(tab, email) {
    await tab.getByLabel('Email', { exact: true }).fill(email);
    await tab.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
    const login = tab.waitForResponse(response => responseIs(response, 'POST', '/users/login/'));
    const interestRead = tab.waitForResponse(response =>
      responseIs(response, 'GET', '/shift-interests/') && new URL(response.url()).searchParams.has('user'));
    await tab.getByRole('button', { name: 'Login', exact: true }).click();
    expect((await login).status()).toBe(200);
    await expect(tab).toHaveURL(origin + board);
    const interests = await interestRead;
    expect(interests.status()).toBe(200);
    expect(readRows(await interests.json())).toEqual([]);
    await expect(pharmacy(tab)).toBeVisible();
    await expect(tab.getByText('Acceptance Other Organization Pharmacy', { exact: true })).toHaveCount(0);
    await expect(apply(tab)).toBeEnabled();
    return Number(new URL(interests.url()).searchParams.get('user'));
  }

  await page.setViewportSize({ width: 390, height: 844 });
  // Start at the actual board deep link and use its visible login handoff.
  await allowLocalOnly(page);
  const listed = page.waitForResponse(response =>
    responseIs(response, 'GET', '/public-job-board/') && new URL(response.url()).searchParams.get('organization') === '93001');
  await page.goto(origin + board);
  const listingResponse = await listed;
  expect(listingResponse.status()).toBe(200);
  const relevant = readRows(await listingResponse.json());
  expect(relevant).toHaveLength(1);
  const shift = relevant[0];
  expect(shift.pharmacy_detail.name).toBe('Acceptance Public Board Pharmacy');
  await expect(pharmacy(page)).toBeVisible();
  await apply(page).click();
  const loginLink = page.getByRole('dialog').getByRole('link', { name: 'Log in' });
  const loginHref = '/login?next=' + encodeURIComponent(board);
  await expect(loginLink).toHaveAttribute('href', loginHref);
  await loginLink.click();
  await expect(page).toHaveURL(origin + loginHref);
  const worker = await logInAndRead(page, 'boardapplicant@browser-acceptance.example.test');
  expect(worker).toBeGreaterThan(0);
  expect(posts).toHaveLength(0);

  const creation = page.waitForResponse(response => responseIs(response, 'POST', `/public-shifts/${shift.id}/express_interest/`));
  await apply(page).click();
  const saved = await creation;
  expect(saved.status()).toBe(201);
  expect(saved.request().postDataJSON()).toEqual({ slot_id: null });
  const receipt = await saved.json();
  expect(receipt).toMatchObject({
    shift: shift.id, user_id: worker, slot: null, revealed: false,
    user: 'Anonymous Interest User', user_detail: null, short_bio: null,
  });
  await expect(applied(page)).toBeDisabled();

  // Only credit a GET issued by the new document, never the background refresh
  // from the submission. Protect against optimistic labels or a stale response.
  const newReadRequests = new WeakSet();
  let committed = false;
  const onNavigate = frame => { if (frame === page.mainFrame()) committed = true; };
  const onRead = request => {
    const url = new URL(request.url());
    if (committed && url.origin === origin && url.pathname.endsWith('/shift-interests/')
      && url.searchParams.get('user') === String(worker) && request.method() === 'GET'
      && !request.serviceWorker() && request.frame() === page.mainFrame()) newReadRequests.add(request);
  };
  page.on('framenavigated', onNavigate);
  page.on('request', onRead);
  try {
    const readPromise = page.waitForResponse(response => newReadRequests.has(response.request()));
    await page.reload();
    const read = await readPromise;
    expect(read.status()).toBe(200);
    expect(readRows(await read.json())).toEqual([receipt]);
    await expect(page).toHaveURL(origin + board);
    await expect(applied(page)).toBeDisabled();
    expect(posts).toHaveLength(1);
  } finally {
    page.off('framenavigated', onNavigate);
    page.off('request', onRead);
  }

  const observerContext = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const observer = await observerContext.newPage();
    await allowLocalOnly(observer);
    await observer.goto(origin + loginHref);
    const otherWorker = await logInAndRead(observer, 'boardobserver@browser-acceptance.example.test');
    expect(otherWorker).not.toBe(worker);
    expect(otherWorker).toBeGreaterThan(0);
    await expect(applied(observer)).toHaveCount(0);
  } finally {
    await observerContext.close();
  }
});
