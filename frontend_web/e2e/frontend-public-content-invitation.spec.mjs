import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Requires the isolated local Next site');

const token = 'synthetic-publishing-invite';
const invitePath = `/content/invite/${token}`;
const acceptPath = '/content/invitations/accept/';
const user = { ...roleUsers.pharmacist, email: 'invitee@example.test', is_otp_verified: true };
const modes = [
  { width: 320, height: 760, zoom: 1.3 },
  { width: 390, height: 844, zoom: 1 },
  { width: 1440, height: 960, zoom: 1 },
];

async function setup(page, { width, height, zoom }, { signedIn = false, outcome = 200, disconnected = false } = {}) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN ?? 'http://127.0.0.1:43979').origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Invitation suite requires a loopback server');
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const writes = [];
  await installApiFixture(page, user, (route, { path, method }) => {
    const ep = path.replace(/^\/api\/(?:v1|platform)/, '');
    if (ep === '/users/me/' || path === '/api/auth/session') {
      if (disconnected) return json(route, { detail: 'Synthetic session outage' }, 503);
      return signedIn ? json(route, user) : json(route, { detail: 'No synthetic session' }, 401);
    }
    if (ep === '/users/token/refresh/') {
      return signedIn ? json(route, { access: 'synthetic-access' }) : json(route, { detail: 'No synthetic session' }, 401);
    }
    if (method === 'POST' && ep === '/users/login/') {
      writes.push(ep);
      signedIn = true;
      return json(route, { access: 'synthetic-access', user });
    }
    if (method === 'POST' && ep === '/users/logout/') {
      writes.push(ep);
      signedIn = false;
      return route.fulfill({ status: 204 }).then(() => true);
    }
    if (method === 'POST' && ep === acceptPath) {
      writes.push(ep);
      expect(route.request().postDataJSON()).toEqual({ token });
      expect(signedIn).toBe(true);
      if (outcome === 404) return json(route, { detail: 'No ContentInvitation matches the given query.' }, 404);
      if (outcome === 503) return json(route, { detail: 'Synthetic invitation outage' }, 503);
      if (outcome === 403) return json(route, { detail: 'Sign in with the email address that received this invitation.' }, 403);
      return json(route, { detail: 'Your publishing access is ready.', administrator: false, areas: { news: 'editor' } });
    }
    if (method === 'GET' && ep === '/content/me/') {
      return json(route, { administrator: false, areas: {} });
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      writes.push(`unexpected:${method} ${ep}`);
      return json(route, { detail: 'Unexpected synthetic write blocked' }, 405);
    }
    return undefined;
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await page.goto(invitePath);
  if (zoom !== 1) await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
  return { writes, reconnect: () => { disconnected = false; } };
}

async function capture(page, main, testInfo, variant) {
  await page.evaluate(() => document.fonts.ready);
  expect(await main.evaluate(node => {
    const all = [node, ...node.querySelectorAll('h1, p, a, button')];
    return all.every(item => {
      const rect = item.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= window.innerWidth + 1
        && item.scrollWidth <= item.clientWidth + 1;
    });
  })).toBe(true);
  if (process.env.CT_INVITE_EVIDENCE_DIR) {
    await main.screenshot({ path: `${process.env.CT_INVITE_EVIDENCE_DIR}/${variant}-${page.viewportSize().width}.png` });
  }
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const result = await main.evaluate(async node => {
      const audit = await window.axe.run(node, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return audit.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }));
    });
    await testInfo.attach(`${variant}-axe`, { body: JSON.stringify(result), contentType: 'application/json' });
    expect(result).toEqual([]);
  }
}

