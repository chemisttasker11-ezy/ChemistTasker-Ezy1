import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, FlatList, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { Text, TextInput, IconButton, Surface, Menu, Divider, Snackbar, Avatar, Icon, Button, Portal } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { ContentState } from '@/components/ui/ContentState';
import { colors, space, themed } from '@/constants/tokens';
import { shiftPersonaFromPath } from '@/roles/shared/shifts/shiftSurface';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useFocusEffect, useLocalSearchParams, usePathname, useRouter, Stack } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import {
    getRoomMessages,
    getRoomDetail,
    fetchRoomMessagesByUrl,
    sendRoomMessageService,
    downloadChatAttachment,
    markRoomAsRead,
    chatDomain,
    updateMessageService,
    deleteMessageService,
    toggleRoomPinService,
    fetchChatParticipants,
    fetchShiftContacts,
    type ChatMessage,
} from '@chemisttasker/shared-core';
import { useAuth } from '../../../context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { useLiveMessages } from './useLiveMessages';
import debounce from 'lodash.debounce';
import { triggerUnreadBump } from '@/utils/pushNotifications';
import { getActiveRoomId, setActiveRoomId } from '../chat/activeRoomState';
import { displayNameFromUser } from '../chat/displayName';
import ChatMuteControl from '../chat/ChatMuteControl';
import ChatReportDialog from '../chat/ChatReportDialog';
import { BlockContactDialog } from '../chat/ChatPrivacyControls';
import { nativeFileBytes } from '@/features/parity/nativeFileBytes';
import { isNextPageForRoom, mergeOlderMessages, shouldAutoFollowMessage } from './messageHistory';

type MessageDisplay = ChatMessage & { is_me: boolean };
type VerifiedRoomPermission = { scope: string; allowed: boolean; moderate: boolean; direct: boolean };
type ChatIdentity = {
    id?: number;
    first_name?: string | null;
    firstName?: string | null;
    last_name?: string | null;
    lastName?: string | null;
    email?: string | null;
    profile_photo_url?: string | null;
    profilePhotoUrl?: string | null;
    profile_photo?: string | null;
    profilePhoto?: string | null;
};
type IdentityRecord = { details: ChatIdentity; invited_name?: string | null };

const CHAT_ATTACHMENT_TYPES = [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
];
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

