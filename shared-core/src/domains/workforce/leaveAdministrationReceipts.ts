import type { LeaveAdministrationCommandKind, LeaveAdministrationCommands } from '../../contracts/workforceLeave';

type RecordValue = Record<string, unknown>;
const message = 'The leave result could not be confirmed. Retry the saved action to recover its receipt.';
function requireValue(valid: unknown): asserts valid { if (!valid) throw new Error(message); }
function record(value: unknown): RecordValue {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as RecordValue;
}
function id(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function text(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function sameText(value: unknown, expected: string) { requireValue(text(value) && value === expected.trim()); }
function revision(value: unknown, previous: number) {
  requireValue(Number.isSafeInteger(previous) && previous >= 0 && id(value) && value === previous + 1);
}
function instant(value: unknown): value is string {
  // Canonical API timestamps are short ISO strings. Bound malformed receipts
  // before parsing, and avoid retrying a wildcard from every possible T.
  return typeof value === 'string' && value.length <= 64 && value.includes('T')
    && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
function sameInstant(value: unknown, expected: string) {
  requireValue(instant(value) && instant(expected) && Date.parse(value) === Date.parse(expected));
}
function optionalId(value: unknown) { return value === null || id(value); }

/** Compare six-place ledger quantities exactly, including equivalent exponent notation. */
function units(value: unknown): bigint {
  requireValue(typeof value === 'string' && value.length <= 64);
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(value.trim());
  requireValue(match);
  const fraction = match[3] ?? match[4] ?? '';
  let digits = ((match[2] ?? '') + fraction).replace(/^0+/, '');
  if (!digits) return 0n;
  const power = Number(match[5] ?? 0) - fraction.length + 6;
  requireValue(Number.isSafeInteger(power) && digits.length + power <= 18);
  if (power < 0) {
    const trim = -power;
    requireValue(trim < digits.length && /^0+$/.test(digits.slice(-trim)));
    digits = digits.slice(0, -trim);
  } else {
    digits += '0'.repeat(power);
  }
  const amount = BigInt(digits);
  requireValue(amount < 1000000000000000000n);
  return match[1] === '-' ? -amount : amount;
}

function ledger(row: RecordValue, kind: string, source: string, key: string, version: string) {
  requireValue(id(row.entry_id) && id(row.account_id) && row.kind === kind && row.source_type === source);
  sameText(row.source_key, key); sameText(row.source_version, version);
  requireValue(instant(row.effective_at) && optionalId(row.reverses_id) && optionalId(row.leave_id));
  return units(row.quantity);
}

/**
 * A 2xx transport result is authoritative only when its canonical receipt identifies
 * this saved command. Errors deliberately have no HTTP status: its outcome remains
 * unknown and the command's exact identity must be retained for retry.
 * This validates identities and exact quantities; entitlement calculation stays server-side.
 */
export function assertLeaveAdministrationReceipt<K extends LeaveAdministrationCommandKind>(
  kind: K, body: LeaveAdministrationCommands[K], response: unknown,
): void {
  const row = record(response);
  requireValue(id(body.pharmacy_id) && row.pharmacy_id === body.pharmacy_id);
  switch (kind) {
    case 'policies': {
      const command = body as LeaveAdministrationCommands['policies'];
      requireValue(text(row.catalog) && Array.isArray(row.sources) && row.sources.length > 0 && row.sources.every(text));
      requireValue(Array.isArray(row.policies) && row.policies.length === 2);
      const codes = new Set<string>(), scopes = new Set<number>();
      for (const value of row.policies) {
        const policy = record(value), code = policy.account_code;
        requireValue(code === 'ANNUAL' || code === 'PERSONAL');
        requireValue(!codes.has(code) && id(policy.scope_id) && !scopes.has(policy.scope_id));
        codes.add(code); scopes.add(policy.scope_id);
        revision(policy.version, command.expected_versions[code]);
        requireValue(policy.effective_from === command.effective_from);
      }
      return;
    }
    case 'certifications': {
      const command = body as LeaveAdministrationCommands['certifications'];
      requireValue(id(row.id) && row.membership_id === command.membership_id && row.engagement_id === command.engagement_id);
      revision(row.version, command.expected_version); sameText(row.request_key, command.request_key);
      requireValue(row.effective_from === command.effective_from && row.effective_to === command.effective_to);
      requireValue(Object.keys(record(row.coverage)).length > 0 && Object.keys(record(row.ordinary_schedule)).length > 0);
      sameText(row.source_reference, command.source_reference); requireValue(instant(row.recorded_at));
      return;
    }
    case 'opening-import': {
      const command = body as LeaveAdministrationCommands['opening-import'];
      requireValue(id(row.import_id) && instant(row.recorded_at)); sameText(row.batch_key, command.batch_key);
      requireValue(typeof row.preview_hash === 'string' && /^[a-f0-9]{64}$/.test(row.preview_hash) && row.preview_hash === command.preview_hash);
      requireValue(Array.isArray(row.receipts) && row.receipts.length === command.rows.length && row.receipts.length > 0);
      // Canonical imports sort by employee/account without changing the saved body.
      const expected = [...command.rows].sort((a, b) => a.membership_id - b.membership_id ||
        (a.account_code.trim() < b.account_code.trim() ? -1 : a.account_code.trim() > b.account_code.trim() ? 1 : 0));
      const accounts = new Set<number>(), entries = new Set<number>(), identities = new Set<string>();
      row.receipts.forEach((value, index) => {
        const receipt = record(value), request = expected[index];
        const identity = `${request.membership_id}:${request.account_code.trim()}`;
        requireValue(!identities.has(identity) && id(receipt.account_id) && !accounts.has(receipt.account_id) &&
          id(receipt.entry_id) && !entries.has(receipt.entry_id) && receipt.membership_id === request.membership_id);
        identities.add(identity); accounts.add(receipt.account_id); entries.add(receipt.entry_id);
        revision(receipt.revision, request.expected_revision); sameText(receipt.unit, request.unit);
        requireValue(units(receipt.quantity) >= 0n && units(receipt.quantity) === units(request.quantity));
      });
      return;
    }
    case 'grants': {
      const command = body as LeaveAdministrationCommands['grants'];
      requireValue(id(row.id) && row.user_id === command.user_id && typeof row.enabled === 'boolean' && row.enabled === command.enabled);
      revision(row.version, command.expected_version); sameText(row.request_key, command.request_key);
      requireValue(Array.isArray(row.operations) && row.operations.every(text) && new Set(row.operations).size === row.operations.length);
      requireValue(JSON.stringify([...row.operations].sort()) === JSON.stringify([...command.operations].sort()));
      sameText(row.reason, command.reason);
      requireValue(id(row.recorded_by) && instant(row.recorded_at) && optionalId(row.supersedes_id));
      return;
    }
    case 'accruals': {
      const command = body as LeaveAdministrationCommands['accruals'];
      const amount = ledger(row, 'ACCRUAL', 'STANDALONE_ACCRUAL', command.request_key, '1');
      requireValue(row.account_id === command.account_id && amount >= 0n && row.reverses_id === null && row.leave_id === null);
      sameInstant(row.effective_at, command.through);
      return;
    }
    case 'sources': {
      const command = body as LeaveAdministrationCommands['sources'];
      requireValue(id(row.id) && row.account_id === command.account_id && row.mode === command.mode);
      revision(row.version, command.expected_source_version); sameText(row.request_key, command.request_key);
      sameInstant(row.cutover_at, command.cutover_at); sameText(row.source_reference, command.source_reference);
      requireValue(optionalId(row.adjustment_entry_id) && instant(row.recorded_at));
      return;
    }
    case 'service-evidence': {
      const command = body as LeaveAdministrationCommands['service-evidence'];
      requireValue(id(row.id) && row.membership_id === command.membership_id && row.treatment === command.treatment);
      sameText(row.source_key, command.source_key); revision(row.version, command.expected_version);
      return;
    }
    case 'adjustments': {
      const command = body as LeaveAdministrationCommands['adjustments'];
      const amount = ledger(row, 'ADJUSTMENT', 'ADJUSTMENT', command.source_key, command.source_version);
      requireValue(row.account_id === command.account_id && amount === units(command.amount) && row.reverses_id === null && row.leave_id === null);
      sameInstant(row.effective_at, command.effective_at);
      return;
    }
    case 'reversals': {
      const command = body as LeaveAdministrationCommands['reversals'];
      ledger(row, 'REVERSAL', 'REVERSAL', command.source_key, command.source_version);
      requireValue(row.reverses_id === command.entry_id && row.leave_id === null && row.entry_id !== row.reverses_id);
      return;
    }
    case 'advances': {
      const command = body as LeaveAdministrationCommands['advances'];
      requireValue(id(row.id) && row.account_id === command.account_id && row.leave_id === command.leave_id);
      sameText(row.request_key, command.request_key); sameText(row.document_reference, command.document_reference);
      requireValue(units(row.quantity) > 0n && units(row.quantity) === units(command.amount));
      return;
    }
    case 'taken': {
      const command = body as LeaveAdministrationCommands['taken'];
      const amount = ledger(row, 'TAKEN', 'LEAVE_TAKEN', command.request_key, '1');
      requireValue(row.account_id === command.account_id && row.leave_id === command.leave_id && amount <= 0n && row.reverses_id === null);
      return;
    }
    case 'approval-corrections': {
      const command = body as LeaveAdministrationCommands['approval-corrections'];
      requireValue(id(row.id) && row.leave_id === command.leave_id && row.status === 'CANCELLED');
      sameText(row.request_key, command.request_key); sameText(row.review_hash, command.review_hash);
      sameText(row.reason, command.reason); sameText(row.source_reference, command.source_reference);
      requireValue(Array.isArray(row.reversal_ids) && row.reversal_ids.every(id) && new Set(row.reversal_ids).size === row.reversal_ids.length);
      requireValue(Array.isArray(row.staffing) && instant(row.recorded_at));
      if (command.replacement) {
        requireValue(id(row.replacement_id) && row.replacement_id !== command.leave_id && row.replacement_status === 'PENDING');
        const replacement = record(row.replacement_request);
        requireValue(replacement.leave_type === command.replacement.leave_type && replacement.note === command.replacement.note);
        sameInstant(replacement.start_at, command.replacement.start_at); sameInstant(replacement.end_at, command.replacement.end_at);
      } else requireValue(row.replacement_id === null && row.replacement_status === null && row.replacement_request === null);
      return;
    }
    case 'dated-hours': {
      const command = body as LeaveAdministrationCommands['dated-hours'];
      requireValue(id(row.id) && row.membership_id === command.membership_id);
      revision(row.version, command.expected_version); sameText(row.request_key, command.request_key);
      requireValue(row.start_date === command.start_date && row.end_date === command.end_date && instant(row.recorded_at));
      sameText(row.source_reference, command.source_reference); sameText(row.agreement_reference, command.agreement_reference);
      requireValue(Array.isArray(row.days) && row.days.length === command.days.length && [7, 14, 28].includes(row.days.length));
      row.days.forEach((value, index) => {
        const day = record(value), expected = command.days[index];
        requireValue(day.date === expected.date && Array.isArray(day.intervals) && day.intervals.length === expected.intervals.length);
        day.intervals.forEach((pair, pairIndex) => {
          requireValue(Array.isArray(pair) && pair.length === 2);
          sameInstant(pair[0], expected.intervals[pairIndex][0]); sameInstant(pair[1], expected.intervals[pairIndex][1]);
        });
      });
      return;
    }
    default: throw new Error(message);
  }
}
