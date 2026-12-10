import { useEffect, useMemo, useRef, useState, FC, useCallback, SyntheticEvent } from 'react';
import { Box, Typography, Snackbar, Button } from '@mui/material';
import Alert, { AlertColor } from '@mui/material/Alert';
import { MessagesSquare } from 'lucide-react';
import DashboardContentState from '../../../../components/dashboard/DashboardContentState';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useSearchParams } from 'react-router-dom';
import { API_BASE_URL } from '../../../../constants/api';
import { fetchWsTicket } from '../../../../utils/tokenService';
import { buildWsUrl } from '../../../../utils/wsUrl';
import { useAuth } from '../../../../contexts/AuthContext';
import { ChatRoom, ChatMessage, MemberCache, CachedMember, PharmacyRef } from './types';
import { useWorkspace } from '../../../../contexts/WorkspaceContext';
import { ChatSidebar } from './ChatSidebar';
import { ChatMuteControl } from './ChatMuteControl';
import { ConversationPanel } from './ConversationPanel';
import { NewChatModal } from './NewChatModal';
import { getSessionGeneration } from '../../../../../landing_next/shared/browser-session';
import './chat.css';
import {
  fetchRooms,
  fetchRoom,
  fetchShiftContacts,
  fetchRoomMessagesService,
  fetchRoomMessagesByUrl,
  sendRoomMessageService,
  markRoomAsReadService,
  startDirectMessageByMembership,
  startDirectMessageByUser,
  getOrCreatePharmacyGroup,
  deleteRoomService,
  toggleRoomPinService,
  fetchChatParticipants,
  fetchMyMemberships,
  fetchMembershipsByPharmacy,
  updateMessageService,
  deleteMessageService,
  chatDomain,
} from '@chemisttasker/shared-core';

dayjs.extend(utc);

type Pharmacy = PharmacyRef;
type ShiftContact = {
  pharmacy_id: number | null;
  pharmacy_name: string;
  pharmacies?: Array<{ id: number; name: string }>;
  shift_id?: number | null;
  shift_date?: string | null;
  role: string;
  user: {
    id: number;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    profile_photo_url?: string | null;
  };
};

type RoomMessagesState = {
  messages: ChatMessage[];
  nextUrl: string | null;
  hasMore: boolean;
};
type RoomReadStatus = 'loading' | 'ready' | 'failed' | 'unavailable';
const lostRoomAccess = (error: unknown) => [401, 403, 404].includes((error as { status?: number } | null)?.status ?? 0);

const useIsMobile = (breakpoint = 768) => {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= breakpoint);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);
  return isMobile;
};

// Chat attachments use Django MEDIA_URL (/media/), not the versioned /api/v1 prefix.
const BACKEND_MEDIA_URL = new URL(API_BASE_URL, window.location.origin).origin;

const makeWsTicketUrl = (path: string, ticket: string) =>
  buildWsUrl(path, API_BASE_URL, window.location.origin, ticket);

type ChatPageProps = {
  initialFilter?: 'all' | 'group' | 'dm' | 'shift';
};