const messageKey = (item: MessageDisplay) => item.id ?? `${item.created_at}-${item.body}`;
const messageTime = (item: MessageDisplay) => {
    const time = item.created_at ? new Date(item.created_at).getTime() : 0;
    return Number.isFinite(time) ? time : 0;
};
const senderMembershipIdOf = (item: MessageDisplay) => {
    const sender: any = item.sender;
    return typeof sender?.id === 'number' ? sender.id : null;
};
const senderUserIdOf = (item: MessageDisplay) => {
    const sender: any = item.sender;
    return sender?.user_details?.id ?? sender?.user?.id ?? null;
};
const senderPayloadIdentityOf = (item: MessageDisplay): ChatIdentity => {
    const sender: any = item.sender;
    return sender?.user_details || sender?.user || sender || {};
};
const photoOf = (identity?: ChatIdentity | null) => {
    return identity?.profile_photo_url || identity?.profilePhotoUrl || identity?.profile_photo || identity?.profilePhoto || null;
};
const hasName = (identity?: ChatIdentity | null) => {
    return Boolean(`${identity?.first_name || identity?.firstName || ''} ${identity?.last_name || identity?.lastName || ''}`.trim());
};
const initialsOf = (name: string) => {
    const parts = (name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const upsertSortedMessage = (list: MessageDisplay[], incoming: MessageDisplay) => {
    const key = messageKey(incoming);
    const existingIndex = list.findIndex((msg) => messageKey(msg) === key);
    if (existingIndex >= 0) {
        const next = [...list];
        next[existingIndex] = chatDomain.preserveNewerReactionSnapshot(next[existingIndex], { ...next[existingIndex], ...incoming });
        return next;
    }

    const next = [...list];
    const incomingTime = messageTime(incoming);
    if (next.length === 0 || incomingTime >= messageTime(next[next.length - 1])) {
        next.push(incoming);
        return next;
    }

    const insertAt = next.findIndex((msg) => messageTime(msg) > incomingTime);
    if (insertAt === -1) {
        next.push(incoming);
    } else {
        next.splice(insertAt, 0, incoming);
    }
    return next;
};

const updateMessageById = (list: MessageDisplay[], messageId: number, updater: (msg: MessageDisplay) => MessageDisplay) => {
    const index = list.findIndex((msg) => msg.id === messageId);
    if (index === -1) return list;
    const next = [...list];
    next[index] = updater(next[index]);
    return next;
};

export default function SharedMessageDetailScreen() {
    const { id, name } = useLocalSearchParams();
    const router = useRouter();
    const pathname = usePathname();
    const { user, access, isLoading: authLoading } = useAuth();
    const sessionGeneration = getSessionGeneration();
    const insets = useSafeAreaInsets();

    const [messages, setMessages] = useState<MessageDisplay[]>([]);
    const [messagesRoomId, setMessagesRoomId] = useState<number | null>(null);
    const [messagesAccountId, setMessagesAccountId] = useState<number | null>(null);
    const accountRef = useRef(user?.id ?? null);
    accountRef.current = user?.id ?? null;
    const [participantCache, setParticipantCache] = useState<Record<number, IdentityRecord>>({});
    const [shiftContactByUserId, setShiftContactByUserId] = useState<Record<number, ChatIdentity>>({});
    const [newMessage, setNewMessage] = useState('');
    const [composerScope, setComposerScope] = useState('');
    const [editingId, setEditingId] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [scanningScope, setScanningScope] = useState<string | null>(null);
    const sendBusyRef = useRef(false);
    const sendScopeRef = useRef(0);
    const [menuFor, setMenuFor] = useState<number | null>(null);
    const [report, setReport] = useState<{ scope: string; target: chatDomain.ChatReportTarget } | null>(null);
    const [block, setBlock] = useState<{ scope: string; userId: number } | null>(null);
    const [customReaction, setCustomReaction] = useState<{ messageId: number; scope: string; text: string } | null>(null);
    const pendingReactions = useRef(new Set<string>());
    const [snackbar, setSnackbar] = useState<string | null>(null);
    const [roomPinned, setRoomPinned] = useState<boolean>(false);
    const [writePermission, setWritePermission] = useState<VerifiedRoomPermission | null>(null);
    const [typingUsernames, setTypingUsernames] = useState<string[]>([]);
    const typingSentRef = useRef(0);
    const [lastReadAt, setLastReadAt] = useState<string | null>(null);
    const [nextHistoryUrl, setNextHistoryUrl] = useState<string | null>(null);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [historyError, setHistoryError] = useState<string | null>(null);
    const [messageLoadError, setMessageLoadError] = useState<'unavailable' | 'connection' | null>(null);
    const [unseenMessages, setUnseenMessages] = useState(0);
    const readerNearBottomRef = useRef(true);
    const historyBusyRef = useRef(false);
    const roomGenerationRef = useRef(0);
    const shouldScrollRef = useRef<boolean>(false);

    const parseRoomId = useCallback(() => {
        if (typeof id === 'string' && /^[1-9]\d*$/.test(id)) return Number(id);
        return typeof id === 'number' ? id : NaN;
    }, [id]);

    const flatListRef = useRef<FlatList<MessageDisplay>>(null);
    const currentRoomId = parseRoomId();
    const validRoomId = Number.isSafeInteger(currentRoomId) && currentRoomId > 0;
    const currentComposerScope = `${user?.id ?? 'signed-out'}:${sessionGeneration}:${validRoomId ? currentRoomId : 'invalid'}`;
    const activeScope = useRef(currentComposerScope);
    activeScope.current = authLoading ? 'checking-session' : currentComposerScope;
    const verifiedRoom = useRef<VerifiedRoomPermission | null>(null);
    const isRoomVerified = useCallback(() => writePermission !== null && verifiedRoom.current === writePermission
        && sessionGeneration === getSessionGeneration() && activeScope.current === currentComposerScope,
        [currentComposerScope, sessionGeneration, writePermission]);
    const roomReady = writePermission?.scope === currentComposerScope && isRoomVerified();
    const visibleNewMessage = composerScope === currentComposerScope ? newMessage : '';
    const canWrite = roomReady && writePermission.allowed;
    const canModerate = roomReady && writePermission.moderate;
    const canWriteNow = () => canWrite && isRoomVerified();
    const openMessages = () => router.replace(`/${shiftPersonaFromPath(pathname) ?? 'shared'}/chat`);
    useEffect(() => {
        setNewMessage('');
        setComposerScope(currentComposerScope);
        setEditingId(null);
        setMenuFor(null);
        setCustomReaction(null);
        setReport(null);
        setBlock(null);
        setScanningScope(null);
        setRoomPinned(false);
        setTypingUsernames([]);
        setSnackbar(null);
    }, [currentComposerScope]);

    const mapMessage = useCallback((msg: any, roomId: number, index: number): MessageDisplay => {
        const senderUserId = msg.sender?.user_details?.id ?? msg.sender?.user?.id ?? msg.sender?.id ?? msg.sender;
        return {
            id: msg.id ?? `${msg.created_at ?? ''}-${index}`,
            sender: msg.sender,
            conversation: msg.conversation ?? roomId,
            body: msg.body ?? msg.content ?? '',
            created_at: msg.created_at ?? new Date().toISOString(),
            attachment_url: msg.attachment_url ?? null,
            attachment_filename: msg.attachment_filename ?? null,
            attachment_status: msg.attachment_status ?? null,
            is_deleted: msg.is_deleted,
            is_edited: msg.is_edited,
            reaction_revision: msg.reaction_revision,
            reactions: msg.reactions ?? [],
            is_pinned: msg.is_pinned,
            is_me: user?.id != null ? senderUserId === user.id : false,
        };
    }, [user?.id]);

    useEffect(() => {
        let mounted = true;
        setParticipantCache({});
        setShiftContactByUserId({});
        const identityAccountId = user?.id ?? null;
        if (!roomReady || identityAccountId == null) return () => { mounted = false; };
        const loadIdentityCaches = async () => {
            try {
                const [participantsData, shiftData] = await Promise.all([
                    fetchChatParticipants(),
                    fetchShiftContacts(),
                ]);
                if (!mounted || sessionGeneration !== getSessionGeneration() || activeScope.current !== currentComposerScope || accountRef.current !== identityAccountId) return;

                const participants = Array.isArray((participantsData as any)?.results)
                    ? (participantsData as any).results
                    : Array.isArray(participantsData)
                        ? (participantsData as any)
                        : [];
                const nextParticipantCache: Record<number, IdentityRecord> = {};
                participants.forEach((participant: any) => {
                    const membershipId = participant.id ?? participant.membership_id;
                    if (!membershipId) return;
                    const details = participant.userDetails || participant.user_details || participant.user || {};
                    nextParticipantCache[Number(membershipId)] = {
                        details: {
                            id: typeof details.id === 'number' ? details.id : undefined,
                            first_name: details.first_name ?? details.firstName ?? null,
                            firstName: details.firstName ?? details.first_name ?? null,
                            last_name: details.last_name ?? details.lastName ?? null,
                            lastName: details.lastName ?? details.last_name ?? null,
                            email: details.email ?? null,
                            profile_photo_url: details.profile_photo_url ?? details.profilePhotoUrl ?? null,
                            profilePhotoUrl: details.profilePhotoUrl ?? details.profile_photo_url ?? null,
                        },
                        invited_name: participant.invitedName ?? participant.invited_name ?? null,
                    };
                });
                setParticipantCache(nextParticipantCache);

                const shiftContacts = Array.isArray((shiftData as any)?.results)
                    ? (shiftData as any).results
                    : Array.isArray(shiftData)
                        ? (shiftData as any)
                        : [];
                const nextShiftMap: Record<number, ChatIdentity> = {};
                shiftContacts.forEach((contact: any) => {
                    const contactUser = contact?.user;
                    if (!contactUser?.id) return;
                    const existing = nextShiftMap[contactUser.id];
                    if (!existing || (!photoOf(existing) && photoOf(contactUser))) {
                        nextShiftMap[contactUser.id] = contactUser;
                    }
                });
                setShiftContactByUserId(nextShiftMap);
            } catch {
                // Identity caches are best effort; message payload remains as fallback.
            }
        };
        void loadIdentityCaches();
        return () => {
            mounted = false;
        };
    }, [currentComposerScope, roomReady, sessionGeneration, user?.id]);

    const resolveMessageIdentity = useCallback(
        (item: MessageDisplay): ChatIdentity => {
            const membershipId = senderMembershipIdOf(item);
            const userId = senderUserIdOf(item);
            const payloadIdentity = senderPayloadIdentityOf(item);
            const byMembership = membershipId ? participantCache[membershipId]?.details : null;
            const byShift = userId ? shiftContactByUserId[userId] : null;
            const source =
                (byMembership && (photoOf(byMembership) || hasName(byMembership)) ? byMembership : null) ||
                (byShift && (photoOf(byShift) || hasName(byShift)) ? byShift : null) ||
                payloadIdentity;

            return {
                ...payloadIdentity,
                ...byMembership,
                ...byShift,
                first_name: source.first_name ?? source.firstName ?? payloadIdentity.first_name ?? null,
                firstName: source.firstName ?? source.first_name ?? payloadIdentity.firstName ?? null,
                last_name: source.last_name ?? source.lastName ?? payloadIdentity.last_name ?? null,
                lastName: source.lastName ?? source.last_name ?? payloadIdentity.lastName ?? null,
                profile_photo_url: photoOf(source) || photoOf(payloadIdentity),
                profilePhotoUrl: photoOf(source) || photoOf(payloadIdentity),
            };
        },
        [participantCache, shiftContactByUserId],
    );

    const senderNameOf = useCallback(
        (item: MessageDisplay) => {
            const identity = resolveMessageIdentity(item);
            const name = displayNameFromUser(identity as any);
            return name && name !== identity.email ? name : `Member ${senderMembershipIdOf(item) ?? ''}`.trim();
        },
        [resolveMessageIdentity],
    );

    const fetchMessages = useCallback(async () => {
        if (authLoading || sessionGeneration !== getSessionGeneration() || activeScope.current !== currentComposerScope) return;
        const roomId = parseRoomId();
        const generation = ++roomGenerationRef.current;
        verifiedRoom.current = null;
        setWritePermission(null);
        sendScopeRef.current += 1;
        sendBusyRef.current = false;
        setSending(false);
        const requestedAccountId = user?.id ?? null;
        const current = () => generation === roomGenerationRef.current && sessionGeneration === getSessionGeneration()
            && activeScope.current === currentComposerScope && accountRef.current === requestedAccountId;
        setMessagesRoomId(null);
        setMessagesAccountId(null);
        setMessages([]);
        setLastReadAt(null);
        setNextHistoryUrl(null);
        setHistoryError(null);
        setMessageLoadError(null);
        setUnseenMessages(0);
        setLoadingHistory(false);
        historyBusyRef.current = false;
        readerNearBottomRef.current = true;
        shouldScrollRef.current = false;
        setLoading(true);
        if (!Number.isSafeInteger(roomId) || roomId <= 0 || requestedAccountId == null) {
            setLoading(false);
            return;
        }
        try {
            const [data, detail] = await Promise.all([getRoomMessages(roomId), getRoomDetail(roomId)]);
            if (!current()) return;
            if (detail.id !== roomId) {
                setMessageLoadError('unavailable');
                return;
            }
            const rows = Array.isArray((data as any)?.results) ? (data as any).results
                : Array.isArray(data) ? data : [];
            setMessages(current => mergeOlderMessages(current, rows.map((msg: any, idx: number) => mapMessage(msg, roomId, idx))));
            setMessagesRoomId(roomId);
            setMessagesAccountId(requestedAccountId);
            const permission = { scope: currentComposerScope, allowed: detail.can_write === true, moderate: detail.can_moderate === true, direct: detail.type === 'DM' };
            verifiedRoom.current = permission;
            setWritePermission(permission);
            const next = (data as any)?.next ?? null;
            setNextHistoryUrl(isNextPageForRoom(next, roomId) ? next : null);
            if ((data as any)?.my_last_read_at) setLastReadAt((data as any).my_last_read_at);
            shouldScrollRef.current = true;
            // Read acknowledgement is best effort and must not overwrite a newer room's state.
            try {
                const receipt = await markRoomAsRead(roomId);
                if (current() && (receipt as any)?.last_read_at) {
                    setLastReadAt((receipt as any).last_read_at);
                }
            } catch {
                // Reading remains available even when receipt submission fails.
            }
        } catch (error) {
            if (current()) {
                const response = error as { status?: number; response?: { status?: number } } | null;
                const status = response?.status ?? response?.response?.status;
                setMessageLoadError(status === 401 || status === 403 || status === 404 ? 'unavailable' : 'connection');
            }
        } finally {
            if (current()) setLoading(false);
        }
    }, [authLoading, currentComposerScope, mapMessage, parseRoomId, sessionGeneration, user?.id]);

    useEffect(() => {
        void fetchMessages();
        return () => { verifiedRoom.current = null; roomGenerationRef.current += 1; historyBusyRef.current = false; };
    }, [fetchMessages]);

    const loadOlderMessages = async () => {
        const roomId = parseRoomId();
        const generation = roomGenerationRef.current;
        const requestedAccountId = user?.id ?? null;
        if (!isRoomVerified() || loading || !isNextPageForRoom(nextHistoryUrl, roomId) || historyBusyRef.current) return;
        historyBusyRef.current = true;
        setLoadingHistory(true);
        setHistoryError(null);
        try {
            const page = await fetchRoomMessagesByUrl(nextHistoryUrl!);
            if (!isRoomVerified() || generation !== roomGenerationRef.current || accountRef.current !== requestedAccountId) return;
            setMessages(current => mergeOlderMessages(current, page.messages.map((msg: any, idx: number) => mapMessage(msg, roomId, idx))));
            setNextHistoryUrl(isNextPageForRoom(page.next, roomId) ? page.next : null);
        } catch (error: any) {
            if (generation === roomGenerationRef.current && accountRef.current === requestedAccountId) setHistoryError(error?.message || 'Older messages could not be loaded.');
        } finally {
            if (generation === roomGenerationRef.current && accountRef.current === requestedAccountId) {
                historyBusyRef.current = false;
                setLoadingHistory(false);
            }
        }
    };

    useFocusEffect(
        useCallback(() => {
            const roomId = parseRoomId();
            if (roomReady) setActiveRoomId(roomId);
            else if (validRoomId && getActiveRoomId() === roomId) setActiveRoomId(null);
            return () => {
                // Background notification filtering must resume as soon as this conversation loses focus.
                if (getActiveRoomId() === roomId) setActiveRoomId(null);
            };
        }, [parseRoomId, roomReady, validRoomId])
    );

    const wsRef = useLiveMessages(
      roomReady ? currentRoomId : null,
      access || null,
      (payload) => {
        if (!isRoomVerified() || !payload?.type) return;
        const roomId = parseRoomId();
        if (payload.type === 'chat.message' || payload.type === 'message.created') {
            const msg = payload.message || payload;
            if (Number(msg.conversation ?? msg.room ?? msg.room_id ?? roomId) !== roomId) return;
            const senderUserId =
                msg.sender?.user_details?.id ??
                msg.sender?.user?.id ??
                msg.sender?.id ??
                msg.sender;
            const mapped: MessageDisplay = {
                id: msg.id ?? `${Date.now()}`,
                sender: msg.sender,
                conversation: msg.conversation ?? roomId,
                body: msg.body ?? msg.content ?? '',
                created_at: msg.created_at ?? new Date().toISOString(),
                attachment_url: msg.attachment_url ?? null,
                attachment_filename: msg.attachment_filename ?? null,
                attachment_status: msg.attachment_status ?? null,
                is_deleted: msg.is_deleted,
                is_edited: msg.is_edited,
                reaction_revision: msg.reaction_revision,
                reactions: msg.reactions ?? [],
                is_pinned: msg.is_pinned,
                is_me: user?.id != null ? senderUserId === user.id : false,
            };
            const shouldFollow = shouldAutoFollowMessage(mapped.is_me, readerNearBottomRef.current);
            setMessages((prev) => upsertSortedMessage(prev, mapped));
            if (shouldFollow) shouldScrollRef.current = true;
            else setUnseenMessages(value => value + 1);
        } else if (payload.type === 'message.updated') {
            const msg = payload.message || payload;
            if (msg?.id) {
                setMessages((prev) =>
                    updateMessageById(prev, msg.id, (m) => ({
                        ...m,
                        body: msg.body ?? m.body,
                        is_edited: true,
                    }))
                );
            }
        } else if (payload.type === 'message.deleted') {
            setMessages((prev) => prev.filter((m) => m.id !== payload.message_id));
        } else if (payload.type === 'reaction.updated') {
            const messageId = payload.message_id;
            if (messageId) {
                setMessages((prev) =>
                    updateMessageById(prev, messageId, (m) => chatDomain.applyReactionSnapshot(m, payload))
                );
            }
        } else if (payload.type === 'typing') {
            const who = payload.user_name || payload.username || payload.user || '';
            if (!who) return;
            setTypingUsernames((prev) => {
                const set = new Set(prev);
                set.add(who);
                return Array.from(set);
            });
            setTimeout(() => {
                setTypingUsernames((prev) => prev.filter((n) => n !== who));
            }, 2000);
        }
      },
      (payload) => {
        triggerUnreadBump(payload);
      }
    );

    const sendMessage = async () => {
        const body = visibleNewMessage.trim();
        if (!canWriteNow() || !body || sendBusyRef.current) return;
        const roomId = parseRoomId();
        const sendingAccountId = user?.id ?? null;
        if (!roomId || sendingAccountId == null) return;
        const sendScope = sendScopeRef.current;
        const stillCurrent = () => canWriteNow() && sendScopeRef.current === sendScope && accountRef.current === sendingAccountId && parseRoomId() === roomId;
        sendBusyRef.current = true;
        setSending(true);
        try {
            if (editingId) {
                const updated = await updateMessageService(editingId, body);
                if (!stillCurrent()) return;
                setMessages((prev) => prev.map((m) => (m.id === updated.id ? { ...m, body: updated.body, is_edited: true } : m)));
                setEditingId(null);
                setNewMessage('');
                return;
            }

            const payload = { body, content: body };
            const sentMessage = await sendRoomMessageService(roomId, payload) as any;
            if (!stillCurrent()) return;
            const newMsg: MessageDisplay = {
                id: sentMessage.id ?? `${Date.now()}`,
                sender: sentMessage.sender,
                conversation: roomId,
                body: sentMessage.body ?? sentMessage.content ?? body,
                created_at: sentMessage.created_at ?? new Date().toISOString(),
                attachment_url: sentMessage.attachment_url ?? null,
                attachment_filename: sentMessage.attachment_filename ?? null,
                attachment_status: sentMessage.attachment_status ?? null,
                reactions: sentMessage.reactions ?? [],
                is_me: true,
            };
            setMessages((prev) => upsertSortedMessage(prev, newMsg));
            shouldScrollRef.current = true;
            setNewMessage('');
        } catch (error) {
            if (stillCurrent()) setSnackbar('Unable to send message. Your draft has been retained.');
        } finally {
            if (stillCurrent()) {
                sendBusyRef.current = false;
                setSending(false);
            }
        }
    };

    const pickAttachment = async () => {
        if (!canWriteNow() || sendBusyRef.current) return;
        const pickingAccountId = user?.id ?? null;
        const pickScope = sendScopeRef.current;
        const pickRoomId = parseRoomId();
        if (pickingAccountId == null || !Number.isSafeInteger(pickRoomId) || pickRoomId <= 0) return;
        const stillCurrent = () => canWriteNow() && sendScopeRef.current === pickScope && accountRef.current === pickingAccountId && parseRoomId() === pickRoomId;
        const res = await DocumentPicker.getDocumentAsync({
            multiple: false,
            copyToCacheDirectory: true,
            type: CHAT_ATTACHMENT_TYPES,
        });
        if (!stillCurrent() || res.canceled || !res.assets?.length) return;
        const file = res.assets[0];
        const roomId = pickRoomId;
        if (sendBusyRef.current) return;
        if (file.size && file.size > MAX_ATTACHMENT_BYTES) {
            setSnackbar('Attachments must be 15 MB or smaller.');
            return;
        }

        sendBusyRef.current = true;
        setSending(true);
        setScanningScope(currentComposerScope);
        try {
            const form = new FormData();
            const body = visibleNewMessage.trim();
            if (body) form.append('body', body);
            form.append('attachment', {
                uri: file.uri,
                name: file.name || 'upload',
                type: file.mimeType || 'application/octet-stream',
            } as any);
            const sent = await sendRoomMessageService(roomId, form as any);
            if (!stillCurrent()) return;
            if (!sent?.id) throw new Error('Attachment not saved');
            const mapped: MessageDisplay = {
                id: sent.id,
                sender: sent.sender,
                conversation: roomId,
                body: sent.body ?? body,
                created_at: sent.created_at ?? new Date().toISOString(),
                attachment_url: sent.attachment_url ?? null,
                attachment_filename: sent.attachment_filename ?? null,
                attachment_status: sent.attachment_status ?? null,
                reactions: sent.reactions ?? [],
                is_me: true,
            };
            setMessages((prev) => upsertSortedMessage(prev, mapped));
            shouldScrollRef.current = true;
            setNewMessage(''); // This was already correct, just ensuring it's not changed.
        } catch (err: any) {
            if (stillCurrent()) setSnackbar(err?.message || 'Attachment not sent. Remove the file or retry when the security check is available.');
        } finally {
            if (stillCurrent()) {
                sendBusyRef.current = false;
                setSending(false);
                setScanningScope(null);
            }
        }
    };

    const sendTyping = useCallback(async () => {
        const roomId = parseRoomId();
        if (!isRoomVerified() || !canWrite || !roomId || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const now = Date.now();
        if (now - typingSentRef.current < 2000) return; // throttle
        typingSentRef.current = now;
        try {
            wsRef.current.send(JSON.stringify({ type: 'typing', room: roomId }));
        } catch {
            // ignore
        }
    }, [parseRoomId, canWrite, isRoomVerified]);

    const debouncedTyping = useMemo(() => debounce(sendTyping, 300), [sendTyping]);

    const scrollIfNeeded = () => {
        if (!shouldScrollRef.current || loadingHistory) return;
        if (flatListRef.current) {
            flatListRef.current.scrollToEnd({ animated: false });
            shouldScrollRef.current = false;
            readerNearBottomRef.current = true;
            setUnseenMessages(0);
        }
    };

    const jumpToLatest = () => {
        shouldScrollRef.current = true;
        scrollIfNeeded();
    };

    const onReact = async (messageId: number, reaction: string) => {
        if (!canWriteNow()) return;
        const requestedRoomId = parseRoomId();
        const requestedAccountId = user?.id ?? null;
        const generation = roomGenerationRef.current;
        const sessionGeneration = getSessionGeneration();
        const stillCurrent = () => generation === roomGenerationRef.current && accountRef.current === requestedAccountId && parseRoomId() === requestedRoomId && sessionGeneration === getSessionGeneration();
        if (requestedAccountId == null || !validRoomId || messagesAccountId !== requestedAccountId || messagesRoomId !== requestedRoomId
            || !messages.some(message => message.id === messageId && !message.is_deleted)) return;
        const key = `${generation}:${messageId}`;
        if (pendingReactions.current.has(key)) return;
        pendingReactions.current.add(key);
        const currentMessage = messages.find(message => message.id === messageId);
        const desired = currentMessage?.reactions?.some(r => r.user_id === requestedAccountId && r.reaction === reaction) ? null : reaction;
        try {
            const snapshot = await chatDomain.setMessageReaction(messageId, desired);
            if (!stillCurrent()) return;
            setMessages(prev => prev.map(message => {
                if (!stillCurrent() || message.id !== messageId) return message;
                return chatDomain.applyReactionSnapshot(message, snapshot);
            }));
        } catch (err: any) {
            if (stillCurrent()) setSnackbar(err?.response?.data?.detail || 'Use one emoji and try again.');
        } finally {
            pendingReactions.current.delete(key);
        }
    };

    const onDelete = async (messageId: number) => {
        if (!canWriteNow()) return;
        const roomId = parseRoomId();
        const accountId = user?.id ?? null;
        const generation = roomGenerationRef.current;
        if (!isRoomVerified() || accountId == null || messagesAccountId !== accountId || messagesRoomId !== roomId) return;
        try {
            await deleteMessageService(messageId);
            if (generation !== roomGenerationRef.current || accountRef.current !== accountId || parseRoomId() !== roomId) return;
            setMessages(prev => prev.filter(message => message.id !== messageId));
        } catch (err: any) {
            if (generation === roomGenerationRef.current && accountRef.current === accountId && parseRoomId() === roomId) {
                setSnackbar(err?.response?.data?.detail || 'Delete failed');
            }
        }
    };

    const onEditStart = (message: MessageDisplay) => {
        if (!canWriteNow()) return;
        if (messagesAccountId !== (user?.id ?? null) || messagesRoomId !== currentRoomId) return;
        setEditingId(message.id as number);
        setComposerScope(currentComposerScope);
        setNewMessage(message.body || '');
    };

    const onPinMessage = async (messageId: number) => {
        const roomId = parseRoomId();
        const accountId = user?.id ?? null;
        const generation = roomGenerationRef.current;
        if (!isRoomVerified() || accountId == null || messagesAccountId !== accountId || messagesRoomId !== roomId) return;
        try {
            await toggleRoomPinService(roomId, { target: 'message', messageId });
            if (generation !== roomGenerationRef.current || accountRef.current !== accountId || parseRoomId() !== roomId) return;
            setMessages(prev => prev.map(message => (
                message.id === messageId ? { ...message, is_pinned: !message.is_pinned } : message
            )));
        } catch {
            if (generation === roomGenerationRef.current && accountRef.current === accountId) {
                setSnackbar('Unable to update pinned message.');
            }
        }
    };

    const onPinRoom = async () => {
        const roomId = parseRoomId();
        const accountId = user?.id ?? null;
        const generation = roomGenerationRef.current;
        if (!isRoomVerified() || accountId == null || messagesAccountId !== accountId || messagesRoomId !== roomId) return;
        try {
            const updated = await toggleRoomPinService(roomId, { target: 'conversation' });
            if (generation === roomGenerationRef.current && accountRef.current === accountId && parseRoomId() === roomId) {
                setRoomPinned(!!updated?.is_pinned);
            }
        } catch {
            if (generation === roomGenerationRef.current && accountRef.current === accountId) {
                setSnackbar('Unable to update conversation pin.');
            }
        }
    };

    const viewerReaction = useCallback(
        (item: MessageDisplay) => {
            if (!user?.id || !item.reactions) return null;
            return item.reactions.find((r) => r.user_id === user.id)?.reaction || null;
        },
        [user?.id],
    );
    // Emoji options for sending.
    const REACTION_EMOJIS = ['👍', '❤️', '🔥', '💩'];

    const REACTION_DISPLAY: Record<string, string> = {
        '👍': '👍',
        '❤️': '❤️',
        '🔥': '🔥',
        '💩': '💩',
    };
    const reactionToEmoji = (value: string) => REACTION_DISPLAY[value] ?? value;

const pinnedMessage = useMemo(() => {
        if (messagesRoomId !== currentRoomId || messagesAccountId !== (user?.id ?? null)) return null;
        const pinned = messages.filter((m) => m.is_pinned);
        if (!pinned.length) return null;
        return pinned.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
    }, [messages, messagesRoomId, messagesAccountId, currentRoomId, user?.id]);

    const renderReactions = (item: MessageDisplay) => {
        if (!item.reactions || item.reactions.length === 0) return null;
        const grouped = item.reactions.reduce<Record<string, number>>((acc, r) => {
            acc[r.reaction] = (acc[r.reaction] || 0) + 1;
            return acc;
        }, {});
        const mine = viewerReaction(item);
        return ( // This was already correct, just ensuring it's not changed.
            <View style={styles.reactionsRow}>
                {Object.entries(grouped).map(([payload, count]) => {
                    const emoji = reactionToEmoji(payload);
                    return (
                        <View key={emoji} style={[styles.reactionChip, mine === payload ? styles.myReactionChip : null]}>
                            <Text style={{ fontSize: 12 }}>{emoji} {count}</Text>
                        </View>
                    );
                })}
            </View>
        );
    };

    const renderMessage = ({ item }: { item: MessageDisplay; index: number }) => {
        const isMe = item.is_me;
        const reportUserId = senderUserIdOf(item);
        const mayReport = !isMe && !item.is_deleted && user?.id != null && reportUserId != null && reportUserId !== user.id;
        const senderName = senderNameOf(item);
        const senderPhoto = photoOf(resolveMessageIdentity(item));
        const attachmentAvailable = Number.isSafeInteger(item.id) && Number(item.id) > 0 &&
            item.attachment_url === `/api/v1/messages/${item.id}/attachment/`;
        const openAttachment = async () => {
            if (!isRoomVerified() || !attachmentAvailable) return;
            const accountId = user?.id ?? null;
            const roomId = parseRoomId();
            const generation = roomGenerationRef.current;
            const sessionGeneration = getSessionGeneration();
            const current = () => generation === roomGenerationRef.current && sessionGeneration === getSessionGeneration() && accountId != null && accountRef.current === accountId && parseRoomId() === roomId;
            if (!current()) return;
            let file: File | null = null;
            try {
                if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is unavailable on this device.');
                if (!current()) return;
                const blob = await downloadChatAttachment(Number(item.id));
                if (!current()) return;
                const bytes = await nativeFileBytes(blob);
                if (!current()) return;
                if (!bytes.length || bytes.length > 15 * 1024 * 1024) throw new Error('Attachment size is invalid.');
                const safeName = String(item.attachment_filename || 'attachment')
                    .replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 90);
                file = new File(Paths.cache, `chat-${item.id}-${Date.now()}-${safeName}`);
                file.create({ overwrite: false });
                await file.write(bytes);
                if (!current()) return;
                await Sharing.shareAsync(file.uri, {
                    dialogTitle: 'Open or share chat attachment',
                    mimeType: blob.type || 'application/octet-stream',
                });
            } catch {
                if (current()) setSnackbar('Unable to open attachment. Check your access and connection.');
            } finally {
                if (file) {
                    try { file.delete(); } catch { /* platform share provider may have moved it */ }
                }
            }
        };
        return (
            <View style={[
                styles.messageContainer,
                isMe ? styles.myMessageContainer : styles.theirMessageContainer,
            ]}>
                <View style={styles.avatarSlot}>
                    {senderPhoto ? (
                        <Avatar.Image size={34} source={{ uri: senderPhoto }} style={styles.senderAvatar} />
                    ) : (
                        <Avatar.Text size={34} label={initialsOf(senderName)} style={styles.senderAvatar} labelStyle={styles.senderAvatarLabel} />
                    )}
                </View>
                <TouchableOpacity
                    activeOpacity={0.9}
                    onLongPress={() => setMenuFor(item.id as number)}
                    style={styles.messageTouchTarget}
                >
                    <Surface
                        style={[
                            styles.messageBubble,
                            isMe ? styles.myMessageBubble : styles.theirMessageBubble,
                            item.is_pinned ? styles.pinned : null,
                        ]}
                        elevation={1}
                    >
                        <View style={styles.bubbleHeader}>
                            <Text style={[styles.senderName, isMe ? styles.mySenderName : styles.theirSenderName]}>{senderName}</Text>
                            <Text style={[
                                styles.messageText,
                                isMe ? styles.myMessageText : styles.theirMessageText
                            ]}>
                            {item.body}
                            {item.is_edited ? ' (edited)' : ''}
                            </Text>
                        </View>
                    {item.attachment_status === 'pending_review' && <Text accessibilityRole="text" style={styles.attachmentLabel}>Attachment awaiting security review.</Text>}
                    {item.attachment_status === 'rejected' && <Text accessibilityRole="text" style={styles.attachmentLabel}>Attachment rejected by the security check.</Text>}
                    {item.attachment_url && !attachmentAvailable ? (
                        <Text accessibilityRole="alert" style={styles.attachmentLabel}>Attachment unavailable</Text>
                    ) : null}
                    {attachmentAvailable ? (
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={`Open or share attachment ${item.attachment_filename || ''}`.trim()}
                            activeOpacity={0.8}
                            onPress={() => void openAttachment()}
                            style={styles.attachment}
                        >
                            <View style={styles.attachmentFile}>
                                <Icon source="file-document-outline" size={22} />
                                <Text numberOfLines={2} style={styles.attachmentLabel}>
                                    {item.attachment_filename || 'Open attachment securely'}
                                </Text>
                            </View>
                        </TouchableOpacity>
                    ) : null}
                    {renderReactions(item)}
                        <Text style={[
                            styles.timestamp,
                            isMe ? styles.myTimestamp : styles.theirTimestamp
                        ]}>
                            {new Date(item.created_at).toLocaleDateString('en-AU')} {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                    </Surface>
                </TouchableOpacity>
                <Menu
                    visible={(canWrite || mayReport) && !item.is_deleted && menuFor === item.id}
                    onDismiss={() => setMenuFor(null)}
                    anchor={<View style={{ width: 1, height: 1 }} />}
                >
                    {mayReport && reportUserId != null && <Menu.Item leadingIcon="block-helper" onPress={() => {
                        setMenuFor(null);
                        setBlock({ scope: currentComposerScope, userId: reportUserId });
                    }} title="Block direct messages" />}
                    {mayReport && <Menu.Item leadingIcon="flag-outline" onPress={() => {
                        setMenuFor(null);
                        setReport({ scope: currentComposerScope, target: { kind: 'message', messageId: Number(item.id) } });
                    }} title="Report message" />}
                    {mayReport && reportUserId != null && <Menu.Item leadingIcon="account-alert-outline" onPress={() => {
                        setMenuFor(null);
                        setReport({ scope: currentComposerScope, target: { kind: 'user', roomId: currentRoomId, userId: reportUserId } });
                    }} title="Report participant" />}
                    {canWrite && <>
                    {isMe ? <Menu.Item leadingIcon="pencil" onPress={() => onEditStart(item)} title="Edit" /> : null}
                    {isMe || canModerate ? <Menu.Item leadingIcon="delete" onPress={() => onDelete(item.id as number)} title={isMe ? "Delete" : "Remove as administrator"} /> : null}
                    <Divider />
                    <View style={styles.reactionPicker}>
                        {REACTION_EMOJIS.map((emoji) => (
                            <TouchableOpacity
                                key={emoji}
                                onPress={() => { setMenuFor(null); void onReact(item.id as number, emoji); }}
                                style={styles.reactionOption}
                            >
                                <Text style={styles.reactionEmoji}>{emoji}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                    <Menu.Item leadingIcon="emoticon-outline" onPress={() => {
                        setMenuFor(null);
                        setCustomReaction({ messageId: item.id as number, scope: currentComposerScope, text: '' });
                    }} title="Choose any emoji" />
                    <Divider />
                    {viewerReaction(item) ? (
                        <Menu.Item leadingIcon="close" onPress={() => onReact(item.id as number, viewerReaction(item) as string)} title="Remove reaction" />
                    ) : null}
                    <Divider />
                    <Menu.Item leadingIcon={item.is_pinned ? 'pin-off' : 'pin'} onPress={() => onPinMessage(item.id as number)} title={item.is_pinned ? 'Unpin' : 'Pin'} />
                    </>}
                </Menu>
            </View>
        );
    };

    if (!roomReady) {
        const waiting = authLoading || loading;
        const signedOut = !waiting && user?.id == null;
        const unavailable = messageLoadError === 'unavailable';
        const canRetry = !waiting && validRoomId && !signedOut && !unavailable;
        const title = waiting ? 'Opening conversation…' : signedOut ? 'Sign in to view messages'
            : !validRoomId ? 'This conversation link is invalid'
            : unavailable ? 'Conversation unavailable' : 'Couldn’t load this conversation';
        const description = waiting ? undefined : signedOut ? 'Sign in, then pick a conversation from Messages.'
            : !validRoomId ? 'Open Messages to choose a conversation.'
            : unavailable ? 'Your account can’t open this conversation. Go back to Messages to see your other chats.'
            : visibleNewMessage.trim() ? 'Check your connection and try again. Your draft stays here while you retry.'
            : 'Check your connection and try again.';
        return <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <Stack.Screen options={{ headerShown: true, title: 'Chat', headerBackTitle: 'Messages', headerTitleAlign: 'left' }} />
            <View style={styles.recovery}>
                <ContentState kind={waiting ? 'loading' : unavailable || signedOut ? 'forbidden' : 'error'}
                    title={title} description={description}
                    actionLabel={waiting ? undefined : signedOut ? 'Sign in' : canRetry ? 'Try again' : 'Back to messages'}
                    onAction={waiting ? undefined : signedOut ? () => router.replace('/login')
                        : canRetry ? () => void fetchMessages() : openMessages}
                    secondaryAction={canRetry ? { label: 'Back to messages', onAction: openMessages } : undefined} />
            </View>
        </SafeAreaView>;
    }

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <View style={styles.container}>
            <Stack.Screen options={{
                headerShown: true,
                title: (name as string) || 'Chat',
                headerTitleAlign: 'left',
                headerStyle: {
                    backgroundColor: colors.surfaceBg,
                },
                headerBackTitle: 'Messages',
                headerRight: () => (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        {validRoomId && messagesRoomId === currentRoomId && messagesAccountId === (user?.id ?? null) && user?.id != null
                            ? <ChatMuteControl key={currentComposerScope} roomId={currentRoomId} /> : null}
                        <IconButton
                            icon={roomPinned ? 'pin' : 'pin-outline'}
                            onPress={onPinRoom}
                            accessibilityLabel={roomPinned ? 'Unpin conversation' : 'Pin conversation'}
                            accessibilityRole="button"
                        />
                    </View>
                ),
            }} />

            {pinnedMessage ? (
                <Surface
                    style={styles.pinnedBanner}
                    elevation={1}
                    onTouchEnd={() => {
                        if (!pinnedMessage?.id || !flatListRef.current) return;
                        const idx = messages.findIndex((m) => m.id === pinnedMessage.id);
                        if (idx >= 0) {
                            try {
                                flatListRef.current.scrollToIndex({ index: idx, animated: true });
                            } catch {
                                flatListRef.current.scrollToEnd({ animated: true });
                            }
                        }
                    }}
                >
                    <Text style={styles.pinnedTitle}>Pinned</Text>
                    <Text style={styles.pinnedBody} numberOfLines={2}>{pinnedMessage!.body || 'Pinned message'}</Text>
                    <IconButton
                        icon="pin-off"
                        size={18}
                        onPress={() => onPinMessage(pinnedMessage!.id as number)}
                        accessibilityLabel="Unpin message"
                        accessibilityRole="button"
                    />
                </Surface>
            ) : null}

            <View style={{ flex: 1 }}>
                <FlatList
                    ref={flatListRef}
                    data={messagesRoomId === currentRoomId && messagesAccountId === (user?.id ?? null) ? messages : []}
                    maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
                    onScroll={event => {
                        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
                        readerNearBottomRef.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 140;
                        if (readerNearBottomRef.current && unseenMessages) setUnseenMessages(0);
                    }}
                    scrollEventThrottle={100}
                    ListHeaderComponent={nextHistoryUrl || loadingHistory || historyError ? (
                        <View style={styles.historyHeader}>
                            {historyError ? <Text accessibilityRole="alert" style={styles.historyError}>{historyError}</Text> : null}
                            <Text style={styles.historyHint}>Earlier conversation history</Text>
                            <IconButton icon={loadingHistory ? 'loading' : 'history'} accessibilityLabel="Load older messages" disabled={loadingHistory} onPress={() => void loadOlderMessages()} />
                        </View>
                    ) : undefined}
                    renderItem={renderMessage}
                    keyExtractor={(item, index) => `${item.id ?? 'msg'}-${item.created_at ?? index}`}
                    contentContainerStyle={[styles.listContent, { paddingBottom: 24 + insets.bottom }]}
                    onContentSizeChange={scrollIfNeeded}
                    onLayout={scrollIfNeeded}
                />
                {unseenMessages > 0 ? (
                    <View style={styles.jumpRow}>
                        <IconButton icon="arrow-down" accessibilityLabel={`Jump to ${unseenMessages} new messages`} onPress={jumpToLatest} />
                        <Text onPress={jumpToLatest} accessibilityRole="button">New messages · ${unseenMessages}</Text>
                    </View>
                ) : null}
            </View>

            {lastReadAt ? (
                <Text style={styles.readReceipt}>
                    Seen up to {new Date(lastReadAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
            ) : null}

            {typingUsernames.length > 0 ? (
                <Text style={styles.typing}>{typingUsernames.join(', ')} typing...</Text>
            ) : null}

            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}
            >
                {!canWrite ? <Text accessibilityRole="text" style={{padding:16}}>This conversation is read-only. You can still view its history.</Text> : <Surface style={styles.inputContainer} elevation={4}>
                    {scanningScope === currentComposerScope && <Text accessibilityLiveRegion="polite">Checking attachment for malware…</Text>}
                    <TextInput
                        mode="outlined"
                        placeholder={editingId ? 'Edit message...' : 'Type a message...'}
                        value={visibleNewMessage}
                        onChangeText={(text) => {
                            setComposerScope(currentComposerScope);
                            setNewMessage(text);
                            debouncedTyping();
                        }}
                        style={styles.input}
                        outlineStyle={styles.inputOutline}
                        right={
                            <TextInput.Icon
                                icon="attachment"
                                accessibilityLabel="Attach file"
                                onPress={pickAttachment}
                                disabled={sending}
                            />
                        }
                        left={
                            <TextInput.Icon
                                icon={editingId ? 'check' : 'send'}
                                accessibilityLabel={editingId ? 'Save edit' : 'Send message'}
                                onPress={sendMessage}
                                disabled={sending || !visibleNewMessage.trim()}
                                color={visibleNewMessage.trim() ? colors.accent : colors.textFaint}
                            />
                        }
                    />
                </Surface>}
            </KeyboardAvoidingView>

            {block?.scope === currentComposerScope && messagesAccountId === (user?.id ?? null) && messagesRoomId === currentRoomId && <BlockContactDialog key={currentComposerScope} roomId={currentRoomId} userId={block.userId} onClose={() => setBlock(null)} onBlocked={() => {
                setBlock(null);
                if (writePermission?.scope === currentComposerScope && writePermission.direct) {
                    verifiedRoom.current = null; setMessages([]); setWritePermission(null); router.back();
                } else setSnackbar('Direct messages blocked. Shared chats are unchanged.');
            }} />}
            {report?.scope === currentComposerScope && messagesAccountId === (user?.id ?? null) && messagesRoomId === currentRoomId && <ChatReportDialog key={currentComposerScope + ':' + report.target.kind} target={report.target} onClose={() => setReport(null)} />}
            <Portal>
                <Dialog visible={canWrite && customReaction?.scope === currentComposerScope &&
                    messages.some(m => m.id === customReaction.messageId && !m.is_deleted)}
                    onDismiss={() => setCustomReaction(null)}>
                    <Dialog.Title>Choose any emoji</Dialog.Title>
                    <Dialog.Content>
                        <Text>Use your emoji keyboard or paste one emoji.</Text>
                        <TextInput mode="outlined" label="Emoji" value={customReaction?.scope === currentComposerScope ? customReaction.text : ''}
                            onChangeText={text => setCustomReaction(current => current ? { ...current, text } : null)}
                            maxLength={64} autoCorrect={false} autoCapitalize="none" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setCustomReaction(null)}>Cancel</Button>
                        <Button disabled={!customReaction?.text.trim()} onPress={() => {
                            if (!canWrite || customReaction?.scope !== currentComposerScope || !customReaction.text.trim()) return;
                            void onReact(customReaction.messageId, customReaction.text.trim());
                            setCustomReaction(null);
                        }}>React</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
            <Snackbar visible={!!snackbar} onDismiss={() => setSnackbar(null)} duration={3000}>
                {snackbar}
            </Snackbar>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.pageBg,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    listContent: {
        padding: 12,
        paddingBottom: 24,
    },
    historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap', paddingVertical: 8 },
    recovery: { width: '100%', maxWidth: 560, padding: space.lg, alignSelf: 'center' },
    historyHint: { fontSize: 12, color: themed('#52617A', colors.textSecondary) },
    historyError: { color: colors.status.red.fg, width: '100%', textAlign: 'center' },
    jumpRow: { position: 'absolute', right: 16, bottom: 18, borderRadius: 22, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: themed('#E8F0FF', colors.tone.blue.bg), borderColor: themed('#BBCDF9', colors.border), borderWidth: 1 },
    messageContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        marginBottom: 12,
    },
    myMessageContainer: {
        justifyContent: 'flex-end',
        flexDirection: 'row-reverse',
    },
    theirMessageContainer: {
        justifyContent: 'flex-start',
    },
    avatarSlot: {
        width: 34,
        flexShrink: 0,
        alignItems: 'center',
    },
    senderAvatar: {
        backgroundColor: themed('#DDE3EF', colors.surfaceMuted),
    },
    senderAvatarLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textBody,
    },
    messageTouchTarget: {
        maxWidth: '82%',
    },
    messageBubble: {
        maxWidth: '100%',
        minWidth: 120,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 12,
    },
    bubbleHeader: {
        flexDirection: 'column',
        alignItems: 'flex-start',
    },
    senderName: {
        fontSize: 14,
        fontWeight: '700',
        marginBottom: 4,
    },
    mySenderName: {
        color: themed('#065F46', colors.status.green.fg),
    },
    theirSenderName: {
        color: themed('#374151', colors.textSecondary),
    },
    menuButton: {
        margin: 0,
        padding: 0,
        alignSelf: 'flex-start',
    },
    myMessageBubble: {
        marginLeft: 'auto',
        backgroundColor: themed('#C7F9CC', colors.status.green.bg),
        borderColor: '#34D399',
        borderWidth: 1,
    },
    theirMessageBubble: {
        marginRight: 'auto',
        backgroundColor: colors.divider,
        borderColor: themed('#D1D5DB', colors.border),
        borderWidth: 1,
    },
    messageText: {
        fontSize: 14,
    },
    myMessageText: {
        color: colors.textStrong,
    },
    theirMessageText: {
        color: colors.textStrong,
    },
    timestamp: {
        fontSize: 11,
        marginTop: 4,
    },
    myTimestamp: {
        color: colors.textBody,
        textAlign: 'right',
    },
    theirTimestamp: {
        color: colors.textFaint,
        textAlign: 'left',
    },
    attachment: {
        marginTop: 8,
        minHeight: 44,
        borderRadius: 10,
        overflow: 'hidden',
    },
    attachmentImage: {
        width: 220,
        maxWidth: '100%',
        aspectRatio: 4 / 3,
        borderRadius: 10,
        backgroundColor: colors.divider,
    },
    attachmentFile: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: themed('rgba(255,255,255,0.72)', colors.surfaceMuted),
    },
    attachmentLabel: {
        flex: 1,
        color: themed('#1D4ED8', colors.tone.blue.fg),
        fontWeight: '600',
    },
    reactionsRow: {
        flexDirection: 'row',
        gap: 6,
        marginTop: 6,
    },
    reactionPicker: {
        flexDirection: 'row',
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 10,
    },
    reactionOption: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: colors.accentSoftBg,
        alignItems: 'center',
        justifyContent: 'center',
    },
    reactionEmoji: {
        fontSize: 18,
    },
    reactionChip: {
        backgroundColor: themed('#E0E7FF', colors.tone.violet.bg),
        borderRadius: 10,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    myReactionChip: {
        backgroundColor: themed('#C7D2FE', colors.tone.violet.bg),
    },
    pinned: {
        borderWidth: 1,
        borderColor: '#F59E0B',
    },
    pinnedBanner: {
        marginHorizontal: 12,
        marginTop: 8,
        marginBottom: 4,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: themed('#FFFBEB', colors.status.amber.bg),
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    pinnedTitle: {
        fontSize: 12,
        color: themed('#92400E', colors.status.amber.fg),
        fontWeight: '600',
    },
    pinnedBody: {
        flex: 1,
        fontSize: 13,
        color: themed('#78350F', colors.status.amber.fg),
    },
    typing: {
        paddingHorizontal: 12,
        paddingVertical: 4,
        color: colors.textSubtle,
        fontSize: 12,
    },
    readReceipt: {
        paddingHorizontal: 12,
        paddingVertical: 4,
        color: colors.textFaint,
        fontSize: 11,
        textAlign: 'right',
    },
    inputContainer: {
        padding: 8,
        backgroundColor: colors.surfaceBg,
    },
    input: {
        backgroundColor: colors.surfaceBg,
    },
    inputOutline: {
        borderRadius: 12,
    },
});
