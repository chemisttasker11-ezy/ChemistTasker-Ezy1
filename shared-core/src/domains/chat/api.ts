import type { ChatRoomApi, ChatMessageApi, ChatUserApi, ChatReaction } from '../../types';
import type { Collection } from '../../contracts/common';
/** Domain-owned operations extracted from the established shared API. */
import { fetchApi, performApiRequest, getSessionGeneration } from '../../transport/application';
import { mapChatMessage, mapChatParticipantRecord, mapChatRoom } from './mappers';
/** Unread-only rooms must retain the backend's query-based filter. */
export function getUnreadRoomSummary() {
    return fetchApi<Collection<ChatRoomApi> & { unread_total?: number }>('/rooms/?unread=1');
}
export function getRooms() {
    return fetchApi<Collection<ChatRoomApi>>('/rooms/');
}
export function getRoomDetail(id: number | string) {
    return fetchApi<ChatRoomApi>(`/rooms/${id}/`);
}
export function getRoomMessages(id: number | string) {
    return fetchApi<Collection<ChatMessageApi>>(`/rooms/${id}/messages/`);
}
export function sendRoomMessage(id: number | string, data: unknown) {
    return fetchApi<ChatMessageApi>(`/rooms/${id}/messages/`, {
        method: 'POST',
        body: data instanceof FormData ? data : JSON.stringify(data),
    });
}
export function markRoomAsRead(id: number | string) {
    return fetchApi<{
        last_read_at: string | null;
    }>(`/rooms/${id}/read/`, { method: 'POST' });
}
export function getChatParticipants() {
    return fetchApi<Collection<Parameters<typeof mapChatParticipantRecord>[0]>>('/chat-participants/');
}
/** Discovery is separate from the history participant cache. IDs are user IDs. */
export async function searchDirectMessageContacts(query: string) {
    const q = query.trim();
    if (q.length < 2) return [];
    const data = await fetchApi<{ results: Array<{ id: number; first_name: string; last_name: string }> }>(
        '/rooms/dm-contacts/?q=' + encodeURIComponent(q),
    );
    return (data?.results ?? []).map(person => ({
        id: person.id, first_name: person.first_name, last_name: person.last_name,
    }));
}
export function startDm(data: unknown) {
    return fetchApi<ChatRoomApi>('/rooms/get-or-create-dm/', { method: 'POST', body: JSON.stringify(data) });
}
export function getOrCreateGroup(data: unknown) {
    return fetchApi<ChatRoomApi>('/rooms/get-or-create-group/', { method: 'POST', body: JSON.stringify(data) });
}
export function getOrCreateDmByUser(data: unknown) {
    return fetchApi<ChatRoomApi>('/rooms/get-or-create-dm-by-user/', { method: 'POST', body: JSON.stringify(data) });
}
export interface ShiftContactApi {
    pharmacy_id: number | null;
    pharmacy_name: string;
    pharmacies?: Array<{
        id: number | string;
        name: string;
    }>;
    shift_id?: number | null;
    shift_date?: string | null;
    role: string;
    user: ChatUserApi;
}
export function fetchShiftContacts() {
    return fetchApi('/rooms/shift-contacts/');
}
export function updateMessage(messageId: number | string, data: unknown) {
    return fetchApi<ChatMessageApi>(`/messages/${messageId}/`, { method: 'PATCH', body: JSON.stringify(data) });
}
export function deleteMessage(messageId: number | string) {
    return fetchApi(`/messages/${messageId}/`, { method: 'DELETE' });
}
export function reactToMessage(messageId: number | string, data: unknown) {
    return fetchApi<void>(`/messages/${messageId}/react/`, { method: 'POST', body: JSON.stringify(data) });
}
export function toggleRoomPin(roomId: number | string, data: unknown) {
    return fetchApi<ChatRoomApi>(`/rooms/${roomId}/toggle-pin/`, { method: 'POST', body: JSON.stringify(data) });
}
export function deleteRoomRequest(roomId: number | string) {
    return fetchApi(`/rooms/${roomId}/`, { method: 'DELETE' });
}
export async function fetchRooms() {
    const data = await getRooms();
    const list = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
            ? data
            : [];
    return list.map(mapChatRoom);
}
export async function fetchRoom(roomId: number | string) {
    const data = await getRoomDetail(roomId);
    return mapChatRoom(data);
}
export async function fetchRoomMessagesService(roomId: number | string) {
    const data = await getRoomMessages(roomId);
    const list = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
            ? data
            : [];
    return {
        messages: list.map(mapChatMessage),
        next: data?.next ?? null,
    };
}
export async function fetchRoomMessagesByUrl(url: string) {
    const data = await fetchApi<Collection<ChatMessageApi>>(url);
    const list = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
            ? data
            : [];
    return {
        messages: list.map(mapChatMessage),
        next: data?.next ?? null,
    };
}
/** Protected binary chat attachment. A caller cannot supply an arbitrary URL.
 * The API authorizes the current participant for each read, even after revocation.
 */