const ChatPage: FC<ChatPageProps> = ({ initialFilter }) => {
  const { user, refreshUnreadCount, isAdminUser } = useAuth();
  const { selectedPharmacyId: workspacePharmacyId } = useWorkspace();
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [myMemberships, setMyMemberships] = useState<any[]>([]);
  const [memberCache, setMemberCache] = useState<MemberCache>({});
  const [shiftContacts, setShiftContacts] = useState<ShiftContact[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<number | null>(null);
  const activeRoom = rooms.find(r => r.id === activeRoomId) || null;
  const activeRoomInInbox = Boolean(activeRoom);
  const [messagesMap, setMessagesMap] = useState<Record<number, RoomMessagesState>>({});
  const [myMembershipIdInActiveRoom, setMyMembershipIdInActiveRoom] = useState<number | null>(null);

  const [roomRead, setRoomRead] = useState<{ key: string; status: RoomReadStatus } | null>(null);
  const [roomReadAttempt, setRoomReadAttempt] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reactionScope = useRef({ key: '', epoch: 0 });
  const reactionKey = `${user?.id ?? 'signed-out'}:${activeRoomId ?? 'none'}`;
  if (reactionScope.current.key !== reactionKey) reactionScope.current = { key: reactionKey, epoch: reactionScope.current.epoch + 1 };
  const sessionGeneration = getSessionGeneration();
  const roomReadKey = `${sessionGeneration}:${reactionScope.current.epoch}:${roomReadAttempt}`;
  const readAuthority = useRef<{ key: string; status: RoomReadStatus }>({ key: '', status: 'loading' });
  if (readAuthority.current.key !== roomReadKey) readAuthority.current = { key: roomReadKey, status: 'loading' };
  const deniedRooms = useRef({ sessionGeneration, ids: new Set<number>() });
  if (deniedRooms.current.sessionGeneration !== sessionGeneration) deniedRooms.current = { sessionGeneration, ids: new Set() };
  const status = roomRead?.key === roomReadKey ? roomRead.status : 'loading';
  const currentRoomRead = () => readAuthority.current.key === roomReadKey && getSessionGeneration() === sessionGeneration;
  const roomReady = () => currentRoomRead() && readAuthority.current.status === 'ready';
  const retryRoomRead = () => {
    if (!currentRoomRead() || readAuthority.current.status !== 'failed') return;
    readAuthority.current = { key: roomReadKey, status: 'loading' };
    setRoomReadAttempt(n => n + 1);
  };
  // A denied room's messages were already purged; once access may be back, read it again from the server.
  const retryDeniedRoom = () => {
    if (!activeRoomId || !currentRoomRead() || readAuthority.current.status !== 'unavailable') return;
    deniedRooms.current.ids.delete(activeRoomId);
    readAuthority.current = { key: roomReadKey, status: 'loading' };
    setRoomReadAttempt(n => n + 1);
  };
  const pendingReactions = useRef(new Set<string>());
  const isMobile = useIsMobile();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [participantCache, setParticipantCache] = useState<Record<number, CachedMember>>({});

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<ChatRoom | null>(null);
  const [toast, setToast] = useState<{ message: string; severity: AlertColor; roomId?: number } | null>(null);
  const [typingState, setTypingState] = useState<Record<number, string[]>>({});

  const handleToastClose = useCallback(
    (_event?: SyntheticEvent | Event, reason?: string) => {
      if (reason === 'clickaway') return;
      setToast(null);
    },
    []
  );

  const pushToast = useCallback(
    (message: string, severity: AlertColor, roomId?: number) => {
      setToast({ message, severity, roomId });
    },
    []
  );

  const resolveRoomName = useCallback(
    (room?: ChatRoom | null): string => {
      if (!room) return 'Chat';
      if (room.type === 'GROUP') {
        if (room.pharmacy) {
          const pharmacy = pharmacies.find(p => p.id === room.pharmacy);
          if (pharmacy?.name) {
            return pharmacy.name;
          }
        }
        return room.title || 'Group Chat';
      }
      const myMembershipInRoom = myMemberships.find(m => room.participant_ids?.includes(m.id));
      if (!myMembershipInRoom) {
        return room.title || 'Direct Message';
      }
      const partnerMembershipId = room.participant_ids?.find(id => id !== myMembershipInRoom.id);
      if (partnerMembershipId) {
        const cachedParticipant = participantCache[partnerMembershipId]?.details;
        if (cachedParticipant) {
          const fullName = `${cachedParticipant.first_name || ''} ${cachedParticipant.last_name || ''}`.trim();
          return fullName || 'Direct Message';
        }
        for (const pharmacyId in memberCache) {
          const member = memberCache[Number(pharmacyId)]?.[partnerMembershipId];
          if (member?.details) {
            const details = member.details;
            const fullName = `${details.first_name || ''} ${details.last_name || ''}`.trim();
            return fullName || 'Direct Message';
          }
        }
      }
      return room.title || 'Direct Message';
    },
    [pharmacies, myMemberships, participantCache, memberCache]
  );

  const lastTypingSentRef = useRef(false);

  const sendTypingUpdate = useCallback(
    (isTyping: boolean) => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if (lastTypingSentRef.current === isTyping) return;
      try {
        socket.send(JSON.stringify({ type: 'typing', is_typing: isTyping }));
        lastTypingSentRef.current = isTyping;
      } catch (error) {
        console.error('Failed to send typing event', error);
      }
    },
    []
  );

  const canCreateChat = useMemo(() => {
    if (!user) return false;
    if (['OWNER', 'ORG_ADMIN'].includes(user.role)) return true;
    return isAdminUser;
  }, [user, isAdminUser]);

  useEffect(() => {
    const loadInitial = async () => {
      setIsLoading(true);
      setLoadFailed(false);
      try {
        const [memberships, roomsList, participants, shifts] = await Promise.all([
          fetchMyMemberships({}),
          fetchRooms(),
          fetchChatParticipants(),
          fetchShiftContacts(),
        ]);

        const pCache = participants.reduce((acc: Record<number, CachedMember>, participant: any) => {
          const details = participant.userDetails || participant.user_details || participant.user || {};
          acc[participant.id] = {
            details: {
              id: details.id,
              first_name: details.first_name ?? details.firstName ?? null,
              last_name: details.last_name ?? details.lastName ?? null,
              email: details.email ?? null,
              profile_photo_url: details.profile_photo_url ?? details.profilePhotoUrl ?? null,
            },
            role: participant.role ?? '',
            employment_type: participant.employmentType ?? '',
            invited_name: participant.invitedName,
            is_admin: participant.isAdmin,
          };
          return acc;
        }, {});
        setParticipantCache(pCache);

        setMyMemberships(memberships);

        const uniquePharmacies = new Map<number, Pharmacy>();
        memberships.forEach((membership: any) => {
          const detail = membership.pharmacyDetail;
          if (detail) {
            const refId = (value: any) => (value && typeof value === 'object' ? value.id : value) ?? null;
            uniquePharmacies.set(detail.id, {
              id: detail.id,
              name: detail.name,
              ownerId: refId(detail.owner),
              organizationId: refId(detail.organization),
            });
          }
        });
        const pharms = Array.from(uniquePharmacies.values());
        setPharmacies(pharms);

        const cacheParts = await Promise.all(
          pharms.map(async (pharmacy) => {
            const items = await fetchMembershipsByPharmacy(pharmacy.id);
            const map = items.reduce((acc: Record<number, CachedMember>, m: any) => {
              const details = m.userDetails || m.user_details || m.user || {};
              acc[m.id] = {
                details: {
                  id: details.id,
                  first_name: details.first_name ?? details.firstName ?? null,
                  last_name: details.last_name ?? details.lastName ?? null,
                  email: details.email ?? null,
                  profile_photo_url: details.profile_photo_url ?? details.profilePhotoUrl ?? null,
                },
                role: m.role ?? '',
                employment_type: m.employmentType ?? '',
                invited_name: m.invitedName ?? m.invited_name ?? undefined,
              };
              return acc;
            }, {});
            return { pid: pharmacy.id, map };
          }),
        );
        setMemberCache(Object.fromEntries(cacheParts.map(({ pid, map }) => [pid, map])));
        setShiftContacts((shifts as any) || []);

        const initialRooms = [...roomsList].sort(
          (a, b) => dayjs.utc(b.updated_at || 0).valueOf() - dayjs.utc(a.updated_at || 0).valueOf(),
        );
        setRooms(initialRooms.filter(room => !deniedRooms.current.ids.has(room.id)));
      } catch (e) {
        console.error('loadInitial error', e);
        setLoadFailed(true);
      } finally {
        setIsLoading(false);
      }
    };
    loadInitial();
  }, [loadAttempt]);


  useEffect(() => {
    return () => {
      if (lastTypingSentRef.current) {
        sendTypingUpdate(false);
        lastTypingSentRef.current = false;
      }
    };
  }, [activeRoomId, sendTypingUpdate]);

  useEffect(() => {
    if (!activeRoomId) return;

    setTypingState(prev => {
      if (prev[activeRoomId]) {
        return { ...prev, [activeRoomId]: [] };
      }
      return prev;
    });

    let cancelled = false;
    const isCurrent = () => !cancelled && readAuthority.current.key === roomReadKey && getSessionGeneration() === sessionGeneration;
    const publish = (status: RoomReadStatus) => {
      if (!isCurrent()) return;
      const result = { key: roomReadKey, status };
      readAuthority.current = result;
      setRoomRead(result);
    };
    const clearDeniedRoom = () => {
      if (!isCurrent() || deniedRooms.current.ids.has(activeRoomId)) return;
      deniedRooms.current.ids.add(activeRoomId);
      publish('unavailable');
      wsRef.current?.close();
      setRooms(prev => prev.filter(row => row.id !== activeRoomId));
      setMessagesMap(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => Number(id) !== activeRoomId)));
      setTypingState(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => Number(id) !== activeRoomId)));
      setToast(prev => prev?.roomId === activeRoomId ? null : prev);
    };
    const watchAccess = <T,>(request: Promise<T>): Promise<T> => request.catch(error => {
      if (lostRoomAccess(error)) clearDeniedRoom();
      throw error;
    });
    const run = async () => {
      if (deniedRooms.current.ids.has(activeRoomId)) { publish('unavailable'); return; }
      setIsLoadingMore(false);
      try {
        const detailRequest = watchAccess(fetchRoom(activeRoomId));
        // An unlisted link has not been authorised by the inbox response. Resolve
        // the exact room before requesting its history or opening its live channel.
        const fetchHistory = () => watchAccess(fetchRoomMessagesService(activeRoomId));
        const historyRequest = activeRoomInInbox ? fetchHistory() : detailRequest.then(room => {
          if (!isCurrent() || room.id !== activeRoomId) throw new Error('Conversation did not match the link');
          return fetchHistory();
        });
        const [history, room] = await Promise.allSettled([historyRequest, detailRequest]);
        if (!isCurrent()) return;
        if ((history.status === 'rejected' && lostRoomAccess(history.reason))
          || (room.status === 'rejected' && lostRoomAccess(room.reason))) {
          clearDeniedRoom();
          return;
        }
        if (history.status === 'rejected' || room.status === 'rejected' || room.value.id !== activeRoomId) {
          publish('failed');
          return;
        }
        const { messages, next } = history.value;
        const refreshedRoom = room.value;
        const mappedMessages = messages
          .reverse()
          .map((msg: ChatMessage) =>
            msg.attachment_url && msg.attachment_url.startsWith('/')
              ? { ...msg, attachment_url: `${BACKEND_MEDIA_URL}${msg.attachment_url}` }
              : msg,
          );

        setMessagesMap((prev) => {
          const cached = prev[activeRoomId];
          const merged = new Map(mappedMessages.map(msg => [msg.id, msg]));
          const newestFetched = Date.parse(mappedMessages[mappedMessages.length - 1]?.created_at || '') || 0;
          (cached?.messages || []).forEach(msg => {
            const incoming = merged.get(msg.id);
            if (incoming) merged.set(msg.id, chatDomain.preserveNewerReactionSnapshot(msg, incoming));
            else if (Date.parse(msg.created_at) > newestFetched) merged.set(msg.id, msg);
          });
          return {
            ...prev,
            [activeRoomId]: {
              messages: [...merged.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)),
              nextUrl: next ?? null,
              hasMore: Boolean(next),
            },
          };
        });
        setRooms(prev => prev.some(row => row.id === activeRoomId)
          ? prev.map(row => row.id === activeRoomId ? { ...row, ...refreshedRoom } : row)
          : [...prev, refreshedRoom].sort(
            (a, b) => dayjs.utc(b.updated_at || 0).valueOf() - dayjs.utc(a.updated_at || 0).valueOf(),
          ));
        try {
          const newLastRead = await markRoomAsReadService(activeRoomId);
          if (!isCurrent()) return;
          setRooms(prev => prev.map(row => row.id === activeRoomId
            ? { ...row, unread_count: 0, my_last_read_at: newLastRead ?? null } : row));
          refreshUnreadCount();
        } catch (error) {
          if (!isCurrent()) return;
          if (lostRoomAccess(error)) { clearDeniedRoom(); return; }
          // Receipt failure is not a history failure. Preserve the unread marker.
        }
        publish('ready');
      } catch {
        publish('failed');
      }
    };

    run();
    return () => { cancelled = true; };
    // The initial lookup may itself add the room to the inbox; don't reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomId, roomReadKey, sessionGeneration]);

  // Keep my membership id for the active room in sync without re-triggering the websocket effect.
  useEffect(() => {
    const nextId = rooms.find(r => r.id === activeRoomId)?.my_membership_id || null;
    setMyMembershipIdInActiveRoom(prev => (prev === nextId ? prev : nextId));
  }, [rooms, activeRoomId]);

  useEffect(() => {
    let isCancelled = false;
    if (wsRef.current) wsRef.current.close();
    if (!activeRoomId || !activeRoomInInbox || !user) return;

    const setupWs = async () => {
      const ticket = await fetchWsTicket();
      if (isCancelled || !ticket || deniedRooms.current.ids.has(activeRoomId)) return;

      const ws = new WebSocket(makeWsTicketUrl(`/ws/chat/rooms/${activeRoomId}/`, ticket));
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        if (isCancelled || deniedRooms.current.ids.has(activeRoomId)) return;
        try {
          const payload = JSON.parse(evt.data);
          if (payload.type === 'ready' && payload.membership) {
            // Only set once; avoid triggering websocket re-creations
            setMyMembershipIdInActiveRoom(prev => prev ?? payload.membership);
            return;
          }
          if (payload.type === 'message.created') {
            const newMsg: ChatMessage = payload.message;
            if (newMsg.attachment_url && newMsg.attachment_url.startsWith('/')) {
              newMsg.attachment_url = `${BACKEND_MEDIA_URL}${newMsg.attachment_url}`;
            }
            let toastRoomName: string | null = null;
            setMessagesMap(prevMap => {
              const current = prevMap[newMsg.conversation]?.messages || [];
              if (current.some(m => m.id === newMsg.id)) return prevMap;
              const currentRoomState = prevMap[newMsg.conversation] || { messages: [], hasMore: false, nextUrl: null };
              return {
                ...prevMap,
                [newMsg.conversation]: { ...currentRoomState, messages: [...current, newMsg] },
              };
            });
            setRooms(prevRooms => {
              if (!prevRooms.some(r => r.id === newMsg.conversation)) {
                return prevRooms;
              }
              const updatedRooms = prevRooms.map(r => {
                if (r.id === newMsg.conversation) {
                  const isUnread = newMsg.conversation !== activeRoomId || readAuthority.current.status !== 'ready';
                  return {
                    ...r,
                    last_message: { id: newMsg.id, body: newMsg.body, created_at: newMsg.created_at, sender: newMsg.sender?.id ?? 0 },
                    unread_count: isUnread ? (r.unread_count || 0) + 1 : 0,
                    updated_at: newMsg.created_at,
                  };
                }
                return r;
              });
              const sorted = [...updatedRooms].sort((a, b) => dayjs.utc(b.updated_at || 0).valueOf() - dayjs.utc(a.updated_at || 0).valueOf());
              if (newMsg.conversation !== activeRoomId) {
                const targetRoom = sorted.find(r => r.id === newMsg.conversation);
                toastRoomName = resolveRoomName(targetRoom);
              }
              return sorted;
            });
            if (newMsg.conversation !== activeRoomId) {
              refreshUnreadCount();
              if (toastRoomName) {
                pushToast(`New message in ${toastRoomName}`, 'info', newMsg.conversation);
              }
            }
            return;
          }
          if (payload.type === 'message.updated') {
            const updatedMsg: ChatMessage = payload.message;
            setMessagesMap(prevMap => {
              const roomState = prevMap[updatedMsg.conversation];
              if (!roomState) return prevMap;
              const updatedMessages = roomState.messages.map(m => m.id === updatedMsg.id ? chatDomain.preserveNewerReactionSnapshot(m, updatedMsg) : m);
              return { ...prevMap, [updatedMsg.conversation]: { ...roomState, messages: updatedMessages } };
            });
            return;
          }
          if (payload.type === 'message.deleted') {
            const { message_id } = payload;
            setMessagesMap(prevMap => {
              let targetRoomId: number | null = null;
              for (const roomId in prevMap) {
                if (prevMap[roomId].messages.some(m => m.id === message_id)) {
                  targetRoomId = parseInt(roomId);
                  break;
                }
              }
              if (!targetRoomId) return prevMap;
              const roomState = prevMap[targetRoomId];
              const updatedMessages = roomState.messages.map(m =>
                m.id === message_id ? { ...m, is_deleted: true, body: '', original_body: null, attachment_url: null, attachment_filename: null, attachment_status: null } : m
              );
              return { ...prevMap, [targetRoomId]: { ...roomState, messages: updatedMessages } };
            });
            setRooms(prev => prev.map(room => ({
              ...room,
              last_message: room.last_message && room.last_message.id === message_id
                ? { ...room.last_message, body: '', is_deleted: true } : room.last_message,
              pinned_message: room.pinned_message?.id === message_id ? null : room.pinned_message,
            })));
            return;
          }
          if (payload.type === 'reaction.updated') {
            const { message_id } = payload;
            setMessagesMap(prevMap => {
              let targetRoomId: number | null = null;
              for (const roomId in prevMap) {
                if (prevMap[roomId].messages.some(m => m.id === message_id)) {
                  targetRoomId = parseInt(roomId);
                  break;
                }
              }
              if (!targetRoomId) return prevMap;
              const roomState = prevMap[targetRoomId];
              const updatedMessages = roomState.messages.map(m =>
                m.id === message_id ? chatDomain.applyReactionSnapshot(m, payload) : m
              );
              return {
                ...prevMap,
                [targetRoomId]: { ...roomState, messages: updatedMessages }
              };
            });
            return;
          }
          if (payload.type === 'typing') {
            const roomId =
              payload.conversation_id ??
              payload.conversation ??
              payload.room_id ??
              null;
            if (typeof roomId === 'number') {
              if (payload.user_id && user?.id && Number(payload.user_id) === Number(user.id)) {
                return;
              }
              const name = (payload.name || '').trim();
              setTypingState(prev => {
                const existing = prev[roomId] ?? [];
                const nextSet = new Set(existing);
                if (payload.is_typing) {
                  if (name) nextSet.add(name);
                } else {
                  if (name) {
                    nextSet.delete(name);
                  } else {
                    nextSet.clear();
                  }
                }
                const nextNames = Array.from(nextSet);
                if (nextNames.length === 0) {
                  const { [roomId]: _omit, ...rest } = prev;
                  return rest;
                }
                return { ...prev, [roomId]: nextNames };
              });
            }
            return;
          }
        } catch (e) { console.error('ws onmessage error', e); }
      };
      ws.onerror = (_err) => { };
      ws.onclose = () => {
        lastTypingSentRef.current = false;
      };

    };

    setupWs();

    return () => {
      isCancelled = true;
      if (wsRef.current) wsRef.current.close();
    };
  }, [activeRoomId, activeRoomInInbox, refreshUnreadCount, resolveRoomName, pushToast, user?.id]);


  useEffect(() => {
    const startDmWithUser = searchParams.get('startDmWithUser');

    if (startDmWithUser) {
      const partnerUserId = Number(startDmWithUser);

      startDirectMessageByUser(partnerUserId)
        .then((room) => {
          setRooms((prevRooms) => {
            if (prevRooms.some((r) => r.id === room.id)) {
              return prevRooms;
            }
            return [room, ...prevRooms];
          });
          setActiveRoomId(room.id);
        })
        .catch((err) => {
          console.error('Failed to start DM from URL', err);
          const message = err instanceof Error ? err.message : 'Could not start the chat.';
          pushToast(message, 'error');
        })
        .finally(() => {
          searchParams.delete('startDmWithUser');
          setSearchParams(searchParams);
        });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const keys = ['conversationId', 'conversation_id', 'roomId'];
    const key = keys.find(name => searchParams.has(name));
    if (!key || isLoading || loadFailed) return;
    const raw = searchParams.get(key) ?? '';
    const roomId = Number(raw);
    setActiveRoomId(/^\d+$/.test(raw) && Number.isSafeInteger(roomId) && roomId > 0 ? roomId : null);
    const next = new URLSearchParams(searchParams);
    keys.forEach(name => next.delete(name));
    setSearchParams(next, { replace: true });
  }, [isLoading, loadFailed, searchParams, setSearchParams]);

  const handleSendText = async (body: string) => {
    if (!roomReady()) throw new Error('Load this conversation before sending.');
    const targetRoom = activeRoomId ? rooms.find(r => r.id === activeRoomId) : null;
    if (!targetRoom) {
      pushToast('Select or create a conversation first.', 'error');
      return;
    }
    // Errors reach the composer, which keeps the text and offers Try again.
    await sendRoomMessageService(targetRoom.id, { body });
    // Rely on the websocket message.created event to update UI (prevents sender duplicates)
  };

  const handleSendAttachment = async (files: File[], body?: string) => {
    if (!roomReady()) throw new Error('Load this conversation before sending.');
    if (!activeRoomId) return;
    const form = new FormData();
    if (body) form.append('body', body);
    files.forEach(file => {
      form.append('attachment', file);
    });
    // Errors reach the composer, which keeps the attachments and offers Try again.
    await sendRoomMessageService(activeRoomId, form);
    // Rely on websocket delivery to render the attachment once created
  };

  const handleLoadMore = async () => {
    if (!activeRoomId || isLoadingMore || !roomReady()) return;
    const roomState = messagesMap[activeRoomId];
    if (!roomState || !roomState.hasMore || !roomState.nextUrl) return;
    setIsLoadingMore(true);
    try {
      const { messages, next } = await fetchRoomMessagesByUrl(roomState.nextUrl);
      if (!roomReady()) return;
      const mappedMessages = messages.reverse().map((msg: ChatMessage) =>
        msg.attachment_url && msg.attachment_url.startsWith('/')
          ? { ...msg, attachment_url: `${BACKEND_MEDIA_URL}${msg.attachment_url}` }
          : msg,
      );
      setMessagesMap(prev => {
        const currentRoom = prev[activeRoomId];
        if (!currentRoom) return prev;
        return {
          ...prev,
          [activeRoomId]: {
            messages: [...mappedMessages, ...currentRoom.messages],
            nextUrl: next ?? null,
            hasMore: Boolean(next),
          }
        };
      });
    } catch (e) {
      console.error("Failed to load more messages", e);
    } finally {
      if (currentRoomRead()) setIsLoadingMore(false);
    }
  };

  const handleStartDm = async (partnerMembershipId: number, partnerPharmacyId: number) => {
    const partnerDetails = memberCache[partnerPharmacyId]?.[partnerMembershipId]?.details;
    if (!partnerDetails || !user) {
      pushToast('Could not find user details to start chat.', 'error');
      return;
    }
    const partnerUserId = partnerDetails.id;

    setParticipantCache(prev => {
      if (prev[partnerMembershipId]) return prev;
      const entry = memberCache[partnerPharmacyId]?.[partnerMembershipId];
      if (!entry) return prev;
      return { ...prev, [partnerMembershipId]: { ...entry } };
    });

    const findExistingDm = (targetUserId: number) => {
      for (const room of rooms) {
        if (room.type === 'DM' && room.participant_ids.length === 2) {
          const myMem = myMemberships.find(m => room.participant_ids.includes(m.id));
          const partnerMemId = room.participant_ids.find(id => id !== myMem?.id);

          if (partnerMemId && participantCache[partnerMemId]) {
            const partnerInRoom = participantCache[partnerMemId].details;
            if (partnerInRoom.id === targetUserId) {
              return room;
            }
          }
        }
      }
      return null;
    };

    const existingRoom = findExistingDm(partnerUserId);

    if (existingRoom) {
      setActiveRoomId(existingRoom.id);
    } else {
      try {
        const room = await startDirectMessageByMembership(partnerMembershipId, null);
        handleSaveRoom(room);
        setActiveRoomId(room.id);
        pushToast(`Direct message with ${resolveRoomName(room)} ready`, 'success', room.id);
      } catch (e) {
        console.error('Failed to get or create DM', e);
        const message = e instanceof Error ? e.message : 'Could not start the chat.';
        pushToast(message, 'error');
      }
    }
  };

  const resolveUserIdFromMembership = useCallback(
    (membershipId: number | null | undefined): number | undefined => {
      if (!membershipId) return undefined;
      const cached = participantCache[membershipId]?.details;
      if (cached?.id) return cached.id;
      for (const pid in memberCache) {
        const rec = memberCache[Number(pid)]?.[membershipId]?.details;
        if (rec?.id) return rec.id;
      }
      return undefined;
    },
    [participantCache, memberCache],
  );

  const handleSelectRoom = async (d: { type: 'dm' | 'group'; id: number } | { type: 'pharmacy'; id: number }) => {
    if ('type' in d && d.type === 'pharmacy') {
      const existing = rooms.find(r => r.type === 'GROUP' && r.pharmacy === d.id);
      if (existing) { setActiveRoomId(existing.id); return; }
      try {
        const room = await getOrCreatePharmacyGroup(d.id);
        setRooms(prev => (prev.some(r => r.id === room.id) ? prev.map(r => r.id === room.id ? room : r) : [room, ...prev]));
        setActiveRoomId(room.id);
      } catch (e) { console.error('get-or-create-group error', e); }
      return;
    }
    setActiveRoomId(d.id);
  };

  const handleSelectShiftContact = async (contact: ShiftContact) => {
    const partnerUserId = contact.user.id;

    // Try to find an existing DM with this user.
    const existingDm = rooms.find((room) => {
      if (room.type !== 'DM' || !Array.isArray(room.participant_ids)) return false;
      // Prefer the non-me participant if my_membership_id is known.
      const partnerMembershipId = room.participant_ids.find((id) => id !== room.my_membership_id);
      const partnerId = resolveUserIdFromMembership(partnerMembershipId);
      if (partnerId && partnerId === partnerUserId) return true;
      // Fallback: scan all participant memberships for a matching user id.
      for (const mid of room.participant_ids) {
        const uid = resolveUserIdFromMembership(mid);
        if (uid === partnerUserId) return true;
      }
      return false;
    });
    if (existingDm) {
      await handleSelectRoom({ type: 'dm', id: existingDm.id });
      return;
    }

    try {
      const room = await startDirectMessageByUser(partnerUserId);
      handleSaveRoom(room);
      await handleSelectRoom({ type: 'dm', id: room.id });
    } catch (error) {
      console.error('Failed to open shift contact chat', error);
      pushToast('Could not open chat for this shift contact', 'error');
    }
  };

  const handleEditMessage = async (messageId: number, newBody: string) => {
    if (!roomReady()) throw new Error('Load this conversation before editing.');
    // Errors reach the composer's edit bar.
    await updateMessageService(messageId, newBody);
  };

  const handleDeleteMessage = async (messageId: number) => {
    if (!roomReady()) throw new Error('Load this conversation before deleting.');
    // The conversation panel confirms first and reports a failure.
    await deleteMessageService(messageId);
  };

  const handleReact = async (messageId: number, reaction: string) => {
    const actorId = user?.id;
    const roomId = activeRoomId;
    const epoch = reactionScope.current.epoch;
    if (!roomReady() || actorId == null || roomId == null || !rooms.some(r => r.id === roomId && r.can_write === true)
        || !messagesMap[roomId]?.messages.some(m => m.id === messageId && !m.is_deleted)) return;
    const key = `${epoch}:${messageId}`;
    if (pendingReactions.current.has(key)) return;
    pendingReactions.current.add(key);
    const currentMessage = messagesMap[roomId].messages.find(m => m.id === messageId);
    const desired = currentMessage?.reactions?.some(r => r.user_id === actorId && r.reaction === reaction) ? null : reaction;
    try {
      const snapshot = await chatDomain.setMessageReaction(messageId, desired);
      if (reactionScope.current.epoch !== epoch) return;
      setMessagesMap(prev => {
        if (reactionScope.current.epoch !== epoch || !prev[roomId]) return prev;
        return { ...prev, [roomId]: { ...prev[roomId], messages: prev[roomId].messages.map(m =>
          m.id === messageId ? chatDomain.applyReactionSnapshot(m, snapshot) : m) } };
      });
    } catch (e) {
      if (reactionScope.current.epoch === epoch) pushToast("We couldn't update that reaction. Use one emoji and try again.", 'error');
    } finally {
      pendingReactions.current.delete(key);
    }
  };

  const handleTogglePin = async (roomId: number, target: 'conversation' | 'message', messageId?: number) => {
    try {
      // API expects snake_case for message_id
      const body: any = { target };
      if (target === 'message') {
        body.message_id = messageId;
      }
      const response = await toggleRoomPinService(roomId, body);

      // Optimistically update the UI
      setRooms(prevRooms => {
        return prevRooms.map(room => {
          if (room.id !== roomId) return room;
          if (target === 'conversation') {
            const isPinned = typeof response?.is_pinned === 'boolean' ? response.is_pinned : room.is_pinned;
            return { ...room, is_pinned: isPinned };
          }
          // message pin returns updated room (with pinned_message)
          return response?.id ? response : room;
        });
      });

      if (target === 'message') {
        // Update pinned_message and message flags in the active room state
        const pinnedId = response?.pinned_message?.id ?? null;
        setMessagesMap(prev => {
          const roomState = prev[roomId];
          if (!roomState) return prev;
          return {
            ...prev,
            [roomId]: {
              ...roomState,
              messages: roomState.messages.map(m => ({
                ...m,
                is_pinned: m.id === pinnedId,
              })),
            },
          };
        });

        // Also ensure the active room object carries the updated pinned_message immediately
        setRooms(prev => prev.map(r => (r.id === roomId && response?.id ? response : r)));
      }
    } catch (e) {
      console.error('Failed to toggle pin', e);
      pushToast('Unable to update pin state. Please try again.', 'error');
    }
  };

  const handleOpenEditModal = (room: ChatRoom) => {
    if (room.type !== 'GROUP' || room.pharmacy || room.can_manage !== true) return;
    setEditingRoom(room);
    setIsModalOpen(true);
  };

  const handleDeleteChat = async (roomId: number, roomName: string) => {
    const target = rooms.find(r => r.id === roomId);
    if (!target || target.pharmacy || target.can_delete !== true) return;

    const isDm = target.type === 'DM';
    const question = isDm
      ? `Delete this direct message with "${roomName}" for you? The other person will keep the conversation.`
      : `Are you sure you want to delete the chat "${roomName}" for everyone? This cannot be undone.`;

    if (!window.confirm(question)) return;

    try {
      await deleteRoomService(roomId);

      setRooms(prevRooms => prevRooms.filter(r => r.id !== roomId));
      if (activeRoomId === roomId) {
        setActiveRoomId(null);
      }
      pushToast(`${roomName} deleted`, 'success');
    } catch (e) {
      console.error('Failed to delete chat', e);
      pushToast('Failed to delete chat.', 'error');
    }
  };


  const handleSaveRoom = (savedRoom: ChatRoom) => {
    setRooms(prevRooms => {
      const roomExists = prevRooms.some(room => room.id === savedRoom.id);
      if (roomExists) {
        const updatedRooms = prevRooms.map(r => (r.id === savedRoom.id ? savedRoom : r));
        return [...updatedRooms].sort((a, b) => dayjs.utc(b.updated_at || 0).valueOf() - dayjs.utc(a.updated_at || 0).valueOf());
      }
      const newRooms = [savedRoom, ...prevRooms];
      return newRooms.sort((a, b) => dayjs.utc(b.updated_at || 0).valueOf() - dayjs.utc(a.updated_at || 0).valueOf());
    });
    setActiveRoomId(savedRoom.id);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setTimeout(() => setEditingRoom(null), 300);
  };

  const activeTypingMembers = activeRoomId ? typingState[activeRoomId] ?? [] : [];
  const activeRoomMessagesState = activeRoom ? (messagesMap[activeRoom.id] || { messages: [], hasMore: false, nextUrl: null }) : { messages: [], hasMore: false, nextUrl: null };

  const showConversation = isMobile ? !!activeRoomId : true;
  const rootClassName = `chatpage-root ${isMobile && activeRoomId ? 'mobile-conversation-active' : ''} ${isSidebarCollapsed ? 'sidebar-collapsed-view' : ''}`;

  if (isLoading) {
    return (
      <Box className="chatpage-root" aria-busy="true" aria-label="Loading conversations">
        <Box className="chatpage-sidebar" sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box className="chat-skeleton" sx={{ height: 28, width: 140 }} />
          <Box className="chat-skeleton" sx={{ height: 40, mb: 1 }} />
          {[0, 1, 2, 3, 4].map((i) => (
            <Box key={i} sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
              <Box className="chat-skeleton" sx={{ width: 44, height: 44, borderRadius: '50% !important', flexShrink: 0 }} />
              <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                <Box className="chat-skeleton" sx={{ height: 12, width: `${70 - i * 6}%` }} />
                <Box className="chat-skeleton" sx={{ height: 10, width: `${90 - i * 8}%` }} />
              </Box>
            </Box>
          ))}
        </Box>
        <Box className="chatpage-main" sx={{ display: { xs: 'none', md: 'flex' } }} />
      </Box>
    );
  }

  if (loadFailed) {
    return (
      <Box sx={{ pt: { xs: 1, md: 4 } }}>
        <DashboardContentState
          kind="error"
          title="We couldn't load your conversations"
          description="Your messages are safe. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => setLoadAttempt((n) => n + 1)}
        />
      </Box>
    );
  }

  return (
    <Box className={rootClassName}>
      <ChatSidebar
        notificationControl={user?.id != null ? <ChatMuteControl key={String(user.id)} onBlocksChanged={() => setLoadAttempt(n => n + 1)} /> : null}
        rooms={rooms}
        pharmacies={pharmacies}
        myMemberships={myMemberships}
        activeRoomId={activeRoomId}
        onSelectRoom={handleSelectRoom}
        participantCache={participantCache}
        memberCache={memberCache}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(prev => !prev)}
        onNewChat={() => setIsModalOpen(true)}
        onEdit={handleOpenEditModal}
        onDelete={handleDeleteChat}
        onTogglePinConversation={(roomId) => handleTogglePin(roomId, 'conversation')}
        canCreateChat={canCreateChat}
        initialFilter={initialFilter}
        shiftContacts={shiftContacts}
        onSelectShiftContact={handleSelectShiftContact}
        getLatestMessage={(roomId) => {
          const roomState = messagesMap[roomId];
          const arr = roomState?.messages;
          return arr && arr.length ? arr[arr.length - 1] : undefined;
        }}
      />

      {showConversation ? (
        status === 'unavailable' ? (
          <Box className="chatpage-main" sx={{ p: 2 }}>
            <DashboardContentState kind="error" title="This conversation is unavailable"
              description="It may have been removed, or your access may have changed."
              actionLabel="Back to conversations" onAction={() => setActiveRoomId(null)}
              secondaryAction={{ label: 'Try again', onAction: retryDeniedRoom }} />
          </Box>
        ) : activeRoom ? (
          <ConversationPanel
            onBlocked={(roomId, isDirect) => {
              const directIds = new Set(rooms.filter(room => room.type === 'DM').map(room => room.id));
              if (isDirect) { directIds.add(roomId); setActiveRoomId(null); }
              setRooms(previous => previous.filter(room => !directIds.has(room.id)));
              setMessagesMap(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !directIds.has(Number(id)))));
              setLoadAttempt(n => n + 1);
              void refreshUnreadCount();
            }}
            key={`${user?.id ?? 'signed-out'}:${activeRoom.id}`}
            notificationControl={user?.id != null ? <ChatMuteControl key={`room-mute:${user.id}:${activeRoom.id}`} roomId={activeRoom.id} /> : null}
            activeRoom={activeRoom}
            pharmacies={pharmacies}
            messages={activeRoomMessagesState.messages}
            myMemberships={myMemberships}
            myMembershipId={myMembershipIdInActiveRoom ?? undefined}
            currentUserId={user?.id}
            participantCache={participantCache}
            memberCache={memberCache}
            shiftContacts={shiftContacts}
            onSendText={handleSendText}
            onSendAttachment={handleSendAttachment}
            messageReadStatus={status}
            onRetryRead={retryRoomRead}
            onStartDm={(partnerMembershipId) => {
              for (const pharmId in memberCache) {
                if (memberCache[pharmId][partnerMembershipId]) {
                  handleStartDm(partnerMembershipId, Number(pharmId));
                  return;
                }
              }
            }}
            hasMore={activeRoomMessagesState.hasMore}
            isLoadingMore={isLoadingMore}
            onLoadMore={handleLoadMore}
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
            onReact={handleReact}
            onTogglePin={(target, messageId) => { if (roomReady()) void handleTogglePin(activeRoom.id, target, messageId); }}
            isMobile={isMobile}
            onBack={() => setActiveRoomId(null)}
            onTyping={(typing) => { if (!typing || roomReady()) sendTypingUpdate(typing); }}
            onNotify={(severity, message) => pushToast(message, severity)}
            typingMembers={activeTypingMembers}
          />
        ) : (
          activeRoomId ? <Box className="chatpage-main" sx={{ p: 2 }}>
            {status === 'failed' ? (
              <DashboardContentState kind="error" title="Messages couldn’t load"
                description="Try again to open this conversation." actionLabel="Retry loading messages" onAction={retryRoomRead} />
            ) : (
              <DashboardContentState kind="loading" title="Opening conversation" />
            )}
            <Button onClick={() => setActiveRoomId(null)}>Back to conversations</Button>
          </Box> : !isMobile && (
            <Box className="chatpage-empty" sx={{ gap: 1.25 }}>
              <Box sx={{ width: 72, height: 72, borderRadius: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'var(--ct-tone-violet-bg)', color: 'var(--ct-tone-violet-fg)' }} aria-hidden>
                <MessagesSquare size={34} />
              </Box>
              <Typography component="h2" sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: 24, color: 'var(--chat-text)', mt: 1 }}>
                {rooms.length ? 'Your messages' : 'No conversations yet'}
              </Typography>
              <Typography sx={{ color: 'var(--chat-muted)', maxWidth: 360 }}>
                {rooms.length
                  ? 'Choose a conversation to read and reply. Pin the ones you use most to keep them on top.'
                  : canCreateChat
                    ? 'Start a group for your pharmacy team or message someone directly.'
                    : 'When your pharmacy team messages you, the conversation appears here.'}
              </Typography>
              {canCreateChat && (
                <Button variant="contained" onClick={() => setIsModalOpen(true)} sx={{ mt: 1, minHeight: 44 }}>
                  Start a conversation
                </Button>
              )}
            </Box>
          )
        )
      ) : null}

      <NewChatModal
        open={isModalOpen}
        onClose={handleCloseModal}
        onSave={handleSaveRoom}
        pharmacies={pharmacies}
        memberCache={memberCache}
        currentUserId={user?.id}
        editingRoom={editingRoom}
        onDmSelect={handleStartDm}
        homePharmacyId={workspacePharmacyId}
        onNotify={(severity, message) => pushToast(message, severity)}
      />
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={handleToastClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        {toast ? (
          <Alert
            onClose={handleToastClose}
            severity={toast.severity}
            sx={{ width: '100%' }}
            action={
              toast.roomId ? (
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    setActiveRoomId(toast.roomId!);
                    setToast(null);
                  }}
                >
                  Open
                </Button>
              ) : undefined
            }
          >
            {toast.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
};

export { ChatPage };
export default ChatPage;
