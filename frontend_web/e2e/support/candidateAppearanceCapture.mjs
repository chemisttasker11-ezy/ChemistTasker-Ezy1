import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const dateView = (name, width) => width === 1440 && ['invoices', 'shift-filters'].includes(name);
const dateRects = page => page.locator('input[type="date"]').evaluateAll(inputs => inputs.map(input => {
  const { x, y, width, height } = input.getBoundingClientRect();
  return { x, y, width, height };
}));

async function stableScreenshot(page, testInfo, file) {
  const options = { animations: 'disabled', caret: 'hide' };
  let bytes;
  await expect(async () => {
    const first = await page.screenshot(options);
    const second = await page.screenshot(options);
    expect(digest(second), 'Evidence must be visually stable across consecutive frames').toBe(digest(first));
    bytes = second;
  }).toPass({ timeout: 8000, intervals: [100, 250, 500] });
  await writeFile(testInfo.outputPath(file), bytes, { flag: 'wx' });
  return { file, sha256: digest(bytes) };
}

export async function captureCandidateAppearance(page, testInfo, name, mode, width) {
  if (process.env.CT_APPEARANCE_CANDIDATE_ONLY !== '1' ||
    process.env.CT_CAPTURE_APPROVED_SOURCE_BASELINE || process.env.CT_CAPTURE_SHIFT_BASELINE) {
    throw new Error('Candidate evidence cannot run in a reference capture mode');
  }
  const { pathname, search } = new URL(page.url());
  if (name === 'shift-filters') {
    expect(pathname).toBe('/dashboard/pharmacist/shifts/community');
  }

  const png = await stableScreenshot(page, testInfo, 'viewport.png');
  const boxes = dateView(name, width) ? await dateRects(page) : [];
  if (dateView(name, width)) {
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThan(0);
      expect(box.height).toBeGreaterThan(0);
    }
  }
  const controls = [];
  if (name === 'shift-filters' && width === 1440) {
    const dates = page.locator('input[type="date"]');
    for (let index = 0; index < 2; index++) {
      const field = dates.nth(index);
      // Centre each field explicitly: an automatic edge-aligned scroll can
      // leave a fractional pixel clipped when a date falls just below the fold.
      await field.evaluate(input => input.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
      await expect(field).toBeInViewport({ ratio: 1 });
      const fieldPng = await stableScreenshot(page, testInfo, `date-${index + 1}.png`);
      const box = (await dateRects(page))[index];
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
      controls.push({ index, box, ...fieldPng });
    }
  }
  const environment = await page.evaluate(() => ({
    locale: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    pixelRatio: devicePixelRatio,
  }));
  await writeFile(testInfo.outputPath('fixture.json'), JSON.stringify({
    name, mode, width, title: testInfo.title, project: testInfo.project.name,
    route: pathname + search, viewport: page.viewportSize(), environment,
    browser: page.context().browser().version(), png, boxes, controls,
  }, null, 2) + '\n', { flag: 'wx' });
}
