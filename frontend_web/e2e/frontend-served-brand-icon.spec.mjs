import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.CT_RUN_SERVED_BRAND_ICON !== '1', 'Requires isolated production Next and Vite builds');
const baseline = process.env.CT_BRAND_ICON_BASELINE === '1';
const next = 'http://127.0.0.1:5491';
const vite = 'http://127.0.0.1:5492';
const proofPath = '/dashboard/explorer/overview';
const hash = '06a16252d195a2bbb588ecb81b4bc04727b7ebabddcc9443e71ebea4c2fb0c07';
const asset = '/assets/brand/chemisttasker-symbol.06a16252.svg';
const compat = '/favicon.ico?v=e7e493c6';
const icoHash = 'e7e493c6b5bb48aed10da290ad451d9e71b42c32b1079c8fa14aa71023b49506';
const oldViteIcon = '/images/ChatGPT Image Jan 18, 2026, 08_14_43 PM.png';
const sha256 = body => createHash('sha256').update(body).digest('hex');

async function links(page, html) {
  return page.evaluate(source => [...new DOMParser().parseFromString(source, 'text/html').head.querySelectorAll('link[rel=icon]')]
    .map(node => ({ href: node.getAttribute('href'), sizes: node.getAttribute('sizes'), type: node.getAttribute('type') })), html);
}
const expected = [
  { href: compat, sizes: '16x16 32x32', type: 'image/x-icon' },
  { href: asset, sizes: 'any', type: 'image/svg+xml' },
];

test('public Next documents advertise the compact original mark and serve the conventional fallback', async ({ page, request }) => {
  for (const path of ['/', '/pricing', '/login']) {
    const response = await request.get(next + path);
    expect(response.status()).toBe(200);
    expect(await links(page, await response.text())).toEqual(baseline ? [] : expected);
  }
  const legacy = await request.get(next + '/favicon.ico');
  expect(legacy.status()).toBe(baseline ? 404 : 200);
  if (!baseline) expect(sha256(await legacy.body())).toBe(icoHash);
});

test('the actual Vite document links the same mark directly and behind the real Next rewrite', async ({ page, request }) => {
  for (const origin of [vite, next]) {
    const response = await request.get(origin + proofPath);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('id="root"');
    expect(await links(page, html)).toEqual(baseline
      ? [{ href: oldViteIcon, sizes: null, type: 'image/png' }]
      : expected);
  }
  if (baseline) {
    const oldImage = await request.get(vite + new URL(oldViteIcon, vite).pathname);
    expect(oldImage.status()).toBe(200);
    expect(oldImage.headers()['content-type']).toMatch(/^image\/png/i);
    expect((await oldImage.body()).byteLength).toBe(1390595);
  }
});

test('both public asset paths serve identical original symbol bytes and real 16/32px ICO frames', async ({ request }) => {
  test.skip(baseline, 'The new candidate assets do not exist at baseline');
  for (const origin of [next, vite]) {
    const svg = await request.get(origin + asset);
    expect(svg.status()).toBe(200);
    expect(svg.headers()['content-type']).toMatch(/^image\/svg\+xml/i);
    const symbol = await svg.body();
    expect(sha256(symbol)).toBe(hash);
    expect(symbol.byteLength).toBe(1127);
    const fallback = await request.get(origin + compat);
    expect(fallback.status()).toBe(200);
    expect(fallback.headers()['content-type']).toMatch(/^image\/(?:x-icon|vnd\.microsoft\.icon)/i);
    const ico = await fallback.body();
    expect(sha256(ico)).toBe(icoHash);
    expect(ico.byteLength).toBe(2211);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    expect([[ico[6], ico[7]], [ico[22], ico[23]]]).toEqual([[16, 16], [32, 32]]);
  }
});

for (const width of [390, 1440]) {
  test(`healthy public artwork and pricing remain visible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === next && !url.pathname.startsWith('/api/') && route.request().method() === 'GET'
        ? route.continue() : route.abort();
    });
    await page.routeWebSocket('**/*', socket => socket.close());
    for (const path of ['/', '/pricing']) {
      const doc = await page.goto(next + path);
      expect(doc.status()).toBe(200);
      if (path === '/') {
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const loaded = await page.locator('.hero-visual img').evaluateAll(async images => {
          await Promise.all(images.map(img => { img.loading = 'eager'; return img.decode(); }));
          return images.length === 2 && images.every(img => img.naturalWidth > 0);
        });
        expect(loaded).toBe(true);
      } else {
        await expect(page.getByRole('heading', { name: 'Pay as you go', exact: true })).toBeVisible();
      }
      await page.evaluate(() => document.fonts.ready);
      const dir = process.env.CT_BRAND_ICON_EVIDENCE_DIR;
      if (dir) {
        await mkdir(dir, { recursive: true });
        await page.screenshot({ path: join(dir, `${path === '/' ? 'home' : 'pricing'}-${width}.png`),
          fullPage: path !== '/', animations: 'disabled' });
      }
    }
  });
}
