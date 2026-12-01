export interface RemainingWorkWindow { start_at: string; end_at: string; timezone: string }

/** Minute precision in the pharmacy's timezone, never the device's timezone. */
export function formatPharmacyWallMinute(instant: string, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
    const part = (kind: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === kind)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
  } catch { return ''; }
}

/** Resolve only one real wall-clock minute. DST folds and gaps require another choice. */
export function remainingWorkStartInstant(wall: string, timezone: string): string | null {
  if (!timezone || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall)) return null;
  const naive = Date.parse(`${wall}:00Z`);
  if (!Number.isFinite(naive) || new Date(naive).toISOString().slice(0, 16) !== wall) return null;
  const offsets = new Set<number>();
  // Probe both sides of any nearby transition; matching the original wall value
  // rejects normalized gaps and discovers both offsets during a repeated hour.
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = naive + hours * 3600000;
    const rendered = formatPharmacyWallMinute(new Date(probe).toISOString(), timezone);
    if (!rendered) return null;
    offsets.add(Date.parse(`${rendered}:00Z`) - probe);
  }
  const matches = [...offsets].map(offset => new Date(naive - offset).toISOString())
    .filter(value => formatPharmacyWallMinute(value, timezone) === wall);
  return matches.length === 1 ? matches[0] : null;
}

export function remainingWorkPreview(window: RemainingWorkWindow | null | undefined, wall: string,
  breakValue: string, now = Date.now()): { startAt: string | null; unpaidBreakMinutes: number | null; error: string } {
  const invalid = (error: string) => ({ startAt: null, unpaidBreakMinutes: null, error });
  if (!window?.timezone || !Number.isFinite(Date.parse(window.start_at)) || !Number.isFinite(Date.parse(window.end_at))) {
    return invalid('Refresh the case to obtain the current remaining-work window.');
  }
  const startAt = remainingWorkStartInstant(wall, window.timezone);
  if (!startAt) return invalid('Choose a valid, unambiguous date and minute in the pharmacy timezone.');
  const start = Date.parse(startAt), end = Date.parse(window.end_at);
  if (!Number.isFinite(now) || start <= now || start < Date.parse(window.start_at) || start >= end) {
    return invalid('Choose a future start within the original accepted work and before its end.');
  }
  if (!/^(0|[1-9]\d*)$/.test(breakValue)) return invalid('Enter the remaining unpaid break as whole minutes, including zero.');
  const unpaidBreakMinutes = Number(breakValue);
  if (!Number.isSafeInteger(unpaidBreakMinutes) || unpaidBreakMinutes >= (end - start) / 60000) {
    return invalid('The unpaid break must be shorter than the remaining work.');
  }
  return { startAt, unpaidBreakMinutes, error: '' };
}
