import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test.use({ timezoneId: 'UTC', reducedMotion: 'reduce' });

const destination = [
  ['/onboarding/otherstaff', 'otherstaff', false, 320, 1.4],
  ['/dashboard/otherstaff/onboarding', 'otherstaff', true, 390, 1],
  ['/onboarding/pharmacist', 'pharmacist', false, 390, 1],
];

for (const [entry, role, embedded, width, scale] of destination) {
  test(`${entry} reads its own profile and keeps skills usable without saving`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL);
    if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Worker setup fixture requires loopback.');
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
    await page.routeWebSocket('**/*', socket => socket.close());
    if (scale !== 1) await page.addInitScript(size => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${size * 100}%`; });
    }, scale);

    const path = `/api/v1/${role}/onboarding/me/`;
    const profile = {
      role_type: role === 'otherstaff' ? 'TECHNICIAN' : 'PHARMACIST',
      verification: { verified: true, missing: [], badges: [] },
      progress_percent: 63, skills: [], years_experience: '1-2',
    };
    const reads = [];
    const disallowed = [];
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await installApiFixture(page, roleUsers[role], async (route, request) => {
      const { method, path: current, url } = request;
      // Inert session bootstrap from the existing fixture, never a real service call.
      if (method === 'POST' && current === '/api/v1/users/token/refresh/') return undefined;
      if (method !== 'GET') {
        if (!/\/(?:csrf|ws-ticket)\/$/.test(current)) disallowed.push([method, current]);
        return json(route, {}, 405);
      }
      if (current === '/api/v1/users/ws-ticket/') return json(route, {}, 403);
      if (current === path) {
        reads.push([method, current, url.search, route.request().postData()]);
        await hold;
        return json(route, profile);
      }
      if (/\/onboarding\/me\/$|\/(?:otp|payment|provider|ahpra|identity-verification)\//i.test(current)) {
        disallowed.push([method, current]);
        return json(route, {}, 400);
      }
      return undefined;
    });
    await page.route(url => url.origin !== origin.origin, route => route.abort('blockedbyclient'));

    try {
      await page.goto(`${entry}?step=skills`);
      await expect(page.getByText('Verifying account registration…', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Your profile', exact: true })).toHaveCount(0);
      const search = page.getByRole('textbox', { name: 'Search skills or software', exact: true });
      await expect(search).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Your profile is verified', exact: true })).toHaveCount(0);
      await expect.poll(() => reads.length).toBeGreaterThan(0);
      release();

      await expect(search).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Your profile', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Your profile is verified', exact: true })).toBeVisible();
      await expect(page.getByRole('progressbar', { name: 'Profile details 63% complete', exact: true })).toBeVisible();
      const roleHint = role === 'otherstaff' ? /Pharmacy team · Dispensary Technician\./i : /Pharmacist\. Verify your mobile/;
      await expect(page.getByText(roleHint)).toBeVisible();
      const shellMenu = page.getByRole('button', { name: 'Open dashboard navigation', exact: true });
      if (embedded) await expect(shellMenu).toBeVisible();
      else await expect(shellMenu).toHaveCount(0);

      const initialReads = reads.length;
      await search.focus();
      await expect(search).toBeFocused();
      await search.pressSequentially('unmatched synthetic term');
      await expect(page.getByText('Nothing matches “unmatched synthetic term”.', { exact: false })).toBeVisible();
      await search.clear();
      await expect(page.getByRole('tablist', { name: 'Skill categories' })).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === entry && url.searchParams.get('step') === 'skills');
      expect(reads.length).toBe(initialReads);
      expect(reads).toEqual(Array.from({ length: reads.length }, () => ['GET', path, '', null]));
      expect(disallowed).toEqual([]);
    } finally {
      release();
    }
  });
}