export async function downloadChatAttachment(messageId: number): Promise<Blob> {
    if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error('Invalid message ID.');
    const response = await performApiRequest(`/messages/${messageId}/attachment/`, { method: 'GET' });
    return response.blob();
}
export async function sendRoomMessageService(roomId: number | string, payload: unknown) {
    const data = await sendRoomMessage(roomId, payload);
    return mapChatMessage(data);
}
export async function markRoomAsReadService(roomId: number | string) {
    const data = await markRoomAsRead(roomId);
    return data?.last_read_at ?? null;
}
export async function startDirectMessageByMembership(participantMembershipId: number | string, pharmacyId: number | string | null) {
    const data = await startDm({
        partner_membership_id: participantMembershipId,
    });
    return mapChatRoom(data);
}
export async function createOrUpdateGroupRoom(payload: {
    roomId?: number | string;
    title?: string;
    participants?: number[];
}) {
    const body = {
        room_id: payload.roomId,
        title: payload.title,
        participant_ids: payload.participants,
    };
    const data = await getOrCreateGroup(body);
    return mapChatRoom(data);
}
export async function getOrCreatePharmacyGroup(pharmacyId: number | string) {
    const data = await getOrCreateGroup({ pharmacy_id: pharmacyId });
    return mapChatRoom(data);
}
export async function startDirectMessageByUser(partnerUserId: number | string) {
    const data = await getOrCreateDmByUser({ partner_user_id: partnerUserId });
    return mapChatRoom(data);
}
export async function fetchChatParticipants() {
    const data = await getChatParticipants();
    const list = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
            ? data
            : [];
    return list.map(mapChatParticipantRecord);
}
export async function fetchRoomMessages(nextUrl: string) {
    return fetchRoomMessagesByUrl(nextUrl);
}
export async function updateMessageService(messageId: number | string, body: unknown) {
    const data = await updateMessage(messageId, { body });
    return mapChatMessage(data);
}
export async function deleteMessageService(messageId: number | string) {
    await deleteMessage(messageId);
}
/** The existing empty 201/204 response is an authoritative add/remove acknowledgement. */
export async function reactToMessageOutcome(messageId: number | string, reaction: string): Promise<boolean> {
    const response = await performApiRequest(`/messages/${messageId}/react/`, {
        method: 'POST', body: JSON.stringify({ reaction }),
    }, { jsonContentTypeWithoutBody: true });
    if (response.status === 201) return true;
    if (response.status === 204) return false;
    throw new Error('Unexpected reaction response.');
}

export function applyOwnReactionOutcome(reactions: readonly ChatReaction[] | undefined, userId: number, reaction: string, active: boolean): ChatReaction[] {
    const other = (reactions ?? []).filter(item => item.user_id !== userId);
    return active ? [...other, { user_id: userId, reaction }] : other;
}

export async function reactToMessageService(messageId: number | string, reaction: string) {
    // Keep the legacy void contract for existing consumers.
    await reactToMessage(messageId, { reaction });
}
export async function deleteRoomService(roomId: number | string) {
    await deleteRoomRequest(roomId);
}
export async function toggleRoomPinService(roomId: number | string, payload: {
    target?: string;
    message_id?: number | null;
    messageId?: number | null;
}) {
    // Normalize camelCase to the API's expected snake_case
    const body: {
        target?: string;
        message_id?: number | null;
    } = { target: payload?.target };
    if (payload?.message_id !== undefined) {
        body['message_id'] = payload.message_id;
    }
    if (payload?.messageId !== undefined) {
        body['message_id'] = payload.messageId;
    }
    const data = await toggleRoomPin(roomId, body);
    return mapChatRoom(data);
}


/** Server expiry is authoritative; no local timer or account-shared persistence. */
export const CHAT_MUTE_CHOICES = [
    { value: '1h', label: '1 hour' },
    { value: '8h', label: '8 hours' },
    { value: '24h', label: '24 hours' },
    { value: '7d', label: '7 days' },
    { value: 'indefinite', label: 'Until I turn it off' },
    { value: 'off', label: 'Unmute' },
] as const;
export type ChatMuteDuration = typeof CHAT_MUTE_CHOICES[number]['value'];
export type ChatMuteState = { muted: boolean; muted_until: string | null };

