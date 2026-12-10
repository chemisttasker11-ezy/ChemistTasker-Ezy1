import { test, expect } from '@playwright/test';
import { installApiFixture, json, roleUsers } from './support/apiFixture.mjs';

const room = (id, title) => ({ id, title, type: 'GROUP', pharmacy: null, participant_ids: [702, 704], my_membership_id: 702, unread_count: 0, updated_at: '2026-10-10T09:00:00Z' });
const message = (id, body = `Message ${id}`) => ({ id, conversation: 11, body, sender: { id: 702, pharmacy: 101, user_details: { id: 4, username: 'pharmacist-breadth', first_name: 'Smoke', last_name: 'Worker' } }, created_at: `2026-10-10T09:${String(id % 60).padStart(2, '0')}:00Z`, attachment_url: null, is_deleted: false });
const collection = results => ({ count: results.length, results, next: null, previous: null });

async function openChat(page, { messages = [message(20, 'Original message')], failSend = false, paginate = false, pinnedMessage = null, readOnly = false, failReport = false } = {}) {
  const sends = []; const edits = []; const reports = []; let moreCalls = 0;
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method, url }) => {
    if (pinnedMessage && path.endsWith('/users/ws-ticket/')) return json(route, { ticket: 'chat-test-ticket' });
    if (path.endsWith('/rooms/')) return json(route, collection([{ ...room(11, 'Team One'), can_write: !readOnly, pinned_message: pinnedMessage,
      last_message: messages[0] ? { ...messages[0], sender: messages[0].sender.id } : null }, room(12, 'Team Two')]));
    if (path.endsWith('/chat-participants/')) return json(route, collection([{ id: 702, user_details: { id: 4, first_name: 'Smoke', last_name: 'Worker' } }, { id: 704, user_details: { id: 8, first_name: 'Jane', last_name: 'Colleague' } }]));
    if (/\/rooms\/\d+\/$/.test(path)) {
      const id = Number(path.match(/(\d+)\/$/)[1]);
      return json(route, { ...room(id, id === 11 ? 'Team One' : 'Team Two'), can_write: !readOnly, pinned_message: id === 11 ? pinnedMessage : null,
        last_message: id === 11 && messages[0] ? { ...messages[0], sender: messages[0].sender.id } : null });
    }
    if (path.endsWith('/rooms/11/messages/') && method === 'GET') {
      if (url.searchParams.has('page')) {
        moreCalls += 1;
        await new Promise(resolve => setTimeout(resolve, 150));
        return json(route, collection(Array.from({ length: 15 }, (_, i) => message(19 - i))));
      }
      return json(route, { ...collection(messages), next: paginate ? `${url.origin}${path}?page=2` : null });
    }
    if (path.endsWith('/rooms/12/messages/') && method === 'GET') return json(route, collection([]));
    if (/\/rooms\/\d+\/messages\/$/.test(path) && method === 'POST') {
      sends.push({ path, body: route.request().postData(), type: route.request().headers()['content-type'] });
      if (failSend && sends.length === 1) return json(route, { detail: 'Send failed' }, 500);
      return json(route, message(91, 'Sent message'));
    }
    if (path.endsWith('/rooms/11/report-user/') && method === 'POST') {
      reports.push({ path, body: route.request().postDataJSON() });
      await new Promise(resolve => setTimeout(resolve, 100));
      return failReport && reports.length === 1 ? json(route, { detail: 'Unavailable' }, 503) : json(route, { detail: 'Report received.' }, 201);
    }
    if (/\/messages\/\d+\/$/.test(path) && method === 'PATCH') {
      const body = route.request().postDataJSON(); edits.push({ path, body });
      return json(route, { ...message(20, body.body), is_edited: true });
    }
    return undefined;
  });
  await page.goto('/dashboard/pharmacist/chat?conversationId=11');
  if (readOnly) await expect(page.getByText('This conversation is read-only. You can still view its history.')).toBeVisible();
  else await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
  return { sends, edits, reports, moreCalls: () => moreCalls };
}

