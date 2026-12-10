import type { PlannedRosterBreakApi } from '../types';
export const WORKFORCE_LEAVE_TYPES = [
  'SICK',
  'ANNUAL',
  'COMPASSIONATE',
  'STUDY',
  'CARER',
  'UNPAID',
  'OTHER',
] as const;

export type WorkforceLeaveType = (typeof WORKFORCE_LEAVE_TYPES)[number];

export const WORKFORCE_LEAVE_TYPE_OPTIONS = WORKFORCE_LEAVE_TYPES.map((value) => ({
  value,
  label: value.replace(/_/g, ' '),
}));

type SessionMembership = { id?: number | null; pharmacy_id?: number | null; is_active?: boolean; status?: string; role?: string };

// Leave needs a real pharmacy membership id: organization and owner rows in the session payload have none.
export const leaveRequestMemberships = <T extends SessionMembership>(memberships: T[] = []) =>
  memberships.filter((m) => m.id != null && m.pharmacy_id != null && m.is_active !== false
    && String(m.status || 'ACCEPTED').toUpperCase() === 'ACCEPTED' && m.role !== 'CONTACT');

export type WorkforceCheckSeverity = 'BLOCKER' | 'WARNING' | 'INFO';
export type WorkforceTimesheetStatus = 'OPEN' | 'NEEDS_REVIEW' | 'READY' | 'SUBMITTED' | 'APPROVED' | 'REOPENED';

export interface WorkforceRosterWarning {
  type: string;
  message: string;
  warning_key?: string;
  assignment_id?: number;
  user_id?: number;
  date?: string;
}

export interface WorkforceCoverageRow {
  requirement_id: number;
  date: string;
  role: string;
  start_time: string;
  end_time: string;
  minimum_staff: number;
  scheduled_staff: number;
  assignment_ids: number[];
  is_covered: boolean;
  shortfall: number;
}

export interface WorkforceRosterWorkspace {
  period_id: number | null;
  week_start: string;
  week_end: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  draft_revision: number;
  published_revision: number;
  validated_revision: number | null;
  validation: {
    is_valid: boolean;
    errors: Array<{ type: string; message: string; assignment_id?: number }>;
    warnings: WorkforceRosterWarning[];
    total_assignments: number;
    total_workers: number;
  };
  grid: unknown;
  coverage_view: WorkforceCoverageRow[];
  removed_member_work?: MemberRemovalAssignment[];
  summary: { staff_count: number; shift_count: number; vacancy_count: number; coverage_shortfalls: number };
}

export interface WorkforceTimesheetPeriod {
  created?: boolean;
  id: number;
  pharmacy_id: number;
  start_date: string;
  end_date: string;
  status: 'OPEN' | 'REVIEW' | 'APPROVED' | 'LOCKED';
  timezone: string;
  locked_at?: string | null;
}

export interface WorkforceTimesheetSummary {
  period_id: number;
  pharmacy_id: number;
  start_date: string;
  end_date: string;
  status: string;
  total_timesheets: number;
  blocking_timesheets: number;
  warning_checks: number;
  pending_leave_requests: number;
  open_sessions: number;
  ready_timesheets: number;
}

export interface WorkforceTimesheetRow {
  id: number;
  period_id: number;
  worker: { id: number; name: string };
  membership_id: number | null;
  status: WorkforceTimesheetStatus;
  needs_rebuild: boolean;
  revision_number: number | null;
  rostered_minutes: number;
  planned_break_minutes: number;
  planned_breaks?: PlannedRosterBreakApi[];
  planned_paid_break_minutes?: number;
  planned_unpaid_break_minutes?: number;
  planned_total_break_minutes?: number;
  actual_work_minutes?: number;
  recorded_paid_break_minutes?: number;
  recorded_unpaid_break_minutes?: number;
  recorded_legacy_break_minutes?: number;
  contracted_minutes: number | null;
  worked_minutes: number;
  approved_leave_minutes: number;
  reviewed_minutes: number;
  blocking_checks: number;
  warning_checks: number;
  comments_count: number;
  last_built_at: string | null;
}