function chatMutePath(roomId?: number) {
    if (roomId === undefined) return '/rooms/notification-preference/';
    if (!Number.isSafeInteger(roomId) || roomId <= 0) throw new Error('Invalid room ID.');
    return `/rooms/${roomId}/mute/`;
}
export function getChatMute(roomId?: number) {
    return fetchApi<ChatMuteState>(chatMutePath(roomId));
}
export function setChatMute(duration: ChatMuteDuration, roomId?: number) {
    return fetchApi<ChatMuteState>(chatMutePath(roomId), {
        method: 'PUT', body: JSON.stringify({ duration }),
    });
}

/** Capture the application transport's session before starting a preference interaction. */
export function captureChatPreferenceSession(): () => boolean {
    const generation = getSessionGeneration();
    return () => generation === getSessionGeneration();
}


export type ReactionSnapshot = { reaction_revision: number; reactions: ChatReaction[] };
type ReactionState = { reaction_revision?: number; reactions?: ChatReaction[]; is_deleted?: boolean };

export function setMessageReaction(messageId: number, reaction: string | null) {
    return fetchApi<ReactionSnapshot>(`/messages/${messageId}/react/`, {
        method: 'PUT', body: JSON.stringify({ reaction }),
    });
}

/** Both committed HTTP and socket snapshots carry the same monotonically increasing version. */
export function applyReactionSnapshot<T extends ReactionState>(message: T, snapshot: Partial<ReactionSnapshot>): T {
    const revision = snapshot.reaction_revision;
    if (message.is_deleted || typeof revision !== 'number' || !Number.isSafeInteger(revision)
        || revision < 0 || !Array.isArray(snapshot.reactions) || revision < (message.reaction_revision ?? -1)) return message;
    return { ...message, reaction_revision: revision, reactions: snapshot.reactions };
}

/** A late message edit or history response cannot erase a newer reaction snapshot. */
export function preserveNewerReactionSnapshot<T extends ReactionState>(current: T, incoming: T): T {
    if (current.is_deleted) return current;
    if (incoming.is_deleted) return incoming;
    if ((current.reaction_revision ?? -1) > (incoming.reaction_revision ?? -1)) {
        return { ...incoming, reaction_revision: current.reaction_revision, reactions: current.reactions };
    }
    return incoming;
}


export const CHAT_REPORT_REASONS = [
    { value: 'harassment', label: 'Harassment or abuse' },
    { value: 'spam', label: 'Spam or scam' },
    { value: 'privacy', label: 'Privacy or confidential information' },
    { value: 'inappropriate', label: 'Offensive or inappropriate' },
    { value: 'other', label: 'Something else' },
] as const;
export type ChatReportReason = typeof CHAT_REPORT_REASONS[number]['value'];
export type ChatReportTarget = { kind: 'message'; messageId: number }
    | { kind: 'user'; roomId: number; userId: number };

export function submitChatReport(target: ChatReportTarget, reason: ChatReportReason, details: string) {
    const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
    if (target.kind === 'message' ? !validId(target.messageId) : !validId(target.roomId) || !validId(target.userId)) {
        throw new Error('Invalid chat report target.');
    }
    const path = target.kind === 'message' ? `/messages/${target.messageId}/report/` : `/rooms/${target.roomId}/report-user/`;
    return fetchApi<{ detail: string }>(path, {
        method: 'POST',
        body: JSON.stringify({ reason, details, ...(target.kind === 'user' ? { user_id: target.userId } : {}) }),
    });
}

export type BlockedChatContact = { user_id: number; name: string; created_at: string };

export function getBlockedChatContacts() {
    return fetchApi<{ results: BlockedChatContact[] }>('/rooms/blocked-contacts/');
}

export function blockChatContact(roomId: number, userId: number) {
    if (![roomId, userId].every(id => Number.isSafeInteger(id) && id > 0)) {
        throw new Error('Invalid chat block target.');
    }
    return fetchApi<{ detail: string }>(`/rooms/${roomId}/block-user/`, {
        method: 'POST', body: JSON.stringify({ user_id: userId }),
    });
}

export function unblockChatContact(userId: number) {
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('Invalid chat block target.');
    return fetchApi<void>(`/rooms/blocked-contacts/${userId}/`, { method: 'DELETE' });
}
