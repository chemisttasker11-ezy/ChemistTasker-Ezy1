import { expect, test } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const roomList = '/api/v1/rooms/';
const calendarScope = '/api/v1/calendar-scope/';
const empty = { results: [], count: 0, next: null, previous: null };
const emptyChat = page => page.getByRole('heading', { name: 'No conversations yet', exact: true });
const title = 'Fixture pharmacy team';

test.use({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce', timezoneId: 'UTC' });
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') throw new Error('J12 fixtures require loopback.');
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin
    ? route.fallback() : route.abort('blockedbyclient'));
  await page.clock.setFixedTime(new Date('2027-01-12T04:00:00Z'));
});

async function fixture(page, actor, { inbox, resolveCalendar }) {
  const facts = { rooms: [], calendar: [], outOfScope: [], writes: [], chatSockets: [] };
  page.on('websocket', ws => {
    if (new URL(ws.url()).pathname.includes('/chat/rooms/')) facts.chatSockets.push(ws.url());
  });
  await installApiFixture(page, actor, (route, { method, path, url }) => {
    if (method !== 'GET' && !/\/users\/(?:token\/refresh|csrf|ws-ticket)\/$/.test(path)) {
      facts.writes.push([method, path]);
      return json(route, {}, 405);
    }
    if (path === '/api/v1/users/ws-ticket/') return json(route, {}, 503);
    if (path === '/api/v1/chat-participants/' || path === '/api/v1/my-memberships/') return json(route, empty);
    if (path === '/api/v1/rooms/shift-contacts/') return json(route, []);
    if (path === roomList) {
      // The common header reads the unread badge; keep that separate from the inbox.
      if (url.searchParams.get('unread') === '1') return json(route, { ...empty, unread_total: 0 });
      facts.rooms.push([method, url.search]);
      return inbox ? inbox(route) : json(route, empty);
    }
    if (path === calendarScope) {
      facts.calendar.push([method, url.search]);
      return resolveCalendar ? resolveCalendar(route) : json(route, []);
    }
    if (/^\/api\/v1\/(?:rooms\/|messages\/|calendar[/-]|work-notes\/)/.test(path)) {
      facts.outOfScope.push([method, path]);
      return json(route, {}, 400);
    }
    return undefined;
  });
  return facts;
}

test('Explorer Chat verifies an empty inbox without opening a conversation', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const facts = await fixture(page, roleUsers.explorer, {
    inbox: async route => { await held; return json(route, empty); },
  });
  try {
    await page.goto('/dashboard/explorer/chat');
    await expect(page.getByLabel('Loading conversations', { exact: true })).toBeVisible();
    await expect(emptyChat(page)).toHaveCount(0);
    release();
    await expect(emptyChat(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a conversation', exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(url => url.pathname === '/dashboard/explorer/chat' && !url.searchParams.has('room'));
    expect(facts.rooms.length).toBeGreaterThan(0);
    expect(facts.rooms.every(([method, search]) => method === 'GET' && !search)).toBe(true);
    expect(facts.chatSockets).toEqual([]);
    expect(facts.outOfScope).toEqual([]);
    expect(facts.writes).toEqual([]);
  } finally {
    release();
  }
});

test('Other Staff Chat retries the inbox and shows permitted team metadata without opening it', async ({ page }) => {
  let recovered = false;
  const facts = await fixture(page, roleUsers.otherstaff, {
    inbox: route => recovered ? json(route, {
      ...empty, count: 1, results: [
        { id: 11, title, type: 'GROUP', pharmacy: null, participant_ids: [703],
          my_membership_id: 703, updated_at: '2027-01-10T06:00:00Z' },
      ],
    }) : json(route, { detail: 'Synthetic inbox diagnostic' }, 503),
  });
  await page.goto('/dashboard/otherstaff/chat');
  await expect(page.getByRole('heading', { name: "We couldn't load your conversations", exact: true })).toBeVisible();
  await expect(emptyChat(page)).toHaveCount(0);
  await expect(page.getByText('Synthetic inbox diagnostic', { exact: true })).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  const readsBeforeRetry = facts.rooms.length;
  expect(readsBeforeRetry).toBeGreaterThan(0);
  recovered = true;
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Your messages', exact: true })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/otherstaff/chat' && !url.searchParams.has('room'));
  expect(facts.rooms.length).toBeGreaterThan(readsBeforeRetry);
  expect(facts.rooms.every(([method, search]) => method === 'GET' && !search)).toBe(true);
  expect(facts.chatSockets).toEqual([]);
  expect(facts.outOfScope).toEqual([]);
  expect(facts.writes).toEqual([]);
});

test('Explorer Calendar retries access and stops at the verified no-calendar state', async ({ page }) => {
  let recovered = false;
  const facts = await fixture(page, roleUsers.explorer, {
    resolveCalendar: route => recovered ? json(route, []) : json(route, { detail: 'Synthetic calendar diagnostic' }, 503),
  });
  await page.goto('/dashboard/explorer/calendar');
  await expect(page.getByRole('heading', { name: 'Pharmacy Calendar', exact: true })).toBeVisible();
  const error = page.getByRole('alert');
  await expect(error).toContainText('Calendar access could not be checked. Please try again.');
  await expect(page.getByText(/^No pharmacy calendar is available/)).toHaveCount(0);
  await expect(page.getByText('Synthetic calendar diagnostic', { exact: true })).toHaveCount(0);
  const retry = error.getByRole('button', { name: 'Retry', exact: true });
  await retry.focus();
  await expect(retry).toBeFocused();
  recovered = true;
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^No pharmacy calendar is available/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Event', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(url => url.pathname === '/dashboard/explorer/calendar');
  expect(facts.calendar).toEqual([['GET', ''], ['GET', '']]);
  expect(facts.outOfScope).toEqual([]);
  expect(facts.writes).toEqual([]);
});
