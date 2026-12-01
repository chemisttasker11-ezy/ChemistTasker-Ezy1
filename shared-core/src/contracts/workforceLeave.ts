import type { WorkforceLeaveBalanceAccount } from './workforce';

export type LeaveAdministrationOperation = 'READ_BALANCES' | 'CONFIGURE_POLICY' | 'IMPORT_OPENINGS' | 'POST_ACCRUAL'
  | 'CORRECT_BALANCE' | 'REVERSE_APPROVED_COMMITMENT' | 'MANAGE_WORK_EVIDENCE'
  | 'RECONCILE_EXTERNAL_SOURCE' | 'CERTIFY_ADVANCE_AGREEMENT';
export interface LeaveAdministrationScope { id: number; name: string; timezone: string; capabilities: LeaveAdministrationOperation[] }
export interface LeaveCoverageCertification {
  employment_system: 'NATIONAL_SYSTEM'; jurisdiction_reference: string;
  instrument: 'PHARMACY_AWARD_MA000012' | 'ENTERPRISE_AGREEMENT' | 'AWARD_AGREEMENT_FREE';
  instrument_reference: string; scope_reference: string; shiftworker: boolean; shiftworker_reference: string;
  annual_weeks: string; personal_weeks: string; higher_terms_reference: string;
}
export interface LeaveOrdinarySchedule { cycle_days: 7 | 14 | 28; anchor_date: string; days: Array<{ day: number; intervals: [string, string][] }> }
export type LeaveOrdinarySource = LeaveOrdinarySchedule | { mode: 'DATED_ONLY' };
export interface LeaveDatedDay { date: string; intervals: [string, string][] }
export interface LeaveCorrectionReview {
  review_hash: string; entry_ids: number[]; retains_cover_and_payroll: true;
  staffing: Array<{ assignment_id: number; start_at: string; end_at: string;
    result: 'RETAIN_RELEASED_OR_BOOKED_COVER' | 'REMOVE_LEAVE_UNAVAILABILITY';
    cover_vacancy: { id: number; status: string; filled_assignment_id: number | null; audience: string } | null }>;
}
export interface LeaveEmploymentCertification {
  id: number; membership_id: number; engagement_id: number; version: number; effective_from: string; effective_to: string | null;
  coverage: LeaveCoverageCertification; ordinary_schedule: LeaveOrdinarySource; source_reference: string;
}
export interface LeaveSourceRevision { id: number; account_id: number; version: number; mode: 'STANDALONE' | 'EXTERNAL'; cutover_at: string; source_reference: string }
export interface LeaveAdministratorGrant {
  id: number; user_id: number; version: number; enabled: boolean; operations: LeaveAdministrationOperation[];
  reason: string; recorded_by: number; recorded_at: string; supersedes_id: number | null;
}
export interface LeaveAdministrationState {
  pharmacy_id: number; pharmacy_name: string; timezone: string; observed_at: string;
  capabilities: LeaveAdministrationOperation[]; can_designate_administrators: boolean;
  memberships: Array<{ id: number; user_id: number; name: string; employment_type: string; status: string; is_active: boolean }>;
  policies: Array<{ scope_id: number; account_code: string; version: number; inputs: Record<string, unknown>; effective_from: string; effective_to: string | null }>;
  accounts: WorkforceLeaveBalanceAccount[]; certifications: LeaveEmploymentCertification[]; sources: LeaveSourceRevision[];
  account_choices?: Array<{ account_id: number; membership_id: number; account_code: string; unit: string; revision: number; status: 'READY' | 'UNINITIALIZED' }>;
  administrator_candidates?: Array<{ user_id: number; name: string }>;
  leave_requests?: Array<{ id: number; membership_id: number; leave_type: string; status: string; start_at: string; end_at: string; correction_review?: LeaveCorrectionReview }>;
  dated_hours?: Array<{ id: number; membership_id: number; version: number; start_date: string; end_date: string; source_reference: string }>;
  accrual_reviews?: Array<{ id: number; account_id: number; through: string; status: 'POSTED' | 'UP_TO_DATE' | 'EXTERNAL' | 'REVIEW_REQUIRED';
    entry_id: number | null; code: string; detail: string; recorded_at: string }>;
  engagements: Array<{ id: number; public_id: string; membership_id: number; employment_type: string; effective_from: string; effective_to: string | null; ordinary_hours_pattern: unknown }>;
  administrator_history?: LeaveAdministratorGrant[]; administrator_current?: LeaveAdministratorGrant[];
  next_administrator_cursor?: number | null; next_membership_cursor: number | null; next_grant_cursor?: number | null; policies_truncated: boolean;
}
export interface LeaveOpeningRow { membership_id: number; account_code: string; policy_version: number; expected_revision: number; quantity: string; unit: string; as_of: string }
export interface LeaveOpeningPreviewCommand { pharmacy_id: number; rows: LeaveOpeningRow[]; source_reference: string; cutover_policy: string }
export interface LeaveOpeningPreview { preview_hash: string; rows: Array<Record<string, unknown>>; [key: string]: unknown }
export interface LeaveEntryReceipt { entry_id: number; account_id: number; kind: string; quantity: string; source_type: string; source_key: string; source_version: string; effective_at: string; reverses_id: number | null }