test('an empty conversation filter offers a direct return to the same list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const roomCalls = [];
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (path.endsWith('/rooms/')) {
      roomCalls.push(method);
      return json(route, collection([room(11, 'Team One')]));
    }
  });
  await page.goto('/dashboard/pharmacist/chat');
  await expect(page.getByText('Team One', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'DM', exact: true }).click();
  await expect(page.getByText('No direct messages', { exact: true })).toBeVisible();
  const before = [...roomCalls];
  await page.getByRole('button', { name: 'Show all conversations' }).press('Enter');
  await expect(page.getByText('Team One', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(roomCalls).toEqual(before);
  expect(roomCalls.every(method => method === 'GET')).toBe(true);
});

test('reopening a cached room fetches missed messages before marking it read', async ({ page }) => {
  const messages = [message(20, 'Already seen')];
  await openChat(page, { messages });
  await expect(page.getByRole('log').getByText('Already seen', { exact: true })).toBeVisible();
  const back = page.getByRole('button', { name: 'Back to conversations', exact: true });
  if (await back.isVisible()) await back.click();
  await page.getByText('Team Two', { exact: true }).click();
  await expect(page.getByRole('log').getByText('Already seen', { exact: true })).toHaveCount(0);
  messages.unshift(message(21, 'Arrived while closed'));
  if (await back.isVisible()) await back.click();
  await page.getByText('Team One', { exact: true }).click();
  await expect(page.getByRole('log').getByText('Arrived while closed', { exact: true })).toBeVisible();
  await expect(page.getByRole('log').getByText('Already seen', { exact: true })).toBeVisible();
});

