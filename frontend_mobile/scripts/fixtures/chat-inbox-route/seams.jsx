export default function UnopenedControl() { return null; }
const subscribe = () => ({ remove() {} });
export const subscribeChatNavigation = subscribe;
export const subscribeUnreadBump = subscribe;
export const subscribeUnreadCount = subscribe;
export async function fetchUnreadCount() { throw new Error('Push is disabled in this local fixture'); }
