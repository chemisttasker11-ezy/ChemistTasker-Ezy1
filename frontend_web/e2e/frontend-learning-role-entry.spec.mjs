import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { pharmacyRecord, reviewApi } from './support/reviewFixture.mjs';

const articles = '/api/v1/public-hub/articles/';
const options = '/api/v1/marketplace/me/listing-options/';
const baseArticle = {
  slug: 'fixture-first-week', kind: 'blog', topic: 'career', title: 'Fixture pharmacy handover guide',
  id: 42, featured: true, cover_url: '/images/Chemisttasker.png', cover_alt: 'Fixture learning cover',
  read_minutes: 3, published_at: '2027-01-10T04:00:00Z', author_name: 'Fixture editorial',
  excerpt: 'Fictional content for the local learning route check.', comments_open: false, comment_count: 0,
};
const news = { ...baseArticle, id: 43, slug: 'fixture-learning-news', kind: 'news', featured: false,
  cover_url: '', cover_alt: '', title: 'Fixture community pharmacy news' };
const result = rows => ({ results: rows, count: rows.length, next: null, previous: null });

test.use({ viewport: { width: 390, height: 930 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('Learning fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

for (const [role, code, label, pathway] of [
  ['owner', 'OWNER', 'Owner', 'Business, leadership and pharmacy operations'],
  ['pharmacist', 'PHARMACIST', 'Pharmacist', 'Clinical practice, career and professional development'],
  ['explorer', 'EXPLORER', 'Explorer', 'Career discovery and pharmacy pathways'],
  ['organization', 'ORG_ADMIN', 'Organisation administrator', null],
  ['otherstaff', 'TECHNICIAN', 'Technician', 'Dispensary workflow and workplace development'],
]) {
  test(`${role} opens its read-only Learning library directly`, async ({ page, baseURL }, testInfo) => {
    const localOrigin = new URL(baseURL).origin;
    const reads = { articles: [], options: [], external: [], writes: [], excluded: [] };
    const fallback = reviewApi();
    const featured = { ...baseArticle, cover_url: localOrigin + baseArticle.cover_url };
    let available = role !== 'pharmacist';
    await installApiFixture(page, roleUsers[role], (route, request) => {
      const { method, path, url } = request;
      // This fixture's only non-GET response is the existing fake session bootstrap.
      if (method === 'POST' && path === '/api/v1/users/token/refresh/') return undefined;
      if (method !== 'GET') {
        if (!/\/users\/(?:csrf|ws-ticket)\/$/.test(path)) reads.writes.push([method, path]);
        return json(route, {}, 405);
      }
      if (path === '/api/v1/users/ws-ticket/') return json(route, {}, 403);
      if (path === '/api/v1/pharmacies/') return json(route, result([{ ...pharmacyRecord, organization: 301 }]));
      if (path === '/api/v1/owner/onboarding/me/') return json(route, { role: 'MANAGER' });
      if (path === articles) {
        reads.articles.push([method, Object.fromEntries(url.searchParams)]);
        if (!available) return json(route, { detail: 'Synthetic article diagnostic' }, 503);
        return json(route, result(role === 'explorer' ? [] : role === 'organization' ? [featured, news] : [featured]));
      }
      if (path === options) {
        reads.options.push([method, url.search]);
        return json(route, { role_code: code, role_label: label });
      }
      if (/\/(?:ahpra|rating|enroll|contact|checkout|provider)\//i.test(path) || path.startsWith(articles)) {
        reads.excluded.push([method, path]);
        return json(route, {}, 400);
      }
      return fallback(route, request);
    });
    await page.route(url => url.origin !== localOrigin, route => {
      reads.external.push(new URL(route.request().url()).origin);
      return route.abort('blockedbyclient');
    });

    const entry = `/dashboard/${role}/learning`;
    await page.goto(entry);
    await expect(page.getByRole('heading', { name: 'Learning materials', exact: true })).toBeVisible();
    if (pathway) {
      await expect(page.getByText(`Your pathway as ${label}`, { exact: true })).toBeVisible();
      await expect(page.getByText(pathway, { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText(/^Your pathway/)).toHaveCount(0);
    }
    if (role === 'pharmacist') {
      await expect(page.getByRole('heading', { name: "Learning resources can't load right now", exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'No learning resources yet', exact: true })).toHaveCount(0);
      await expect(page.getByText('Synthetic article diagnostic')).toHaveCount(0);
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      await retry.focus();
      await expect(retry).toBeFocused();
      available = true;
      await page.keyboard.press('Enter');
    }
    if (role === 'explorer') {
      await expect(page.getByRole('heading', { name: 'No learning resources yet', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Browse community hubs', exact: true })).toBeVisible();
    } else {
      const card = page.getByRole('link', { name: /Fixture pharmacy handover guide/ });
      await expect(card).toBeVisible();
      await expect(card.getByText('Featured', { exact: true })).toBeVisible();
      const artwork = card.getByRole('img', { name: 'Fixture learning cover', exact: true });
      await expect(artwork).toBeVisible();
      await expect.poll(() => artwork.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
      if (role === 'owner') await card.screenshot({ path: testInfo.outputPath('featured-learning-card.png'), animations: 'disabled' });
      if (role === 'otherstaff') {
        const search = page.getByRole('textbox', { name: 'Search learning resources', exact: true });
        await search.fill('fixture editorial');
        await expect(card).toBeVisible();
        await expect(card.getByText('Featured', { exact: true })).toHaveCount(0);
        await search.fill('');
        await expect(card.getByText('Featured', { exact: true })).toBeVisible();
      }
      if (role === 'organization') {
        const type = page.getByRole('group', { name: 'Resource type' });
        await type.getByRole('button', { name: 'News (1)', exact: true }).press('Enter');
        await expect(page.getByRole('heading', { name: news.title, exact: true })).toBeVisible();
        await expect(card).toHaveCount(0);
        await page.getByRole('textbox', { name: 'Search learning resources', exact: true }).fill('nothing matches this fixture');
        await expect(page.getByRole('heading', { name: 'No resources match', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Clear filters', exact: true }).press('Enter');
        await expect(card).toBeVisible();
      }
    }
    await expect(page).toHaveURL(url => url.pathname === entry);
    expect(reads.articles).toEqual(Array.from({ length: role === 'pharmacist' ? 2 : 1 }, () => ['GET', { topic: 'career' }]));
    expect(reads.options).toEqual([['GET', '']]);
    expect(reads.excluded).toEqual([]);
    expect(reads.writes).toEqual([]);
    expect(reads.external).toEqual([]);
  });
}
