export default function UnopenedControl() { return null; }
const subscribe = () => ({ remove() {} });
export const subscribeChatNavigation = subscribe;
export const subscribeUnreadBump = subscribe;
export const subscribeUnreadCount = subscribe;
export async function fetchUnreadCount() { throw new Error('Push is disabled in this local fixture'); }
const forbidden = label => () => {
  (window.roomForbidden ??= []).push(label);
  throw new Error('Unexpected non-read room operation: '+label);
};
export const useLiveMessages = id => {
  if (id != null) forbidden('room socket')();
  return {current:null};
};
export const triggerUnreadBump = forbidden('unread mutation');
export const getDocumentAsync = forbidden('document pick');
export const shareAsync = forbidden('share');
export const isAvailableAsync = forbidden('share capability');
export const nativeFileBytes = forbidden('media bytes');
export const File = forbidden('file access');
export const Paths = {};
export const BlockContactDialog = forbidden('contact moderation');
