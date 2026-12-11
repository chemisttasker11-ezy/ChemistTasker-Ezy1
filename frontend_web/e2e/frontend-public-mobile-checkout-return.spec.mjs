import { expect, test } from '@playwright/test';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Requires the isolated local Next site');

const checkoutPath = '/mobile-checkout-return?path=owner%2Fshifts%2F9&payment=success';
const subscriptionPath = '/mobile-checkout-return?path=owner%2Fsubscription-seats&checkout=cancel';
const referralPath = '/mobile-checkout-return?path=booking-cancellations%2Freferral&token=synthetic-return-token';
const defaults = { width: 1440, height: 960 };
const androidAgent = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const iosAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function run(browser, { width = defaults.width, height = defaults.height, zoom = 1, userAgent, path }, body) {
  const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN ?? 'http://127.0.0.1:43995').origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Checkout return suite requires loopback');
  const page = await browser.newPage({ viewport: { width, height }, userAgent, reducedMotion: 'reduce' });
  const writes = [];
  const dashboardReads = [];
  try {
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (request.method() !== 'GET') {
        writes.push(`${request.method()} ${url.pathname}`);
        return route.fulfill({ status: 405, json: { detail: 'Synthetic writes are disabled' } });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 401, json: { detail: 'Synthetic signed-out session' } });
      if (url.pathname === '/dashboard') dashboardReads.push(url.pathname + url.search);
      return route.continue();
    });
    await page.goto(origin + path);
    if (zoom !== 1) await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
    const main = page.getByRole('main');
    const title = main.getByRole('heading', { name: 'Returning to ChemistTasker' });
    await expect(title).toBeVisible();
    const baseline = process.env.CT_CHECKOUT_BASELINE === '1';
    await expect(title).toHaveJSProperty('tagName', baseline ? 'H4' : 'H1');
    await body({ page, main, baseline, dashboardReads });
    expect(writes).toEqual([]);
  } finally {
    await page.close();
  }
}

async function capture(page, main, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await main.evaluate(node => [...node.querySelectorAll('h1,h4,p,a,.MuiAlert-message')].flatMap(control => {
    const rect = control.getBoundingClientRect();
    const fits = rect.left >= -1 && rect.right <= window.innerWidth + 1
      && control.scrollWidth <= control.clientWidth + 1;
    return fits ? [] : [{ text: control.textContent, width: control.clientWidth, contentWidth: control.scrollWidth }];
  }));
  await testInfo.attach(`${name}-overflow`, { body: JSON.stringify(overflow), contentType: 'application/json' });
  if (process.env.CT_CHECKOUT_BASELINE !== '1') expect(overflow).toEqual([]);
  else if (overflow.length) console.log(`${name} baseline overflow: ${JSON.stringify(overflow)}`);
  if (process.env.CT_CHECKOUT_EVIDENCE_DIR) {
    await main.screenshot({ path: `${process.env.CT_CHECKOUT_EVIDENCE_DIR}/${name}.png` });
  }
  if (process.env.CT_AXE_SCRIPT) {
    await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
    const audit = await main.evaluate(async node => (await window.axe.run(node, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    })).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target }) => target) })));
    await testInfo.attach(`${name}-axe`, { body: JSON.stringify(audit), contentType: 'application/json' });
    expect(audit).toEqual([]);
  }
}

const modes = [
  { width: 320, height: 780, zoom: 1.3, userAgent: androidAgent, store: 'Open Google Play', storeUrl: 'https://play.google.com/store/apps/details?id=com.chemisttasker.app' },
  { width: 390, height: 844, userAgent: iosAgent, store: 'Open the App Store', storeUrl: 'https://apps.apple.com/au/app/chemisttasker/id6759088580' },
  defaults,
];

for (const mode of modes) {
  test(`checkout fallback preserves exact app destination and supported actions at ${mode.width}px`, async ({ browser }, testInfo) => {
    await run(browser, { ...mode, path: checkoutPath }, async ({ page, main, baseline, dashboardReads }) => {
      const retry = main.getByRole('link', { name: 'Try opening ChemistTasker again' });
      await expect(retry).toHaveAttribute('href', 'frontendmobile://owner/shifts/9?payment=success');
      await expect(main.getByText('Payment successful', { exact: true })).toHaveCount(0);
      if (baseline) {
        await expect(main.getByText('Your checkout return details remain in the handoff link.', { exact: false })).toBeVisible();
      } else {
        await expect(main.getByRole('status')).toContainText('This page does not confirm your payment');
        await expect(main.getByRole('status')).toContainText('Check the app or web dashboard before paying again');
      }
      const web = main.getByRole('link', { name: 'Continue on the web instead' });
      await expect(web).toHaveAttribute('href', '/dashboard');
      if (mode.store) await expect(main.getByRole('link', { name: mode.store })).toHaveAttribute('href', mode.storeUrl);
      else await expect(main.getByRole('link', { name: /app store|google play/i })).toHaveCount(0);
      await capture(page, main, testInfo, `checkout-${mode.width}`);
      await web.press('Enter');
      await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('next') === '/dashboard');
      expect(dashboardReads).toEqual(['/dashboard']);
    });
  });

  test(`referral control preserves callback token and avoids checkout claim at ${mode.width}px`, async ({ browser }, testInfo) => {
    await run(browser, { ...mode, path: referralPath }, async ({ page, main }) => {
      await expect(main.getByRole('link', { name: 'Try opening ChemistTasker again' }))
        .toHaveAttribute('href', 'frontendmobile://booking-cancellations/referral?token=synthetic-return-token');
      await expect(main.getByText(/paying again|payment successful/i)).toHaveCount(0);
      await expect(main.getByRole('link', { name: 'Continue on the web instead' })).toHaveAttribute('href', '/dashboard');
      await capture(page, main, testInfo, `referral-${mode.width}`);
    });
  });
}

test('cancelled subscription return does not confirm payment or change its destination', async ({ browser }) => {
  await run(browser, { path: subscriptionPath }, async ({ main, baseline }) => {
    await expect(main.getByRole('link', { name: 'Try opening ChemistTasker again' }))
      .toHaveAttribute('href', 'frontendmobile://owner/subscription-seats?checkout=cancel');
    if (!baseline) await expect(main.getByRole('status')).toContainText('This page does not confirm your payment');
    await expect(main.getByText('Payment cancelled', { exact: true })).toHaveCount(0);
  });
});

test('posting purchase return retains its original reference without reporting it paid', async ({ browser }) => {
  await run(browser, {
    path: '/mobile-checkout-return?path=owner%2Fpost-shift&posting_purchase_id=42&pharmacy_id=9&posting_checkout=returned',
  }, async ({ main, baseline }) => {
    await expect(main.getByRole('link', { name: 'Try opening ChemistTasker again' }))
      .toHaveAttribute('href', 'frontendmobile://owner/post-shift?posting_purchase_id=42&pharmacy_id=9&posting_checkout=returned');
    if (!baseline) await expect(main.getByRole('status')).toContainText('This page does not confirm your payment');
    await expect(main.getByText('Payment successful', { exact: true })).toHaveCount(0);
  });
});
