import type { LeaveAdministrationCommands, LeaveAdministrationCommandKind, LeaveAdministrationState,
  LeaveCoverageCertification, LeaveOpeningPreviewCommand } from '../../contracts/workforceLeave';
import { canAdministerLeave, leaveRequestKey, parseLeaveOpeningCsv, parseLeaveOrdinarySchedule } from './leaveAdministration';

export type LeaveAdminForm = Record<string, string>;
export interface LeaveAdminField { name: string; label: string; multiline?: boolean; help?: string; options?: Array<{ value: string; label: string }> }
export const LEAVE_ADMIN_ACTIONS: Array<{ value: LeaveAdministrationCommandKind; label: string; description: string }> = [
  { value: 'policies', label: 'Set up leave accounts', description: 'Create annual and shared personal/carer accounts. Each employee still needs verified employment scope, ordinary hours and a certified opening.' },
  { value: 'certifications', label: 'Certify employment and hours', description: 'Record the applicable employment system, instrument and dated ordinary hours. Keep the signed source record. Missing hours are never replaced with a standard work week.' },
  { value: 'dated-hours', label: 'Certify specific ordinary dates', description: 'Certify a complete 7, 14 or 28 day period from the accepted ordinary-hours record. Use exact local dates and offsets, explicitly include nonworking days, and exclude overtime and unpaid breaks. This can resolve a daylight-saving transition that a repeating pattern cannot establish.' },
  { value: 'opening-import', label: 'Certify opening balances', description: 'Record a known opening as of a specific date. Zero means a certified zero; missing means not initialized. Preview the exact employee/account mapping before posting.' },
  { value: 'sources', label: 'Select or reconcile balance source', description: 'Standalone automatically accrues completed eligible ordinary service each day and needs no payroll connection. External source periods disable standalone accrual. A certified external balance posts an explicit adjustment and dated cutover.' },
  { value: 'accruals', label: 'Post accrued service', description: 'Post only completed, eligible ordinary service. Future accrual is shown separately when reviewing leave.' },
  { value: 'adjustments', label: 'Record a balance correction', description: 'Append a dated exact correction with its evidence. Existing facts stay in history, and approved obligations are checked again.' },
  { value: 'reversals', label: 'Reverse an incorrect entry', description: 'Append one linked correction to an opening, accrual or adjustment. Approved and taken leave must remain consistent with the canonical leave decision and cannot be released here.' },
  { value: 'service-evidence', label: 'Certify service treatment', description: 'Record unpaid or unauthorized absence, qualifying community service, paid leave or a lawful stand-down. This records accrual evidence and does not approve a second leave request.' },
  { value: 'advances', label: 'Record signed annual advance', description: 'For Pharmacy Award clause 23.4: retain the employer and employee signed amount and commencement date, plus a parent/guardian signature if under 18.' },
  { value: 'taken', label: 'Reconcile completed leave', description: 'Convert a completed approved reservation into taken leave without deducting the entitlement twice.' },
  { value: 'approval-corrections', label: 'Withdraw or correct approved leave', description: 'Withdraw the original approval and reverse its active reservation or taken debit together. Retain existing cover bookings and payroll history. A corrected request starts pending and requires a new canonical approval.' },
  { value: 'grants', label: 'Designate a leave administrator', description: 'Only the current pharmacy owner can grant or revoke explicit leave-administration permissions for an existing active staff member or administrator.' },
];

const field = (name: string, label: string, extra: Partial<LeaveAdminField> = {}): LeaveAdminField => ({ name, label, ...extra });
const yesNo = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
export const LEAVE_CAPABILITY_CHOICES = ['READ_BALANCES', 'CONFIGURE_POLICY', 'IMPORT_OPENINGS', 'POST_ACCRUAL', 'CORRECT_BALANCE',
  'REVERSE_APPROVED_COMMITMENT', 'MANAGE_WORK_EVIDENCE', 'RECONCILE_EXTERNAL_SOURCE', 'CERTIFY_ADVANCE_AGREEMENT'];

