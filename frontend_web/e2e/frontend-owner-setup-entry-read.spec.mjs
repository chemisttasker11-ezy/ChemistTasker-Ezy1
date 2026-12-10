import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord } from './support/reviewFixture.mjs';

const details = '/api/v1/owner/onboarding/me/';
const profile = {
  first_name: 'Taylor', last_name: 'Fixture', username: 'fixture-owner',
  role: 'MANAGER', chain_pharmacy: false, number_of_pharmacies: 1,
};
const navigation = page => page.getByRole('button', { name: 'Open dashboard navigation', exact: true });

test.use({ viewport: { width: 390, height: 930 }, timezoneId: 'UTC', reducedMotion: 'reduce' });

for (const [entry, embedded] of [
  ['/dashboard/owner/onboarding', true],
  ['/onboarding/owner', false],
]) {
  test(`${entry} displays the saved owner profile only after the guarded read settles`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL);
    if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Owner setup fixtures require loopback.');
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
      ? route.fallback() : route.abort('blockedbyclient'));
    await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));

    const facts = { profile: [], excluded: [], writes: [] };
    let releaseRead;
    const heldRead = new Promise(resolve => { releaseRead = resolve; });
    await installApiFixture(page, roleUsers.owner, async (route, { method, path, url }) => {
      // Only the existing in-process fake session is allowed to bootstrap.
      if (method === 'POST' && path === '/api/v1/users/token/refresh/') return undefined;
      if (method !== 'GET') {
        if (!/\/users\/(?:csrf|ws-ticket)\/$/.test(path)) facts.writes.push([method, path]);
        return json(route, {}, 405);
      }
      if (path === '/api/v1/users/ws-ticket/') return json(route, {}, 403);
      if (path === details) {
        facts.profile.push([method, path, url.search, route.request().postData()]);
        await heldRead;
        return json(route, profile);
      }
      if (path === '/api/v1/pharmacies/') return json(route, { results: [pharmacyRecord], next: null, previous: null, count: 1 });
      if (path === '/api/v1/billing/subscription/') return json(route, { active: false, status: 'inactive' });
      if (/\/(?:ahpra|identity-check|identity-verification|otp|register|payment|checkout|provider|pills?[-/]rewards)\//i.test(path)) {
        facts.excluded.push([method, path]);
        return json(route, {}, 400);
      }
      return undefined;
    });
    // Make this last so even URLs containing /api/ cannot bypass the loopback fixture.
    await page.route(url => url.origin !== origin.origin, route => route.abort('blockedbyclient'));

    try {
      await page.goto(entry);
      await expect(page.getByText('Loading…', { exact: true })).toBeVisible();
      const firstName = page.getByRole('textbox', { name: 'First Name', exact: true });
      await expect(firstName).toHaveCount(0);
      await expect.poll(() => facts.profile.length).toBeGreaterThan(0);
      releaseRead();
      await expect(page.getByRole('heading', { name: 'Taylor Fixture', exact: true })).toBeVisible();
      await expect(firstName).toHaveValue('Taylor');
      await expect(firstName).toBeDisabled();
      await expect(page.getByRole('textbox', { name: 'Last Name', exact: true })).toHaveValue('Fixture');
      await expect(page.getByRole('textbox', { name: 'Username', exact: true })).toHaveValue('fixture-owner');
      await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
      await expect(page.getByText('Owner onboarding', { exact: true })).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === entry);
      if (embedded) {
        await expect(navigation(page)).toBeVisible();
        await expect(page.getByRole('button', { name: /^Select pharmacy workspace\. Smoke Pharmacy\./i })).toBeVisible();
      } else {
        await expect(navigation(page)).toHaveCount(0);
      }
      expect(facts.profile).toEqual(Array.from({ length: facts.profile.length }, () => ['GET', details, '', null]));
      expect(facts.excluded).toEqual([]);
      expect(facts.writes).toEqual([]);
    } finally {
      releaseRead();
    }
  });
}
