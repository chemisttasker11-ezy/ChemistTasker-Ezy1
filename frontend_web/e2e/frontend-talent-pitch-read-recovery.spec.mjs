import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const calendarTimes = [{ id: 501, date: '2099-01-01', start_time: '09:00:00', end_time: '17:00:00', notes: 'Synthetic calendar only' }];

async function openDraft({ page, baseURL }, options = {}) {
  const origin = new URL(baseURL).origin;
  await page.setViewportSize({ width: options.width ?? 390, height: 960 });
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin && route.request().method() === 'GET'
      ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', ws => ws.close());
  const reads = { mine: 0, calendar: 0 };
  const writes = [];
  await installApiFixture(page, roleUsers.explorer, async (route, { path, method, url }) => {
    if (path.endsWith('/users/ws-ticket/')) { await route.abort(); return true; } // real-time transport stays disabled
    if (method !== 'GET' && method !== 'OPTIONS' && !path.endsWith('/users/token/refresh/')) {
      writes.push([method, path]);
      await route.abort();
      return true;
    }
    if (path.endsWith('/user-availability/')) {
      reads.calendar += 1;
      const result = await options.calendar?.(route, reads.calendar);
      return result ?? json(route, []);
    }
    if (path.endsWith('/explorer-posts/') && url.searchParams.get('mine')) {
      reads.mine += 1;
      const result = await options.mine?.(route, reads.mine);
      return result ?? json(route, []);
    }
  });
  await page.goto('/dashboard/explorer/interests?pitch=1');
  const dialog = page.getByRole('dialog', { name: 'Pitch Yourself' });
  await expect(dialog).toBeVisible();
  return { dialog, reads, writes };
}

async function toAvailability(dialog) {
  const tab = dialog.getByRole('tab', { name: 'Time Availability' });
  await expect(tab).toBeEnabled();
  const bounds = await dialog.getByRole('tablist').boundingBox();
  const tabs = await dialog.getByRole('tab').all();
  expect(tabs).toHaveLength(3);
  for (const step of tabs) {
    const box = await step.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await tab.click();
  await expect(dialog.getByText('Your Time Slots', { exact: true })).toBeVisible();
}

for (const width of [390, 1440]) {
  test(`saved pitch failure recovers by re-reading without writing at ${width}`, async ({ page, baseURL }) => {
    const { dialog, reads, writes } = await openDraft({ page, baseURL }, {
      width,
      mine: (route, count) => count === 1 ? json(route, { detail: 'Internal fixture message' }, 503) : undefined,
    });
    const retry = dialog.getByRole('button', { name: 'Reload pitch', exact: true });
    await expect(retry).toBeVisible();
    await expect(dialog.getByRole('alert')).toContainText('couldn’t load your saved pitch details');
    await expect(dialog.getByText(/Internal fixture message|Request failed with status|Review saved pitches/)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
    expect(reads).toEqual({ mine: 1, calendar: 0 });
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Headline')).toBeEnabled();
    expect(reads).toEqual({ mine: 2, calendar: 1 });
    expect(writes).toEqual([]);
  });
}

test('calendar retry keeps recovered slots out of the draft until explicit opt-in', async ({ page, baseURL }) => {
  const { dialog, reads, writes } = await openDraft({ page, baseURL }, {
    calendar: (route, n) => n === 1
      ? json(route, { detail: 'Private service offline' }, 503)
      : json(route, calendarTimes),
  });
  await toAvailability(dialog);
  await expect(dialog.getByRole('alert')).toContainText('couldn’t load your private calendar');
  await expect(dialog.getByText('No times in this draft. Calendar times are not loaded.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Post Availability' })).toBeEnabled();
  const retry = dialog.getByRole('button', { name: 'Reload calendar' });
  await retry.focus();
  await page.keyboard.press('Enter');
  const use = dialog.getByRole('button', { name: 'Use calendar times' });
  await expect(use).toBeVisible();
  expect(reads).toEqual({ mine: 1, calendar: 2 });
  await expect(dialog.getByText('Synthetic calendar only')).toHaveCount(0);
  await use.click();
  await expect(dialog.getByText('Synthetic calendar only')).toBeVisible();
  expect(writes).toEqual([]);
});

test('manual slot wins while the private calendar retry is in flight', async ({ page, baseURL }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { dialog, reads, writes } = await openDraft({ page, baseURL }, {
    calendar: async (route, n) => {
      if (n === 1) return json(route, { detail: 'Private service offline' }, 503);
      await gate;
      return json(route, calendarTimes);
    },
  });
  try {
    await toAvailability(dialog);
    await dialog.getByRole('button', { name: 'Reload calendar' }).click();
    await expect(dialog.getByRole('status')).toContainText('Your draft times won’t change');
    await dialog.getByLabel('Date', { exact: true }).fill('2099-01-02');
    await dialog.getByLabel('Notes', { exact: true }).fill('Manual synthetic slot');
    await dialog.getByRole('button', { name: 'Add Availability' }).click();
    await expect(dialog.getByText('Manual synthetic slot')).toBeVisible();
    release();
    await expect(dialog.getByRole('status')).toContainText('The times you added are unchanged');
    await expect(dialog.getByText('Manual synthetic slot')).toBeVisible();
    await expect(dialog.getByText('Synthetic calendar only')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Use calendar times' })).toHaveCount(0);
    expect(reads).toEqual({ mine: 1, calendar: 2 });
    expect(writes).toEqual([]);
  } finally { release(); }
});

test('a definite pitch access denial does not offer another read or a publish action', async ({ page, baseURL }) => {
  const { dialog, reads, writes } = await openDraft({ page, baseURL }, {
    mine: route => json(route, { detail: 'Synthetic access restriction' }, 403),
  });
  await expect(dialog.getByRole('alert')).toContainText('current account can’t open');
  await expect(dialog.getByRole('button', { name: 'Reload pitch' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Back to Talent Board', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(reads).toEqual({ mine: 1, calendar: 0 });
  expect(writes).toEqual([]);
});
