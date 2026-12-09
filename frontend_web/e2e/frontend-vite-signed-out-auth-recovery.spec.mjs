import { expect, test } from '@playwright/test';

const continuation = '/shifts/public-board?organization=301#public-content';
const routeTo = (path, next = continuation) => path + '?next=' + encodeURIComponent(next);

async function inertSignedOut(page, baseURL) {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') {
    throw new Error('Auth recovery evidence runs only on the isolated loopback Vite build.');
  }
  const requests = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin.origin) return route.abort('blockedbyclient');
    if (!['GET', 'HEAD'].includes(request.method()) || /^\/api(?:\/|$)/.test(url.pathname)) {
      requests.push([request.method(), url.pathname]);
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  return requests;
}

test('password help returns to real sign in with an approved continuation, without submitting anything', async ({ page, baseURL }, info) => {
  const requests = await inertSignedOut(page, baseURL);
  await page.goto(routeTo('/login'));
  const forgot = page.getByRole('link', { name: 'Forgot Password?' });
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('');
  await expect(forgot).toHaveAttribute('href', routeTo('/password-reset'));
  await forgot.press('Enter');
  await expect(page.getByText('Reset Your Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('');
  const signIn = page.getByRole('link', { name: 'Back to sign in', exact: true });
  await expect(signIn).toHaveAttribute('href', routeTo('/login'));
  await page.setViewportSize({ width: 320, height: 840 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
  await signIn.focus();
  await expect(signIn).toBeFocused();
  const bounds = await signIn.boundingBox();
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(321);
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const violations = await signIn.evaluate(async node => (await window.axe.run(node, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    })).violations.map(item => item.id));
    await info.attach('recovery-link-axe', { body: JSON.stringify(violations), contentType: 'application/json' });
    expect(violations).toEqual([]);
  }
  await signIn.press('Enter');
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
  expect(requests).toEqual([]);
});

test('a cold email verification route keeps the approved sign-in return without sending any code', async ({ page, baseURL }) => {
  const requests = await inertSignedOut(page, baseURL);
  await page.goto(routeTo('/otp-verify'));
  await expect(page.getByText('Email Verification', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Enter OTP Code' })).toHaveValue('');
  const back = page.getByRole('link', { name: 'Login', exact: true });
  await expect(back).toHaveAttribute('href', routeTo('/login'));
  await back.press('Enter');
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
  expect(requests).toEqual([]);
});

test('signed-out mobile verification guides the visitor to sign in without exposing editable identity fields', async ({ page, baseURL }) => {
  const requests = await inertSignedOut(page, baseURL);
  await page.goto(routeTo('/mobile-verify'));
  await expect(page.getByText('Mobile Verification', { exact: true })).toBeVisible();
  await expect(page.getByText('Sign in to verify your mobile number.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Mobile Number' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send Code', exact: true })).toHaveCount(0);
  const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
  await expect(signIn).toHaveAttribute('href', routeTo('/login'));
  await signIn.press('Enter');
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
  expect(requests).toEqual([]);
});

test('ordinary sign-in help never returns to another authentication screen', async ({ page, baseURL }) => {
  const requests = await inertSignedOut(page, baseURL);
  await page.goto(routeTo('/password-reset', '/otp-verify'));
  const signIn = page.getByRole('link', { name: 'Back to sign in', exact: true });
  await expect(signIn).toHaveAttribute('href', '/login');
  await signIn.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/login' && !url.search);
  expect(requests).toEqual([]);
});


test('the ordinary sign-in card keeps its original controls and branding', async ({ page, baseURL }) => {
  const requests = await inertSignedOut(page, baseURL);
  await page.goto('/login');
  const submit = page.getByRole('button', { name: 'Login', exact: true });
  await expect(submit).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('');
  await expect(page.getByRole('link', { name: 'Forgot Password?' })).toHaveAttribute('href', '/password-reset');
  if (process.env.CT_VITE_AUTH_HEALTHY_IMAGE) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await submit.locator('xpath=ancestor::form/..').screenshot({
      path: process.env.CT_VITE_AUTH_HEALTHY_IMAGE, animations: 'disabled',
    });
  }
  expect(requests).toEqual([]);
});
