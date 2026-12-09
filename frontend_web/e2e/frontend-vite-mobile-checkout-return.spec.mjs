import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const title = page => page.getByRole('heading', { level: 1 });
const openApp = page => page.getByRole('link', { name: 'Open ChemistTasker', exact: true });
const paymentWarning = page => page.getByRole('status').filter({ hasText: /does not confirm your payment/ });
const bridge = (path, query = {}) => `/mobile-checkout-return?${new URLSearchParams({ path, ...query })}`;
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

async function authFixture(page, baseURL, user = null) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Checkout return fixture needs loopback.');
  const actionCalls = [];
  const navigation = [];
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.fallback() : route.abort('blockedbyclient'));
  await installApiFixture(page, user ?? roleUsers.owner, (route, { path, method }) => {
    if (/\/(billing|stripe|payments|checkout)(\/|$)/.test(path)
      || (method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(path))) {
      actionCalls.push([method, path]);
      return json(route, {}, 405);
    }
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (!user && /\/users\/(token\/refresh|me)\/$/.test(path)) return json(route, {}, 401);
  });
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigation.push(frame.url()); });
  return { actionCalls, navigation, origin };
}

for (const [name, path, query, handoff] of [
  ['owner payment return', 'owner/shifts/9', { payment: 'success' },
    'frontendmobile://owner/shifts/9?payment=success'],
  ['organisation seat cancellation', 'organization/profile', { checkout: 'seat_cancel', billing: '1' },
    'frontendmobile://organization/profile?checkout=seat_cancel&billing=1'],
  ['delegated posting readback', 'admin/101/post-shift', { posting_purchase_id: '42', pharmacy_id: '101', posting_checkout: 'returned' },
    'frontendmobile://admin/101/post-shift?posting_purchase_id=42&pharmacy_id=101&posting_checkout=returned'],
]) {
  test(`${name} opens only the exact app destination and does not report or replay payment`, async ({ page, baseURL }) => {
    const { actionCalls, navigation, origin } = await authFixture(page, baseURL);
    await page.goto(bridge(path, query));
    await expect(title(page)).toHaveText('Returning to the app');
    await expect(openApp(page)).toHaveAttribute('href', handoff);
    await expect(paymentWarning(page)).toContainText('before paying again');
    await expect(page.getByText(/payment (successful|cancelled)/i)).toHaveCount(0);
    const signIn = page.getByRole('link', { name: 'Sign in to ChemistTasker', exact: true });
    await expect(signIn).toHaveAttribute('href', '/login');
    expect(actionCalls).toEqual([]);
    expect(navigation.every(url => new URL(url).origin === origin)).toBe(true);
  });
}

test('signed-in recovery goes to the actual dashboard without forwarding another workspace or result flags', async ({ page, baseURL }) => {
  const { actionCalls } = await authFixture(page, baseURL, roleUsers.owner);
  await page.goto(bridge('organization/profile', { checkout: 'success', billing: '1' }));
  const dashboard = page.getByRole('link', { name: 'Go to my dashboard', exact: true });
  await expect(dashboard).toHaveAttribute('href', '/dashboard/owner/overview');
  await expect(paymentWarning(page)).toBeVisible();
  expect(actionCalls).toEqual([]);
  // Overview owns its own downstream reads; verify the actual landing without
  // treating its requests as coming from the return page.
  await dashboard.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/overview' && !url.search);
});

for (const [name, path] of [
  ['missing', '/mobile-checkout-return?payment=success'],
  ['unknown', bridge('owner/not-a-real-return', { payment: 'success' })],
  ['conflicting', `${bridge('owner/shifts/9', { payment: 'success' })}&path=organization%2Fprofile`],
  ['mismatched pharmacy', bridge('admin/101/post-shift', { posting_purchase_id: '42', pharmacy_id: '102', posting_checkout: 'returned' })],
]) {
  test(`${name} checkout links fall back to a working sign-in without exposing an app handoff`, async ({ page, baseURL }) => {
    const { actionCalls, navigation, origin } = await authFixture(page, baseURL);
    await page.goto(path);
    await expect(title(page)).toHaveText('This return link isn’t available');
    await expect(openApp(page)).toHaveCount(0);
    await expect(paymentWarning(page)).toBeVisible();
    await page.getByRole('link', { name: 'Sign in to ChemistTasker', exact: true }).press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/login' && !url.search);
    expect(actionCalls).toEqual([]);
    expect(navigation.every(url => new URL(url).origin === origin)).toBe(true);
  });
}

test('a non-payment referral handoff keeps its opaque reference and avoids payment copy', async ({ page, baseURL }) => {
  const { actionCalls } = await authFixture(page, baseURL);
  const token = 'synthetic-payload:Testing:fixture_signature';
  await page.goto(bridge('booking-cancellations/referral', { token }));
  await expect(openApp(page)).toHaveAttribute('href', `frontendmobile://booking-cancellations/referral?${new URLSearchParams({ token })}`);
  await expect(paymentWarning(page)).toHaveCount(0);
  expect(actionCalls).toEqual([]);
});

test('narrow enlarged return keeps payment guidance and both recovery links usable', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const { actionCalls } = await authFixture(page, baseURL);
  await page.goto(bridge('owner/subscription-seats', { checkout: 'cancel', ignored: 'secret' }));
  const main = page.getByRole('main');
  const signIn = main.getByRole('link', { name: 'Sign in to ChemistTasker', exact: true });
  await expect(signIn).toBeVisible();
  await page.evaluate(async () => {
    document.documentElement.style.zoom = '1.3';
    await document.fonts.ready;
  });
  await expect(openApp(page)).toHaveAttribute('href', 'frontendmobile://owner/subscription-seats?checkout=cancel');
  await expect(paymentWarning(page)).toBeVisible();
  const overflow = await main.evaluate(node => [...node.querySelectorAll('h1,p,a,.MuiAlert-message')].some(control => {
    const rect = control.getBoundingClientRect();
    return rect.left < -1 || rect.right > window.innerWidth + 1 || control.scrollWidth > control.clientWidth + 1;
  }));
  expect(overflow).toBe(false);
  const brandStaysIntact = await openApp(page).evaluate(control => {
    const text = [...control.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.includes('ChemistTasker'));
    if (!text) return false;
    const start = text.textContent.indexOf('ChemistTasker');
    const word = document.createRange();
    word.setStart(text, start);
    word.setEnd(text, start + 'ChemistTasker'.length);
    return word.getClientRects().length === 1;
  });
  expect(brandStaysIntact).toBe(true);
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const findings = await main.evaluate(async node => (await window.axe.run(node, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })));
    await testInfo.attach('axe', { body: JSON.stringify(findings), contentType: 'application/json' });
    expect(findings).toEqual([]);
  }
  if (process.env.CT_CHECKOUT_EVIDENCE_DIR) {
    await main.screenshot({ path: `${process.env.CT_CHECKOUT_EVIDENCE_DIR}/vite-return-narrow.png` });
  }
  await page.keyboard.press('Tab');
  await expect(openApp(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(signIn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/login' && !url.search);
  expect(actionCalls).toEqual([]);
});
