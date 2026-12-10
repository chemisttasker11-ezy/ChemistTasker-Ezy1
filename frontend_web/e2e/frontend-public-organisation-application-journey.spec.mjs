import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Use only the isolated local Next public site');

const organisation = {
  id: 301,
  slug: 'harbourview-pharmacy-group',
  name: 'Harbourview Community Pharmacy Group',
  about: 'An independent pharmacy group supporting neighbourhoods across South East Queensland.',
  cover_image_url: null,
};
const orgPath = '/organization/' + organisation.slug;
const boardPath = '/shifts/public-board?organization=' + organisation.id;
const shift = {
  id: 701,
  role_needed: 'PHARMACIST',
  employment_type: 'LOCUM',
  rate_type: 'FIXED',
  fixed_rate: 65,
  visibility: 'PLATFORM',
  can_apply: true,
  single_user_only: true,
  pharmacy_detail: { id: 710, name: 'Fictional Moreton Bay Pharmacy', suburb: 'Redcliffe', state: 'QLD' },
  slots: [{ id: 711, date: '2099-02-15', start_time: '09:00:00', end_time: '17:00:00', rate: 65 }],
};
const user = { ...roleUsers.pharmacist, memberships: [], verified: true };

for (const width of [320, 1440]) {
  test(`organisation-to-application sign-in returns to the same scoped shifts without submitting at ${width}px`, async ({ page }, testInfo) => {
    const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN || 'http://127.0.0.1:43979').origin;
    expect(new URL(origin).hostname).toBe('127.0.0.1');
    await page.setViewportSize({ width, height: 900 });

    let authenticated = false;
    let interestsAvailable = false;
    const organisationReads = [], boardReads = [], interests = [], writes = [], logins = [];
    await page.routeWebSocket('**/*', socket => socket.close());
    await installApiFixture(page, user, async (route, { path, method, url }) => {
      if (path.endsWith('/users/login/') && method === 'POST') {
        logins.push(route.request().postDataJSON());
        authenticated = true;
        return json(route, { access: 'synthetic-browser-access', user });
      }
      if (path.endsWith('/users/token/refresh/')) {
        return authenticated
          ? json(route, { access: 'synthetic-browser-access' })
          : json(route, { detail: 'No active synthetic session' }, 401);
      }
      if (path.endsWith('/users/me/')) {
        return authenticated ? json(route, user) : json(route, { detail: 'No active synthetic session' }, 401);
      }
      if (path === '/api/auth/session') return json(route, { detail: 'No active synthetic session' }, 401);
      if (method !== 'GET' && method !== 'HEAD') {
        writes.push({ path, method });
        return json(route, { detail: 'Fixture does not submit applications' }, 405);
      }
      if (path.endsWith('/organizations/public/' + organisation.slug + '/')) {
        organisationReads.push(method);
        return json(route, organisation);
      }
      if (path.endsWith('/public-job-board/')) {
        boardReads.push({ organisation: url.searchParams.get('organization'), authenticated });
        return json(route, { count: 1, results: [shift] });
      }
      if (path.endsWith('/shift-interests/')) {
        interests.push({ user: url.searchParams.get('user'), authenticated });
        return interestsAvailable
          ? json(route, { results: [{ id: 801, shift: shift.id, user: user.id }], count: 1, next: null })
          : json(route, { detail: 'Synthetic private application-history diagnostic' }, 503);
      }
    });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());

    await page.goto(origin + orgPath);
    const profile = page.locator('section[aria-labelledby="organisation-title"]');
    await expect(profile.getByRole('heading', { level: 1 })).toHaveText(organisation.name);
    const showShifts = profile.getByRole('link', { name: 'View this organisation’s shifts' });
    await expect(showShifts).toHaveAttribute('href', boardPath);
    await showShifts.press('Enter');
    await expect(page).toHaveURL(origin + boardPath);

    const listing = page.getByRole('heading', { name: shift.pharmacy_detail.name, exact: true });
    const apply = page.getByRole('button', { name: 'Apply Now', exact: true });
    await expect(listing).toBeVisible();
    await apply.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Log in to apply' });
    const signIn = dialog.getByRole('link', { name: 'Log in', exact: true });
    const loginHref = '/login?next=' + encodeURIComponent(boardPath);
    await expect(signIn).toHaveAttribute('href', loginHref);
    await signIn.press('Enter');
    await expect(page).toHaveURL(origin + loginHref);
    expect(interests).toEqual([]);
    expect(writes).toEqual([]);

    await page.getByRole('textbox', { name: 'Email' }).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('synthetic-fixture-password');
    await page.getByRole('button', { name: 'Login', exact: true }).press('Enter');
    await expect(page).toHaveURL(origin + boardPath);

    const recovery = page.getByRole('button', { name: 'Check application status again' });
    await expect(recovery).toBeVisible();
    await expect(listing).toBeVisible();
    await expect(apply).toBeDisabled();
    await expect(page.getByText('Synthetic private application-history diagnostic')).toHaveCount(0);
    expect(writes).toEqual([]);

    interestsAvailable = true;
    await recovery.press('Enter');
    await expect(page.getByRole('group', { name: 'Shift listings' })).toBeFocused();
    await expect(listing).toBeVisible();
    await expect(page.getByRole('button', { name: 'Applied', exact: true })).toBeDisabled();
    await expect(recovery).toHaveCount(0);
    await expect(page).toHaveURL(origin + boardPath);
    expect(organisationReads).toEqual(['GET']);
    expect(boardReads).toEqual([
      { organisation: String(organisation.id), authenticated: false },
      ...Array(2).fill({ organisation: String(organisation.id), authenticated: true }),
    ]);
    expect(interests).toEqual(Array(2).fill({ user: String(user.id), authenticated: true }));
    expect(logins).toHaveLength(1);
    expect(logins[0]).toMatchObject({ email: user.email, password: 'synthetic-fixture-password' });
    expect(writes).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    if (process.env.CT_PUBLIC_ORGANISATION_JOURNEY_VISUAL === '1') {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`restored-board-${width}.png`), animations: 'disabled' });
    }
  });
}
