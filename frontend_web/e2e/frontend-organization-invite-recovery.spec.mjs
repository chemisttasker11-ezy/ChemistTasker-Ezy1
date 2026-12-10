import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

test('J02: organization invitation options reload without sending an invitation', async ({ page }) => {
  const roleReads = [];
  const invitationWrites = [];
  let ready = false;
  const organizer = { ...roleUsers.organization, memberships: roleUsers.organization.memberships.map((row) => ({
    ...row, capabilities: [...row.capabilities, 'invite_staff'],
  })) };

  await installApiFixture(page, organizer, (route, { method, path }) => {
    if (path.endsWith('/users/organization-role-definitions/')) {
      roleReads.push(method);
      if (!ready) return json(route, { detail: 'Synthetic failure' }, 503);
      return json(route, {
        roles: [{
          key: 'CHIEF_ADMIN', label: 'Chief Admin', description: 'Synthetic organization role',
          default_admin_level: 'FULL_ADMIN', allowed_admin_levels: ['FULL_ADMIN'],
          requires_job_title: false, requires_region: false, requires_pharmacies: true, capabilities: [],
        }],
        admin_levels: [{ key: 'FULL_ADMIN', label: 'Full Admin', description: '', capabilities: [] }],
      });
    }
    if (path.endsWith('/pharmacies/')) {
      return json(route, [
        { id: 101, name: 'In-scope Pharmacy', organization: 301 },
        { id: 202, name: 'Out-of-scope Pharmacy', organization: 302 },
      ]);
    }
    if (path.endsWith('/users/invite-org-user/')) {
      invitationWrites.push(method);
      return json(route, { detail: 'Unexpected invitation write' }, 405);
    }
  });

  await page.goto('/dashboard/organization/invite');
  const retry = page.getByRole('button', { name: 'Retry invitation options' });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send Invite' })).toHaveCount(0);

  const readsBeforeRetry = roleReads.length;
  ready = true;
  await retry.focus();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Organization Role' })).toContainText('Chief Admin');
  await expect(retry).toHaveCount(0);
  expect(roleReads.length).toBeGreaterThan(readsBeforeRetry);
  expect(roleReads.every((method) => method === 'GET')).toBe(true);
  expect(invitationWrites).toHaveLength(0);
});
