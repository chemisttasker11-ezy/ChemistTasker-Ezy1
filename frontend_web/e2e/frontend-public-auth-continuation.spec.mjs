import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Use only the isolated local Next public site');

const destination = '/shifts/public-board?state=QLD#public-fixture';
const email = 'wave-a-auth@example.test';
const withNext = (path, target = destination) => `${path}?${new URLSearchParams({ next: target })}`;
const writesAllowed = new Set(['/users/password-reset/', '/users/login/', '/users/verify-otp/']);
const passiveWrites = ['/users/token/refresh/'];

async function setup(page, viewport, handlers = {}) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN || 'http://127.0.0.1:43979').origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Synthetic auth suite requires a loopback server');
  await page.setViewportSize(viewport);
  const operations = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    const ep = path.replace(/^\/api\/(?:v1|platform)/, '');
    if (handlers[ep]) {
      if (writesAllowed.has(ep)) operations.push(ep);
      return handlers[ep](route);
    }
    if (path === '/api/v1/auth/session' || ep.endsWith('/users/me/') || passiveWrites.includes(ep)) {
      return json(route, { detail: 'No active synthetic session' }, 401);
    }
    if (!['GET', 'HEAD'].includes(method)) {
      operations.push(`unexpected:${ep}`);
      return json(route, { detail: 'Synthetic writes are blocked' }, 405);
    }
    return undefined;
  });
  // Playwright matches the most recently attached route first: do not allow
  // requests to any third-party host to fall through to the API fixture.
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  return { origin, operations };
}

async function assertStep(page, path, target = destination) {
  await expect(page).toHaveURL(url => url.pathname === path && url.searchParams.get('next') === target);
}

async function clearStoredReturn(page) {
  await page.evaluate(() => sessionStorage.removeItem('ct:return-to'));
}

async function capture(page, testInfo, name) {
  const evidenceDir = process.env.CT_AUTH_CONTINUATION_EVIDENCE_DIR;
  if (evidenceDir) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${evidenceDir}/${name}-${page.viewportSize().width}.png`, fullPage: true });
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const violations = await page.evaluate(async () => {
      const target = document.querySelector('.ct-auth-shell');
      if (!target) throw new Error('Expected the public auth form');
      const { violations } = await window.axe.run(target, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }));
    });
    await testInfo.attach(`${name}-axe`, { body: JSON.stringify(violations), contentType: 'application/json' });
    expect(violations).toEqual([]);
  }
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 960 }]) {
  test(`login, registration and password recovery retain the public return path at ${viewport.width}px`, async ({ page }, testInfo) => {
    let resetRequests = 0;
    const { operations } = await setup(page, viewport, {
      '/users/password-reset/': route => {
        expect(route.request().postDataJSON()).toEqual({ email });
        return ++resetRequests === 1
          ? json(route, { detail: 'Synthetic timeout' }, 503)
          : json(route, { detail: 'Synthetic reset request accepted' });
      },
    });
    await page.goto(withNext('/login'));
    const register = page.getByRole('link', { name: 'Register', exact: true });
    await expect(register).toHaveAttribute('href', withNext('/register'));
    await register.press('Enter');
    await assertStep(page, '/register');
    await expect(page.getByRole('button', { name: 'Show password', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show password confirmation', exact: true })).toBeVisible();
    await clearStoredReturn(page);
    await page.getByRole('link', { name: 'Login', exact: true }).press('Enter');
    await assertStep(page, '/login');

    await page.getByRole('link', { name: 'Forgot Password?' }).press('Enter');
    await assertStep(page, '/password-reset');
    const back = page.getByRole('link', { name: 'Back to sign in', exact: true });
    await expect(back).toHaveAttribute('href', withNext('/login'));
    expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(operations).toEqual([]);
    await capture(page, testInfo, 'after-reset-idle');
    await back.focus();
    await expect(back).toBeFocused();

    const address = page.getByRole('textbox', { name: 'Email' });
    const submit = page.getByRole('button', { name: 'Send Reset Link', exact: true });
    await address.fill(email);
    await submit.press('Enter');
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Try again in a moment');
    await expect(address).toHaveValue(email);
    await expect(back).toBeVisible();
    await submit.press('Enter');
    await expect(page.getByRole('main').getByRole('status')).toContainText('If this email is registered');
    await capture(page, testInfo, 'after-reset-confirmation');
    await clearStoredReturn(page);
    await back.press('Enter');
    await assertStep(page, '/login');
    expect(operations).toEqual(['/users/password-reset/', '/users/password-reset/']);
  });

  test(`email verification carries the intended public board into sign-in at ${viewport.width}px`, async ({ page }, testInfo) => {
    let emailVerified = false;
    let signedIn = false;
    const signedInUser = { ...roleUsers.pharmacist, email };
    const { operations } = await setup(page, viewport, {
      '/users/login/': route => {
        if (!emailVerified) return json(route, { code: 'email_not_verified', detail: 'Please verify your email address.' }, 401);
        signedIn = true;
        return json(route, { access: 'synthetic-browser-access', user: signedInUser });
      },
      '/users/me/': route => signedIn
        ? json(route, signedInUser)
        : json(route, { detail: 'No active synthetic session' }, 401),
      '/users/token/refresh/': route => signedIn
        ? json(route, { access: 'synthetic-browser-access' })
        : json(route, { detail: 'No active synthetic session' }, 401),
      '/users/verify-otp/': route => {
        expect(route.request().postDataJSON()).toEqual({ email, otp: '246810' });
        emailVerified = true;
        return json(route, { detail: 'Email verified.' });
      },
    });

    await page.goto(withNext('/login'));
    await page.getByRole('textbox', { name: 'Email' }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill('synthetic-fixture-password');
    await page.getByRole('button', { name: 'Login', exact: true }).press('Enter');
    await assertStep(page, '/otp-verify');
    const back = page.getByRole('link', { name: 'Login', exact: true });
    await expect(back).toHaveAttribute('href', withNext('/login'));
    await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(email);
    await clearStoredReturn(page);
    await capture(page, testInfo, 'after-email-verify');
    await page.getByRole('textbox', { name: 'Verification code' }).fill('246810');
    await page.getByRole('button', { name: 'Verify', exact: true }).press('Enter');
    await assertStep(page, '/login');
    expect(new URL(page.url()).searchParams.get('email')).toBeNull();

    await page.getByLabel('Password', { exact: true }).fill('synthetic-fixture-password');
    await page.getByRole('button', { name: 'Login', exact: true }).press('Enter');
    await expect(page).toHaveURL(url => `${url.pathname}${url.search}${url.hash}` === destination);
    await expect(page.getByRole('heading', { name: 'Locum shifts and pharmacy jobs' })).toBeVisible();
    expect(operations).toEqual(['/users/login/', '/users/verify-otp/', '/users/login/']);
  });
}

test('direct authentication and unsupported return destinations stay on the plain auth flow', async ({ page }) => {
  const { operations } = await setup(page, { width: 390, height: 844 });
  for (const entry of ['/login', withNext('/login', '/contact-us'), withNext('/login', 'https://outside.invalid/continue')]) {
    await page.goto(entry);
    const register = page.getByRole('link', { name: 'Register', exact: true });
    await expect(register).toHaveAttribute('href', '/register');
    await page.getByRole('link', { name: 'Forgot Password?' }).press('Enter');
    await expect(page).toHaveURL(/\/password-reset$/);
    await expect(page.getByRole('link', { name: 'Back to sign in', exact: true })).toHaveAttribute('href', '/login');
  }
  expect(operations).toEqual([]);
});
