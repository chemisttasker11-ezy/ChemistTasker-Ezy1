import { expect, test } from '@playwright/test';

const origin = process.env.CT_LANDING_VISUAL_ORIGIN;
test.skip(!origin, 'Requires an isolated production Next build');

for (const [width, scale] of [[320, 2], [800, 1], [1440, 1]]) {
  test(`landing page keeps its navy footer and separate teal escalation demo at ${width}px / ${scale * 100}%`, async ({ page }) => {
    expect(new URL(origin).hostname).toBe('127.0.0.1');
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await page.route('**/*', route => {
      const request = route.request();
      return new URL(request.url()).origin === origin && ['GET', 'HEAD'].includes(request.method())
        ? route.continue() : route.abort();
    });
    await page.routeWebSocket('**/*', socket => socket.close());
    await page.goto(origin);
    const headline = page.getByRole('heading', { level: 1, name: /Locum shifts\./ });
    await expect(headline).toBeVisible();
    if (scale === 2) await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.hero-visual img')).toHaveCount(2);
    expect(await headline.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    const escalation = page.locator('#escalation');
    await expect(escalation).toHaveCSS('background-color', 'rgb(233, 246, 252)');
    await expect(escalation.locator('.tier-stage')).toHaveCSS('background-color', 'rgb(252, 252, 255)');
    await expect(page.locator('.mobile-app-promo')).toHaveCSS('background-image', /linear-gradient.*rgb\(241, 232, 251\)/);
    await expect(escalation.getByRole('button', { name: 'Play explanation' })).toBeVisible();
    const lastTier = escalation.getByRole('button', { name: /Public Pool/ });
    await lastTier.focus();
    await page.keyboard.press('Enter');
    await expect(lastTier).toHaveAttribute('aria-pressed', 'true');
    await expect(escalation.getByRole('heading', { name: 'Open up the possibilities.' })).toBeVisible();

    const footer = page.locator('footer');
    await expect(footer).toHaveCSS('background-color', 'rgb(7, 21, 47)');
    await expect(footer).toHaveCSS('width', `${width}px`);
    const pricing = footer.getByRole('link', { name: 'Pricing', exact: true });
    await pricing.focus();
    await expect(pricing).toHaveCSS('outline-width', '3px');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${origin}/pricing`);
    await expect(page.locator('footer')).toHaveCSS('background-color', 'rgb(7, 21, 47)');
  });
}