test('a room read outage offers a keyboard retry and never looks empty or enables sending', async ({ page }) => {
  const operations = [];
  let attempts = 0;
  await installApiFixture(page, roleUsers.pharmacist, (route, { path, method }) => {
    if (path.endsWith('/rooms/')) return json(route, collection([{ ...room(11, 'Team One'), can_write: true, unread_count: 1 }]));
    if (path.endsWith('/rooms/11/')) {
      operations.push(['room', method]);
      return json(route, { ...room(11, 'Team One'), can_write: true, unread_count: 1 });
    }
    if (path.endsWith('/rooms/11/messages/') && method === 'GET') {
      operations.push(['history', method]);
      return ++attempts === 1 ? json(route, { detail: 'Synthetic upstream message read failed' }, 503)
        : json(route, collection([message(20, 'Recovered message')]));
    }
    if (path.includes('/rooms/11/') && method !== 'GET') operations.push([path.split('/').at(-2), method]);
  });
  await page.goto('/dashboard/pharmacist/chat?conversationId=11');
  const conversation = page.locator('.chatpage-main');
  await expect(conversation.getByRole('alert')).toContainText('Messages couldn’t load');
  await expect(conversation.getByText(/No messages yet|Synthetic upstream/)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Wave' })).toHaveCount(0);
  await expect(conversation.getByRole('button', { name: 'Pin conversation', exact: true })).toHaveCount(0);
  expect(operations.filter(([, method]) => method !== 'GET')).toEqual([]);
  await page.getByRole('button', { name: 'Retry loading messages', exact: true }).press('Enter');
  await expect(page.getByRole('log').getByText('Recovered message', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled();
  expect(attempts).toBe(2);
  expect(operations.filter(([part, method]) => part === 'room' && method === 'GET')).toHaveLength(2);
  expect(operations.filter(([, method]) => method !== 'GET')).toEqual([['read', 'POST']]);
});

for (const deniedCode of [403, 404]) {
  test(`lost conversation access (${deniedCode}) purges cached messages and hides actions even if history also fails`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const privateMessage = message(20, 'Private cached history');
    const privilegedRoom = { ...room(11, 'Private Team'), can_write: true, pinned_message: privateMessage,
      last_message: { ...privateMessage, sender: privateMessage.sender.id } };
    const writes = [];
    let denied = false;
    let marks = 0;
    let releaseHistory;
    const delayedHistory = new Promise(resolve => { releaseHistory = resolve; });
    await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
      if (path.endsWith('/rooms/')) return json(route, collection([privilegedRoom, room(12, 'Other Team')]));
      if (path.endsWith('/rooms/11/')) {
        if (denied) {
          await new Promise(resolve => setTimeout(resolve, 60));
          return json(route, { detail: 'Synthetic private access message' }, deniedCode);
        }
        return json(route, privilegedRoom);
      }
      if (path.endsWith('/rooms/12/')) return json(route, room(12, 'Other Team'));
      if (path.endsWith('/rooms/11/messages/') && method === 'GET') {
        if (denied && deniedCode === 404) await delayedHistory;
        return denied ? json(route, { detail: 'Synthetic mixed read failure' }, 503) : json(route, collection([privateMessage]));
      }
      if (path.endsWith('/rooms/12/messages/') && method === 'GET') return json(route, collection([]));
      if (path.endsWith('/rooms/11/read/') && method === 'POST') marks++;
      else if (path.includes('/rooms/11/') && method !== 'GET') writes.push(path);
    });
    await page.goto('/dashboard/pharmacist/chat?conversationId=11');
    await expect(page.getByRole('log').getByText('Private cached history', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to conversations', exact: true }).click();
    await page.getByText('Other Team', { exact: true }).click();
    await expect(page.getByText(/No messages yet/)).toBeVisible();
    await page.getByRole('button', { name: 'Back to conversations', exact: true }).click();
    denied = true;
    await page.getByText('Private Team', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'This conversation is unavailable', exact: true })).toBeVisible();
    releaseHistory();
    for (const text of ['Private cached history', 'Private Team', 'Synthetic private access message']) {
      await expect(page.getByText(text, { exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: 'Retry loading messages' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to conversations', exact: true }).press('Enter');
    await expect(page.getByText('Other Team', { exact: true })).toBeVisible();
    await expect(page.getByText('Private Team', { exact: true })).toHaveCount(0);
    expect(marks).toBe(1);
    expect(writes).toEqual([]);
  });
}

test('deletion events clear the message, sidebar preview, search and personal pin', async ({ page }) => {
  await page.addInitScript(() => {
    window.chatSockets = [];
    window.WebSocket = class {
      static OPEN = 1;
      readyState = 1;
      constructor(url) { this.url = url; window.chatSockets.push(this); setTimeout(() => this.onopen?.({}), 0); }
      send() {}
      close() { this.readyState = 3; }
    };
  });
  const deleted = message(20, 'Sensitive preview');
  await openChat(page, { messages: [deleted, message(19, 'Keep this message')], pinnedMessage: deleted });
  await expect(page.getByRole('log').getByText('Sensitive preview', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.chatSockets.some(socket => socket.url.includes('/ws/chat/rooms/11/')))).toBe(true);
  await page.evaluate(() => window.chatSockets.find(socket => socket.url.includes('/ws/chat/rooms/11/')).onmessage({ data: JSON.stringify({ type: 'message.deleted', message_id: 20 }) }));
  await expect(page.getByText('Sensitive preview', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('log').getByText('Keep this message', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search conversations' }).fill('Sensitive preview');
  await expect(page.getByRole('button', { name: 'Team One', exact: true })).toHaveCount(0);
});

test('failed send preserves the draft; retry sends once to the same room and clears it after success', async ({ page }) => {
  const { sends } = await openChat(page, { failSend: true });
  const draft = page.getByRole('textbox', { name: 'Message', exact: true });
  await draft.fill('Please keep this draft');
  await draft.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Message not sent' })).toBeVisible();
  await expect(draft).toHaveValue('Please keep this draft');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(draft).toHaveValue('');
  expect(sends.map(send => [send.path, JSON.parse(send.body)])).toEqual([
    ['/api/v1/rooms/11/messages/', { body: 'Please keep this draft' }],
    ['/api/v1/rooms/11/messages/', { body: 'Please keep this draft' }],
  ]);
});

test('Shift+Enter keeps a newline; editing and cancelling restore the parked draft', async ({ page }) => {
  const { sends, edits } = await openChat(page);
  const draft = page.getByRole('textbox', { name: 'Message', exact: true });
  await draft.fill('Unsent draft'); await draft.press('End'); await draft.press('Shift+Enter');
  await expect(draft).toHaveValue('Unsent draft\n'); expect(sends).toHaveLength(0);
  await page.getByRole('log').getByText('Original message', { exact: true }).hover();
  await page.getByRole('button', { name: 'Edit message', exact: true }).click();
  const edit = page.getByRole('textbox', { name: 'Edit message', exact: true });
  await edit.fill('Cancelled change'); await edit.press('Escape');
  await expect(draft).toHaveValue('Unsent draft\n'); expect(edits).toHaveLength(0);
  await page.getByRole('log').getByText('Original message', { exact: true }).hover();
  await page.getByRole('button', { name: 'Edit message', exact: true }).click();
  await edit.fill('Corrected message'); await page.getByRole('button', { name: 'Save edit', exact: true }).click();
  await expect(draft).toHaveValue('Unsent draft\n');
  expect(edits).toEqual([{ path: '/api/v1/messages/20/', body: { body: 'Corrected message' } }]);
});

test('switching rooms resets the composer and sends to the selected room', async ({ page }) => {
  const { sends } = await openChat(page);
  const draft = page.getByRole('textbox', { name: 'Message', exact: true });
  await draft.fill('Draft in first room');
  await page.getByText('Team Two', { exact: true }).click();
  await expect(draft).toHaveValue('');
  await draft.fill('Second room message'); await draft.press('Enter');
  await expect(draft).toHaveValue('');
  expect(sends).toHaveLength(1); expect(sends[0].path).toBe('/api/v1/rooms/12/messages/');
});

test('attachment previews survive a failed upload and release their object URL on removal', async ({ page }) => {
  await page.addInitScript(() => {
    window.previewUrls = { created: [], revoked: [] };
    const create = URL.createObjectURL.bind(URL); const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = file => { const url = create(file); window.previewUrls.created.push(url); return url; };
    URL.revokeObjectURL = url => { window.previewUrls.revoked.push(url); return revoke(url); };
  });
  await openChat(page, { failSend: true });
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64') });
  const preview = page.getByRole('img', { name: 'photo.png', exact: true });
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Message not sent' })).toBeVisible();
  await expect(preview).toBeVisible();
  const url = await preview.getAttribute('src');
  await page.getByRole('button', { name: 'Remove photo.png', exact: true }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => page.evaluate(url => window.previewUrls.revoked.includes(url), url)).toBe(true);
});

test('loading older messages preserves the visible message and issues one pagination request', async ({ page }) => {
  const fixture = await openChat(page, { paginate: true, messages: Array.from({ length: 30 }, (_, i) => message(49 - i, `Current ${49 - i}`)) });
  const scroller = page.getByRole('log');
  await expect(page.getByText('Current 20', { exact: true })).toBeAttached();
  await scroller.evaluate(el => { el.scrollTop = 20; el.dispatchEvent(new Event('scroll', { bubbles: true })); });
  const before = await page.getByText('Current 20', { exact: true }).boundingBox();
  await expect.poll(fixture.moreCalls).toBe(1);
  await expect(page.getByText('Message 5', { exact: true })).toBeAttached();
  const after = await page.getByText('Current 20', { exact: true }).boundingBox();
  expect(Math.abs(after.y - before.y)).toBeLessThan(5);
  expect(fixture.moreCalls()).toBe(1);
});

test('chat attachments reject raw storage origins and download via protected message endpoint', async ({ page }) => {
  const messages = [
    { ...message(81, ''), attachment_url: 'javascript:alert(1)//.png', attachment_filename: 'unsafe-script.png' },
    { ...message(82, ''), attachment_url: 'data:image/svg+xml,%3Csvg%20onload%3Dalert(1)%3E', attachment_filename: 'unsafe-data.png' },
    { ...message(83, ''), attachment_url: 'https://untrusted.example/attachment.png', attachment_filename: 'unsafe-host.png' },
    { ...message(84, ''), attachment_url: '/media/chat/old-public-link.png', attachment_filename: 'old-public-link.png' },
    { ...message(85, ''), attachment_url: 'https://exampleaccount.blob.core.windows.net/chat/secret.png?sig=token', attachment_filename: 'raw-azure.png' },
    { ...message(86, ''), attachment_url: '/api/v1/messages/86/attachment/', attachment_filename: 'protected.pdf' },
  ];
  const downloads = [];
  await openChat(page, { messages });
  // Install the protected binary handler after the catch-all API fixture:
  // Playwright resolves the most recently registered matching route first.
  await page.route('**/api/v1/messages/86/attachment/', route => {
    downloads.push({ url: route.request().url(), authorization: route.request().headers().authorization });
    return route.fulfill({ status: 200, headers: { 'Content-Type': 'application/pdf' }, body: '%PDF-1.7\\nprivate\\n' });
  });
  const log = page.getByRole('log');
  await expect(log.getByText('Attachment unavailable', { exact: true })).toHaveCount(5);
  await expect(log.locator('a[href*="/media/chat/"]')).toHaveCount(0);
  await expect(log.locator('a[href*="blob.core.windows.net"]')).toHaveCount(0);
  await expect(log.locator('img[src*="blob.core.windows.net"]')).toHaveCount(0);
  const downloadEvent = page.waitForEvent('download');
  await log.getByRole('button', { name: 'Download attachment protected.pdf' }).click();
  const file = await downloadEvent;
  expect(file.suggestedFilename()).toBe('protected.pdf');
  expect(downloads).toHaveLength(1);
  expect(downloads[0].url).toContain('/api/v1/messages/86/attachment/');
  expect(downloads[0].authorization).toMatch(/^Bearer /);
});

for (const readOnly of [false, true]) {
  test(`participant reporting works in an empty ${readOnly ? 'read-only' : 'writable'} conversation with retry`, async ({ page }) => {
    const { reports } = await openChat(page, { messages: [], readOnly, failReport: true });
    await page.getByRole('button', { name: 'Conversation safety', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Participant', exact: true })).toContainText('Jane Colleague');
    await page.getByRole('button', { name: 'Report participant', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Submit report', exact: true })).toBeDisabled();
    await page.getByRole('combobox', { name: 'Reason', exact: true }).click();
    await page.getByRole('option', { name: 'Harassment or abuse', exact: true }).click();
    await page.getByLabel('Additional details (optional)').fill('Please review this contact');
    await page.getByRole('button', { name: 'Submit report', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Unable to submit this report');
    await expect(page.getByLabel('Additional details (optional)')).toHaveValue('Please review this contact');
    await page.getByRole('button', { name: 'Submit report', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Report received');
    expect(reports).toEqual(Array(2).fill({ path: '/api/v1/rooms/11/report-user/', body: {
      user_id: 8, reason: 'harassment', details: 'Please review this contact',
    } }));
  });
}

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`chat title and controls remain reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await openChat(page);
    const header = page.locator('.conversation-header');
    await expect(header.getByRole('button', { name: 'Conversation notifications', exact: true })).toHaveCount(1);
    await expect(header.getByRole('button', { name: 'Conversation safety', exact: true })).toHaveCount(1);
    const title = header.getByRole('heading', { name: 'Team One', exact: true });
    await expect(title).toBeInViewport();
    const titleFits = await title.evaluate(node => node.scrollWidth <= node.clientWidth + 1);
    expect(titleFits, 'A short conversation title must remain readable').toBe(true);
    const controls = header.getByRole('button');
    for (const button of await controls.all()) await expect(button).toBeInViewport();
    const bounds = await header.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, scrollWidth: node.scrollWidth, width: node.clientWidth };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width + 1);
    expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.width + 1);
  });
}

test('conversation and its options are separate keyboard actions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const writes = [];
  await installApiFixture(page, roleUsers.pharmacist, async (route, { path, method }) => {
    if (path.endsWith('/rooms/')) return json(route, collection([{ ...room(11, 'Team One'), unread_count: 1 }, room(12, 'Team Two')]));
    if (path.endsWith('/rooms/11/')) return json(route, room(11, 'Team One'));
    if (path.endsWith('/rooms/11/messages/') && method === 'GET') return json(route, collection([message(20, 'Authorized history')]));
    if (path.includes('/rooms/') && method !== 'GET') writes.push(path);
    return undefined;
  });
  await page.goto('/dashboard/pharmacist/chat');
  const conversation = page.getByRole('button', { name: 'Team One, 1 unread', exact: true });
  const options = page.getByRole('button', { name: 'Options for Team One', exact: true });
  await expect(conversation.getByRole('button')).toHaveCount(0);
  await expect(conversation.getByText('Unread messages', { exact: true })).toBeVisible();
  await expect(options).toBeVisible();
  await options.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Pin conversation' })).toBeVisible();
  expect(writes).toEqual([]);
  await expect(page.getByRole('log').getByText('Authorized history')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(options).toBeFocused();
  await conversation.press('Enter');
  await expect(page.getByRole('log').getByText('Authorized history', { exact: true })).toBeVisible();
});
