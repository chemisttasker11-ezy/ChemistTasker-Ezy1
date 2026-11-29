import type { UserAvailabilityPayload } from '@chemisttasker/shared-core';
import { offlineActions, type QueueScope } from '../../../features/nextShift/offlineActions';
import { idempotencyKey } from '../../../features/parity/utils';
import {
  buildAvailabilityPayloads, validateAvailabilityDraft, toLocalIsoDate,
  type AvailabilityDraft, type AvailabilityEntry,
} from './availabilityModel';

export class PartialOfflineAvailabilityError extends Error {
  constructor(message: string, public savedDates: string[]) { super(message); }
}

function canonicalValues(value: ReturnType<typeof buildAvailabilityPayloads>[number]): UserAvailabilityPayload {
  return { date: value.date, start_time: value.start_time, end_time: value.end_time,
    is_all_day: value.is_all_day, is_recurring: value.is_recurring, recurring_days: value.recurring_days,
    recurring_end_date: value.recurring_end_date, notify_new_shifts: value.notify_new_shifts, notes: value.notes };
}

export async function saveAvailabilityDraftForSync({ scope, draft, selectedDates, notify, editing }: {
  scope: QueueScope; draft: AvailabilityDraft; selectedDates: string[]; notify: boolean; editing?: AvailabilityEntry | null;
}) {
  const validation = validateAvailabilityDraft(draft, selectedDates);
  if (!validation.valid) throw new Error(validation.error);
  if (validation.datesToAdd.some(date => date < toLocalIsoDate(new Date()))) throw new Error('Availability must start today or later.');
  if (editing && (!editing.updatedAt || validation.datesToAdd.length !== 1)) {
    throw new Error('Reload this saved slot online and edit one date at a time.');
  }
  const values = buildAvailabilityPayloads(validation.datesToAdd, draft, notify).map(canonicalValues);
  const savedDates: string[] = [];
  try {
    for (const value of values) {
      const common = { request_id: idempotencyKey(), observed_at: new Date().toISOString() };
      await offlineActions.enqueue(scope, { kind: 'availability', payload: editing
        ? { ...common, operation: 'update', id: editing.id, expected_updated_at: editing.updatedAt!, values: value }
        : { ...common, operation: 'create', values: value } });
      savedDates.push(value.date);
    }
    return savedDates;
  } catch (cause: any) {
    throw new PartialOfflineAvailabilityError(cause?.message || 'A draft could not be saved on this phone.', savedDates);
  }
}

export async function saveAvailabilityDeleteForSync(scope: QueueScope, entry: AvailabilityEntry) {
  if (!entry.updatedAt) throw new Error('Reload this slot online once before saving its deletion for sync.');
  return offlineActions.enqueue(scope, { kind: 'availability', payload: {
    request_id: idempotencyKey(), observed_at: new Date().toISOString(), operation: 'delete',
    id: entry.id, expected_updated_at: entry.updatedAt,
  } });
}
