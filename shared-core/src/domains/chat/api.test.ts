import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { fetchChatParticipants, reactToMessageService, startDirectMessageByMembership } from './api';

describe('room authority contract', () => {
    it('preserves explicit permissions and fails closed when missing', async () => {
        const { mapChatRoom } = await import('./mappers');
        const base = { id: 1, type: 'GROUP' as const, title: 'Team', participant_ids: [1, 2], is_pinned: false, pinned_message: null };
        expect(mapChatRoom(base)).toMatchObject({ can_manage: false, can_delete: false, can_moderate: false, my_is_admin: false });
        expect(mapChatRoom({ ...base, created_by_user_id: 99, can_write: true, can_manage: true, can_delete: false, can_moderate: true, my_is_admin: true }))
            .toMatchObject({ created_by_user_id: 99, can_write: true, can_manage: true, can_delete: false, can_moderate: true, my_is_admin: true });
    });
});

describe('chat reaction response contract', () => {
    it.each([
        ['add', 201, '❤️'],
        ['change', 201, '🔥'],
        ['remove', 204, '🔥'],
    ])('accepts an empty %s response', async (_action, status, reaction) => {
        const fetchImpl = vi.fn(async () => new Response(null, { status }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });

        await expect(reactToMessageService(448, reaction)).resolves.toBeUndefined();
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(String(url)).toBe('https://example.test/api/v1/messages/448/react/');
        expect(options.method).toBe('POST');
        expect(JSON.parse(options.body as string)).toEqual({ reaction });
    });

    it('still rejects an API failure', async () => {
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ detail: 'Invalid reaction.' }), {
            status: 400, headers: { 'Content-Type': 'application/json' },
        }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        await expect(reactToMessageService(448, 'invalid')).rejects.toThrow('Invalid reaction.');
    });
});