export interface WorkforceTimesheetCheck {
  id: number;
  identity_key: string;
  code: string;
  severity: WorkforceCheckSeverity;
  work_date: string | null;
  message: string;
  details: Record<string, unknown>;
  decision?: { decision: 'RESOLVED' | 'WAIVED' | 'REOPENED'; reason: string; decided_by: number; created_at: string } | null;
}

export interface WorkforceTimesheetDay {
  date: string;
  session_id: number | null;
  assignment_id: number | null;
  actual_start: string | null;
  actual_end: string | null;
  worked_start?: string | null;
  worked_end?: string | null;
  recovery_timesheet_id?: number | null;
  recovery_roster_date?: string;
  recovery_blocking_periods?: { id: number; start_date: string; end_date: string }[];
  attendance_link_options?: { assignment_id: number; start: string; end: string }[];
  recorded_break_minutes: number;
  worked_minutes: number;
  rostered_start: string | null;
  rostered_end: string | null;
  planned_break_minutes: number;
  planned_breaks?: PlannedRosterBreakApi[];
  planned_paid_break_minutes?: number;
  planned_unpaid_break_minutes?: number;
  planned_total_break_minutes?: number;
  actual_work_minutes?: number;
  recorded_paid_break_minutes?: number;
  recorded_unpaid_break_minutes?: number;
  recorded_legacy_break_minutes?: number;
  employment_engagement_public_id: string | null;
  clock_out_note?: string;
  start_variance_minutes?: number | null;
  finish_variance_minutes?: number | null;
}

export interface WorkforceTimesheetDetail extends WorkforceTimesheetRow {
  /** Authoritative parent period lock; row.status is not the lock indicator. */
  period_status: WorkforceTimesheetPeriod['status'];
  period_timezone: string;
  pharmacy: { id: number; name: string };
  /** Null until a manager calculates the first revision. */
  snapshot: {
    worker: { id: number; name: string };
    pharmacy: { id: number; name: string };
    period: { id: number; start_date: string; end_date: string; timezone: string };
    employment_engagements: WorkforceTimesheetEmploymentEngagement[];
    days: WorkforceTimesheetDay[];
    leave: WorkforceTimesheetLeave[];
    totals: Record<string, number | null>;
  } | null;
  checks: WorkforceTimesheetCheck[];
  effective_blocking_checks: number;
  effective_warning_checks: number;
  comments: Array<{ id: number; author_id: number; author_name: string; body: string; worker_visible: boolean; created_at: string }>;
  /** Roster managers only: approved TFN cover hours that are not in the payroll file. */
  payroll_cover_flags?: WorkforcePayrollCoverFlag[];
  included_payroll_cover?: WorkforcePayrollCoverFlag[];
}

export interface WorkforcePayrollCoverFlag {
  session_id: number;
  date: string;
  worked_minutes: number;
  /** The worker's TFN and super details are complete, so the hours can be included. */
  payroll_details_complete: boolean;
  message: string;
}

export interface WorkforceCorrectionEvent {
  event_id: number;
  event_type: 'CLOCK_IN' | 'CLOCK_OUT' | 'BREAK_START' | 'BREAK_END';
  original_timestamp: string;
  effective_timestamp: string;
  correction_id: number | null;
}

export interface WorkforceCorrectionContext {
  date: string;
  assignment_id: number | null;
  shift_id: number | null;
  slot_id: number | null;
  session_id: number | null;
  actual_start: string | null;
  actual_end: string | null;
  rostered_start: string | null;
  rostered_end: string | null;
  pharmacy_id: number;
  pharmacy_name: string;
  worker_id: number;
  worker_name: string;
  timezone: string;
  revision_number: number;
  event?: WorkforceCorrectionEvent | null;
}

export interface WorkforceCorrectionRequest {
  id: number;
  request_key: string | null;
  revision_number: number;
  kind: string;
  body: string;
  context: WorkforceCorrectionContext;
  status: 'OPEN' | 'RESOLVED' | 'DECLINED';
  manager_response: string;
  decided_by: number | null;
  decided_at: string | null;
  created_at: string;
}

export interface WorkforceCorrectionWorkspace {
  timesheet_id: number;
  worker_id: number;
  revision_number: number | null;
  can_request: boolean;
  can_decide: boolean;
  unavailable_reason: string;
  contexts: Array<{ key: string; context: WorkforceCorrectionContext; events: WorkforceCorrectionEvent[] }>;
  requests: WorkforceCorrectionRequest[];
}

