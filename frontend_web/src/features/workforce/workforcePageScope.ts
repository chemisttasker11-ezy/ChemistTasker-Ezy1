const readPositiveId = (raw: string): number | null =>
  /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;

/** Keep management reads bound to a single canonical pharmacy, including legacy link aliases. */
export function workforcePageScope(search: string, isDelegated: boolean, delegatedId: number | null, workspaceId: number | null) {
  if (isDelegated) {
    const pharmacyId = typeof delegatedId === 'number' && Number.isSafeInteger(delegatedId) && delegatedId > 0 ? delegatedId : null;
    return { pharmacyId, invalid: pharmacyId === null };
  }
  const params = new URLSearchParams(search);
  const groups = ['pharmacy_id', 'pharmacy', 'admin_pharmacy_id'].map(name => params.getAll(name));
  const supplied = groups.flat();
  if (!supplied.length) return { pharmacyId: workspaceId, invalid: false };
  const pharmacyId = readPositiveId(supplied[0]);
  const invalid = pharmacyId === null || groups.some(values => values.length > 1) || new Set(supplied).size !== 1;
  return { pharmacyId: invalid ? null : pharmacyId, invalid };
}
