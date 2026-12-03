/** Render an absolute shift instant in the supplied site zone; never infer a device zone. */
export function formatPharmacyShiftInstant(instant: string, timeZone?: string | null): string | null {
  const zone = timeZone?.trim();
  // A wall date/time without an offset already needs the pharmacy's conversion rules.
  if (!zone || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(instant)
      || !isoDay(instant.slice(0, 10))) return null;
  const moment = new Date(instant);
  if (!Number.isFinite(moment.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-AU', {
      timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
    }).format(moment);
  } catch { return null; }
}

/** Shared posting calendar policy. ISO days are never converted through device UTC offsets. */
export function pharmacyPostingDate(timezone?: string | null, now = new Date(), state?: string | null, postcode?: string | null): string {
  const zones: Record<string, string> = {
    NSW: 'Sydney', 'NEW SOUTH WALES': 'Sydney', VIC: 'Melbourne', VICTORIA: 'Melbourne',
    QLD: 'Brisbane', QUEENSLAND: 'Brisbane', WA: 'Perth', 'WESTERN AUSTRALIA': 'Perth',
    SA: 'Adelaide', 'SOUTH AUSTRALIA': 'Adelaide', TAS: 'Hobart', TASMANIA: 'Hobart',
    ACT: 'Sydney', 'AUSTRALIAN CAPITAL TERRITORY': 'Sydney', NT: 'Darwin', 'NORTHERN TERRITORY': 'Darwin',
  };
  const fallback = `Australia/${String(postcode || '').trim() === '2880' ? 'Broken_Hill' : zones[(state || '').trim().replace(/\s+/g, ' ').toUpperCase()] || 'Sydney'}`;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone?.trim() || fallback, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: fallback, year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  const parts = formatter.formatToParts(now);
  return ['year', 'month', 'day'].map(part => parts.find(item => item.type === part)?.value).join('-');
}

function isoDay(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() + 1 === month
    && parsed.getUTCDate() === day ? value : null;
}

function dateAsIso(day: Date): string {
  if (!Number.isFinite(day.getTime())) throw new RangeError('Invalid posting date');
  return [String(day.getFullYear()).padStart(4, '0'),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0')].join('-');
}

/** Today through the last day of the sixth following calendar month (GM-23-14 / decision 55). */
export function shiftPostingDateWindow(today: Date | string): { minIso: string; maxIso: string } {
  const minIso = typeof today === 'string' ? isoDay(today) : dateAsIso(today);
  if (!minIso) throw new RangeError('Invalid posting date');
  const [year, month] = minIso.split('-').map(Number);
  const maxDate = new Date(Date.UTC(year, month - 1 + 7, 0));
  const maxIso = [maxDate.getUTCFullYear(),
    String(maxDate.getUTCMonth() + 1).padStart(2, '0'),
    String(maxDate.getUTCDate()).padStart(2, '0')].join('-');
  return { minIso, maxIso };
}

/** Split rather than discard dates silently so the native host can explain every refusal. */
export function splitPostableDates(isoDates: readonly string[], today: Date | string): {
  valid: string[]; past: string[]; late: string[];
} {
  const { minIso, maxIso } = shiftPostingDateWindow(today);
  const result: { valid: string[]; past: string[]; late: string[] } = {
    valid: [], past: [], late: [],
  };
  for (const value of Array.from(new Set(isoDates)).sort()) {
    if (!isoDay(value)) continue;
    if (value < minIso) result.past.push(value);
    else if (value > maxIso) result.late.push(value);
    else result.valid.push(value);
  }
  return result;
}
