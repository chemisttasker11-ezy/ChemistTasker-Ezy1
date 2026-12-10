import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const hubPath = '/dashboard/pharmacy-hub';
const groupId = 301;
const parentId = 802;
const siblingId = 804;
const unrelatedOrganizationId = groupId;
const postId = 650;
const nextPostId = 651;
const nextPostText = 'Please bring the delivery checklist to tomorrow’s stand-up.';
const postText = 'The Monday handover has moved to the consultation room.';
const groupName = 'North team handovers';
const parentName = 'North Pharmacy Group';
const unrelatedName = 'Coastal Pharmacy Group';
const siblingName = 'North stock team';
const unrelatedGroupName = 'Coastal leads';

const organization = (id, name, canManageProfile) => ({
  id, name, about: 'Private updates for your team.', cover_image_url: null,
  can_manage_profile: canManageProfile, is_org_admin: canManageProfile,
});

const group = (id, name, organizationId, pharmacyId) => ({
  id, name, pharmacy: pharmacyId, organization_id: organizationId, member_count: 3,
  is_admin: false, is_member: true, is_creator: false, description: 'Shared handovers across the team.',
});

const selectedGroup = group(groupId, groupName, parentId, 201);
const sameParentGroup = group(siblingId, siblingName, parentId, 201);
const unrelatedGroup = group(401, unrelatedGroupName, unrelatedOrganizationId, 101);
const unrelatedOrg = organization(unrelatedOrganizationId, unrelatedName, true);
const parentOrg = organization(parentId, parentName, false);

const selectedPost = {
  id: postId, scope_type: 'group', scope_target_id: groupId, community_group: groupId,
  community_group_name: groupName, organization: parentId, organization_name: parentName,
  body: postText, visibility: 'GROUP', allow_comments: true, comment_count: 0,
  reaction_summary: {}, created_at: '2026-12-03T10:00:00+10:00',
  author: {
    id: 9100, role: 'PHARMACIST',
    user_details: { id: 9101, first_name: 'Casey', last_name: 'Example', username: 'fixture-casey' },
  },
};
const nextPost = {
  ...selectedPost, id: nextPostId, body: nextPostText, created_at: '2026-12-03T10:05:00+10:00',
};

async function installHub(page, parentInContext) {
  const context = {
    pharmacies: [
      { id: 101, name: 'Coastal Pharmacy', organization_id: unrelatedOrganizationId },
      ...(parentInContext ? [{ id: 201, name: 'North Pharmacy', organization_id: parentId }] : []),
    ],
    organizations: parentInContext ? [unrelatedOrg, parentOrg] : [unrelatedOrg],
    // The real backend includes organisation groups in BOTH arrays; regressions
    // don't reproduce if the fixture makes those collections exclusive.
    community_groups: [unrelatedGroup, selectedGroup, ...(parentInContext ? [sameParentGroup] : [])],
    organization_groups: [unrelatedGroup, selectedGroup, ...(parentInContext ? [sameParentGroup] : [])],
    chemisttasker_hubs: [],
    default_pharmacy_id: 101,
    default_organization_id: unrelatedOrganizationId,
  };
  const calls = [];
  // Isolated production fixture: do not load remote placeholders or providers.
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    return ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ? route.continue() : route.abort();
  });
  await installApiFixture(page, roleUsers.organization, (route, { path, method, url }) => {
    if (!path.startsWith('/api/v1/hub/')) return;
    const params = Object.fromEntries(url.searchParams);
    calls.push({ path, method, params });
    if (path === '/api/v1/hub/context/') return json(route, context);
    if (path === '/api/v1/hub/posts/') {
      const results = params.scope === 'group' && params.group_id === String(groupId) ? [nextPost, selectedPost] : [];
      return json(route, { results, count: results.length, next: null, previous: null });
    }
    if (path === '/api/v1/hub/polls/') return json(route, { results: [], count: 0, next: null, previous: null });
  });
  return calls;
}

const feedReads = (calls) => calls.filter(({ path }) => /\/(posts|polls)\/$/.test(path));

async function expectExactGroup(page, calls) {
  await expect(page.getByRole('heading', { name: groupName, exact: true })).toBeVisible();
  await expect(page.getByText(postText, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`[?&]group_id=${groupId}(?:&|$)`));
  await expect(page).not.toHaveURL(/[?&]post=/);
  await expect(page.getByText(postText, { exact: true })).toBeVisible();
  await expect.poll(() => feedReads(calls).length).toBeGreaterThanOrEqual(2);
  for (const call of feedReads(calls)) {
    expect(call.params).toMatchObject({ scope: 'group', group_id: String(groupId) });
  }
  expect(calls.every(({ method }) => method === 'GET')).toBe(true);
}

test('hub notification opens the exact organisation group and its real parent despite an ID collision', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const calls = await installHub(page, true);
  await page.goto(`${hubPath}?scope=group&group_id=${groupId}&post=${postId}`);
  const capture = process.env.CT_HUB_ORG_CAPTURE;
  if (capture) {
    const heading = page.getByRole('heading', { name: groupName, exact: true });
    const missing = page.getByText("This group isn't available any more.", { exact: true });
    await expect(heading.or(missing)).toBeVisible();
    // Match the post-notification journey at the same viewport and role.
    // On the candidate, let the requested post settle before capturing.
    if (await heading.isVisible()) await expectExactGroup(page, calls);
    await page.screenshot({ path: resolve(capture, 'hub-org-390-notification.png'), animations: 'disabled' });
  }
  await expectExactGroup(page, calls);

  await page.getByRole('button', { name: /hubs and groups/i }).click();
  await expect(page.getByRole('button', { name: new RegExp(siblingName) })).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(unrelatedGroupName) })).toHaveCount(0);
  await page.getByText('Organisation home', { exact: true }).click();
  await expect(page.getByRole('heading', { name: parentName, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: unrelatedName, exact: true })).toHaveCount(0);
  await expect.poll(() => feedReads(calls).some(({ params }) => params.scope === 'organization' && params.organization_id === String(parentId))).toBe(true);

  // The shell delivers in-app notification URLs through the same client router.
  // The URL's scope is already this group; only the requested post changes.
  await page.evaluate((destination) => {
    const state = window.history.state;
    window.history.pushState(state, '', destination);
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
  }, `${hubPath}?scope=group&group_id=${groupId}&post=${nextPostId}`);
  await expect(page.getByRole('heading', { name: groupName, exact: true })).toBeVisible();
  await expect(page.getByText(nextPostText, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`[?&]group_id=${groupId}(?:&|$)`));
  await expect(page).not.toHaveURL(/[?&]post=/);
  await expect(page.getByText(nextPostText, { exact: true })).toBeInViewport();
  await expect(page.getByRole('heading', { name: parentName, exact: true })).toHaveCount(0);
  for (const { params } of feedReads(calls)) {
    expect(params.scope === 'group' && params.group_id === String(groupId)
      || params.scope === 'organization' && params.organization_id === String(parentId)).toBe(true);
  }
  expect(calls.every(({ method }) => method === 'GET')).toBe(true);
});

test('hub group with a missing parent in this account context stays readable without substituting another organisation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls = await installHub(page, false);
  await page.goto(`${hubPath}?scope=group&group_id=${groupId}&post=${postId}`);
  await expectExactGroup(page, calls);
  await expect(page.getByText('Organisation home', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(unrelatedGroupName) })).toHaveCount(0);
});
