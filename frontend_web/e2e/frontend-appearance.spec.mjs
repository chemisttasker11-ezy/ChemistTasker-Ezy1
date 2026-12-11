import { test, expect } from '@playwright/test';
import { installApiFixture, roleUsers } from './support/apiFixture.mjs';
import { assertAppearanceOutsideDateText } from './support/appearanceComparison.mjs';
import { reviewApi } from './support/reviewFixture.mjs';

// Browser/font rasterization differs by operating system; CI compares these Windows baselines in its Windows job.
test.skip(process.platform !== 'win32', 'Run the appearance suite on Windows against the captured Windows baselines.');
// The approved baselines use Australian date fields and AEST. GitHub's Windows runner otherwise defaults to US date placeholders and UTC clock formatting.
test.use({ locale: 'en-AU', timezoneId: 'Australia/Brisbane', launchOptions: { args: ['--lang=en-AU'] } });

// Local stored baselines predate the 44px touch-target repair. CI captures its reference
// from immutable main 25ef200f in a separate worktree, then compares this candidate.
const views = [
  ['invoices', roleUsers.pharmacist, '/dashboard/pharmacist/invoice', 'Invoices'],
  ['invoice-review', roleUsers.owner, '/dashboard/owner/invoice?invoice=41', 'INV-0041'],
  ['pharmacy-overview', roleUsers.owner, '/dashboard/owner/overview?workspace=internal&pharmacy_id=101&view=pharmacy&pharmacyId=101', 'Smoke Pharmacy'],
  ['pharmacy-settings', roleUsers.owner, '/dashboard/owner/overview?workspace=internal&pharmacy_id=101&view=pharmacy&pharmacyId=101&tab=settings', 'Use ChemistTasker Payroll'],
  ['chat', roleUsers.pharmacist, '/dashboard/pharmacist/chat?conversationId=11', 'A message for the team'],
  ['shift-filters', roleUsers.pharmacist, '/dashboard/pharmacist/shifts/public', 'Job Role'],
];

for (const width of [390, 1440]) for (const mode of ['light', 'dark']) for (const [name, user, url, ready] of views) {
  test(`${name} ${mode} ${width}px keeps its appearance`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await page.clock.setFixedTime(new Date('2026-10-10T09:00:00Z'));
    await page.addInitScript(mode => localStorage.setItem('ct-theme-mode', mode), mode);
    await installApiFixture(page, user, reviewApi());

    const captureApproved = process.env.CT_CAPTURE_APPROVED_SOURCE_BASELINE === '1';
    const captureProposedShift = name === 'shift-filters' && process.env.CT_CAPTURE_SHIFT_BASELINE === '1';
    const approvedInternalSpecimen = !captureApproved && !captureProposedShift
      && ['invoices', 'chat', 'shift-filters'].includes(name);
    // The reviewed Windows goldens show the exact Smoke Pharmacy selector.
    // The 'shift-filters' golden also shows Community selected, not Public.
    // Keep the immutable-source capture and proposed Public capture on their existing routes.
    const specimen = new URL(url, 'http://localhost');
    if (approvedInternalSpecimen) {
      specimen.searchParams.set('workspace', 'internal');
      specimen.searchParams.set('pharmacy_id', '101');
      if (name === 'shift-filters') specimen.pathname = '/dashboard/pharmacist/shifts/community';
    }
    await page.goto(specimen.pathname + specimen.search);
    if (approvedInternalSpecimen) {
      const header = page.getByRole('banner');
      await expect(page).toHaveURL(/workspace=internal&pharmacy_id=101$/);
      await expect(header.getByRole('button', { name: /Select pharmacy workspace\. Smoke Pharmacy\./ })).toBeVisible();
      if (width === 1440) await expect(header.getByText('Internal Workspace', { exact: true })).toBeVisible();
      if (name === 'shift-filters') {
        const sections = page.getByRole('tablist', { name: 'Shift Centre sections' });
        await expect(sections.getByRole('tab', { name: 'Community', exact: true })).toHaveAttribute('aria-selected', 'true');
        await expect(sections.getByRole('tab', { name: 'Public', exact: true })).toHaveAttribute('aria-selected', 'false');
      }
    }
    // This first capture renders the immutable older source using this same test.
    const shiftEmptyTitle = captureApproved ? 'No shifts match your search' : 'No open shifts right now';
    const readyText = name === 'shift-filters' && width === 390 ? shiftEmptyTitle : ready;
    if (name === 'shift-filters' && width === 1440 && !captureApproved) {
      // Job Role is a conditional facet. An empty result still has a usable
      // filters panel and both date controls, with or without role options.
      const filters = page.getByRole('complementary', { name: 'Shift filters' });
      await expect(filters).toBeVisible();
      await expect(filters.getByRole('textbox', { name: 'Search shifts' })).toBeVisible();
      await expect(filters.getByLabel('From', { exact: true })).toBeVisible();
      await expect(filters.getByLabel('To', { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText(readyText, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    }
    if (name === 'shift-filters') await expect(page.getByText(shiftEmptyTitle, { exact: true })).toBeVisible();
    if (name === 'shift-filters' && width === 390) {
      // PR171 intentionally added two navigation rows. Verify the five-item row
      // remains readable rather than silently accepting an overlapping baseline.
      const tabs = page.getByRole('tablist', { name: 'Shift lists' }).getByRole('tab');
      await expect(tabs).toHaveCount(5);
      const rectangles = await tabs.evaluateAll(nodes => nodes.map(node => {
        const box = node.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
          scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
      }));
      for (const tab of rectangles) {
        expect(tab.scrollWidth, 'Shift tab content must fit without clipping').toBeLessThanOrEqual(tab.clientWidth + 1);
      }
      for (let i = 0; i < rectangles.length; i++) for (let j = i + 1; j < rectangles.length; j++) {
        const a = rectangles[i], b = rectangles[j];
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        expect(overlapX <= 0 || overlapY <= 0, 'Shift tabs must not overlap on phones').toBe(true);
      }
    }
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    const snapshotName = `${name}-${mode}-${width}.png`;
    // Capture candidate baselines only in the explicit review workflow; never silently
    // replace the approved screenshots in the normal regression gate.
    if (captureApproved || captureProposedShift) {
      await expect(page).toHaveScreenshot(snapshotName, { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 });
    } else if (width === 1440 && (name === 'invoices' || name === 'shift-filters')) {
      await assertAppearanceOutsideDateText(page, test.info(), snapshotName, name);
    } else {
      await expect(page).toHaveScreenshot(snapshotName, { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 });
    }
  });
}
