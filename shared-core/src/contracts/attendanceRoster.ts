import type { PlannedRosterBreakApi } from '../types';
import type { JsonValue } from './publicContent';
import type { MemberRemovalAssignment, RosterCoverReview } from './workforce';

export interface AttendanceWorkerStatus {
  assignment_id?: number | null;
  has_active_session: boolean;
  session_id: number | null;
  pharmacy_id: number | null;
  pharmacy_name: string | null;
  started_at: string | null;
  is_provisional: boolean;
  is_on_break: boolean;
  last_event_type: string | null;
  cover_type?: string | null;
}

export interface AttendanceClockResult {
  session_id: number;
  pharmacy_id: number;
  pharmacy_name: string;
  started_at: string;
  ended_at?: string | null;
  is_provisional?: boolean;
  status: 'CLOCKED_IN' | 'CLOCKED_OUT';
  clock_out_note?: string;
}

export interface AttendanceClockOptions {
  confirm_opposite?: boolean;
  expected_action?: "CLOCK_IN" | "CLOCK_OUT";
  observed_session_id?: number;
  request_id?: string;
  /** Optional clock-out explanation, frozen with the observed session's event. */
  note?: string;
}

export interface AttendanceConfirmRequiredResponse {
  code: 'CONFIRM_OPPOSITE_ACTION';
  observed_session_id: number;
  last_action: 'CLOCK_IN' | 'CLOCK_OUT';
  last_action_at: string;
  pending_action: 'CLOCK_IN' | 'CLOCK_OUT';
  message: string;
}

export interface AttendanceBreakResult {
  break_kind?: 'PAID' | 'UNPAID' | '';
  status: 'ON_BREAK' | 'WORKING';
  event_id: number;
  started_at?: string;
  ended_at?: string;
}

export interface AttendancePinPharmacy {
  id: number;
  name: string;
  has_pin: boolean;
}

export interface PendingAttendance {
  provisional_id: number;
  session_id: number;
  worker_id: number;
  worker_name: string;
  worker_email: string;
  started_at: string;
  ended_at: string | null;
  cover_type: string;
  source_pharmacy_name: string | null;
  status: string;
  decision_reason: string;
  created_at: string;
}

export interface AttendanceTimelineEvent {
  break_kind?: 'PAID' | 'UNPAID' | '';
  source?: string;
  manager_entry_reason?: string | null;
  manager_entry_by_id?: number | null;
  event_id: number;
  event_type: string;
  original_timestamp: string;
  effective_timestamp: string;
  is_corrected: boolean;
  correction_id: number | null;
  correction_reason: string | null;
  clock_out_note?: string;
}

export interface AttendanceTimeline {
  session_id: number;
  pharmacy_id: number;
  pharmacy_name: string;
  pharmacy_timezone: string;
  worker_id: number;
  worker_name: string;
  is_provisional: boolean;
  timeline: AttendanceTimelineEvent[];
}

/** Wire projections from workforce.roster.periods.get_roster_period_grid. */
export interface RosterGridSlot {
  slot_id: number;
  shift_id: number;
  date: string;
  start_time: string;
  end_time: string;
  role_needed: string;
  editable: boolean;
  planned_break_minutes: number;
  planned_breaks?: PlannedRosterBreakApi[];
  planned_paid_break_minutes?: number;
  planned_unpaid_break_minutes?: number;
  planned_total_break_minutes?: number;
  is_unpublished: boolean;
}
export interface RosterGridAssignment extends RosterGridSlot {
  id: number;
  worker_id: number;
  worker_name: string;
  worker_role: string;
  is_rostered: boolean;
  cover_released_at?: string | null;
  cover_review?: RosterCoverReview | null;
}
export interface RosterStaffShift {
  assignment_id: number;
  slot_id: number;
  date: string;
  start_time: string;
  end_time: string;
  hours: number;
  editable: boolean;
  planned_break_minutes: number;
  planned_breaks?: PlannedRosterBreakApi[];
  planned_paid_break_minutes?: number;
  planned_unpaid_break_minutes?: number;
  planned_total_break_minutes?: number;
  role: string;
  is_unpublished: boolean;
}
export interface RosterStaffSummary {
  worker_id: number;
  worker_name: string;
  role: string;
  total_shifts: number;
  total_hours: number;
  shifts: RosterStaffShift[];
}
export interface RosterStackedSlot {
  type: 'ASSIGNED' | 'VACANT';
  slot_id: number;
  editable: boolean;
  planned_break_minutes: number;
  planned_breaks?: PlannedRosterBreakApi[];
  planned_paid_break_minutes?: number;
  planned_unpaid_break_minutes?: number;
  planned_total_break_minutes?: number;
  assignment_id?: number;
  worker_id?: number;
  worker_name?: string;
  start_time: string;
  end_time: string;
  role: string;
  is_unpublished: boolean;
}
export interface RosterStackedDay {
  date: string;
  total_shifts: number;
  vacant_count: number;
  shifts: RosterStackedSlot[];
}

export interface RosterPeriod {
  draft_revision: number;
  published_revision: number;
  period_id: number | null;
  pharmacy_id: number;
  pharmacy_name: string;
  week_start: string;
  week_end: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  published_at: string | null;
  published_by: string | null;
  total_assignments: number;
  created: boolean;
  assignments: RosterGridAssignment[];
  removed_member_work?: MemberRemovalAssignment[];
  vacant_slots: RosterGridSlot[];
  staff_view: RosterStaffSummary[];
  stacked_view: RosterStackedDay[];
}