export interface WorkforceCorrectionWrite {
  request_key: string;
  revision_number: number;
  context_key: string;
  event_id: number | null;
  kind: string;
  body: string;
}

export interface WorkforcePayrollConfiguration {
  pharmacy_id: number;
  pharmacy_name: string;
  use_chemisttasker_payroll: boolean;
  requirements: {
    staff_employment_terms: string;
    worker_payment_details: string;
    when_disabled: string;
    abn_workers: string;
  };
}

export interface WorkforceCoverageRequirement {
  id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  role: string;
  minimum_staff: number;
  active: boolean;
}

export interface WorkforceWorkSettings {
  membership_id: number;
  worker_id: number;
  worker_name: string;
  role: string;
  employment_type: string;
  employment_engagement_eligible: boolean;
  award_classification_options: Array<{ value: string; label: string; help?: string }>;
  default_award_classification: string;
  contracted_weekly_minutes: number | null;
  effective_from: string | null;
  work_pattern: Record<string, unknown>;
}

export interface LeaveStaffingChoice {
  assignment_id: number;
  start_at: string;
  end_at: string;
  action: 'KEEP' | 'NEEDS_COVER';
}

export interface LeaveAffectedAssignment {
  assignment_id: number;
  shift_id: number;
  slot_id: number;
  start_at: string;
  end_at: string;
  timezone?: string;
  can_request_cover: boolean;
  role?: string;
  cover_audiences?: string[];
  cover_regions?: string[];
  cover_vacancy?: { id: number; status: 'OPEN' | 'FILLED'; shift_id: number; audience: string } | null;
}

export interface RosterCoverReview extends LeaveAffectedAssignment {
  worker_id: number;
  worker_name: string;
  kind: 'INTERNAL_ROSTER' | 'BOOKING';
  needs_unpublish: boolean;
}

export type MemberRemovalAssignment = RosterCoverReview;

export interface MembershipRemovalImpact {
  membership_id: number;
  pharmacy_id: number | null;
  worker_id: number;
  assignments: MemberRemovalAssignment[];
  confirmed_bookings: Array<{ shift_id: number; date: string }>;
  review_token: string;
  roster_url: string | null;
}

export interface RosterCoverCommand {
  assignment_id: number;
  expected_start_at: string;
  expected_end_at: string;
  expected_worker_id?: number;
  expected_pharmacy_id?: number;
  expected_role?: string;
  visibility: string;
  fixed_rate?: string;
  escalation_region?: string;
}

export interface RosterCoverVacancy {
  id: number;
  assignment_id: number;
  shift_id: number;
  slot_id: number;
  work_date: string;
  status: 'OPEN' | 'FILLED';
  audience: string;
  filled_assignment_id: number | null;
  requires_republish: boolean;
}

export interface WorkforceLeave {
  id: number;
  pharmacy_name?: string;
  timezone?: string;
  affected_assignments?: LeaveAffectedAssignment[];
  staffing_decisions?: LeaveStaffingChoice[];
  pay_treatment?: WorkforceLeavePayTreatment;
  leave_balance?: WorkforceLeaveBalanceEstimate;
  leave_type: WorkforceLeaveType;
  start_at: string;
  end_at: string;
  status: string;
  note?: string;
  [key: string]: unknown;
}

export interface WorkforceLeaveBalanceHistory {
  id: number;
  kind: 'OPENING' | 'ACCRUAL' | 'COMMITMENT' | 'TAKEN' | 'ADJUSTMENT' | 'REVERSAL';
  quantity: string;
  policy_version: number;
  source_type: string;
  source_key: string;
  source_version: string;
  effective_at: string;
  recorded_at: string;
  reverses_id: number | null;
  leave_id: number | null;
}

export interface WorkforceLeaveBalanceAccount {
  account_id: number | null;
  membership_id: number;
  pharmacy_id: number;
  pharmacy_name?: string;
  worker_id?: number;
  worker_name?: string;
  account_code: string;
  unit: string;
  revision: number;
  status: 'READY' | 'UNINITIALIZED';
  as_of: string | null;
  opening_as_of: string | null;
  posted: string | null;
  approved_commitments: string | null;
  available: string | null;
  history?: WorkforceLeaveBalanceHistory[];
  history_has_more?: boolean;
  history_before?: number | null;
}

