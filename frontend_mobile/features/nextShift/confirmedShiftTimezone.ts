/** undefined is the older wire contract; null is an explicit unavailable zone. */
export function confirmedShiftDisplayTimezone(occurrence: { timezone: string; displayTimezone?: string | null }) {
  if (!Object.prototype.hasOwnProperty.call(occurrence, 'displayTimezone')) return undefined;
  const zone = typeof occurrence.displayTimezone === 'string' ? occurrence.displayTimezone.trim() : '';
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

export const unavailablePharmacyTimezone = 'Pharmacy time zone unavailable';
