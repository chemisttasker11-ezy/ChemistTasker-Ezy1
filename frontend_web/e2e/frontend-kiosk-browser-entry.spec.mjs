import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

test('browser kiosk entry keeps setup accessible and tells an offline visitor how to recover', async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Kiosk entry fixtures require loopback.');
  const attendanceRequests = [];
  await page.addInitScript(() => localStorage.setItem('ct:signed-out', '1'));
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort('blockedbyclient');
    if (url.pathname.includes('/attendance/kiosk/')) attendanceRequests.push(request.method());
    if (!['GET', 'HEAD'].includes(request.method()) || /^\/(api|ws|media)(\/|$)/.test(url.pathname)) {
      return route.fulfill({ status: 401, json: {} });
    }
    return route.continue();
  });
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto('/kiosk');
  await expect(page).toHaveURL(origin + '/kiosk');
  const heading = page.getByRole('heading', { name: 'Pair Kiosk Terminal' });
  const code = page.getByRole('textbox', { name: '6-Digit Pairing Code' });
  const launch = page.getByRole('button', { name: 'Pair & Launch Kiosk' });
  await expect(heading).toBeVisible();
  await expect(launch).toBeDisabled();
  await page.evaluate(async () => {
    document.documentElement.style.zoom = '1.3';
    await document.fonts.ready;
  });
  await expect.poll(() => heading.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth + 1 &&
      el.scrollWidth <= el.clientWidth + 1;
  })).toBe(true);
  await code.focus();
  await expect(code).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Terminal Device Label' })).toBeFocused();
  await expect(code).toHaveValue('');

  await page.context().setOffline(true);
  const reconnect = page.getByText('No internet connection. Reconnect to use this kiosk.');
  await expect(reconnect).toBeVisible();
  await expect(launch).toBeDisabled();
  await page.context().setOffline(false);
  await expect(reconnect).toHaveCount(0);
  await expect(heading).toBeVisible();
  await expect(code).toHaveValue('');
  expect(attendanceRequests).toEqual([]);
});