export interface RosterTemplate {
  id: number;
  name: string;
  pharmacy_id: number;
  template_data: JsonValue[];
  total_slots: number;
  created_at: string;
  updated_at?: string;
}

export interface RosterActionResult {
  status: string;
  request_id: number;
  message: string;
  assignment_id?: number;
  audit_id?: number;
  target_user_id?: number;
  new_assigned_user_id?: number;
  shift_id?: number | null;
  visibility?: string | null;
}

/** Pharmacy zone from the same authorised report, absent on older deployments. */
export interface RosterReportTimeZone {
  pharmacy_timezone?: string | null;
}

export interface RosterAcknowledgementReport extends RosterReportTimeZone {
  period_id: number;
  week_start: string;
  status: string;
  total_workers: number;
  acknowledged_count: number;
  pending_count: number;
  workers: {
    id: number;
    name: string;
    role: string;
    shift_count: number;
    is_acknowledged: boolean;
    acknowledged_at: string | null;
    notes: string;
  }[];
}

export interface RosterAuditReport extends RosterReportTimeZone {
  audits: RosterAudit[];
}

export interface RosterAudit {
  id: number;
  action_type: string;
  performed_by: string | null;
  target_user: string | null;
  shift_assignment_id: number | null;
  details: Record<string, JsonValue>;
  created_at: string;
}



export interface PendingKioskReview {
  break_kind?: 'PAID' | 'UNPAID' | '';
  event_id: string;
  employee_id: number;
  worker_name: string;
  event_type: string;
  device_id: number;
  device_name: string;
  pharmacy_timezone: string;
  device_timestamp: string;
  trusted_time_estimate: string | null;
  received_at: string;
  integrity_flags: string[];
  can_approve: boolean;
  approval_block_reason: string | null;
}

export interface DecideKioskReviewPayload {
  event_id: string;
  decision: 'APPROVED' | 'REJECTED';
  reason: string;
  corrected_timestamp?: string;
}

export interface WorkerCoverTermsOccurrence {
  slot_id: number;
  date: string;
  start_time: string;
  end_time: string;
  agreed_rate?: string | null;
}

export interface WorkerCoverTermsPreview {
  version: number;
  acceptance_required: boolean;
  settlement_channel: string;
  engagement_kind: string;
  payment_preference: string;
  worker_id?: number;
  provider_abn?: string | null;
  provider_entity_name?: string | null;
  relationship_notice?: string | null;
  accepted_at: string | null;
  blocked?: boolean;
  payment_profile_incomplete?: boolean;
  /** The pharmacy has no usable pay rate yet; only the pharmacy can fix it. */
  pricing_missing?: boolean;
  terms_version?: string;
  notice?: string | null;
  occurrences: WorkerCoverTermsOccurrence[];
}

export interface WorkerCoverTerms {
  assignment_id: number;
  provisional_id: number;
  session_id: number;
  pharmacy_id: number;
  pharmacy_name: string;
  cover_type: string;
  status: string;
  engagement_terms_accepted_at: string | null;
  engagement_terms_preview: WorkerCoverTermsPreview;
}

export interface AcceptWorkerCoverTermsPayload {
  engagementTermsAccepted?: boolean;
  independentContractorStatusConfirmed?: boolean;
  /** The preview's terms_version: the server refuses acceptance of terms that changed since review. */
  termsVersion?: string;
}

export interface KioskReviewDecisionResponse {
  decision: string;
  review_id: number;
  attendance_event_id: number | null;
}


/** Optional foreground GPS attendance shares the canonical attendance ledger. */
export interface LocationAttendancePolicy {
  radius_m: number;
  max_accuracy_m: number;
  max_age_seconds: number;
  challenge_max_age_seconds: number;
}

export interface LocationAttendanceAssignment {
  assignment_id: number;
  shift_id: number;
  slot_id: number;
  work_date: string;
  pharmacy_id: number;
  pharmacy_name: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  available: boolean;
  code: string | null;
  detail: string;
}

export interface LocationAttendanceHistory {
  timezone: string;
  session_id: number;
  assignment_id: number | null;
  pharmacy_id: number;
  pharmacy_name: string;
  started_at: string;
  ended_at: string | null;
  timeline: AttendanceTimelineEvent[];
}

export interface LocationAttendanceStatus {
  enabled: boolean;
  code: string | null;
  detail: string;
  policy: LocationAttendancePolicy | null;
  assignments: LocationAttendanceAssignment[];
  active_session: AttendanceWorkerStatus | null;
  history: LocationAttendanceHistory[];
}

export interface LocationAttendanceChallengePayload {
  assignment_id: number;
  action: 'CLOCK_IN' | 'CLOCK_OUT';
  observed_session_id?: number;
}

export interface LocationAttendanceChallenge {
  challenge: string;
  assignment_id: number;
  action: 'CLOCK_IN' | 'CLOCK_OUT';
  observed_session_id: number | null;
  expires_at: string;
}

export interface LocationAttendanceClockPayload extends LocationAttendanceChallengePayload {
  request_id: string;
  challenge: string;
  latitude: number;
  longitude: number;
  accuracy_m: number;
  observed_at: string;
  mocked?: boolean;
  confirm_opposite?: boolean;
  note?: string;
}

export interface LocationAttendanceClockResult extends AttendanceClockResult {
  event_id: number;
  replayed: boolean;
}
