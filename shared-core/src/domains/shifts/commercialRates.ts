/** Commercial validation only. The server owns Award calculations and booking prices. */
export const LOCUM_PHARMACIST_RATE_NOTICE = 'Locum pharmacists: minimum AUD $50.00/hour for ABN and TFN. Higher applicable Award or agreed rates still apply.';

type RateContext = {
  roleNeeded?: unknown; role_needed?: unknown;
  employmentType?: unknown; employment_type?: unknown;
};

export function isLocumPharmacistWork(context: RateContext | null | undefined): boolean {
  return (context?.roleNeeded ?? context?.role_needed) === 'PHARMACIST'
    && (context?.employmentType ?? context?.employment_type) === 'LOCUM';
}

/** Empty flexible/provider rates can await agreement; every supplied amount is exact cents. */
export function locumPharmacistRateError(context: RateContext | null | undefined, rate: unknown): string | null {
  if (!isLocumPharmacistWork(context) || rate == null || rate === '') return null;
  if (typeof rate !== 'string' && typeof rate !== 'number') return LOCUM_PHARMACIST_RATE_NOTICE;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(rate).trim());
  if (!match) return LOCUM_PHARMACIST_RATE_NOTICE;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents >= 5000 ? null : LOCUM_PHARMACIST_RATE_NOTICE;
}
