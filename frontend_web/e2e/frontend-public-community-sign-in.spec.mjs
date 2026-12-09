import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Requires the isolated production-mode Next fixture');

const intended = '/hubs?view=all#discussion';
const via = next => `/community/sign-in?${new URLSearchParams({ next })}`;
const canonical = next => `/login?${new URLSearchParams({ next })}`;
const email = 'community-sign-in@example.test';
const pass = 'synthetic-test-only-password';
const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN ?? 'http://127.0.0.1:44788').origin;

async function fixture(page, viewport, {initiallySignedIn = false, verified = true, newOwner = false, failFirstLogin = false} = {}) {
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Run only against the isolated loopback fixture');
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const account = newOwner ? { ...roleUsers.owner, memberships: [], pharmacies: [] } : roleUsers.pharmacist;
  const identity = { ...account, first_name: 'Avery', email, is_mobile_verified: verified };
  let signedIn = initiallySignedIn;
  const writes = [];
  await installApiFixture(page, identity, async (route, { path, method }) => {
    const ep = path.replace(/^\/api\/(?:v1|platform)/, '');
    const noSession = () => json(route, { detail: 'No active synthetic session' }, 401);
    if (path === '/api/auth/session' || ep === '/users/me/') {
      return signedIn ? json(route, identity) : noSession();
    }
    if (ep === '/users/token/refresh/') {
      return signedIn ? json(route, {access: 'synthetic-community-access'}) : noSession();
    }
    if (ep === '/users/login/' && method === 'POST') {
      expect(route.request().postDataJSON()).toEqual({email, password: pass, remember_me: false});
      writes.push('login');
      if (failFirstLogin && writes.length === 1) return json(route, {detail:'Service unavailable'}, 503);
      signedIn = true;
      return json(route, {access: 'synthetic-community-access', user: identity});
    }
    if (ep === '/owner/onboarding/me/' && method === 'GET' && newOwner) {
      await new Promise(resolve => setTimeout(resolve, 750));
      return json(route, {detail:'No setup for this account'}, 404);
    }
    if (ep === '/users/logout/' && method === 'POST') {
      writes.push('logout');
      signedIn = false;
      return json(route, {});
    }
    if (!['GET', 'HEAD'].includes(method)) {
      writes.push(`unexpected:${ep}`);
      return json(route, {detail: 'Synthetic writes are blocked'}, 405);
    }
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  return writes;
}

async function assertLogin(page, next) {
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === next);
  await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeEnabled();
}

async function capture(page, label, width) {
  if (width === 320) await page.addStyleTag({content:'html {font-size:150%}'});
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const folder = process.env.CT_COMMUNITY_SIGN_IN_EVIDENCE_DIR;
  if (folder) await page.screenshot({path:join(folder,`${label}-${width}.png`), animations:'disabled', fullPage:true});
}

for (const viewport of [{width:320,height:780}, {width:390,height:844}, {width:1440,height:980}]) {
  test(`community sign-in uses the canonical branded login at ${viewport.width}px`, async ({ page }) => {
    const writes = await fixture(page, viewport);
    await page.goto(origin + via(intended));
    await assertLogin(page, intended);
    const recovery = page.getByRole('link',{name:'Forgot Password?'});
    await expect(recovery).toHaveAttribute('href',`/password-reset?${new URLSearchParams({next:intended})}`);
    await capture(page,'handoff',viewport.width);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({path:process.env.CT_AXE_SCRIPT});
      const violations = await page.evaluate(async () => {
        const target = document.querySelector('.ct-auth-shell');
        if (!target) throw new Error('Expected canonical branded login');
        return (await window.axe.run(target,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa']})).violations.map(v => v.id);
      });
      expect(violations).toEqual([]);
    }
    await page.goto(origin + canonical(intended));
    await assertLogin(page, intended);
    await capture(page,'canonical-control',viewport.width);
    expect(writes).toEqual([]);
  });
}

test('the signed-out community alias keeps the destination through recovery and explicit sign-in', async ({ page }) => {
  const writes = await fixture(page,{width:390,height:844});
  const hubDocumentRequests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.isNavigationRequest() && url.origin === origin && url.pathname === '/hubs') {
      hubDocumentRequests.push(url.pathname + url.search);
    }
  });
  await page.route(url => url.origin === origin && url.pathname === '/hubs', async route => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    // Simulate a slow destination so the authenticated session observer can
    // settle while the credential path's document request is still pending.
    await new Promise(resolve => setTimeout(resolve, 1100));
    return route.continue();
  });
  await page.goto(origin+via(intended));
  await assertLogin(page,intended);
  const recovery = page.getByRole('link',{name:'Forgot Password?'});
  await recovery.focus();
  await expect(recovery).toBeFocused();
  await recovery.press('Enter');
  await expect(page).toHaveURL(url => url.pathname === '/password-reset' && url.searchParams.get('next') === intended);
  await page.getByRole('link',{name:'Back to sign in',exact:true}).press('Enter');
  await assertLogin(page,intended);
  expect(writes).toEqual([]);
  await page.getByRole('textbox',{name:'Email'}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(pass);
  await page.getByRole('button',{name:'Login',exact:true}).press('Enter', {noWaitAfter:true});
  await page.waitForURL(url => url.pathname+url.search+url.hash === intended);
  await expect(page.getByRole('heading',{name:'Find your community.'})).toBeVisible();
  expect(writes).toEqual(['login']);
  expect(hubDocumentRequests).toEqual(['/hubs?view=all']);
  expect(await page.evaluate(() => sessionStorage.getItem('ct:return-to'))).toBeNull();
});

