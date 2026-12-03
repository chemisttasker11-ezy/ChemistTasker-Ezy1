import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

// Both shift boards share the same five-tab control; at 390px each tab must remain legible.
for (const area of ['public', 'community']) {
  test(`${area} shift list tabs fit without overlap on narrow phones`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 960 });
    await installApiFixture(page, roleUsers.pharmacist, reviewApi());
    await page.goto(`/dashboard/pharmacist/shifts/${area}`);
    const tabs = page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab');
    await expect(tabs).toHaveCount(5);
    const rectangles = await tabs.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
        scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
    }));
    for (const tab of rectangles) {
      expect(tab.scrollWidth, 'Tab text must fit in the cell').toBeLessThanOrEqual(tab.clientWidth + 1);
    }
    for (let i = 0; i < rectangles.length; i++) for (let j = i + 1; j < rectangles.length; j++) {
      const a = rectangles[i], b = rectangles[j];
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(overlapX <= 0 || overlapY <= 0, 'Five navigation tabs must not overlap').toBe(true);
    }
  });
}


test('public worker reviews a newly detected overlap before accepting without a reservation', async ({ page }) => {
  const trace = [];
  // This public-board business test uses a verified locum without an internal pharmacy workspace.
  const worker = { ...roleUsers.pharmacist, memberships: [] };
  const terms = { acceptance_required: false, terms_version: 'test-exact-offer-review' };
  const offer = {
    id: 401, status: 'PENDING', shift: 901, slot: 902, user: worker.id,
    shift_detail: {
      id: 901, role_needed: 'PHARMACIST', visibility: 'PLATFORM', employment_type: 'LOCUM',
      pharmacy_detail: { id: 900, name: 'Fictional Offer Pharmacy' },
      slots: [{ id: 902, date: '2027-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '65.00' }],
    },
  };
  const fallback = reviewApi();
  await installApiFixture(page, worker, async (route, ctx) => {
    const { path, method, url } = ctx;
    if (method === 'GET' && path.endsWith('/shift-offers/')) {
      return json(route, url.searchParams.get('status') === 'PENDING' && !trace.some(item => item.accept)
        ? [{ ...offer, engagement_terms_preview: terms }] : []);
    }
    if (method === 'GET' && path.endsWith('/shift-offers/401/')) {
      trace.push({ review: url.searchParams.get('status') });
      return json(route, { ...offer, engagement_terms_preview: { ...terms, schedule_overlap_warning: true } });
    }
    if (method === 'POST' && path.endsWith('/shift-offers/401/accept/')) {
      trace.push({ accept: route.request().postDataJSON() });
      return json(route, { status: 'ACCEPTED_AWAITING_PAYMENT' });
    }
    return fallback(route, ctx);
  });
  await page.goto('/dashboard/pharmacist/shifts/public?workspace=platform');
  const publicTab = page.getByRole('tab', { name: 'Public', exact: true });
  await expect(publicTab).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/public(?:[?#]|$)/);
  await expect(publicTab).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab', { name: 'Offers' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Review shift engagement terms' });
  await expect(page).toHaveURL(/\/dashboard\/pharmacist\/shifts\/public(?:[?#]|$)/);
  await expect(dialog.getByRole('alert')).toContainText('accept the offer without reserving the shift');
  expect(trace).toEqual([{ review: 'PENDING' }]);
  await dialog.getByRole('button', { name: 'Accept offer', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(trace).toEqual([{ review: 'PENDING' }, { accept: {
    engagement_terms_accepted: false, independent_contractor_status_confirmed: false,
    terms_version: 'test-exact-offer-review',
  } }]);
});

for (const area of ['public', 'community']) {
  test(`${area} browse separates an empty board from filtered results at 390px`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 960 });
    const fallback = reviewApi();
    // A worker with no internal memberships genuinely stays in the public workspace.
    const user = area === 'public' ? { ...roleUsers.pharmacist, memberships: [] } : roleUsers.pharmacist;
    await installApiFixture(page, user, (route, ctx) =>
      /\/(public|community)-shifts\/$/.test(ctx.path)
        ? json(route, { results: [], count: 0, next: null, previous: null })
        : fallback(route, ctx));
    await page.goto(`/dashboard/pharmacist/shifts/${area}`);
    await page.getByRole('tab', { name: area === 'public' ? 'Public' : 'Community', exact: true }).click();
    const empty = page.getByText('No open shifts right now', { exact: true });
    const clear = page.getByRole('button', { name: 'Reset filters', exact: true });
    await expect(empty).toBeVisible();
    await expect(page.getByText('Set your availability and turn on notifications to hear about new shifts.', { exact: true })).toBeVisible();
    await expect(clear).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'pagination navigation' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Open shift filters' }).click();
    const drawer = page.getByRole('dialog', { name: 'Shift filters' });
    await expect(drawer).toBeVisible();
    const confirmedSearch = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname.endsWith(`/${area}-shifts/`) && url.searchParams.get('search') === 'No such suburb';
    }, { timeout: 8_000 });
    await drawer.getByRole('textbox', { name: 'Search shifts' }).fill('No such suburb');
    await drawer.getByRole('button', { name: 'Close shift filters' }).click();
    await confirmedSearch;
    await expect(page.getByText('No shifts match your filters', { exact: true })).toBeVisible();
    await expect(empty).toHaveCount(0);
    await clear.click();
    await expect(empty).toBeVisible();
    await expect(clear).toHaveCount(0);
  });
}

test('community browse hides single-page controls and preserves recovery when a later page disappears', async ({ page }) => {
  let count = 1;
  const fallback = reviewApi();
  await installApiFixture(page, roleUsers.pharmacist, (route, ctx) => {
    if (!ctx.path.endsWith('/community-shifts/')) return fallback(route, ctx);
    const pageNumber = ctx.url.searchParams.get('page');
    const results = pageNumber === '2' ? [] : [{ id: 901, role_needed: 'PHARMACIST', visibility: 'LOCUM_CASUAL',
      employment_type: 'LOCUM', pharmacy_detail: { id: 900, name: 'Fictional Pagination Pharmacy' },
      slots: [{ id: 902, date: '2028-01-15', start_time: '09:00:00', end_time: '15:00:00', rate: '65.00' }],
    }];
    return json(route, { results, count: pageNumber === '2' ? 1 : count, next: null, previous: null });
  });
  const route = '/dashboard/pharmacist/shifts/community';
  const pagination = page.getByRole('navigation', { name: 'pagination navigation' });
  const shift = page.getByText('Fictional Pagination Pharmacy', { exact: true }).first();
  await page.goto(route);
  await expect(shift).toBeVisible();
  await expect(pagination).toHaveCount(0);
  count = 100;
  await page.reload();
  await pagination.getByRole('button', { name: 'Go to page 2', exact: true }).click();
  await expect(page.getByText('No open shifts on this page', { exact: true })).toBeVisible();
  await expect(pagination).toHaveCount(0);
  count = 1;
  await page.getByRole('button', { name: 'Back to first page' }).click();
  await expect(shift).toBeVisible();
  await expect(pagination).toHaveCount(0);
});
