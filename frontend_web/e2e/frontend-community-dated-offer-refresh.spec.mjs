import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

const worker = roleUsers.pharmacist;
const slot = { id: 61, date: '2030-01-07', start_time: '09:00:00', end_time: '17:00:00', is_recurring: true };
const shift = { id: 51, visibility: 'LOCUM_CASUAL', pharmacy: 101, role_needed: 'PHARMACIST', employment_type: 'LOCUM',
  pharmacy_detail: { id: 101, name: 'Synthetic Community Pharmacy' }, slots: [slot] };
const offer = (id, date) => ({ id, shift: shift.id, shift_detail: shift, user: worker.id, slot: slot.id, slot_detail: slot,
  status: 'PENDING', offered_slot_date: date, offered_start_time: date ? '09:00:00' : null,
  offered_end_time: date ? '17:00:00' : null, offered_rate: '87.65' });

for (const viewport of [{ width: 320, height: 760 }, { width: 1440, height: 900 }]) {
  test(`Community retries only the unavailable occurrence, without responding, at ${viewport.width}px`, async ({ page }, info) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort());
    const fallback = reviewApi();
    const exactReads = [], listReads = [], writes = [];
    let response = 'outage';
    let release;
    const first = new Promise(resolve => { release = resolve; });
    await installApiFixture(page, worker, async (route, ctx) => {
      const { path, method, url } = ctx;
      if (path.includes('/shift-offers/')) {
        if (method !== 'GET') {
          writes.push([method, path]);
          return json(route, { detail: 'No offer response expected' }, 405);
        }
        if (path.endsWith('/shift-offers/')) {
          listReads.push(url.searchParams.get('status'));
          return json(route, url.searchParams.get('status') === 'PENDING' ? [offer(91, null), offer(92, '2030-01-21')] : []);
        }
        exactReads.push([path, url.searchParams.get('status')]);
        if (response === 'outage') {
          await first;
          return json(route, { detail: 'Temporarily unavailable' }, 503);
        }
        const latest = offer(91, '2030-01-14');
        if (response === 'different offer') latest.id = 95;
        if (response === 'no longer pending') latest.status = 'ACCEPTED';
        if (response === 'different worker') latest.user = worker.id + 1;
        if (response === 'different shift') latest.shift_detail = { ...shift, id: 73 };
        return json(route, latest);
      }
      return fallback(route, ctx);
    });
    await page.goto('/dashboard/pharmacist/shifts/community?workspace=internal');
    await page.getByRole('tab', { name: 'Offers', exact: true }).click();
    const region = page.getByRole('region', { name: 'Offers for specific dates' });
    const heading = page.getByRole('heading', { name: 'Date or time unavailable', exact: true });
    const unavailable = region.getByRole('article').filter({ has: heading });
    const healthy = region.getByRole('article').filter({ hasText: '21 Jan 2030' });
    const refresh = unavailable.getByRole('button', { name: 'Refresh offers', exact: true });
    await expect(heading).toBeVisible();
    await expect(unavailable.getByRole('button', { name: /^(Accept|Decline)/ })).toHaveCount(0);
    if (viewport.width === 320) await page.locator('html').evaluate(root => { root.style.fontSize = '130%'; });
    await page.evaluate(() => document.fonts.ready);
    const snapshotHealthyCard = () => healthy.evaluate(card => {
      const style = element => {
        const computed = getComputedStyle(element);
        return [computed.backgroundColor, computed.color, computed.borderColor, computed.borderRadius,
          computed.fontFamily, computed.fontWeight, computed.fontSize];
      };
      return [card.textContent, style(card), ...Array.from(card.querySelectorAll('h3, button')).map(style)];
    });
    await page.mouse.move(0, 0);
    const healthyBefore = await snapshotHealthyCard();
    await healthy.screenshot({ path: info.outputPath('healthy-before.png'), animations: 'disabled' });
    await unavailable.screenshot({ path: info.outputPath('unavailable-recovery.png'), animations: 'disabled' });
    await expect(refresh).toBeVisible();
    const bounds = await refresh.boundingBox();
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    if (process.env.CT_AXE_SCRIPT) {
      await page.addScriptTag({ path: process.env.CT_AXE_SCRIPT });
      expect(await unavailable.evaluate(async card => (await window.axe.run(card, {
        runOnly: { type: 'rule', values: ['button-name', 'aria-allowed-attr', 'color-contrast'] },
      })).violations.map(rule => rule.id))).toEqual([]);
    }
    const initialListReads = [...listReads];

    await refresh.press('Enter');
    await expect.poll(() => exactReads.length).toBe(1);
    await expect(refresh).toBeDisabled();
    release();
    await expect(page.getByText('Could not refresh this offer. Please try again.', { exact: true }).first()).toBeVisible();
    await expect(refresh).toBeEnabled();
    await expect(refresh).toBeFocused();

    for (const rejectedScope of ['different offer', 'no longer pending', 'different worker', 'different shift']) {
      response = rejectedScope;
      const expectedReads = exactReads.length + 1;
      await refresh.press('Enter');
      await expect.poll(() => exactReads.length).toBe(expectedReads);
      await expect(refresh).toBeEnabled();
      await expect(heading).toBeVisible();
      await expect(refresh).toBeFocused();
      await expect(region.getByRole('button', { name: /Accept offer for .*14 Jan/ })).toHaveCount(0);
    }

    response = 'matching';
    await refresh.press('Enter');
    const recovered = region.getByRole('article').filter({ hasText: '14 Jan 2030' });
    await expect(recovered.getByRole('button', { name: /Accept offer for .*14 Jan 2030, 09:00/ })).toBeVisible();
    await expect(recovered.getByRole('heading')).toBeFocused();
    await expect(heading).toHaveCount(0);
    await recovered.screenshot({ path: info.outputPath('recovered-date.png'), animations: 'disabled' });
    await page.mouse.move(0, 0);
    await healthy.screenshot({ path: info.outputPath('healthy-after.png'), animations: 'disabled' });
    expect(await snapshotHealthyCard()).toEqual(healthyBefore);
    expect(exactReads).toEqual(Array.from({ length: 6 }, () => [expect.stringMatching(/\/shift-offers\/91\/$/), 'PENDING']));
    expect(listReads).toEqual(initialListReads);
    expect(writes).toEqual([]);
  });
}