export interface LeaveFundingProjection {
  sufficient: boolean; source_mode: 'STANDALONE' | 'EXTERNAL'; source_revision: number; accrued_through: string;
  rounding_carry: { numerator: string; denominator: string }; available_at_leave: string | null;
  advance_used: string; advance_agreement_id: number | null;
  obligations: Array<{ leave_id: number; due_at: string; requested_quantity: string; eligible_accrual: string;
    available_before: string; remaining: string; advance_required: string; advance_limit: string; funded: boolean }>;
}

export interface WorkforceLeaveBalanceEstimate {
  status: 'READY' | 'INSUFFICIENT' | 'COMMITTED' | 'TAKEN' | 'CORRECTED' | 'NOT_CONFIGURED' | 'HISTORICAL_NOT_RECORDED'
    | 'LEAVE_BALANCE_UNINITIALIZED' | 'LEAVE_BALANCE_SOURCE_REQUIRED'
    | 'LEAVE_BALANCE_MEMBERSHIP_CHANGED' | 'LEAVE_BALANCE_REFRESH_REQUIRED' | 'EVIDENCE_REQUIRED'
    | 'LEAVE_SOURCE_MODE_REQUIRED' | 'LEAVE_ORDINARY_HOURS_REQUIRED' | 'LEAVE_SERVICE_EVIDENCE_REQUIRED' | 'LEAVE_HOLIDAY_SCOPE_REQUIRED';
  account: WorkforceLeaveBalanceAccount | null;
  requested_quantity: string | null;
  unit?: string;
  policy_version?: number;
  evidence_revision?: string;
  approval_token: string | null;
  message?: string;
  projection?: LeaveFundingProjection;
  commitment_id?: number;
  taken_entry_id?: number;
  correction_id?: number;
  replacement_leave_id?: number | null;
  reversed?: boolean;
}

export type WorkforceLeavePayClassification = 'PAID' | 'UNPAID' | 'UNKNOWN' | 'MIXED';

export interface WorkforceLeavePayTreatment {
  version: number | null;
  policy?: string;
  classification: WorkforceLeavePayClassification;
  timezone?: string;
  captured_at?: string;
  reason?: string;
  explanation?: string;
  intervals: Array<{
    start_at: string;
    end_at: string;
    classification: WorkforceLeavePayClassification;
    reason: string;
    employment_evidence?: Array<{
      source: string;
      engagement_id?: string | null;
      membership_id?: number | null;
      employment_type: string;
      effective_from: string;
      effective_to: string | null;
    }>;
  }>;
}

export interface WorkforceTimesheetLeave {
  id: number;
  leave_type: WorkforceLeaveType;
  start_at: string;
  end_at: string;
  minutes: number;
  note?: string;
  pay_treatment?: WorkforceLeavePayTreatment;
}

export type WorkforceMyHoursRow = WorkforceTimesheetRow & {
  pharmacy: { id: number; name: string };
  start_date: string;
  end_date: string;
};


export interface WorkforceOrdinaryHoursDay {
  weekday: number;
  weekday_label: string;
  start_time: string;
  end_time: string;
  meal_break_start: string | null;
  meal_break_minutes: number;
  ordinary_minutes: number;
}

export interface WorkforceOrdinaryHoursPattern {
  days: WorkforceOrdinaryHoursDay[];
  weekly_ordinary_minutes: number;
  weekly_ordinary_hours: string;
  variation_must_be_in_writing: boolean;
  overtime_above_agreed_hours: boolean;
  award_clause: string;
}

export interface WorkforceEmploymentCorrespondence {
  key: string;
  label: string;
  employment_type?: string;
  pay_basis?: string;
  award_code?: string;
  award_classification?: string;
  award_source_label?: string;
  award_source_url?: string;
  ordinary_hours_pattern?: WorkforceOrdinaryHoursPattern | Record<string, never>;
  rates?: {
    weekday: string;
    saturday: string;
    sunday: string;
    public_holiday: string;
    early_morning: string | null;
    late_night: string | null;
  };
}

