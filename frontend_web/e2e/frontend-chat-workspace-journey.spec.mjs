import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const known = { id: 11, title: 'Synthetic first conversation', pharmacy: 101 };
const later = { id: 22, title: 'Synthetic older conversation', pharmacy: 102 };
const closedId = 44;
const missingId = 55;
const historyCopy = id => `Synthetic selected conversation ${id}`;
const collection = results => ({ count: results.length, results, next: null, previous: null });
const sites = [
  { id: 101, name: 'Synthetic Harbour Pharmacy', owner: 1, organization: 301 },
  { id: 102, name: 'Synthetic River Pharmacy', owner: 1, organization: 301 },
];
const room = row => ({
  ...row, type: 'GROUP', participant_ids: [702, 704], my_membership_id: 702,
  unread_count: 0, can_write: false, updated_at: '2026-10-10T09:00:00Z',
});
const message = id => ({
  id: id + 100, conversation: id, body: historyCopy(id), sender: {
    id: 704, pharmacy: id === known.id ? 101 : 102, user_details: { id: 8, first_name: 'Synthetic', last_name: 'Colleague' },
  },
  created_at: '2026-10-10T09:11:00Z', attachment_url: null, is_deleted: false,
});

async function install(page, baseURL, user, { holdLater = false, mismatchFirst = false, access = null } = {}) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Chat workspace evidence requires loopback.');
  const reads = [], prohibitedWrites = [], readReceipts = [];
  let laterLookups = 0;
  let allowLater;
  const hold = new Promise(resolve => { allowLater = resolve; });
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort());
  await installApiFixture(page, user, async (route, { path, url, method }) => {
    if (url.origin !== origin) { await route.abort(); return true; }
    if (path.endsWith('/users/ws-ticket/')) return json(route, {}, 503);
    if (method !== 'GET' && !path.endsWith('/users/token/refresh/')) {
      if (/\/rooms\/\d+\/read\/$/.test(path) && method === 'POST') {
        readReceipts.push(path);
        return json(route, { my_last_read_at: '2026-10-10T09:15:00Z' });
      }
      prohibitedWrites.push([method, path]);
      return json(route, {}, 405);
    }
    if (path.endsWith('/pharmacies/')) return json(route, sites);
    if (path === '/api/v1/rooms/' && url.searchParams.get('unread') !== '1') {
      reads.push(['inbox']);
      return json(route, { ...collection([room(known)]), count: 2, next: `${origin}/api/v1/rooms/?page=2` });
    }
    if (path.endsWith('/chat-participants/')) {
      reads.push(['participants']);
      return json(route, collection([]));
    }
    if (path.endsWith('/rooms/shift-contacts/')) { reads.push(['shift contacts']); return json(route, []); }
    const match = path.match(/^\/api\/v1\/rooms\/(\d+)\/(?:(messages|mute)\/)?$/);
    if (!match) return;
    const id = Number(match[1]);
    const action = match[2] || 'room';
    reads.push([action, id]);
    if (id === closedId) return json(route, { detail: 'Synthetic private denial diagnostic' }, 403);
    if (access && id === known.id && access.state === 'denied') return json(route, { detail: 'Synthetic private denial diagnostic' }, 403);
    if (access && id === known.id && access.state === 'restored' && action === 'messages') {
      return json(route, collection([{ ...message(id), id: 999, body: 'Synthetic restored history' }]));
    }
    const record = [known, later].find(row => row.id === id);
    if (!record) return json(route, {}, 404);
    if (action === 'messages') return json(route, collection([message(id)]));
    if (action === 'mute') return json(route, {});
    if (id === later.id) {
      if (holdLater) await hold;
      if (++laterLookups === 1 && mismatchFirst) return json(route, room(known));
    }
    return json(route, room(record));
  });
  return { reads, prohibitedWrites, readReceipts, allowLater };
}

test.use({ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });

const attendedIds = reads => reads.filter(([kind]) => kind === 'room' || kind === 'messages');
const history = page => page.getByRole('log');
const selected = (page, id) => history(page).getByText(historyCopy(id), { exact: true });
const composer = page => page.getByRole('textbox', { name: 'Message', exact: true });
const knownRoomButton = page => page.getByRole('button', { name: known.title, exact: true });

