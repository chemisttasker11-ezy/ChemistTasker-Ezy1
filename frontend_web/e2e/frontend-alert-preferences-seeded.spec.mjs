import { test, expect } from '@playwright/test';

test('seeded alert preferences persist after a browser reload without changing mandatory channels', async ({ page }) => {
  test.skip(process.env.CT_RUN_SEEDED_STACK !== '1', 'Requires the disposable seeded backend and live Next/Vite servers.');
  test.setTimeout(120_000);

  const destination = '/dashboard/alerts/settings';
  const preferenceResponse = method => page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === process.env.CT_SEEDED_VITE_ORIGIN
      && url.pathname === '/api/v1/alert-preferences/'
      && response.request().method() === method;
  });
  const expected = {
    categories: {
      offers: { app_enabled: true, email_enabled: true },
      roster: { app_enabled: true, email_enabled: true },
      reminders: { app_enabled: true, email_enabled: true },
      hub_tags: { app_enabled: true, email_enabled: true },
    },
    mandatory: ['confirmations', 'money', 'restrictions_security', 'marketplace'],
  };

  await page.goto(`${process.env.CT_SEEDED_NEXT_ORIGIN}/login?next=${encodeURIComponent(destination)}`);
  await page.getByLabel('Email', { exact: true }).fill(process.env.CT_SEEDED_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(process.env.CT_SEEDED_PASSWORD);
  const login = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === process.env.CT_SEEDED_NEXT_ORIGIN
      && url.pathname === '/api/platform/users/login/'
      && response.request().method() === 'POST';
  });
  const initialPreferences = preferenceResponse('GET');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  expect((await login).status()).toBe(200);
  await page.waitForURL(url => url.origin === process.env.CT_SEEDED_VITE_ORIGIN && url.pathname === destination);
  const initial = await initialPreferences;
  expect(initial.status()).toBe(200);
  expect(await initial.json()).toMatchObject(expected);
  await expect(page.getByRole('heading', { name: 'Alert settings', exact: true })).toBeVisible();

  // Each category's existing card scopes the repeated channel labels.
  const card = label => page.getByText(label, { exact: true }).locator('..');
  const offers = card('offers');
  const inApp = offers.getByRole('checkbox', { name: 'In app', exact: true });
  const email = offers.getByRole('checkbox', { name: 'Email', exact: true });
  await expect(inApp).toBeChecked();
  await expect(email).toBeChecked();

  for (const [channel, checkbox] of [['app_enabled', inApp], ['email_enabled', email]]) {
    await expect(checkbox).toBeEnabled();
    await expect(checkbox).toBeChecked();
    const changed = preferenceResponse('PATCH');
    // The controlled input commits its state after the server acknowledges it.
    await checkbox.click();
    const saved = await changed;
    expect(saved.status()).toBe(200);
    expect(saved.request().postDataJSON()).toEqual({ category: 'offers', [channel]: false });
    expected.categories.offers[channel] = false;
    expect(await saved.json()).toMatchObject(expected);
    await expect(checkbox).not.toBeChecked();
  }

  const reloadedPreferences = preferenceResponse('GET');
  await page.reload();
  const reloaded = await reloadedPreferences;
  expect(reloaded.status()).toBe(200);
  expect(await reloaded.json()).toMatchObject(expected);
  await expect(page.getByRole('heading', { name: 'Alert settings', exact: true })).toBeVisible();
  await expect(inApp).not.toBeChecked();
  await expect(email).not.toBeChecked();

  const notice = page.getByLabel('Alert type', { exact: true });
  const noticeEmail = page.getByLabel('Email delivery', { exact: true });
  await expect(notice).toHaveValue('');
  await expect.poll(() => notice.evaluate(input =>
    input.labels[0].getBoundingClientRect().bottom <= input.getBoundingClientRect().top
  )).toBe(true);
  await notice.selectOption('offer_declined');
  await expect(noticeEmail).toHaveValue('default');
  await expect(noticeEmail.locator('option:checked')).toHaveText('Use category setting (off)');
  const override = preferenceResponse('PATCH');
  await noticeEmail.selectOption('true');
  const overrideSaved = await override;
  expect(overrideSaved.status()).toBe(200);
  expect(overrideSaved.request().postDataJSON()).toEqual({ kind: 'offer_declined', email_enabled: true });
  expect(await overrideSaved.json()).toMatchObject({ ...expected, events: {
    offer_declined: { channels: { app_enabled: null, email_enabled: true } },
    offer_expired: { channels: { app_enabled: null, email_enabled: null } },
  } });
  await expect(noticeEmail).toHaveValue('true');
  await page.reload();
  await notice.selectOption('offer_declined');
  await expect(noticeEmail).toHaveValue('true');
  const reset = preferenceResponse('PATCH');
  await noticeEmail.selectOption('default');
  const resetSaved = await reset;
  expect(resetSaved.status()).toBe(200);
  expect(resetSaved.request().postDataJSON()).toEqual({ kind: 'offer_declined', email_enabled: null });
  await expect(noticeEmail).toHaveValue('default');
  await expect(email).not.toBeChecked();

  for (const category of ['roster', 'reminders']) {
    await expect(card(category).getByRole('checkbox', { name: 'In app', exact: true })).toBeChecked();
    await expect(card(category).getByRole('checkbox', { name: 'Email', exact: true })).toBeChecked();
  }
  const hubTags = card('Hub tag emails');
  await expect(hubTags.getByText('In-app mentions stay on.', { exact: true })).toBeVisible();
  await expect(hubTags.getByRole('checkbox', { name: 'In app', exact: true })).toHaveCount(0);
  await expect(hubTags.getByRole('checkbox', { name: 'Email', exact: true })).toBeChecked();
  await expect(page.getByText('Confirmations, money, and security alerts are mandatory.', { exact: true })).toBeVisible();
  for (const category of expected.mandatory) {
    await expect(page.getByText(category, { exact: true })).toHaveCount(0);
  }

  // Leave the shared seeded owner at its original defaults for later journeys.
  for (const [channel, checkbox] of [['app_enabled', inApp], ['email_enabled', email]]) {
    await expect(checkbox).toBeEnabled();
    await expect(checkbox).not.toBeChecked();
    const restored = preferenceResponse('PATCH');
    await checkbox.click();
    const saved = await restored;
    expect(saved.status()).toBe(200);
    expect(saved.request().postDataJSON()).toEqual({ category: 'offers', [channel]: true });
    expected.categories.offers[channel] = true;
    expect(await saved.json()).toMatchObject(expected);
    await expect(checkbox).toBeChecked();
  }
  const restoredPreferences = preferenceResponse('GET');
  await page.reload();
  const restored = await restoredPreferences;
  expect(restored.status()).toBe(200);
  expect(await restored.json()).toMatchObject(expected);
  await expect(inApp).toBeChecked();
  await expect(email).toBeChecked();
});
