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
      expect(await labels.count()).toBeGreaterThan(9);
      for (const label of await labels.all()) {
        expect(parseFloat(await label.evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      }
      await expect(page.locator('.staff-persona[aria-pressed="false"] .staff-persona-role').first()).toHaveCSS('opacity', '1');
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

for (const width of [320, 390, 720, 1440]) {
  test(`workspaces stay next to the centred role chooser at ${width}px`, async ({ page }) => {
    expect(new URL(origin).hostname).toBe('127.0.0.1');
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await page.route('**/*', route => {
      const request = route.request();
      return new URL(request.url()).origin === origin && ['GET', 'HEAD'].includes(request.method())
        ? route.continue() : route.abort();
    });
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const section = page.locator('#workspaces');
    const roleRail = section.getByRole('group', { name: 'Choose your role' });
    const buttons = roleRail.getByRole('button');
    const panel = section.locator('#staff-workspace');
    const labels = await buttons.allTextContents();
    expect(labels).toHaveLength(9);
    expect(labels[4]).toBe('Pharmacy Owner');
    await expect(buttons.nth(4)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('.staff-persona-current')).toHaveText('Pharmacy Owner');
    await expect(section.getByRole('button', { name: 'Pause rotation' })).toBeHidden();

    const layout = await section.evaluate(el => {
      const box = selector => el.querySelector(selector).getBoundingClientRect();
      return {
        title: box('.persona-heading').bottom,
        portrait: box('.pharmacy-team-portrait').top,
        gap: box('#staff-workspace').top - box('.staff-persona-rail').bottom,
      };
    });
    expect(layout.title).toBeLessThan(layout.portrait);
    expect(layout.gap).toBeGreaterThanOrEqual(0);
    expect(layout.gap).toBeLessThan(24);

    for (const [index, key, step] of [[3, 'Enter', 1], [8, 'Space', -1]]) {
      const current = roleRail.getByRole('button', { name: `Show ${labels[index]} benefits` });
      await current.focus();
      await page.keyboard.press(key);
      await expect(current).toBeFocused();
      await expect(current).toHaveCSS('outline-width', '3px');
      await expect(current).toHaveAttribute('aria-pressed', 'true');
      await expect(roleRail.locator('button[aria-pressed=true]')).toHaveCount(1);
      await expect(panel.locator('.staff-persona-current')).toHaveText(labels[index]);
      expect((await buttons.allTextContents()).sort()).toEqual([...labels].sort());
      await expect(buttons.nth(4)).toHaveText(labels[index]);
      const frames = await current.evaluate(button => {
        const rail = button.parentElement;
        const selected = button.getBoundingClientRect();
        const region = rail.getBoundingClientRect();
        return {
          centerOffset: Math.abs(selected.left + selected.width / 2 - region.left - region.width / 2),
          selectedHeight: button.querySelector('.staff-persona-figure').getBoundingClientRect().height,
          otherHeight: rail.querySelector('[aria-pressed=false] .staff-persona-figure').getBoundingClientRect().height,
          running: rail.getAnimations({ subtree: true }).length,
        };
      });
      expect(frames.centerOffset).toBeLessThan(2);
      expect(frames.selectedHeight).toBeGreaterThan(frames.otherHeight * 1.5);
      expect(frames.selectedHeight).toBeGreaterThanOrEqual(width <= 620 ? 236 : width <= 980 ? 270 : 290);
      expect(frames.running).toBe(0);
      await page.keyboard.press(step === -1 ? 'Shift+Tab' : 'Tab');
      await expect(roleRail.getByRole('button', {
        name: `Show ${labels[(index + step + labels.length) % labels.length]} benefits`,
      })).toBeFocused();
    }

    await page.addStyleTag({ content: `
      .landing-main * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
      .landing-main p { margin-bottom: 2em !important; }
    ` });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const width of [390, 1440]) {
  test(`a new portrait slides and grows into the centre at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin);
    const rail = page.getByRole('group', { name: 'Choose your role' });
    const next = rail.getByRole('button', { name: 'Show Dispensary Technician benefits' });
    await next.scrollIntoViewIfNeeded();
    const transformations = await next.evaluate(button => new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (button.getAttribute('aria-pressed') !== 'true') return;
        observer.disconnect();
        resolve(button.getAnimations({ subtree: true }).flatMap(animation =>
          animation.effect?.getKeyframes().flatMap(frame => frame.transform || []) || []));
      });
      observer.observe(button, { attributes: true, attributeFilter: ['aria-pressed'] });
      button.click();
    }));
    expect(transformations.some(frame => frame.startsWith('translateX('))).toBe(true);
    expect(transformations.some(frame => /^scale\(0\./.test(frame))).toBe(true);
    await expect(rail.getByRole('button').nth(4)).toHaveText('Dispensary Technician');
    await expect(page.locator('#staff-workspace .staff-persona-current')).toHaveText('Dispensary Technician');
  });
}

for (const width of [390, 1440]) {
  test(`role rotation starts with Pharmacy Owner and waits for the viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin);
    const section = page.locator('#workspaces');
    const rail = section.getByRole('group', { name: 'Choose your role' });
    const active = rail.locator('[aria-pressed="true"]');
    const panel = section.locator('.staff-persona-current');
    const pause = section.getByRole('button', { name: 'Pause rotation' });
    const start = section.getByRole('button', { name: 'Start rotation' });

    await expect(rail).not.toBeInViewport();
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacy Owner');

    await rail.scrollIntoViewIfNeeded();
    await expect(rail).toBeInViewport({ ratio: 0.6 });
    await page.clock.fastForward(4300);
    await expect(active).toHaveText('Pharmacy Owner');
    await expect(rail.getByRole('button').nth(4)).toHaveText('Pharmacy Owner');
    const ownerFrame = await active.evaluate(button => {
      const r = button.parentElement.getBoundingClientRect(), b = button.getBoundingClientRect();
      return { offset: Math.abs(b.left + b.width / 2 - r.left - r.width / 2),
        height: button.querySelector('.staff-persona-figure').getBoundingClientRect().height };
    });
    expect(ownerFrame.offset).toBeLessThan(2);
    expect(ownerFrame.height).toBeGreaterThanOrEqual(width === 390 ? 236 : 290);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.clock.fastForward(2400);
    await expect(active).toHaveText('Pharmacy Manager');
    await expect(panel).toHaveText('Pharmacy Manager');
    await expect(section.getByRole('status')).toHaveText('');
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);

    await page.clock.fastForward(400);
    await active.hover();
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacy Manager');
    await page.mouse.move(2, 2);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(rail).not.toBeInViewport();
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacy Manager');

    await pause.click();
    await start.blur();
    await page.mouse.move(2, 2);
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacy Manager');

    await start.click();
    await pause.blur();
    await page.mouse.move(2, 2);
    await rail.scrollIntoViewIfNeeded();
    await expect(rail).toBeInViewport({ ratio: 0.6 });
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacist');

    await active.focus();
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacist');
    await page.keyboard.press('Enter');
    await expect(active).toBeFocused();
    await expect(section.getByRole('status')).toHaveText('Pharmacist workspace selected');
    await expect(start).toBeVisible();
    await active.blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(rail).not.toBeInViewport();
    await rail.scrollIntoViewIfNeeded();
    await expect(rail).toBeInViewport({ ratio: 0.6 });
    await page.clock.fastForward(7000);
    await expect(active).toHaveText('Pharmacist');
  });
}

test('reduced motion stays on Pharmacy Owner even while the role chooser is visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(origin);
  const rail = page.getByRole('group', { name: 'Choose your role' });
  await rail.scrollIntoViewIfNeeded();
  await expect(rail).toBeInViewport({ ratio: 0.6 });
  await page.clock.fastForward(14000);
  await expect(rail.locator('[aria-pressed="true"]')).toHaveText('Pharmacy Owner');
  await expect(page.getByRole('button', { name: 'Pause rotation' })).toBeHidden();
});
