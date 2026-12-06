import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

for (const personal of [
  { mode: 'platform', site: null, context: 'Public platform', browse: 'Browse public shifts' },
  { mode: 'internal', site: '101', context: 'Smoke Pharmacy', browse: 'Browse community shifts' },
]) {
  test(`a pharmacist returns from delegated management to their own ${personal.mode} workspace through the profile menu`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 960 });
    const first = roleUsers.admin.admin_assignments[0];
    const worker = {
      ...roleUsers.admin,
      admin_assignments: [first, { ...first, id: 244, pharmacy_id: 144, pharmacy_name: 'Second Fictional Pharmacy' }],
    };
    const origin = new URL(baseURL).origin;
    await page.route('**/*', route => {
      const request = route.request();
      return new URL(request.url()).origin === origin && request.method() === 'GET' ? route.continue() : route.abort();
    });
    await page.routeWebSocket('**/*', ws => ws.close());
    let delayedAdminChunks = 0;
    await page.route('**/js/adminDashboard.*.js', async route => {
      delayedAdminChunks += 1;
      // Keep the old shell mounted while the requested lazy dashboard downloads.
      await new Promise(resolve => setTimeout(resolve, 700));
      await route.continue();
    });
    const businessWrites = [];
    const personalDashboardReads = [];
    await installApiFixture(page, worker, (route, { path, method, url }) => {
      if (method === 'GET' && path.endsWith('/dashboard/pharmacist/')) {
        personalDashboardReads.push({ workspace: url.searchParams.get('workspace'), site: url.searchParams.get('pharmacy_id') });
      }
      if (method === 'GET' || method === 'OPTIONS' || /\/(?:users\/token\/refresh|ws-ticket)\/$/.test(path)) return;
      businessWrites.push([method, path]);
      return json(route, { detail: 'Read-only synthetic journey' }, 405);
    });
    const pharmacist = '/dashboard/pharmacist/overview';
    const site = '/dashboard/admin/144/overview';
    const button = page.getByRole('button', { name: 'profile menu', exact: true });
    const menu = page.getByRole('menu');
    const original = menu.getByRole('menuitem', { name: /Pharmacist.*Original dashboard/ });
    const delegated = menu.getByRole('menuitem', { name: /Second Fictional Pharmacy/ });
    const activePersona = () => page.evaluate(id => localStorage.getItem('ct-active-persona:' + id), worker.id);
    const pathname = () => new URL(page.url()).pathname;
    const scope = key => new URL(page.url()).searchParams.get(key);
    const openMenu = async () => {
      await expect(button).toBeVisible();
      await button.click();
      await expect(menu.getByText('Switch role', { exact: true })).toBeVisible();
    };

    const expectPersonalWorkspace = async () => {
      await expect.poll(pathname).toBe(pharmacist);
      await expect.poll(activePersona).toBe('ROLE:PHARMACIST');
      const overview = page.locator('[data-worker-overview]');
      await expect(overview.getByRole('heading', { name: 'My work', exact: true, level: 1 })).toBeVisible();
      await expect(overview.getByText(personal.context, { exact: true })).toBeVisible();
      await expect(overview.getByRole('button', { name: personal.browse, exact: true })).toBeVisible();
    };

    await page.goto(pharmacist + '?workspace=' + personal.mode + (personal.site ? '&pharmacy_id=' + personal.site : ''));
    await expectPersonalWorkspace();
    await expect.poll(() => personalDashboardReads).toContainEqual({ workspace: personal.mode, site: personal.site });
    expect(personalDashboardReads.some(read => read.site === '144')).toBe(false);
    await openMenu();
    await expect(original).toHaveClass(/Mui-selected/);
    await expect(menu.getByRole('menuitem', { name: /Smoke Pharmacy/ })).toBeVisible();
    await delegated.click();

    await expect.poll(pathname).toBe(site);
    await expect.poll(() => scope('workspace')).toBe('internal');
    await expect.poll(() => scope('pharmacy_id')).toBe('144');
    await expect.poll(activePersona).toBe('ADMIN:244');
    expect(delayedAdminChunks).toBeGreaterThan(0);
    await openMenu();
    await expect(delegated).toHaveClass(/Mui-selected/);
    const returningReadIndex = personalDashboardReads.length;
    await original.click();

    await expectPersonalWorkspace();
    await expect.poll(() => scope('pharmacy_id')).not.toBe('144');
    await expect(page.locator('[data-worker-overview]')).not.toContainText('Second Fictional Pharmacy');
    await expect(page.locator('[data-worker-overview]')).not.toContainText('Pharmacy #144');
    await expect.poll(() => personalDashboardReads.slice(returningReadIndex)).toContainEqual({
      workspace: personal.mode, site: personal.site,
    });
    expect(personalDashboardReads.slice(returningReadIndex).some(read => read.site === '144')).toBe(false);
    await openMenu();
    await expect(original).toHaveClass(/Mui-selected/);
    await expect(delegated).not.toHaveClass(/Mui-selected/);

    // Selecting one's own role is not a revocation of another allowed assignment.
    await page.goto('/dashboard/admin/101/overview');
    await expect.poll(pathname).toBe('/dashboard/admin/101/overview');
    await expect.poll(() => scope('pharmacy_id')).toBe('101');
    await expect.poll(activePersona).toBe('ADMIN:201');
    await openMenu();
    await expect(menu.getByRole('menuitem', { name: /Smoke Pharmacy/ })).toHaveClass(/Mui-selected/);
    expect(businessWrites).toEqual([]);
  });
}
