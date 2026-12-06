import { test, expect } from '@playwright/test';
import { installApiFixture, json } from './support/apiFixture.mjs';

test.skip(process.env.CT_RUN_PUBLIC_POLISH !== '1', 'Run against the local Next public site');

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 960 }]) {
  test(`a reopened verification screen offers a safe next step at ${viewport.width}px`, async ({ page }, testInfo) => {
    const origin = new URL(process.env.CT_PUBLIC_POLISH_ORIGIN || 'http://127.0.0.1:43979').origin;
    const attempts = [];
    const submitted = [];
    const address = 'pharmacy-application@example.test';
    await page.setViewportSize(viewport);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
    await installApiFixture(page, null, (route, { path }) => {
      if (path.endsWith('/users/resend-otp/')) {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) return json(route, { detail: 'Temporarily unavailable' }, 503);
        return json(route, { detail: 'If this email is eligible, a verification code has been sent.' });
      }
      if (path.endsWith('/users/verify-otp/')) {
        submitted.push(route.request().postDataJSON());
        return json(route, { detail: 'Email verified.' });
      }
      if (path.endsWith('/users/me/') || path.endsWith('/users/token/refresh/') || path === '/api/v1/auth/session') {
        return json(route, { detail: 'No active synthetic account' }, 401);
      }
      return undefined;
    });
    await page.goto('/otp-verify');
    const email = page.getByRole('textbox', { name: 'Email' });
    const code = page.getByRole('textbox', { name: 'Verification code' });
    const resend = page.getByRole('button', { name: 'Resend code', exact: true });
    await resend.press('Enter');
    await expect(email).toBeFocused();
    await expect(email).toHaveAccessibleDescription('Enter the email address you used to sign up.');
    expect(attempts).toEqual([]);
    if (process.env.CT_CAPTURE_EMAIL_VERIFICATION === '1') {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`after-${viewport.width}.png`) });
    }

    await email.fill('not-an-email');
    await resend.press('Enter');
    await expect(email).toBeFocused();
    await expect(email).toHaveAccessibleDescription('Enter a valid email address.');
    expect(attempts).toEqual([]);

    await email.fill(address);
    await code.fill('246810');
    await resend.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'We couldn’t request another code. Try again in a moment.' })).toBeVisible();
    await expect(resend).toBeEnabled();
    await expect(code).toHaveValue('246810');
    await resend.press('Enter');
    await expect(page.getByRole('status')).toHaveText('If this email still needs verification, look for a new code in your inbox or junk folder.');
    await expect(page.getByRole('button', { name: /^Resend available in/ })).toBeDisabled();
    expect(attempts).toEqual([{ email: address }, { email: address }]);
    await expect(code).toHaveValue('246810');

    await code.fill('135790');
    await page.getByRole('button', { name: 'Verify', exact: true }).press('Enter');
    await expect(page).toHaveURL(/\/login$/);
    expect(submitted).toEqual([{ email: address, otp: '135790' }]);
  });
}
