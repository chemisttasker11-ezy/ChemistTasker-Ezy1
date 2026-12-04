import type { UserAvailabilityPayload } from '../types';

export type OfflineAvailabilityChange = {
  request_id: string;
  observed_at: string;
} & (
  | { operation: 'create'; values: UserAvailabilityPayload }
  | { operation: 'update'; id: number; expected_updated_at: string; values: Partial<UserAvailabilityPayload> }
  | { operation: 'delete'; id: number; expected_updated_at: string }
);

export type OfflineAvailabilityResult = {
  operation: 'create' | 'update' | 'delete'; id: number; request_id: string; updated_at?: string;
};

export type ShiftEvidencePayload = {
  request_id: string; assignment_id: number; shift_id: number; slot_id: number; work_date: string;
  expected_start: string; expected_end: string; observed_at: string;
} & (
  | { kind: 'note'; note: string }
  | { kind: 'location'; latitude: string; longitude: string; accuracy_m: string }
);

export type WorkerShiftEvidence = {
  id: number; request_id: string; kind: 'note' | 'location'; shift_id: number; slot_id: number;
  work_date: string; observed_at: string; received_at: string; note: string;
  latitude: string | null; longitude: string | null; accuracy_m: string | null;
  status: 'recorded'; attendance_approved: false;
};
