import type { WorkforceCorrectionContext } from '../../contracts/workforce';

export function correctionMoment(value: string | null | undefined, timeZone: string): string {
  if (!value) return 'Not recorded';
  const moment = new Date(value);
  if (!Number.isFinite(moment.getTime())) return 'Not recorded';
  try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(moment); }
  catch { return 'Timezone unavailable'; }
}

/** Both clients describe the same captured revision, never the device's local timezone. */
export function correctionContextLines(context: WorkforceCorrectionContext): string[] {
  if (!context?.date || !context?.timezone || !context?.revision_number) return ['Historical request without captured shift context.'];
  return [
    `${context.date} · ${context.pharmacy_name} · ${context.timezone} · Version ${context.revision_number}`,
    `Rostered: ${correctionMoment(context.rostered_start, context.timezone)} – ${correctionMoment(context.rostered_end, context.timezone)}`,
    `Recorded: ${correctionMoment(context.actual_start, context.timezone)} – ${correctionMoment(context.actual_end, context.timezone)}`,
    ...(context.event ? [`Selected ${context.event.event_type.replace(/_/g, ' ').toLowerCase()}: ${correctionMoment(context.event.effective_timestamp, context.timezone)}`] : []),
  ];
}
