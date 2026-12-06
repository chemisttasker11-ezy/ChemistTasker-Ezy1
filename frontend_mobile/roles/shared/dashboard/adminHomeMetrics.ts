function record(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function integer(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function nonNegativeCount(value: unknown) {
  const count = integer(value);
  return count != null && count >= 0 ? count : null;
}

/** Missing counts are unavailable, and all-time confirmations do not represent upcoming cover. */
export function adminShiftCounts(payload: unknown) {
  const summary = record(record(payload)?.shift_summary);
  return {
    open: nonNegativeCount(summary?.open_count),
    upcoming: nonNegativeCount(summary?.upcoming_confirmed_count),
  };
}

export function adminPillBalance(payload: unknown) {
  const pills = record(payload);
  return {
    balance: integer(pills?.balance),
    cost: nonNegativeCount(pills?.shift_post_cost),
  };
}
