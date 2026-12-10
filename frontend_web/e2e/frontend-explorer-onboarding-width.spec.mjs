import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const fixture = { government_id: null, progress_percent: 60, verification: { verified: true, missing: [], outstanding: [] } };

async function mount(page, baseURL, width) {
  const { origin } = new URL(baseURL);
  const review = reviewApi();
  const audit = { writes: [], external: [], errors: [] };
  await page.setViewportSize({ width, height: 960 });
  await page.clock.setFixedTime(new Date('2026-12-04T01:00:00Z'));
  await page.addInitScript(() => localStorage.setItem('ct-theme-mode', 'light'));
  page.on('pageerror', error => audit.errors.push(error.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || (url.origin === 'http://127.0.0.1:8000' && url.pathname.startsWith('/api/'))) return route.fallback();
    audit.external.push(url.origin);
    return route.abort();
  });
  await installApiFixture(page, roleUsers.explorer, (route, req) => {
    if (req.method !== 'GET' && !/\/users\/(token\/refresh|ws-ticket)\/$/.test(req.path)) {
      audit.writes.push(req.path);
      return json(route, {}, 405);
    }
    if (req.path === '/api/v1/explorer/onboarding/me/') return json(route, fixture);
    return review(route, req);
  });
  return audit;
}

async function expectNoPan(page, width) {
  const state = await page.evaluate(() => {
    const root = document.scrollingElement;
    const previous = root.scrollLeft;
    root.scrollLeft = 100;
    const current = root.scrollLeft;
    root.scrollLeft = previous;
    return { width: document.documentElement.scrollWidth, before: previous, reached: current };
  });
  expect(state).toEqual({ width, before: 0, reached: 0 });
}

for (const width of [320, 390, 1440]) for (const route of ['/onboarding/explorer', '/dashboard/explorer/onboarding']) {
  test(`Explorer profile ${route} keeps keyboard controls and document within ${width}px`, async ({ page, baseURL }) => {
    const audit = await mount(page, baseURL, width);
    await page.goto(route + '?step=identity');
    const title = page.locator('#onboarding-step-title');
    let current = page.getByRole('region', { name: 'Photo ID', exact: true });
    await expect(current).toBeVisible();
    await expect(current).toHaveAttribute('aria-labelledby', 'onboarding-step-title');
    await expect(current.getByRole('button', { name: 'Submit & Verify' })).toBeEnabled();
    await expect(title).toHaveText('Photo ID');
    if (width < 900) {
      const bounds = await title.boundingBox();
      expect({ width: bounds.width, height: bounds.height }).toEqual({ width: 1, height: 1 });
    } else await expect(current.getByRole('heading', { name: 'Photo ID', level: 2 })).toBeVisible();
    await expectNoPan(page, width);

    const next = current.getByRole('button', { name: 'Next: References', exact: true });
    await expect(next).toBeVisible();
    await next.focus();
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === route && url.searchParams.get('step') === 'referees');
    current = page.getByRole('region', { name: 'References', exact: true });
    await expect(current).toBeVisible();
    await expect(current).toHaveAttribute('aria-labelledby', 'onboarding-step-title');
    await expect(title).toHaveText('References');
    await expectNoPan(page, width);
    const back = current.getByRole('button', { name: 'Back', exact: true });
    await back.focus();
    await expect(back).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(url => url.pathname === route && url.searchParams.get('step') === 'identity');
    await expect(page.getByRole('region', { name: 'Photo ID', exact: true }).getByRole('button', { name: 'Submit & Verify' })).toBeEnabled();
    await expectNoPan(page, width);
    expect(audit).toEqual({ writes: [], external: [], errors: [] });
  });
}
