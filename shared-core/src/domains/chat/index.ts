/**
 * Chat/notification domain facade.
 */
export {
  getNotifications,
  markNotificationsAsRead,
  fetchNotificationsPage,
  markNotificationsReadService,
} from '../notifications/api';
export {
  getRoomMessages,
  sendRoomMessage,
  getChatParticipants,
  searchDirectMessageContacts,
  updateMessage,
  deleteMessage,
  reactToMessage,
  fetchRoomMessagesService,
  fetchRoomMessagesByUrl,
  sendRoomMessageService,
  downloadChatAttachment,
  startDirectMessageByMembership,
  startDirectMessageByUser,
  fetchChatParticipants,
  updateMessageService,
  deleteMessageService,
  reactToMessageService,
  reactToMessageOutcome,
  applyOwnReactionOutcome,
  CHAT_MUTE_CHOICES,
  getChatMute,
  setChatMute,
  type ChatMuteDuration,
  type ChatMuteState,
  captureChatPreferenceSession,
} from './api';
