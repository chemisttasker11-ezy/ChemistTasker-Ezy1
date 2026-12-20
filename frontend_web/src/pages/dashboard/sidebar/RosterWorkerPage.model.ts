import type { PlannedRosterBreakApi } from '@chemisttasker/shared-core';
import type {
  PharmacySummary,
  RosterAssignment,
  WorkerShiftRequest as WorkerShiftRequestDto,
  Shift as SharedShift,
  WorkerRequestTiming,
} from '@chemisttasker/shared-core';

export interface Pharmacy {
  id: number;
  name: string;
}

export interface UserDetail {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
}

export interface SlotDetail {
  planned_breaks?: PlannedRosterBreakApi[];
  planned_break_minutes?: number;
  id: number;
  date: string;
  start_time: string;
  end_time: string;
}

/** Calendar geometry uses pharmacy wall labels, not the viewer's conversion of server instants. */
export function rosterCalendarWallRange(row: Pick<Assignment, 'slot_date' | 'slot_detail' | 'request_timing'>) {
  const { start_time, end_time } = row.slot_detail;
  const { startsAt, endsAt } = row.request_timing ?? {};
  // Published occurrences carry explicit pharmacy-local dates and offsets, including over DST.
  const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
  if (startsAt && endsAt && instant.test(startsAt) && instant.test(endsAt) &&
      startsAt.startsWith(row.slot_date + 'T') && Date.parse(endsAt) > Date.parse(startsAt)) {
    return { start: startsAt.slice(0, 19), end: endsAt.slice(0, 19) };
  }
  const clock = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/;
  const day = new Date(row.slot_date + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || !clock.test(start_time) || !clock.test(end_time)) return null;
  if (end_time.slice(0, 5) <= start_time.slice(0, 5)) day.setUTCDate(day.getUTCDate() + 1);
  return { start: row.slot_date + 'T' + start_time, end: day.toISOString().slice(0, 10) + 'T' + end_time };
}

export interface ShiftDetail {
  id: number;
  pharmacy_name: string;
  role_needed: string;
  visibility: string;
}

export interface UiLeaveRequest {
  id: number;
  leave_type: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  note: string;
}

export interface WorkerSwapRequest {
  request_timing?: WorkerRequestTiming;
  id: number;
  pharmacy: number;
  role: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  note: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'AUTO_PUBLISHED';
}

export interface Assignment {
  request_timing?: WorkerRequestTiming;
  id: number | string;
  slot_date: string;
  cover_released_at?: string | null;
  user: number | null;
  slot?: number;
  shift?: number;
  user_detail: UserDetail;
  slot_detail: SlotDetail;
  shift_detail: ShiftDetail;
  leave_request: UiLeaveRequest | null;
  isSwapRequest?: boolean;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'AUTO_PUBLISHED';
  isOpenShift?: boolean;
  originalShiftId?: number;
  swap_request?: WorkerSwapRequest;
  origin?: {
    type?: string;
    label?: string;
    organizationName?: string | null;
  } | null;
}

export interface OpenShift {
  id: number;
  pharmacy?: number | null;
  role_needed: string;
  slots: SlotDetail[];
  description: string;
}

export const mapPharmacySummaryToView = (summary: PharmacySummary): Pharmacy => ({
  id: summary.id,
  name: summary.name ?? 'Unnamed Pharmacy',
});

export const mapAssignmentToView = (
  assignment: RosterAssignment & {
    origin?: { type?: string; label?: string; organizationName?: string | null } | null;
  },
): Assignment => ({
  id: assignment.id,
  slot_date: assignment.slotDate,
  cover_released_at: assignment.coverReleasedAt,
  request_timing: assignment.requestTiming,
  user: assignment.user ?? null,
  slot: assignment.slot ?? undefined,
  shift: assignment.shift ?? undefined,
  user_detail: {
    id: assignment.userDetail.id,
    first_name: assignment.userDetail.firstName ?? '',
    last_name: assignment.userDetail.lastName ?? '',
    email: assignment.userDetail.email ?? '',
  },
  slot_detail: {
    id: assignment.slotDetail.id,
    date: assignment.slotDetail.date,
    start_time: assignment.slotDetail.startTime,
    end_time: assignment.slotDetail.endTime,
    planned_breaks: assignment.slotDetail.plannedBreaks?.map(({kind,minutes,startTime})=>({kind,minutes,start_time:startTime})),
    planned_break_minutes: assignment.slotDetail.plannedBreakMinutes,
  },
  shift_detail: {
    id: assignment.shiftDetail.id,
    pharmacy_name: assignment.shiftDetail.pharmacyName ?? 'Unknown Pharmacy',
    role_needed: assignment.shiftDetail.roleNeeded ?? 'PHARMACIST',
    visibility: assignment.shiftDetail.visibility ?? 'PRIVATE',
  },
  leave_request: assignment.leaveRequest
    ? {
        id: assignment.leaveRequest.id,
        leave_type: assignment.leaveRequest.leaveType,
        status: assignment.leaveRequest.status,
        note: assignment.leaveRequest.note ?? '',
      }
    : null,
  isSwapRequest: false,
  status: undefined,
  isOpenShift: false,
  originalShiftId: undefined,
  swap_request: undefined,
  origin: assignment.origin,
});

export const mapOpenShiftToView = (shift: SharedShift): OpenShift => {
  const slots = shift.slots ?? [];
  return {
    id: shift.id,
    pharmacy: (shift as any).pharmacy ?? null,
    role_needed: shift.roleNeeded,
    slots: slots.map((slot) => ({
      id: slot.id,
      date: slot.date,
      start_time: slot.startTime,
      end_time: slot.endTime,
    })),
    description: shift.description ?? '',
  };
};

export const mapWorkerRequestToView = (request: WorkerShiftRequestDto): WorkerSwapRequest => ({
  request_timing: request.requestTiming,
  id: request.id,
  pharmacy: request.pharmacy ?? 0,
  role: request.role,
  slot_date: request.slotDate,
  start_time: request.startTime,
  end_time: request.endTime,
  note: request.note ?? '',
  status: request.status,
});

export const ROLES = ['PHARMACIST', 'ASSISTANT', 'INTERN', 'TECHNICIAN', 'STUDENT'];
export const ALL_STAFF = 'ALL';
export const LEAVE_TYPES = [
  { value: 'SICK', label: 'Sick Leave' },
  { value: 'ANNUAL', label: 'Annual Leave' },
  { value: 'COMPASSIONATE', label: 'Compassionate Leave' },
  { value: 'STUDY', label: 'Study Leave' },
  { value: 'CARER', label: "Carer's Leave" },
  { value: 'UNPAID', label: 'Unpaid Leave' },
  { value: 'OTHER', label: 'Other' },
];
