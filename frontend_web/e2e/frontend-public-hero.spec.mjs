import { test, expect } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Run against the local Next public site');

async function openLanding(page) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN || 'http://127.0.0.1:43979').origin;
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, null, (route, { path }) => {
    if (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/') || path === '/api/v1/auth/session') {
      return json(route, { detail: 'No active account' }, 401);
    }
    return undefined;
  });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
}

for (const viewport of [
  { width: 320, height: 760 },
  { width: 390, height: 844 },
  { width: 960, height: 930 },
  { width: 1440, height: 1000 },
]) {
  test(`landing keeps actionable first-impression content readable at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openLanding(page);
    const hero = page.locator('main > .hero');
    await expect(hero).toHaveCSS('background-image', /radial-gradient.*rgb\(231, 250, 255\).*radial-gradient.*rgb\(252, 239, 252\)/);
    const header = page.locator('header.site-header');
    await expect(header).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.93)');
    await expect(header).toHaveCSS('position', 'sticky');
    const shifts = hero.getByRole('link', { name: 'Find a Shift', exact: true });
    const talent = hero.getByRole('link', { name: 'Find Talent', exact: true });
    await expect(shifts).toHaveAttribute('href', '/shifts/public-board');
    await expect(talent).toHaveAttribute('href', '/talent/public-board');
    await expect(shifts).toBeInViewport({ ratio: 1 });
    await expect(talent).toBeInViewport({ ratio: 1 });

    // One rendered line per phrase at these widths; the text may naturally wrap
    // when enlarged. The heading stays real text, not an image or duplicate.
    const lineHeights = await hero.getByRole('heading', { level: 1 }).evaluate(heading => {
      return [...heading.childNodes].filter(node => node.textContent.trim()).map(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].map(rect => rect.top)).size;
      });
    });
    expect(lineHeights).toEqual([1, 1, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

    const roles = hero.getByRole('navigation', { name: 'Explore ChemistTasker workspaces' });
    const links = roles.getByRole('link');
    await expect(links).toHaveText(['For pharmacy owners', 'Pharmacist', 'Pharmacy team', 'New to pharmacy']);
    const boxes = await links.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()));
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    if (viewport.width <= 390) {
      expect(boxes[0].y).toEqual(boxes[1].y);
      expect(boxes[2].y).toEqual(boxes[3].y);
      expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
    }

    const valueStrip = hero.locator('.value-strip');
    await expect(valueStrip).toContainText('Built around pharmacy work');
    await expect(valueStrip).toContainText('A space for every role');
    const smallestDetail = await valueStrip.locator('strong').evaluateAll(items => Math.min(...items.map(item => parseFloat(getComputedStyle(item).fontSize))));
    expect(smallestDetail).toBeGreaterThanOrEqual(12);

    const figure = hero.getByRole('figure');
    const portraits = figure.getByRole('img');
    await expect(portraits).toHaveCount(2);
    await expect(figure.getByRole('img', { name: 'Pharmacy assistant in a black uniform' })).toHaveAttribute('src', /hero-pharmacy-assistant/);
    const figureCaption = await figure.locator('figcaption').boundingBox();
    expect(figureCaption).not.toBeNull();
    for (const image of await portraits.all()) {
      const portrait = await image.boundingBox();
      expect(figureCaption.y).toBeGreaterThan(portrait.y + portrait.height);
    }

    await talent.focus();
    for (const link of await links.all()) {
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      const outline = await link.evaluate(el => ({ style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth }));
      expect(outline).toEqual({ style: 'solid', width: '2px' });
    }
  });
}