export interface LeaveAdministrationCommands {
  policies: { pharmacy_id: number; effective_from: string; expected_versions: { ANNUAL: number; PERSONAL: number } };
  certifications: { pharmacy_id: number; membership_id: number; engagement_id: number; expected_version: number;
    effective_from: string; effective_to: string | null; coverage: LeaveCoverageCertification;
    ordinary_schedule: LeaveOrdinarySource | null; use_engagement_pattern: boolean; source_reference: string; request_key: string };
  'opening-import': LeaveOpeningPreviewCommand & { batch_key: string; preview_hash: string };
  grants: { pharmacy_id: number; user_id: number; expected_version: number; enabled: boolean;
    operations: LeaveAdministrationOperation[]; request_key: string; reason: string };
  accruals: { pharmacy_id: number; account_id: number; through: string; request_key: string };
  sources: { pharmacy_id: number; account_id: number; expected_revision: number; expected_source_version: number;
    mode: 'STANDALONE' | 'EXTERNAL'; cutover_at: string; target_posted: string | null; source_reference: string; request_key: string };
  'service-evidence': { pharmacy_id: number; membership_id: number; source_key: string; expected_version: number;
    start_at: string; end_at: string; treatment: 'UNPAID_ABSENCE' | 'UNAUTHORIZED_ABSENCE' | 'PAID_LEAVE' | 'COMMUNITY_SERVICE' | 'STATUTORY_STAND_DOWN' | 'VOID'; source_reference: string };
  adjustments: { pharmacy_id: number; account_id: number; expected_revision: number; amount: string; effective_at: string;
    source_key: string; source_version: string; reason: string; source_reference: string };
  reversals: { pharmacy_id: number; entry_id: number; source_key: string; source_version: string; reason: string; source_reference: string };
  advances: { pharmacy_id: number; account_id: number; leave_id: number; amount: string; employee_signed_at: string;
    employer_signed_at: string; employee_under_18: boolean; guardian_signed_at: string | null; document_reference: string; request_key: string };
  taken: { pharmacy_id: number; account_id: number; leave_id: number; source_reference: string; request_key: string };
  'approval-corrections': { pharmacy_id: number; leave_id: number; request_key: string; review_hash: string;
    reason: string; source_reference: string; replacement: { leave_type: string; start_at: string; end_at: string; note: string } | null };
  'dated-hours': { pharmacy_id: number; membership_id: number; expected_version: number; start_date: string;
    end_date: string; days: LeaveDatedDay[]; source_reference: string; agreement_reference: string; request_key: string };
}
export type LeaveAdministrationCommandKind = keyof LeaveAdministrationCommands;
export interface PendingLeaveCommand { kind: LeaveAdministrationCommandKind; body: LeaveAdministrationCommands[LeaveAdministrationCommandKind] }
export interface LeaveCommandStorage {
  load(): Promise<PendingLeaveCommand | null>;
  save(command: PendingLeaveCommand): Promise<void>;
  finish(command: PendingLeaveCommand): Promise<void>;
}
