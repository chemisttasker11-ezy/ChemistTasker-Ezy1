import { expect, test } from '@playwright/test';

const origin = process.env.CT_LANDING_VISUAL_ORIGIN;
test.skip(!origin, 'Requires a local Next server');

for (const [width, scale] of [[320, 2], [390, 1], [800, 1], [1440, 1]]) {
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
    // Next uses its local development socket to finish loading the page.
    await page.routeWebSocket(
      url => url.host !== new URL(origin).host || url.pathname !== '/_next/hmr',
      socket => socket.close(),
    );
    await page.goto(origin);
    const headline = page.getByRole('heading', { level: 1, name: /Locum shifts\./ });
    await expect(headline).toBeVisible();
    if (scale === 2) await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.hero-visual img')).toHaveCount(2);
    expect(await headline.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 390) {
      const labels = page.locator('.staff-persona-role, .public-board-label, .public-filter-row > span, .week-row span, .task-row .status');
      for (const label of await labels.all()) {
        expect(parseFloat(await label.evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      }
      await expect(page.locator('.staff-persona[data-distance="1"]').first()).toHaveCSS('opacity', '1');
    }

    const escalation = page.locator('#escalation');
    await expect(escalation).toHaveCSS('background-color', 'rgb(233, 246, 252)');
    await expect(escalation.locator('.tier-stage')).toHaveCSS('background-color', 'rgb(252, 252, 255)');
    await expect(page.locator('.mobile-app-promo')).toHaveCSS('background-image', /linear-gradient.*rgb\(241, 232, 251\)/);
    await expect(escalation.getByRole('button', { name: 'Play explanation' })).toBeVisible();
    const networkLabel = escalation.locator('.network-label').first();
    if (width <= 600) await expect(networkLabel).toBeHidden();
    else await expect(networkLabel).toBeVisible();
    // Hard-code neither tier fills nor foreground colours: future brand shades
    // can change as long as the actual rendered pairs keep their contrast.
    const tiers = escalation.locator('.tier-route button');
    await expect(tiers).toHaveCount(5);
    for (const tier of await tiers.all()) {
      await tier.focus();
      await page.keyboard.press('Enter');
      await expect(tier).toHaveAttribute('aria-pressed', 'true');
      const scores = await escalation.evaluate(section => {
        const style = el => getComputedStyle(el);
        const rgb = color => {
          const match = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
          if (!match) throw new Error(`Unexpected opaque RGB colour: ${color}`);
          return match.slice(1).map(Number);
        };
        const luminance = channels => channels.map(c => c / 255)
          .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
          .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
        const contrast = (ink, surface, alpha = 1) => {
          const bg = rgb(surface);
          const fg = rgb(ink).map((c, i) => alpha * c + (1 - alpha) * bg[i]);
          const a = luminance(fg), b = luminance(bg);
          return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        };
        const stage = section.querySelector('.tier-stage');
        // The current radial gradient blends opaque colour to transparent.
        // Check both ends, not just the solid fallback background.
        const stageSurfaces = [style(stage).backgroundColor, ...style(stage).backgroundImage.matchAll(/rgb\(\d+, \d+, \d+\)/g)].map(String);
        const onStage = (ink, alpha) => Math.min(...stageSurfaces.map(bg => contrast(ink, bg, alpha)));
        const panel = section.querySelector('.tier-sidebar');
        const active = panel.querySelector('[aria-pressed="true"]');
        const quiet = panel.querySelector('[aria-pressed="false"]');
        const badge = stage.querySelector('.network-cluster.is-current .network-invitation');
        const opacity = el => {
          let alpha = 1;
          for (; el && el !== section; el = el.parentElement) alpha *= Number(style(el).opacity);
          return alpha;
        };
        const labels = [...stage.querySelectorAll('.network-label')];
        const badgeText = badge.querySelector('text');
        return {
          caption: onStage(style(stage.querySelector('.tier-caption p')).color),
          legend: onStage(style(stage.querySelector('.network-legend')).color),
          labels: Math.min(...labels.map(label => onStage(style(label).fill, opacity(label) * Number(style(label).fillOpacity)))),
          invitation: contrast(style(badgeText).fill, style(badge.querySelector('rect')).fill, opacity(badgeText) * Number(style(badgeText).fillOpacity)),
          selectedDetail: contrast(style(active.querySelector('small')).color, style(active).backgroundColor),
          otherDetail: contrast(style(quiet.querySelector('small')).color, style(panel).backgroundColor),
        };
      });
      for (const [pair, ratio] of Object.entries(scores)) {
        expect(ratio, `${await tier.innerText()}: ${pair} contrast (${ratio.toFixed(2)}:1)`).toBeGreaterThanOrEqual(4.5);
      }
    }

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
    if (width <= 620) {
      for (const link of await page.locator('.public-footer-groups a, .public-footer-bottom a').all()) {
        expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
        expect(parseFloat(await link.evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      }
    }
  });
}
