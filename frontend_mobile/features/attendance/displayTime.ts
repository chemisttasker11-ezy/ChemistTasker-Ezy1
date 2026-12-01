/** Attendance always shows the pharmacy's accepted booking timezone, never an unlabeled device time. */
export function pharmacyTime(value?: string | null, timeZone = 'UTC'): string {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  const options: Intl.DateTimeFormatOptions = {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    hour12: true, timeZoneName: 'short',
  };
  try { return new Intl.DateTimeFormat('en-AU', { ...options, timeZone }).format(date); }
  catch { return new Intl.DateTimeFormat('en-AU', { ...options, timeZone: 'UTC' }).format(date); }
}
