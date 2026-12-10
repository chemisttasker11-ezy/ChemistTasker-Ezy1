import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const enabled = process.env.CT_RUN_PUBLIC_GENERAL_RECOVERY === '1';
const origin = 'http://127.0.0.1:5413';
const evidence = process.env.CT_GENERAL_RECOVERY_EVIDENCE_DIR;
const axePath = process.env.CT_AXE_SCRIPT;
const marker = 'Synthetic recovery marker: do not render';
const heading = 'Page didn’t load';
const state = { public: false, app: false, reads: [], writes: [] };

test.skip(!enabled, 'Requires the isolated production Next build and test-only fault fixtures');
test.describe.configure({ mode: 'serial' });
let api;
test.beforeAll(async () => {
  api = createServer((req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      state.writes.push(req.method);
      res.writeHead(405).end();
      return;
    }
    const kind = req.url?.slice(1);
    if (kind === 'public' || kind === 'app') {
      state.reads.push(kind);
      res.writeHead(state[kind] ? 503 : 200, { 'cache-control': 'no-store' }).end();
      return;
    }
    res.writeHead(401, { 'content-type': 'application/json' }).end('{}');
  });
  await new Promise((resolve, reject) => api.listen(5414, '127.0.0.1', resolve).once('error', reject));
});
test.afterAll(async () => {
  if (api) await new Promise(resolve => { api.close(resolve); api.closeAllConnections(); });
});
test.beforeEach(async ({ page }) => {
  Object.assign(state, { public: false, app: false, reads: [], writes: [] });
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    if (!['GET', 'HEAD'].includes(route.request().method())) {
      state.writes.push(route.request().method());
      return route.abort();
    }
    return route.continue();
  });
  await page.routeWebSocket('**/*', socket => socket.close());
});
test.afterEach(() => expect(state.writes).toEqual([]));

async function plate(page, name) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter(img => img.loading !== 'lazy').map(img => img.decode().catch(() => {})));
  });
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' });
}

for (const scope of ['public', 'app', 'global']) {
  for (const width of [320, 1440]) {
    test(`${scope} failure recovers safely at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 960 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const kind = scope === 'public' ? 'public' : 'app';
      const url = `${origin}/ct-test-${kind}-recovery?surface=${scope}`;
      if (scope === 'global') {
        await page.addInitScript(() => {
          if (!sessionStorage.getItem('ct:test-root-recovered')) sessionStorage.setItem('ct:test-root-error', '1');
        });
      } else {
        state[kind] = true;
      }
      await page.goto(url);
      const title = page.getByRole('heading', { level: 1, name: heading });
      await expect(title).toBeVisible();
      await expect(title).toBeFocused();
      await expect(page.locator('body')).not.toContainText(marker);
      await expect(page.getByRole('main')).toHaveCount(1);
      if (scope === 'public') {
        await expect(page.locator('.public-site-header')).toBeVisible();
        await expect(page.locator('footer')).toBeVisible();
      } else {
        await expect(page.getByRole('img', { name: 'ChemistTasker', exact: true })).toBeVisible();
      }
      if (scope === 'global') {
        await expect(page).toHaveTitle('Page unavailable | ChemistTasker');
        await expect(page.locator('html')).toHaveAttribute('lang', 'en-AU');
      }
      if (width === 320) await page.addStyleTag({ content: 'html { font-size: 200%; }' });
      const overflows = await page.evaluate(() => [...document.querySelectorAll('body *')].flatMap(el => {
        const bounds = el.getBoundingClientRect();
        return bounds.right > innerWidth + .5 ? [[el.nodeName, String(el.className), Math.round(bounds.right)]] : [];
      }));
      expect(overflows, 'elements extending past the viewport').toEqual([]);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await plate(page, `${scope}-${width}-failure`);
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      const home = page.getByRole('link', { name: 'Back to home', exact: true });
      await expect(home).toHaveAttribute('href', '/');
      await page.keyboard.press('Tab');
      await expect(retry).toBeFocused();
      await expect(retry).toHaveCSS('outline-width', '3px');
      await page.keyboard.press('Tab');
      await expect(home).toBeFocused();
      await expect(home).toHaveCSS('outline-width', '3px');
      for (const control of [retry, home]) {
        await control.scrollIntoViewIfNeeded();
        const bounds = await control.boundingBox();
        expect(bounds.height).toBeGreaterThanOrEqual(44);
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        const unobscured = await control.evaluate(el => {
          const box = el.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return hit !== null && el.contains(hit);
        });
        expect(unobscured, 'the visible control must not sit beneath the sticky header').toBe(true);
      }
      if (axePath) {
        await page.addScriptTag({ path: axePath });
        const violations = await page.evaluate(async () =>
          (await window.axe.run('#site-error-title, #site-error-title + p, #site-error-title + p + div')).violations.map(v => v.id));
        expect(violations).toEqual([]);
      }
      await plate(page, `${scope}-${width}-focused`);
      const prior = state.reads.filter(key => key === kind).length;
      if (scope === 'global') {
        await page.evaluate(() => {
          sessionStorage.setItem('ct:test-root-recovered', '1');
          sessionStorage.removeItem('ct:test-root-error');
        });
      } else {
        state[kind] = false;
      }
      await page.keyboard.press('Shift+Tab');
      await expect(retry).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Recovery fixture loaded' })).toBeVisible();
      await expect(page).toHaveURL(url);
      expect(state.reads.filter(key => key === kind).length).toBe(prior + 1);
    });
  }
}

test('home escape works even while the public segment remains unavailable', async ({ page }) => {
  state.public = true;
  await page.goto(origin + '/ct-test-public-recovery');
  await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  await page.getByRole('link', { name: 'Back to home', exact: true }).click();
  await expect(page).toHaveURL(origin + '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(state.reads).toEqual(['public']);
});
