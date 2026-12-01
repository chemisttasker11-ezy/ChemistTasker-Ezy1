// Next supplies an encoded dynamic segment. RefereeRequest still validates the
// decoded value with the shared token policy before any transport is allowed.
export function decodeRefereeRouteToken(value: unknown): unknown {
  if (typeof value !== 'string' || value.length > 3 * 256) return value;
  try { return decodeURIComponent(value); } catch { return value; }
}