export function leaveAdminFields(kind: LeaveAdministrationCommandKind, state: LeaveAdministrationState, form: LeaveAdminForm): LeaveAdminField[] {
  const members = state.memberships.map(row => ({ value: String(row.id), label: `${row.name} · ${row.employment_type} · #${row.id}` }));
  const member = field('membership_id', 'Employee', { options: members });
  const account = field('account_id', 'Initialized leave account', { options: (state.account_choices ?? state.accounts).filter(row => row.account_id && row.status === 'READY')
    .map(row => ({ value: String(row.account_id), label: `${state.memberships.find(member => member.id === row.membership_id)?.name || `Employee #${row.membership_id}`} · ${row.account_code}` })) });
  const source = field('source_reference', 'Evidence / retained source record', { multiline: true });
  const exactTime = 'Include an explicit offset, for example 2026-12-01T00:00:00+10:00. The pharmacy time zone is ' + state.timezone + '.';
  const at = (name: string, label: string) => field(name, label, { help: exactTime });
  if (kind === 'policies') return [field('effective_from', 'Policy effective from (YYYY-MM-DD)')];
  if (kind === 'dated-hours') return [member, field('start_date', 'First date (YYYY-MM-DD)'), field('end_date', 'Last date (YYYY-MM-DD)'),
    field('dated_csv', 'Complete dated paid ordinary intervals', { multiline: true, help: 'CSV header: date,start,end. Use local offset-bearing instants, for example 2026-12-01,2026-12-01T09:00:00+10:00,2026-12-01T12:00:00+10:00. Repeat the date around unpaid breaks. A nonworking date must have one row with both times blank.' }),
    field('agreement_reference', 'Retained employee-agreed ordinary-hours record or accepted dated variation', { multiline: true }), source,
    field('confirm_dated', 'Have you verified every date, paid ordinary interval and time-zone offset?', { options: [{ value: 'yes', label: 'I verified the complete agreed period' }] })];
  if (kind === 'approval-corrections') {
    const request = state.leave_requests?.find(row => String(row.id) === form.leave_id && String(row.membership_id) === form.membership_id);
    const review = request?.correction_review;
    const impact = review?.staffing.length ? review.staffing.map(row => `Assignment #${row.assignment_id} (${row.start_at} to ${row.end_at}): ${row.result === 'RETAIN_RELEASED_OR_BOOKED_COVER' ? `keep released work and ${row.cover_vacancy?.status.toLowerCase() ?? 'existing'} cover` : 'remove leave unavailability; retain the existing assignment'}.`).join(' ') : 'No currently affected assignment was found. Existing cover bookings and payroll history remain recorded.';
    return [member, field('leave_id', 'Approved leave request', { options: (state.leave_requests ?? []).filter(row => String(row.membership_id) === form.membership_id && row.status === 'APPROVED' && row.correction_review)
      .map(row => ({ value: String(row.id), label: `#${row.id} · ${row.leave_type} · ${row.start_at}` })) }),
      field('replacement_mode', 'Correction outcome', { options: [{ value: 'withdraw', label: 'Withdraw this approval' }, { value: 'replace', label: 'Withdraw and create a corrected pending request' }] }),
      ...(form.replacement_mode === 'replace' ? [field('replacement_type', 'Corrected leave type', { options: ['ANNUAL', 'SICK', 'CARER', 'COMPASSIONATE', 'UNPAID', 'OTHER', 'STUDY'].map(value => ({ value, label: value })) }),
        at('replacement_start', 'Corrected leave starts'), at('replacement_end', 'Corrected leave ends'), field('replacement_note', 'Employee-visible correction note', { multiline: true })] : []),
      field('reason', 'Agreed correction reason', { multiline: true }), source,
      field('confirm_staffing', 'Confirm the current staffing and ledger effect', { help: `${impact} ${review?.entry_ids.length ?? 0} active ledger entry/entries will receive linked reversals. Any replacement remains pending.`,
        options: review ? [{ value: review.review_hash, label: 'I reviewed and agree to this exact correction' }] : [] })];
  }
  if (kind === 'certifications') {
    const engagement = state.engagements.find(row => String(row.id) === form.engagement_id);
    return [member, field('engagement_id', 'Dated employment engagement', { options: state.engagements.filter(row => String(row.membership_id) === form.membership_id)
      .map(row => ({ value: String(row.id), label: `${row.employment_type} · ${row.effective_from} – ${row.effective_to || 'ongoing'}` })) }),
      field('effective_from', 'Certified terms effective from (YYYY-MM-DD)'), field('effective_to', 'Effective to (optional YYYY-MM-DD)'),
      field('employment_system', 'Verified employment-law coverage', { options: [{ value: 'NATIONAL_SYSTEM', label: 'Verified national-system employment' }] }),
      field('jurisdiction_reference', 'Evidence establishing national-system coverage'),
      field('instrument', 'Applicable instrument', { options: [
        { value: 'PHARMACY_AWARD_MA000012', label: 'Pharmacy Industry Award MA000012' },
        { value: 'ENTERPRISE_AGREEMENT', label: 'Verified enterprise agreement' },
        { value: 'AWARD_AGREEMENT_FREE', label: 'Verified Award/agreement-free employment' }] }),
      field('instrument_reference', 'Applicable instrument and effective version'), field('scope_reference', 'Evidence that this instrument covers this employee'),
      field('shiftworker', 'Meets the applicable NES shiftworker definition?', { options: yesNo }),
      ...(form.shiftworker === 'yes' ? [field('shiftworker_reference', 'Evidence of the applicable shiftworker definition')] : []),
      field('annual_weeks', 'Annual entitlement: ordinary weeks per year (NES minimum 4; qualifying shiftworker 5)'),
      field('personal_weeks', 'Shared personal/carer entitlement: ordinary weeks per year (NES minimum 2)'),
      field('higher_terms_reference', 'Evidence of any higher verified terms (required when above the applicable minimum)'),
      ...(engagement?.employment_type === 'PART_TIME' ? [field('confirm_pattern', 'Use the accepted written part-time pattern for this engagement?', { options: [{ value: 'yes', label: 'I verified the current written pattern' }] })]
        : [field('ordinary_source', 'Ordinary-hours source', { options: [{ value: 'RECURRING', label: 'Agreed complete repeating cycle' }, { value: 'DATED_ONLY', label: 'Separate complete dated periods; no repeating pattern' }] }),
          ...(form.ordinary_source === 'DATED_ONLY' ? [field('confirm_pattern', 'Certify coverage and require a separate dated-hours record for every calculation?', { options: [{ value: 'yes', label: 'No repeating hours or zero-work dates will be assumed' }] })]
          : [field('cycle_days', 'Complete ordinary-hours cycle', { options: [7, 14, 28].map(value => ({ value: String(value), label: `${value} days` })) }),
          field('anchor_date', 'First day of the cycle (YYYY-MM-DD)'),
          field('schedule_csv', 'Paid ordinary intervals — exclude meal breaks and overtime', { multiline: true,
            help: 'CSV columns: day,start,end. Day 1 is the anchor date. Use separate rows around unpaid breaks. Days omitted from this expressly complete cycle have no ordinary work.' }),
          field('confirm_pattern', 'Does this represent the complete agreed ordinary-hours cycle?', { options: [{ value: 'yes', label: 'I verified the complete ordinary-hours record' }] })])]), source];
  }
  if (kind === 'opening-import') return [field('opening_input', 'Opening method', { options: [{ value: 'single', label: 'One employee/account' }, { value: 'bulk', label: 'Bulk CSV' }] }),
    ...(form.opening_input === 'bulk' ? [field('opening_csv', 'Opening balances CSV', { multiline: true,
      help: 'Header: membership_id,account_code,quantity,as_of. Use the displayed employee IDs and ANNUAL or PERSONAL. Paste up to 1,000 exact rows.' })]
      : [member, field('account_code', 'Leave account', { options: state.policies.map(row => ({ value: row.account_code, label: row.account_code })) }),
        field('quantity', 'Certified opening hours'), at('as_of', 'Opening as of')]), source,
    field('cutover_policy', 'What the opening includes and where new accrual begins', { multiline: true })];
  if (kind === 'sources') return [account, field('mode', 'Authoritative balance source', { options: [{ value: 'STANDALONE', label: 'Standalone ordinary-hours accrual' }, { value: 'EXTERNAL', label: 'Certified external source' }] }),
    at('cutover_at', 'Exact certified source cutover'), field('target_posted', 'Externally certified posted balance (blank for initial source or returning to standalone)'), source];
  if (kind === 'accruals') return [account, at('through', 'Post completed service through')];
  if (kind === 'adjustments') return [account, field('amount', 'Exact correction hours, signed (+ or −)'), at('effective_at', 'Correction effective at'), field('reason', 'Correction reason', { multiline: true }), source];
  if (kind === 'reversals') return [field('entry_id', 'Entry ID from the account history'), field('reason', 'Reason for linked reversal', { multiline: true }), source];
  if (kind === 'service-evidence') return [member, field('source_key', 'Stable service record identity'), field('expected_version', 'Current record revision (0 for a new source)'),
    at('start_at', 'Service period starts'), at('end_at', 'Service period ends'), field('treatment', 'Verified service treatment', { options: [
      ['UNPAID_ABSENCE', 'Unpaid absence — does not accrue'], ['UNAUTHORIZED_ABSENCE', 'Unauthorized absence — does not accrue'],
      ['PAID_LEAVE', 'Verified paid leave — eligible service'], ['COMMUNITY_SERVICE', 'Qualifying statutory community service'],
      ['STATUTORY_STAND_DOWN', 'Qualifying statutory/agreed stand down'], ['VOID', 'Withdraw the earlier source revision'],
    ].map(([value, label]) => ({ value, label })) }), source];
  const selectedAccount = (state.account_choices ?? state.accounts).find(row => String(row.account_id) === form.account_id);
  const leaveOptions = (status: string) => (state.leave_requests ?? []).filter(row => row.membership_id === selectedAccount?.membership_id && row.status === status)
    .map(row => ({ value: String(row.id), label: `#${row.id} · ${row.leave_type} · ${row.start_at}` }));
  if (kind === 'advances') return [account, field('leave_id', 'Pending annual leave request', { options: leaveOptions('PENDING') }), field('amount', 'Signed hours to be taken in advance'),
    at('employee_signed_at', 'Employee signed at'), at('employer_signed_at', 'Employer signed at'),
    field('employee_under_18', 'Was the employee under 18 when signing?', { options: yesNo }),
    ...(form.employee_under_18 === 'yes' ? [at('guardian_signed_at', 'Parent / guardian signed at')] : []),
    field('document_reference', 'Retained signed agreement reference', { multiline: true })];
  if (kind === 'taken') return [account, field('leave_id', 'Completed approved leave request', { options: leaveOptions('APPROVED') }), source];
  const candidates = [...state.memberships.map(row => ({ user_id: row.user_id, name: row.name })), ...(state.administrator_candidates ?? [])]
    .filter((row, index, rows) => rows.findIndex(candidate => candidate.user_id === row.user_id) === index);
  return [field('user_id', 'Existing pharmacy account', { options: candidates.map(row => ({ value: String(row.user_id), label: row.name })) }),
    field('enabled', 'Designation enabled?', { options: yesNo }),
    ...(form.enabled === 'yes' ? [field('operations', 'Explicit permitted operations (comma separated)', { multiline: true, help: LEAVE_CAPABILITY_CHOICES.join(', ') })] : []),
    field('reason', 'Owner designation or revocation reason', { multiline: true })];
}

function integer(value: string | undefined, label: string, zero = false): number {
  if (!value || !(zero ? /^\d+$/ : /^[1-9]\d*$/).test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`Select a valid ${label}.`);
  return Number(value);
}
function required(form: LeaveAdminForm, name: string): string {
  if (!form[name]?.trim()) throw new Error(`Complete ${name.replace(/_/g, ' ')}.`);
  return form[name].trim();
}
export function defaultLeaveAdminForm(state: LeaveAdministrationState): LeaveAdminForm {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: state.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(state.observed_at));
  const part = (name: string) => parts.find(value => value.type === name)?.value;
  return { opening_input: 'single', annual_weeks: '4', personal_weeks: '2', cycle_days: '7', expected_version: '0', ordinary_source: 'RECURRING',
    through: state.observed_at, effective_at: state.observed_at, as_of: state.observed_at,
    effective_from: `${part('year')}-${part('month')}-${part('day')}`, mode: 'STANDALONE' };
}

export function pendingLeaveCommandLines(command: { kind: LeaveAdministrationCommandKind; body: LeaveAdministrationCommands[LeaveAdministrationCommandKind] } | null,
  state: LeaveAdministrationState | null): string[] {
  if (!command) return [];
  const body = command.body as unknown as Record<string, unknown>;
  const lines = [`Pending operation: ${LEAVE_ADMIN_ACTIONS.find(action => action.value === command.kind)?.label ?? command.kind}.`];
  const account = state?.account_choices?.find(row => row.account_id === body.account_id) ?? state?.accounts.find(row => row.account_id === body.account_id);
  const member = state?.memberships.find(row => row.id === (body.membership_id ?? account?.membership_id));
  if (member) lines.push(`Employee: ${member.name} (#${member.id}).`);
  if (body.account_id) lines.push(`Leave account: #${body.account_id}${account ? ` · ${account.account_code}` : ''}.`);
  for (const [fieldName, label] of [['through', 'Completed service through'], ['cutover_at', 'Source cutover'],
    ['mode', 'Selected source'], ['amount', 'Exact hours'], ['target_posted', 'Certified posted hours'],
    ['effective_from', 'Effective from'], ['leave_id', 'Leave request'], ['source_reference', 'Retained evidence']] as const) {
    if (body[fieldName] != null) lines.push(`${label}: ${body[fieldName]}.`);
  }
  if (command.kind === 'opening-import') for (const row of (command.body as LeaveAdministrationCommands['opening-import']).rows) {
    lines.push(`Employee #${row.membership_id} · ${row.account_code} · ${row.quantity} ${row.unit} · as of ${row.as_of}.`);
  }
  if (command.kind === 'approval-corrections') {
    const request = (command.body as LeaveAdministrationCommands['approval-corrections']).replacement;
    lines.push('Withdraw the original approval and link its balance reversal. Existing cover and payroll history remain recorded.');
    if (request) lines.push(`Corrected pending request: ${request.leave_type}, ${request.start_at} to ${request.end_at}. A new approval is required.`);
  }
  if (command.kind === 'dated-hours') {
    const request = command.body as LeaveAdministrationCommands['dated-hours'];
    lines.push(`Complete dated ordinary period: ${request.start_date} to ${request.end_date}. Agreement: ${request.agreement_reference}.`);
  }
  const identity = body.request_key ?? body.batch_key ?? body.source_key;
  if (identity) lines.push(`Receipt reference: ${identity}.`);
  return lines;
}
export function prepareLeaveOpening(form: LeaveAdminForm, state: LeaveAdministrationState): LeaveOpeningPreviewCommand {
  const csv = form.opening_input === 'bulk' ? required(form, 'opening_csv')
    : `membership_id,account_code,quantity,as_of\n${required(form, 'membership_id')},${required(form, 'account_code')},${required(form, 'quantity')},${required(form, 'as_of')}`;
  return { pharmacy_id: state.pharmacy_id, rows: parseLeaveOpeningCsv(csv, state), source_reference: required(form, 'source_reference'), cutover_policy: required(form, 'cutover_policy') };
}
export function prepareLeaveCommand<K extends LeaveAdministrationCommandKind>(kind: K, form: LeaveAdminForm, state: LeaveAdministrationState): LeaveAdministrationCommands[K] {
  if (!canAdministerLeave(state, kind)) throw new Error('Your current pharmacy scope does not authorize this operation.');
  if (kind === 'opening-import') throw new Error('Preview and confirm the exact opening batch first.');
  const scope = { pharmacy_id: state.pharmacy_id }, key = leaveRequestKey();
  const member = () => {
    const id = integer(form.membership_id, 'employee membership');
    if (!state.memberships.some(row => row.id === id)) throw new Error('Select an employee from this pharmacy.');
    return id;
  };
  const account = () => {
    const id = integer(form.account_id, 'initialized account');
    const row = (state.account_choices ?? state.accounts).find(row => row.account_id === id && row.status === 'READY');
    if (!row) throw new Error('Initialize and select an account from this pharmacy first.');
    return row;
  };
  let command: LeaveAdministrationCommands[LeaveAdministrationCommandKind];
  if (kind === 'policies') command = { ...scope, effective_from: required(form, 'effective_from'), expected_versions: {
    ANNUAL: state.policies.find(row => row.account_code === 'ANNUAL')?.version ?? 0,
    PERSONAL: state.policies.find(row => row.account_code === 'PERSONAL')?.version ?? 0 } };
  else if (kind === 'dated-hours') {
    const membershipId = member();
    if (form.confirm_dated !== 'yes') throw new Error('Verify the complete agreed dated ordinary-hours period.');
    const lines = required(form, 'dated_csv').split(/\r?\n/).map(line => line.split(',').map(value => value.trim()));
    if (lines.shift()?.join(',') !== 'date,start,end' || lines.length > 448) throw new Error('Use the bounded date,start,end CSV format.');
    const dates = new Map<string, [string, string][]>();
    for (const cells of lines.filter(line => line.some(Boolean))) {
      if (cells.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(cells[0])) throw new Error('Supply each ordinary date and its two exact instants, or two empty times for a nonworking date.');
      const [date, start, end] = cells;
      if ((!start) !== (!end)) throw new Error('Both interval instants are required.');
      if (start && ![start, end].every(value => /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)))) throw new Error('Every paid interval requires exact instants with explicit offsets.');
      if (dates.has(date) && (!start || dates.get(date)?.length === 0)) throw new Error('A date cannot be both nonworking and contain paid ordinary hours.');
      const intervals = dates.get(date) ?? [];
      if (start) intervals.push([start, end]);
      dates.set(date, intervals);
    }
    command = { ...scope, membership_id: membershipId, expected_version: state.dated_hours?.find(row => row.membership_id === membershipId)?.version ?? 0,
      start_date: required(form, 'start_date'), end_date: required(form, 'end_date'), days: [...dates.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, intervals]) => ({ date, intervals })),
      source_reference: required(form, 'source_reference'), agreement_reference: required(form, 'agreement_reference'), request_key: key };
  } else if (kind === 'approval-corrections') {
    const membershipId = member(), leaveId = integer(form.leave_id, 'approved leave request');
    const selected = state.leave_requests?.find(row => row.id === leaveId && row.membership_id === membershipId && row.status === 'APPROVED');
    if (!selected?.correction_review || form.confirm_staffing !== selected.correction_review.review_hash || !['withdraw', 'replace'].includes(form.replacement_mode)) throw new Error('Review the current approval, staffing and ledger effect, then explicitly confirm the correction.');
    command = { ...scope, leave_id: leaveId, review_hash: selected.correction_review.review_hash,
      reason: required(form, 'reason'), source_reference: required(form, 'source_reference'), request_key: key,
      replacement: form.replacement_mode === 'replace' ? { leave_type: required(form, 'replacement_type'), start_at: required(form, 'replacement_start'),
        end_at: required(form, 'replacement_end'), note: required(form, 'replacement_note') } : null };
  }
  else if (kind === 'certifications') {
    const membershipId = member(), engagementId = integer(form.engagement_id, 'dated employment engagement');
    const engagement = state.engagements.find(row => row.id === engagementId && row.membership_id === membershipId);
    if (!engagement) throw new Error('Select a current scoped employment engagement.');
    if (form.employment_system !== 'NATIONAL_SYSTEM' || !['yes', 'no'].includes(form.shiftworker) || form.confirm_pattern !== 'yes') throw new Error('Explicitly verify the employment system, shiftworker coverage and ordinary-hours source.');
    const coverage: LeaveCoverageCertification = { employment_system: 'NATIONAL_SYSTEM', jurisdiction_reference: required(form, 'jurisdiction_reference'),
      instrument: required(form, 'instrument') as LeaveCoverageCertification['instrument'], instrument_reference: required(form, 'instrument_reference'),
      scope_reference: required(form, 'scope_reference'), shiftworker: form.shiftworker === 'yes', shiftworker_reference: form.shiftworker === 'yes' ? required(form, 'shiftworker_reference') : '',
      annual_weeks: required(form, 'annual_weeks'), personal_weeks: required(form, 'personal_weeks'), higher_terms_reference: form.higher_terms_reference?.trim() || '' };
    command = { ...scope, membership_id: membershipId, engagement_id: engagementId,
      expected_version: state.certifications.find(row => row.membership_id === membershipId)?.version ?? 0,
      effective_from: required(form, 'effective_from'), effective_to: form.effective_to?.trim() || null, coverage,
      use_engagement_pattern: engagement.employment_type === 'PART_TIME', ordinary_schedule: engagement.employment_type === 'PART_TIME' ? null
        : form.ordinary_source === 'DATED_ONLY' ? { mode: 'DATED_ONLY' }
          : parseLeaveOrdinarySchedule(required(form, 'schedule_csv'), integer(form.cycle_days, 'cycle length') as 7 | 14 | 28, required(form, 'anchor_date')),
      source_reference: required(form, 'source_reference'), request_key: key };
  } else if (kind === 'grants') {
    const userId = integer(form.user_id, 'pharmacy account');
    if (!['yes', 'no'].includes(form.enabled)) throw new Error('Choose whether the designation is enabled.');
    const previous = (state.administrator_current ?? state.administrator_history)?.find(row => row.user_id === userId);
    command = { ...scope, user_id: userId, expected_version: previous?.version ?? 0, enabled: form.enabled === 'yes',
      operations: form.enabled === 'yes' ? required(form, 'operations').split(',').map(value => value.trim()) as LeaveAdministrationCommands['grants']['operations'] : [],
      reason: required(form, 'reason'), request_key: key };
  } else if (kind === 'service-evidence') command = { ...scope, membership_id: member(), source_key: required(form, 'source_key'),
    expected_version: integer(form.expected_version, 'source revision', true), start_at: required(form, 'start_at'), end_at: required(form, 'end_at'),
    treatment: required(form, 'treatment') as LeaveAdministrationCommands['service-evidence']['treatment'], source_reference: required(form, 'source_reference') };
  else if (kind === 'reversals') command = { ...scope, entry_id: integer(form.entry_id, 'ledger entry'), source_key: key, source_version: '1', reason: required(form, 'reason'), source_reference: required(form, 'source_reference') };
  else {
    const selected = account(), accountId = selected.account_id!;
    if (kind === 'accruals') command = { ...scope, account_id: accountId, through: required(form, 'through'), request_key: key };
    else if (kind === 'sources') command = { ...scope, account_id: accountId, expected_revision: selected.revision,
      expected_source_version: state.sources.find(row => row.account_id === accountId)?.version ?? 0,
      mode: required(form, 'mode') as 'STANDALONE' | 'EXTERNAL', cutover_at: required(form, 'cutover_at'), target_posted: form.target_posted?.trim() || null,
      source_reference: required(form, 'source_reference'), request_key: key };
    else if (kind === 'adjustments') command = { ...scope, account_id: accountId, expected_revision: selected.revision,
      amount: required(form, 'amount'), effective_at: required(form, 'effective_at'), source_key: key, source_version: '1', reason: required(form, 'reason'), source_reference: required(form, 'source_reference') };
    else if (kind === 'taken') command = { ...scope, account_id: accountId, leave_id: integer(form.leave_id, 'approved leave request'), source_reference: required(form, 'source_reference'), request_key: key };
    else {
      if (!['yes', 'no'].includes(form.employee_under_18)) throw new Error('Explicitly verify whether the employee was under 18.');
      command = { ...scope, account_id: accountId, leave_id: integer(form.leave_id, 'pending annual leave request'), amount: required(form, 'amount'),
        employee_signed_at: required(form, 'employee_signed_at'), employer_signed_at: required(form, 'employer_signed_at'), employee_under_18: form.employee_under_18 === 'yes',
        guardian_signed_at: form.employee_under_18 === 'yes' ? required(form, 'guardian_signed_at') : null, document_reference: required(form, 'document_reference'), request_key: key };
    }
  }
  return command as LeaveAdministrationCommands[K];
}