test('delegated dashboard Chat opens the selected authorised conversation', async ({ page, baseURL }) => {
  const { reads, prohibitedWrites, readReceipts } = await install(page, baseURL, roleUsers.admin);
  await page.goto('/dashboard/admin/101/chat?conversationId=11');
  await expect(selected(page, 11)).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/admin/101/chat'
    && url.searchParams.get('workspace') === 'internal' && url.searchParams.get('pharmacy_id') === '101'
    && !url.searchParams.has('conversationId'));
  await expect(selected(page, 22)).toHaveCount(0);
  await expect(composer(page)).toHaveCount(0);
  expect(attendedIds(reads)).toHaveLength(2);
  expect(attendedIds(reads).map(([, id]) => id)).toEqual([11, 11]);
  expect(prohibitedWrites).toEqual([]);
  expect(readReceipts).toEqual(['/api/v1/rooms/11/read/']);
});

test('the selected delegated pharmacy does not hide another account-authorised conversation', async ({ page, baseURL }) => {
  const { reads, prohibitedWrites, readReceipts } = await install(page, baseURL, roleUsers.admin);
  await page.goto('/dashboard/admin/101/chat?workspace=internal&pharmacy_id=101&conversationId=22');
  await expect(selected(page, 22)).toBeVisible();
  await expect(selected(page, 11)).toHaveCount(0);
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/admin/101/chat'
    && url.searchParams.get('pharmacy_id') === '101' && !url.searchParams.has('conversationId'));
  expect(attendedIds(reads)).toEqual([['room', 22], ['messages', 22]]);
  expect(readReceipts).toEqual(['/api/v1/rooms/22/read/']);
  expect(prohibitedWrites).toEqual([]);
});

test('owner Chat resolves an authorised older conversation not on the first inbox page', async ({ page, baseURL }) => {
  const { reads, prohibitedWrites, readReceipts, allowLater } = await install(page, baseURL, roleUsers.owner, { holdLater: true });
  await page.goto('/dashboard/owner/chat?conversationId=22');
  try {
    await expect.poll(() => attendedIds(reads).some(([kind]) => kind === 'room')).toBe(true);
    await expect(page.getByRole('status', { name: 'Opening conversation' })).toBeVisible();
    await expect(history(page)).toHaveCount(0);
    expect.soft(attendedIds(reads)).toEqual([['room', 22]]);
  } finally {
    allowLater();
  }
  await expect(selected(page, 22)).toBeVisible();
  await expect(selected(page, 11)).toHaveCount(0);
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/chat'
    && !url.searchParams.has('conversationId') && !url.searchParams.has('roomId'));
  await expect(composer(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to conversations', exact: true }).press('Enter');
  await expect(knownRoomButton(page)).toBeVisible();
  await knownRoomButton(page).press('Enter');
  await expect(selected(page, 11)).toBeVisible();
  await expect(selected(page, 22)).toHaveCount(0);
  expect(attendedIds(reads).filter(([, id]) => id === 22)).toEqual([['room', 22], ['messages', 22]]);
  expect(prohibitedWrites).toEqual([]);
  expect(readReceipts).toEqual(['/api/v1/rooms/22/read/', '/api/v1/rooms/11/read/']);
});

for (const [reason, id] of [['no longer accessible', closedId], ['removed', missingId]]) {
  test(`organisation Chat returns from a ${reason} conversation to authorised inbox`, async ({ page, baseURL }) => {
    const { reads, prohibitedWrites, readReceipts } = await install(page, baseURL, roleUsers.organization);
    await page.goto(`/dashboard/organization/chat?conversation_id=${id}`);
    await expect(page.getByRole('heading', { name: 'This conversation is unavailable', exact: true })).toBeVisible();
    await expect(history(page)).toHaveCount(0);
    await expect(composer(page)).toHaveCount(0);
    await expect(page.getByText('Synthetic private denial diagnostic')).toHaveCount(0);
    expect(attendedIds(reads)).toEqual([['room', id]]);
    expect(readReceipts).toEqual([]);
    await page.getByRole('button', { name: 'Back to conversations', exact: true }).press('Enter');
    await expect(knownRoomButton(page)).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/organization/chat'
      && !url.searchParams.has('conversation_id'));
    expect(prohibitedWrites).toEqual([]);
  });
}