describe('chat participant identity contract', () => {
    it('exposes searchable names without replacing membership IDs with user IDs', async () => {
        const fetchImpl = vi.fn(async (url: RequestInfo | URL) => new Response(JSON.stringify(
            String(url).includes('chat-participants')
                ? { results: [{ id: 7, user_details: { id: 91, first_name: 'Omar', last_name: 'Ali', email: 'omar@example.test' } }] }
                : { id: 12, type: 'DM', title: '', participant_ids: [7] },
        ), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        const participants = await fetchChatParticipants();
        const matches = participants.filter((person: any) => `${person.firstName} ${person.lastName}`.toLowerCase().includes('omar'));
        expect(matches).toHaveLength(1);
        expect(participants.filter((person: any) => `${person.firstName} ${person.lastName}`.toLowerCase().includes('unrelated'))).toHaveLength(0);
        expect(matches[0]).toMatchObject({ id: 7, membership_id: 7, firstName: 'Omar', email: 'omar@example.test', userDetails: { id: 91 } });
        await startDirectMessageByMembership((matches[0] as any).membership_id, null);
        expect(JSON.parse((fetchImpl.mock.calls[1] as any)[1].body)).toEqual({ partner_membership_id: 7 });
    });
});

describe('chat multipart ownership contract', () => {
    it('passes the same FormData to transport without forcing a JSON boundary', async () => {
        const { sendRoomMessage } = await import('./api');
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify([{ id: 71 }]), {
            status: 201, headers: { 'Content-Type': 'application/json' },
        }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        const form = new FormData();
        form.append('attachments', new Blob(['%PDF-1.4 test']), 'report.pdf');
        form.append('attachments', new Blob(['test image']), 'image.png');
        await sendRoomMessage(12, form);
        const [, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(options.body).toBe(form);
        expect(new Headers(options.headers).has('Content-Type')).toBe(false);
        expect(form.getAll('attachments')).toHaveLength(2);
    });
});


describe('current DM discovery contract', () => {
    it('searches by name through the authenticated endpoint and returns user IDs only', async () => {
        const { searchDirectMessageContacts, startDirectMessageByUser } = await import('./api');
        const fetchImpl = vi.fn(async (url: RequestInfo | URL) => new Response(JSON.stringify(
            String(url).includes('dm-contacts')
                ? { results: [{ id: 91, first_name: 'Nora', last_name: 'Ali', email: 'must-not-escape@example.test' }] }
                : { id: 12, type: 'DM', title: '', participant_ids: [7] },
        ), { headers: { 'content-type': 'application/json' } }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        expect(await searchDirectMessageContacts('N')).toEqual([]);
        expect(fetchImpl).not.toHaveBeenCalled();
        const people = await searchDirectMessageContacts('Nora Ali');
        expect(people).toEqual([{ id: 91, first_name: 'Nora', last_name: 'Ali' }]);
        const [url, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(new URL(String(url)).pathname).toBe('/api/v1/rooms/dm-contacts/');
        expect(new URL(String(url)).searchParams.get('q')).toBe('Nora Ali');
        expect(new Headers(options.headers).get('Authorization')).toBe('Bearer fixture-token');
        await startDirectMessageByUser(people[0].id);
        expect(JSON.parse((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ partner_user_id: 91 });
    });
});

describe('full emoji acknowledgement contract', () => {
    it.each([[201, true], [204, false]] as const)('uses HTTP %s rather than locally toggling a live result', async (status, active) => {
        const { reactToMessageOutcome, applyOwnReactionOutcome } = await import('./api');
        const fetchImpl = vi.fn(async () => new Response(null, { status }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        const emoji = '👩🏾‍⚕️';
        expect(await reactToMessageOutcome(448, emoji)).toBe(active);
        const other = [{ user_id: 19, reaction: '🇦🇺' }];
        const alreadyApplied = active ? [...other, { user_id: 7, reaction: emoji }] : other;
        expect(applyOwnReactionOutcome(alreadyApplied, 7, emoji, active)).toEqual(alreadyApplied);
        expect(applyOwnReactionOutcome([...other, { user_id: 7, reaction: '👍' }], 7, emoji, active)).toEqual(alreadyApplied);
        const [, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(JSON.parse(options.body as string)).toEqual({ reaction: emoji });
    });
});


describe('chat mute contract', () => {
    it('uses only the authenticated room or global scope and server expiry', async () => {
        const { getChatMute, setChatMute } = await import('./api');
        const state = { muted: true, muted_until: '2026-11-29T16:00:00Z' };
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify(state), { headers: { 'content-type': 'application/json' } }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        expect(await getChatMute()).toEqual(state);
        expect(await setChatMute('8h', 12)).toEqual(state);
        const [url, options] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
        expect(String(url)).toBe('https://example.test/api/v1/rooms/12/mute/');
        expect(options.method).toBe('PUT');
        expect(JSON.parse(options.body as string)).toEqual({ duration: '8h' });
        expect(() => getChatMute(-1)).toThrow('Invalid room ID.');
        expect(fetchImpl).toHaveBeenCalledTimes(2);
    });
});


it('chat preference operations reject stale application sessions at the interaction boundary', async () => {
    const { captureChatPreferenceSession } = await import('./api');
    let generation = 1;
    configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', getSessionGeneration: () => generation });
    const current = captureChatPreferenceSession();
    expect(current()).toBe(true);
    generation += 1;
    expect(current()).toBe(false);
    expect(captureChatPreferenceSession()()).toBe(true);
});


describe('revisioned reactions', () => {
    it('keeps the newest complete snapshot regardless of acknowledgement/event arrival order', async () => {
        const { applyReactionSnapshot, preserveNewerReactionSnapshot } = await import('./api');
        const base = { id: 42, reaction_revision: 0, reactions: [] as { user_id: number; reaction: string }[] };
        const otherFirst = { reaction_revision: 1, reactions: [{ user_id: 9, reaction: '👍' }] };
        const ownAck = { reaction_revision: 2, reactions: [...otherFirst.reactions, { user_id: 8, reaction: '🇦🇺' }] };
        const later = { reaction_revision: 3, reactions: [{ user_id: 8, reaction: '🇦🇺' }] };
        for (const order of [[otherFirst, ownAck, later], [later, ownAck, otherFirst], [ownAck, otherFirst, later]]) {
            expect(order.reduce((state, next) => applyReactionSnapshot(state, next), base)).toEqual({ ...base, ...later });
        }
        expect(preserveNewerReactionSnapshot({ ...base, ...later }, { ...base, ...ownAck })).toEqual({ ...base, ...later });
        expect(applyReactionSnapshot({ ...base, is_deleted: true }, later)).toEqual({ ...base, is_deleted: true });
    });
    it('uses a retry-safe explicit reaction or null with the canonical endpoint', async () => {
        const { setMessageReaction } = await import('./api');
        const snapshot = { reaction_revision: 8, reactions: [] };
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify(snapshot), { headers: { 'content-type': 'application/json' } }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        expect(await setMessageReaction(42, null)).toEqual(snapshot);
        const [url, options] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
        expect(String(url)).toBe('https://example.test/api/v1/messages/42/react/');
        expect(options.method).toBe('PUT');
        expect(JSON.parse(options.body as string)).toEqual({ reaction: null });
    });
});


describe('private chat reports', () => {
    it('uses the authenticated room/message endpoint without a claimed reporter identity', async () => {
        const { submitChatReport } = await import('./api');
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ detail: 'Report received.' }), {
            status: 201, headers: { 'content-type': 'application/json' },
        }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        await submitChatReport({ kind: 'message', messageId: 11 }, 'privacy', '');
        await submitChatReport({ kind: 'user', roomId: 22, userId: 33 }, 'harassment', 'Unwanted contact');
        const calls = fetchImpl.mock.calls as unknown as [string, RequestInit][];
        expect(calls.map(([url, options]) => [new URL(String(url)).pathname, options.method, JSON.parse(options.body as string)])).toEqual([
            ['/api/v1/messages/11/report/', 'POST', { reason: 'privacy', details: '' }],
            ['/api/v1/rooms/22/report-user/', 'POST', { reason: 'harassment', details: 'Unwanted contact', user_id: 33 }],
        ]);
        expect(() => submitChatReport({ kind: 'message', messageId: 0 }, 'spam', '')).toThrow('Invalid chat report target.');
        expect(fetchImpl).toHaveBeenCalledTimes(2);
    });
});

describe('private chat blocks', () => {
    it('uses the authenticated owner scope and validates target IDs', async () => {
        const { getBlockedChatContacts, blockChatContact, unblockChatContact } = await import('./api');
        const fetchImpl = vi.fn(async (_url: string, options?: RequestInit) =>
            options?.method === 'DELETE' ? new Response(null, { status: 204 }) :
                new Response(JSON.stringify({ results: [] }), { headers: { 'content-type': 'application/json' } }));
        configureApi({ baseURL: 'https://example.test/api/v1', getToken: () => 'fixture-token', fetchImpl });
        expect(await getBlockedChatContacts()).toEqual({ results: [] });
        await blockChatContact(12, 30);
        await unblockChatContact(30);
        const calls = fetchImpl.mock.calls as unknown as [string, RequestInit][];
        expect(calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
            '/api/v1/rooms/blocked-contacts/', '/api/v1/rooms/12/block-user/', '/api/v1/rooms/blocked-contacts/30/',
        ]);
        expect(calls[1][1].method).toBe('POST');
        expect(JSON.parse(calls[1][1].body as string)).toEqual({ user_id: 30 });
        expect(calls[2][1].method).toBe('DELETE');
        expect(() => blockChatContact(0, 30)).toThrow('Invalid chat block target.');
        expect(() => unblockChatContact(-1)).toThrow('Invalid chat block target.');
        expect(fetchImpl).toHaveBeenCalledTimes(3);
    });
});
