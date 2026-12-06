import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Use only the isolated local Next site with its local dashboard preview');

const invitationsPath = '/dashboard/admin-invitations';
const signInPath = `/login?${new URLSearchParams({ next: invitationsPath })}`;
const signedInUser = { ...roleUsers.otherstaff, memberships: [], admin_assignments: [], is_otp_verified: true };
const pendingInvitation = {
  id: 301, membership_id: 302, pharmacy_name: 'Fixture Community Pharmacy',
  admin_level: 'ROSTER_MANAGER', membership_status: 'PENDING',
};

async function fixture(page, { authenticated = false, pending = false, viewport } = {}) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN ?? 'http://127.0.0.1:43979').origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('The invitation fixture requires a loopback server');
  if (viewport) await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let signedIn = authenticated;
  const actions = [];
  const inviteReads = [];
  await installApiFixture(page, signedInUser, (route, { path, method }) => {
    const ep = path.replace(/^\/api\/(?:v1|platform)/, '');
    if (ep === '/users/me/' || path === '/api/v1/auth/session') {
      return signedIn ? json(route, signedInUser) : json(route, { detail: 'No synthetic session' }, 401);
    }
    if (ep === '/users/token/refresh/') {
      return signedIn ? json(route, { access: 'synthetic-access' }) : json(route, { detail: 'No synthetic session' }, 401);
    }
    if (ep === '/users/login/' && method === 'POST') {
      actions.push(ep);
      signedIn = true;
      return json(route, { access: 'synthetic-access', user: signedInUser });
    }
    if (!['GET', 'HEAD'].includes(method)) {
      actions.push(`unexpected:${ep}`);
      return json(route, { detail: 'Synthetic invitation mutations are blocked' }, 405);
    }
    if (ep === '/marketplace/me/listing-options/') {
      return signedIn ? json(route, { role_code: signedInUser.role, eligible_pharmacies: [], role_guidance: [] })
        : json(route, { detail: 'Sign-in required' }, 401);
    }
    if (ep === '/my-memberships/') {
      return signedIn ? json(route, pending ? [{
        id: pendingInvitation.membership_id,
        role: 'OTHER_STAFF',
        employment_type: 'FULL_TIME',
        status: 'PENDING',
        created_at: '2026-11-24T00:00:00Z',
        pharmacy_detail: { id: 303, name: pendingInvitation.pharmacy_name },
      }] : []) : json(route, { detail: 'Sign-in required' }, 401);
    }
    if (ep === '/pharmacy-admins/my-pending-invitations/') {
      inviteReads.push(ep);
      return signedIn ? json(route, pending ? [pendingInvitation] : []) : json(route, { detail: 'Sign-in required' }, 401);
    }
    return undefined;
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  return { origin, actions, inviteReads };
}

async function selectManager(page) {
  await page.goto('/');
  const workspaces = page.locator('#workspaces');
  const manager = workspaces.getByRole('button', { name: 'Show Pharmacy Manager benefits' });
  await manager.press('Enter');
  await expect(manager).toHaveAttribute('aria-pressed', 'true');
  const panel = workspaces.locator('.role-panel');
  await expect(panel).toContainText('Manager access comes from your pharmacy owner’s invitation.');
  await expect(panel).toContainText('Ask your pharmacy owner to send one to the email you use for ChemistTasker.');
  await expect(panel.getByRole('link', { name: /create.*account/i })).toHaveCount(0);
  return panel;
}

async function captureReview(page, panel, testInfo, label, scope = '#workspaces .role-copy') {
  const width = page.viewportSize().width;
  const evidenceDir = process.env.CT_MANAGER_HANDOFF_EVIDENCE_DIR;
  if (evidenceDir) {
    await page.evaluate(() => document.fonts.ready);
    await panel.screenshot({ path: `${evidenceDir}/after-${label}-${width}.png` });
  }
  // Verify the changed content and its controls fit; the unchanged signed-in
  // global nav has a separate pre-existing overflow at 390px.
  expect(await panel.evaluate(node => {
    const bounds = [node, ...node.querySelectorAll('a, button')].map(item => item.getBoundingClientRect());
    return bounds.every(rect => rect.left >= 0 && rect.right <= window.innerWidth);
  })).toBe(true);
  if (label === 'signed-out') expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const violations = await page.evaluate(async scope => {
      const { violations } = await window.axe.run(scope, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
      return violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) }));
    }, scope);
    await testInfo.attach(`manager-${label}-axe`, { body: JSON.stringify(violations), contentType: 'application/json' });
    expect(violations).toEqual([]);
  }
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 960 }]) {
  test(`a signed-out invitee can review the pending invitation after signing in at ${viewport.width}px`, async ({ page }, testInfo) => {
    const { actions, inviteReads } = await fixture(page, { viewport, pending: true });
    const panel = await selectManager(page);
    const check = panel.getByRole('link', { name: 'Sign in to check invitations', exact: true });
    await expect(check).toHaveAttribute('href', signInPath);
    expect((await check.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await captureReview(page, panel, testInfo, 'signed-out');
    await check.press('Enter');
    await expect(page).toHaveURL(url => url.pathname + url.search === signInPath);
    expect(actions).toEqual([]);
    expect(inviteReads).toEqual([]);

    await page.getByRole('textbox', { name: 'Email' }).fill(signedInUser.email);
    await page.getByLabel('Password', { exact: true }).fill('synthetic-fixture-password');
    const signedIn = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname.endsWith('/users/login/'));
    await page.getByRole('button', { name: 'Login', exact: true }).press('Enter');
    expect((await signedIn).ok()).toBe(true);
    await expect(page).toHaveURL(url => url.pathname === invitationsPath && !url.search && !url.hash, { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Memberships', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Fixture Community Pharmacy', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept admin access' })).toBeVisible();
    expect(inviteReads.length).toBeGreaterThan(0);
    expect(actions).toEqual(['/users/login/']);
  });

  test(`a signed-in visitor without an invite can check the empty list without gaining access at ${viewport.width}px`, async ({ page }, testInfo) => {
    const { actions } = await fixture(page, { authenticated: true, viewport });
    await page.goto('/');
    const panel = page.locator('#home-main > section').first();
    await expect(panel.getByRole('heading', { name: /^Welcome back/ })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'My dashboard' })).toHaveAttribute('href', '/dashboard');
    await expect(panel.getByRole('link', { name: 'Add marketplace item' })).toHaveAttribute('href', '/marketplace/new');
    const check = panel.getByRole('link', { name: 'Pharmacy invitations', exact: true });
    await expect(check).toHaveAttribute('href', invitationsPath);
    expect((await check.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await captureReview(page, panel, testInfo, 'signed-in', '#home-main > section:first-child');
    await check.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === invitationsPath && !url.search && !url.hash);
    await expect(page.getByText('No memberships yet', { exact: true })).toBeVisible();
    await expect(page.getByText('When a pharmacy owner or admin invites you, the invitation appears here for you to accept.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept admin access' })).toHaveCount(0);
    expect(actions).toEqual([]);
  });
}

test('the direct invitation destination still enforces sign-in before reading invitations', async ({ page }) => {
  const { actions, inviteReads } = await fixture(page, { pending: true });
  await page.goto(invitationsPath);
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === invitationsPath);
  await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
  expect(inviteReads).toEqual([]);
  expect(actions).toEqual([]);
});