test('a mismatched Chat response cannot read or present another conversation and can retry the exact link', async ({ page, baseURL }) => {
  const { reads, prohibitedWrites, readReceipts } = await install(page, baseURL, roleUsers.owner, { mismatchFirst: true });
  await page.goto('/dashboard/owner/chat?roomId=22');
  await expect(page.getByRole('heading', { name: 'Messages couldn’t load', exact: true })).toBeVisible();
  await expect(history(page)).toHaveCount(0);
  await expect(composer(page)).toHaveCount(0);
  expect(attendedIds(reads)).toEqual([['room', 22]]);
  expect(readReceipts).toEqual([]);
  await page.getByRole('button', { name: 'Retry loading messages', exact: true }).press('Enter');
  await expect(selected(page, 22)).toBeVisible();
  await expect(selected(page, 11)).toHaveCount(0);
  expect(attendedIds(reads)).toEqual([['room', 22], ['room', 22], ['messages', 22]]);
  expect(readReceipts).toEqual(['/api/v1/rooms/22/read/']);
  expect(prohibitedWrites).toEqual([]);
});

test('a malformed room link leaves an authorised inbox without reading any conversation', async ({ page, baseURL }) => {
  const { reads, prohibitedWrites, readReceipts } = await install(page, baseURL, roleUsers.owner);
  await page.goto('/dashboard/owner/chat?roomId=11.5');
  await expect(knownRoomButton(page)).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/owner/chat'
    && !url.searchParams.has('conversationId') && !url.searchParams.has('roomId'));
  await expect(history(page)).toHaveCount(0);
  expect(attendedIds(reads)).toEqual([]);
  expect(readReceipts).toEqual([]);
  expect(prohibitedWrites).toEqual([]);
});

for (const [name, user, path] of [
  ['unassigned delegated pharmacy', roleUsers.admin, '/dashboard/admin/102/chat'],
  ['wrong role on owner dashboard', roleUsers.pharmacist, '/dashboard/owner/chat'],
  ['wrong role on organisation dashboard', roleUsers.pharmacist, '/dashboard/organization/chat'],
]) {
  test(`${name} never opens Chat or requests conversation content`, async ({ page, baseURL }) => {
    const { reads, prohibitedWrites, readReceipts } = await install(page, baseURL, user);
    await page.goto(`${path}?conversationId=11`);
    if (path === '/dashboard/admin/102/chat') {
      await expect(page).toHaveURL(url => url.pathname.startsWith('/dashboard/pharmacist') && !url.searchParams.has('conversationId'));
    } else {
      await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
    }
    await expect(history(page)).toHaveCount(0);
    await expect(composer(page)).toHaveCount(0);
    // AuthContext has one existing account-wide room request for the global unread badge.
    // A denied route must not add Chat's inbox request, participant list or room/history reads.
    await expect.poll(() => reads).toEqual([['inbox']]);
    expect(readReceipts).toEqual([]);
    expect(prohibitedWrites).toEqual([]);
  });
}

test('a denied conversation can be reopened fresh once access is restored, without its earlier messages', async ({ page, baseURL }) => {
  const access = { state: 'open' };
  const { reads, prohibitedWrites } = await install(page, baseURL, roleUsers.owner, { access });
  await page.goto('/dashboard/owner/chat?roomId=11');
  await expect(selected(page, 11)).toBeVisible();
  access.state = 'denied';
  await page.goto('/dashboard/owner/chat?roomId=11');
  await expect(page.getByRole('heading', { name: 'This conversation is unavailable', exact: true })).toBeVisible();
  // Still denied: Try again asks the server and stays unavailable.
  await page.getByRole('button', { name: 'Try again', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'This conversation is unavailable', exact: true })).toBeVisible();
  access.state = 'restored';
  await page.getByRole('button', { name: 'Try again', exact: true }).press('Enter');
  await expect(history(page).getByText('Synthetic restored history', { exact: true })).toBeVisible();
  await expect(selected(page, 11)).toHaveCount(0);
  expect(attendedIds(reads).slice(-2).map(([, id]) => id)).toEqual([11, 11]);
  expect(prohibitedWrites).toEqual([]);
});
