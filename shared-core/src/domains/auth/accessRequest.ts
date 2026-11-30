/** Only a local screen path belongs in an access request; never forward query credentials or redirects. */
export function accessRequestPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const path = value.split(/[?#]/, 1)[0];
  if (!path || path.length > 256 || !/^\/[a-z0-9_/-]*$/i.test(path) || path.includes('//')) return null;
  return path;
}

export function accessRequestContext(value: unknown) {
  const path = accessRequestPath(value);
  return {
    path,
    subject: 'Access request',
    message: `${path ? `Please review my access to ${path}.` : 'Please review my account access.'}\n\nI need access because: `,
  };
}

export function accessRequestHref(value: unknown): string {
  const path = accessRequestPath(value);
  return `/contact?request=access${path ? `&path=${encodeURIComponent(path)}` : ''}`;
}