export interface WorkforceTimesheetEmploymentEngagement {
  public_id: string;
  membership_id: number;
  effective_from: string;
  effective_to: string | null;
  role: string;
  employment_type: string;
  job_title: string;
  pay_basis: WorkforceEngagementPayBasis;
  award_code: string;
  award_classification: string;
  award_source_label: string;
  award_source_url: string;
  award_effective_from: string | null;
  award_rate_snapshot: Record<string, unknown>;
  adult_rate_confirmed: boolean | null;
  ordinary_hours_pattern: WorkforceOrdinaryHoursPattern | Record<string, never>;
  correspondence: Pick<WorkforceEmploymentCorrespondence, 'key' | 'label'>;
  rates: {
    weekday: string;
    saturday: string;
    sunday: string;
    public_holiday: string;
    early_morning: string | null;
    late_night: string | null;
    early_morning_applicable: boolean;
    late_night_applicable: boolean;
  };
}

export type WorkforceEngagementPayBasis = 'AWARD' | 'ABOVE_AWARD';

export interface WorkforceEmploymentEngagement {
  id: number;
  public_id: string;
  membership_id: number;
  pharmacy_id: number;
  worker_id: number;
  worker_name: string;
  role: string;
  employment_type: 'FULL_TIME' | 'PART_TIME' | 'CASUAL';
  job_title: string;
  effective_from: string;
  effective_to: string | null;
  pay_basis: WorkforceEngagementPayBasis;
  award_code: string;
  award_classification: string;
  award_source_label: string;
  award_source_url: string;
  award_effective_from: string | null;
  award_rate_snapshot: Record<string, unknown>;
  adult_rate_confirmed: boolean | null;
  ordinary_hours_pattern: WorkforceOrdinaryHoursPattern | Record<string, never>;
  correspondence: WorkforceEmploymentCorrespondence;
  rate_weekday: string;
  rate_saturday: string;
  rate_sunday: string;
  rate_public_holiday: string;
  rate_early_morning: string | null;
  rate_late_night: string | null;
  early_morning_applicable: boolean;
  late_night_applicable: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
  terms_editable?: boolean;
}

export interface WorkforceAwardPreview {
  award_code: string;
  award_source_label: string;
  award_source_url: string;
  award_reference_url?: string;
  award_effective_from: string;
  award_effective_basis?: string;
  rate_scope?: string;
  date_of_birth?: string | null;
  age_at_effective_date?: number | null;
  junior_percentage?: string | null;
  next_rate_review_date?: string | null;
  role: string;
  classification: string;
  classification_label: string;
  employment_type: string;
  minimum_hourly_rate: string;
  schedule: Record<string, Record<string, string>>;
  window_labels?: Record<string, Record<string, string>>;
  ordinary_hours_note?: string;
  junior_rate_note?: string;
  rate_weekday: string;
  rate_saturday: string;
  rate_sunday: string;
  rate_public_holiday: string;
  rate_early_morning: string;
  rate_late_night: string;
  early_morning_applicable: boolean;
  late_night_applicable: boolean;
  classification_options: Array<{ value: string; label: string; help?: string }>;
  default_classification: string;
}

export interface WorkforceEmploymentEngagementWrite {
  membership_id: number;
  supersedes_public_id?: string;
  effective_from: string;
  effective_to?: string | null;
  employment_type?: 'FULL_TIME' | 'PART_TIME' | 'CASUAL';
  job_title?: string;
  pay_basis: WorkforceEngagementPayBasis;
  award_classification?: string;
  adult_rate_confirmed?: boolean;
  ordinary_hours_pattern?: {
    days: Array<{
      weekday: number;
      start_time: string;
      end_time: string;
      meal_break_start?: string | null;
      meal_break_minutes?: number;
    }>;
  };
  rate_weekday?: string | number;
  rate_saturday?: string | number;
  rate_sunday?: string | number;
  rate_public_holiday?: string | number;
  rate_early_morning?: string | number | null;
  rate_late_night?: string | number | null;
  early_morning_applicable?: boolean;
  late_night_applicable?: boolean;
  notes?: string;
}
