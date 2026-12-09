import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 320, height: 840 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function intercept(page, baseURL, handle) {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') {
    throw new Error('Session and reference aliases require a disposable loopback build.');
  }
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin.origin) return route.abort('blockedbyclient');
    const respond = (status, json = {}) => route.fulfill({ status, json });
    if (url.pathname.startsWith('/api/')) {
      if (await handle(req, url, respond)) return;
      if (req.method() === 'GET' && url.pathname === '/api/v1/users/csrf/') return respond(200, { csrfToken: 'local-fixture-only' });
      return respond(401);
    }
    return ['GET', 'HEAD'].includes(req.method()) ? route.continue() : route.abort('blockedbyclient');
  });
}

for (const slug of ['owner', 'pharmacist', 'otherstaff', 'explorer', 'organization', 'admin/101']) {
  test(`${slug} logout alias waits on the canonical local request and opens sign in`, async ({ page, baseURL }) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const requests = [];
    await intercept(page, baseURL, async (req, url, respond) => {
      if (req.method() === 'POST') requests.push(url.pathname);
      if (req.method() !== 'POST' || url.pathname !== '/api/v1/users/logout/') return false;
      await held;
      await respond(200);
      return true;
    });
    const path = `/dashboard/${slug}/logout`;
    try {
      await page.goto(path);
      await expect(page.getByRole('status').filter({ hasText: 'Logging out' })).toBeVisible();
      await expect.poll(() => requests.filter(path => path.endsWith('/logout/'))).toEqual(['/api/v1/users/logout/']);
      await expect(page).toHaveURL(new URL(path, baseURL).href);
    } finally { release(); }
    await expect(page).toHaveURL(new URL('/login', baseURL).href);
    await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('');
    expect(requests.filter(path => path.endsWith('/logout/'))).toEqual(['/api/v1/users/logout/']);
    expect(requests.every(path => ['/api/v1/users/logout/', '/api/v1/users/token/refresh/'].includes(path))).toBe(true);
  });
}

for (const [alias, heading, terminal] of [
  ['/referee/questionnaire', 'Reference questionnaire', 'SUBMITTED'],
  ['/onboarding/referee-reject', 'Decline reference request', 'DECLINED'],
]) {
  test(`${alias} retries the same read and shows the existing receipt without submission`, async ({ page, baseURL }) => {
    const key = 'fixture-reference-link', reads = [], writes = [];
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await intercept(page, baseURL, async (req, url, respond) => {
      if (req.method() !== 'GET') writes.push([req.method(), url.pathname]);
      if (req.method() !== 'GET' || url.pathname !== `/api/v1/onboarding/submit-reference/${key}/`) return false;
      reads.push(url.pathname);
      await respond(reads.length === 1 ? 503 : 200, reads.length === 1 ? {} : { state: terminal, candidate_name: 'Fixture candidate', position_applied_for: 'Pharmacist', referee_name: 'Fixture referee' });
      return true;
    });
    await page.goto(`${alias}/${key}`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 4 })).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Retry request', exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('This request has already been answered. No further response is needed.')).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(reads).toEqual(Array(2).fill(`/api/v1/onboarding/submit-reference/${key}/`));
    expect(writes).toEqual([]);
  });
}
