/** Only the signed-in worker's own shift board can offer these settings shortcuts. */
export function workerAvailabilityPath(role: string | undefined, activePersona: string | undefined, pathname: string) {
  if (activePersona !== 'staff') return null;
  const segment = role === 'PHARMACIST' ? 'pharmacist' : role === 'OTHER_STAFF' ? 'otherstaff' : role === 'EXPLORER' ? 'explorer' : null;
  if (!segment) return null;
  const root = `/dashboard/${segment}/shifts`;
  return pathname === root || pathname.startsWith(root + '/') ? `/dashboard/${segment}/availability` : null;
}