test('explicit owner sign-in waits for setup rather than following the public return', async ({ page }) => {
  const writes = await fixture(page,{width:390,height:844},{newOwner:true});
  const hubs = [];
  page.on('request', request => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === '/hubs') hubs.push(request.url());
  });
  await page.route(url => url.origin === origin && url.pathname === '/setup/owner/onboarding',
    route => route.fulfill({contentType:'text/html', body:'<h1>Owner setup handoff fixture</h1>'}));
  await page.goto(origin+via(intended));
  await assertLogin(page,intended);
  await page.getByRole('textbox',{name:'Email'}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(pass);
  const setupRead = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/owner/onboarding/me/'));
  await page.getByRole('button',{name:'Login',exact:true}).press('Enter',{noWaitAfter:true});
  expect((await setupRead).status()).toBe(404);
  await page.waitForURL(url => url.pathname === '/setup/owner/onboarding');
  expect(hubs).toEqual([]);
  expect(writes).toEqual(['login']);
  expect(await page.evaluate(() => sessionStorage.getItem('ct:return-to'))).toBe(intended);
});

test('a failed credential request leaves the public return available for a deliberate retry', async ({ page }) => {
  const writes = await fixture(page,{width:390,height:844},{failFirstLogin:true});
  await page.goto(origin+via(intended));
  await assertLogin(page,intended);
  await page.getByRole('textbox',{name:'Email'}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(pass);
  const signIn = page.getByRole('button',{name:'Login',exact:true});
  await signIn.press('Enter',{noWaitAfter:true});
  await expect(page.getByRole('alert').filter({hasText:'Service is temporarily unavailable'})).toBeVisible();
  await assertLogin(page,intended);
  expect(writes).toEqual(['login']);
  await signIn.press('Enter',{noWaitAfter:true});
  await page.waitForURL(url => url.pathname+url.search+url.hash === intended);
  await expect(page.getByRole('heading',{name:'Find your community.'})).toBeVisible();
  expect(writes).toEqual(['login','login']);
});

test('the warm community alias resumes an already verified session and explicit logout remains intact', async ({ page }) => {
  const writes = await fixture(page,{width:390,height:844},{initiallySignedIn:true});
  await page.goto(origin+via(intended));
  await expect(page).toHaveURL(url => url.pathname+url.search+url.hash === intended);
  await expect(page.getByRole('heading',{name:'Find your community.'})).toBeVisible();
  const disclosure = page.locator('.ct-account-menu summary').filter({hasText:'Avery'});
  await disclosure.press('Enter');
  await page.getByRole('button',{name:'Log out',exact:true}).press('Enter');
  await expect(disclosure).toHaveCount(0);
  await expect.poll(() => writes.slice()).toEqual(['logout']);
  await page.goto(origin+via(intended));
  await assertLogin(page,intended);
});

test('the warm community alias retains required mobile verification after a recent redirect', async ({ page }) => {
  const writes = await fixture(page,{width:390,height:844},{initiallySignedIn:true,verified:false});
  await page.addInitScript(() => sessionStorage.setItem('ct:last-login-redirect', String(Date.now())));
  await page.goto(origin+via(intended));
  await expect(page).toHaveURL(url => url.pathname === '/mobile-verify');
  await expect(page.getByRole('heading',{name:'Verify your mobile'})).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('ct:return-to'))).toBe(intended);
  expect(writes).toEqual([]);
});

test('the community alias without a return path opens canonical login for the hubs', async ({ page }) => {
  const writes = await fixture(page,{width:390,height:844});
  await page.goto(origin+'/community/sign-in');
  await assertLogin(page,'/hubs');
  expect(writes).toEqual([]);
});