for (const mode of modes) {
  test(`publishing invite is reachable signed out and sign-in returns without accepting at ${mode.width}px`, async ({ page }, testInfo) => {
    const { writes } = await setup(page, mode);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading')).toHaveText('Your perspective belongs here.');
    await expect(main.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
    const login = main.getByRole('link', { name: 'Log in to accept' });
    await expect(login).toHaveAttribute('href', `/login?next=${encodeURIComponent(invitePath)}`);
    await expect(main.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
    await capture(page, main, testInfo, 'signed-out');
    await login.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === invitePath);
    expect(writes).toEqual([]);

    await page.getByRole('textbox', { name: 'Email' }).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('synthetic-invitation-password');
    const authenticated = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname.endsWith('/users/login/'));
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    expect((await authenticated).ok()).toBe(true);
    await expect(main.getByRole('button', { name: 'Accept invitation' })).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(url => url.pathname === invitePath);
    expect(writes).toEqual(['/users/login/']);
  });

  test(`a confirmed unavailable invite offers a real next step without granting publishing access at ${mode.width}px`, async ({ page }, testInfo) => {
    const { writes } = await setup(page, mode, { signedIn: true, outcome: 404 });
    const main = page.getByRole('main');
    const accept = main.getByRole('button', { name: 'Accept invitation' });
    await expect(accept).toBeVisible();
    expect(writes).toEqual([]);
    await accept.press('Enter');
    if (process.env.CT_INVITE_BASELINE) {
      await expect(main.getByRole('alert')).toContainText("This item isn't available.");
      await expect(main.getByRole('link', { name: 'Contact support' })).toHaveCount(0);
    } else {
      await expect(main.getByRole('heading')).toHaveText('This invitation is no longer available.');
      await expect(main.getByRole('alert')).toContainText('Ask the person who invited you for a new link.');
      const support = main.getByRole('link', { name: 'Contact support' });
      await expect(support).toHaveAttribute('href', '/contact');
      await expect(support).toHaveAttribute('referrerpolicy', 'no-referrer');
      await expect(support).toBeFocused();
      await expect(accept).toHaveCount(0);
    }
    await expect(main.getByRole('link', { name: 'Open publishing workspace' })).toHaveCount(0);
    await capture(page, main, testInfo, 'unavailable');
    if (!process.env.CT_INVITE_BASELINE) {
      const contactRequest = page.waitForRequest(request => request.isNavigationRequest()
        && new URL(request.url()).pathname === '/contact');
      await page.keyboard.press('Enter');
      expect(await (await contactRequest).headerValue('referer')).toBeNull();
      await expect(page).toHaveURL(url => url.pathname === '/contact' && !url.search && !url.hash);
      await expect(page.getByRole('heading', { name: "Let's talk pharmacy." })).toBeVisible();
    }
    expect(writes).toEqual([acceptPath]);
  });

  test(`a successful invitation needs an explicit accept and opens the workspace at ${mode.width}px`, async ({ page }, testInfo) => {
    const { writes } = await setup(page, mode, { signedIn: true });
    const main = page.getByRole('main');
    const accept = main.getByRole('button', { name: 'Accept invitation' });
    await expect(accept).toBeVisible();
    expect(writes).toEqual([]);
    await accept.press('Enter');
    await expect(main.getByRole('heading')).toHaveText('Welcome to the publishing team.');
    await capture(page, main, testInfo, 'accepted');
    await main.getByRole('link', { name: 'Open publishing workspace' }).press('Enter');
    await expect(page).toHaveURL(url => url.pathname === '/content');
    expect(writes).toEqual([acceptPath]);
  });
}

test('the publishing invitation skip link lands on the card', async ({ page }) => {
  test.skip(Boolean(process.env.CT_INVITE_BASELINE), 'Skip-link destination is specific to this candidate');
  await setup(page, modes[1]);
  await expect(page.getByRole('link', { name: 'Log in to accept' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('wrong account stays recoverable without offering the expired-link path', async ({ page }) => {
  const { writes } = await setup(page, modes[1], { signedIn: true, outcome: 403 });
  await page.getByRole('button', { name: 'Accept invitation' }).press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Sign in with the email address that received this invitation.');
  await expect(page.getByRole('button', { name: 'Use another account' })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Contact support' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Use another account' }).press('Enter');
  await expect(page.getByRole('link', { name: 'Log in to accept' })).toHaveAttribute('href', `/login?next=${encodeURIComponent(invitePath)}`);
  await expect.poll(() => writes).toEqual([acceptPath, '/users/logout/']);
});

test('a transient acceptance outage does not discard the invitation action', async ({ page }) => {
  const { writes } = await setup(page, modes[1], { signedIn: true, outcome: 503 });
  const accept = page.getByRole('button', { name: 'Accept invitation' });
  await accept.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Contact support' })).toHaveCount(0);
  await expect(accept).toBeEnabled();
  expect(writes).toEqual([acceptPath]);
});

test('session outage reconnects without posting an invitation acceptance', async ({ page }) => {
  const { writes, reconnect } = await setup(page, modes[1], { signedIn: true, disconnected: true });
  const recover = page.getByRole('main').getByRole('button', { name: 'Reconnect account' });
  await expect(recover).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
  reconnect();
  await recover.press('Enter');
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
  expect(writes).toEqual([]);
});
