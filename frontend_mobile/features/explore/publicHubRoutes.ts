/** Public-community destinations never carry app credentials or private hub identifiers. */
export function publicHubPath(hub?: unknown, postId?: unknown): string {
  if (hub !== undefined && hub !== null &&
      (typeof hub !== 'string' || !['public', 'owner', 'pharmacist', 'intern', 'staff', 'explorer'].includes(hub))) {
    throw new Error('Invalid community hub');
  }
  if (postId !== undefined && postId !== null) {
    const id = typeof postId === 'number' ? String(postId) : postId;
    if (typeof id !== 'string' || !/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      throw new Error('Invalid community post');
    }
    return '/hubs/posts/' + id;
  }
  return hub === undefined || hub === null ? '/hubs' : '/hubs/' + hub;
}

/** Expo launch routes own browser retry/return UI; internal hubs never call this. */
export function publicHubNativeRoute(hub?: unknown, postId?: unknown): string {
  return '/explore' + publicHubPath(hub, postId).replace('/hubs/posts/', '/hubs/post/');
}
