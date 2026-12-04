import type { PharmacyProprietorInput, PharmacyProprietorStatus } from '../../contracts/organizations';
import { getSessionGeneration } from '../../transport/application';

export const emptyProprietorInput = (): PharmacyProprietorInput => ({
  self_nominated: false, first_name: '', last_name: '', mobile_number: '', ahpra_number: '',
});
export function proprietorInput(record?: PharmacyProprietorStatus | null): PharmacyProprietorInput {
  if (!record) return emptyProprietorInput();
  const { first_name, last_name, mobile_number, ahpra_number } = record;
  // A different manager editing this pharmacy must never inherit “I am”.
  return { self_nominated: false, first_name, last_name, mobile_number, ahpra_number, expected_nomination_id: record.id };
}
export function proprietorInputChanged(value: PharmacyProprietorInput, saved?: PharmacyProprietorStatus | null): boolean {
  if (!saved && !value.self_nominated && ![value.first_name, value.last_name, value.mobile_number, value.ahpra_number].some(field => field?.trim())) return false;
  return !saved || value.self_nominated || (['first_name', 'last_name', 'mobile_number', 'ahpra_number'] as const)
    .some(field => (value[field] || '').trim() !== (saved[field] || '').trim());
}
export function proprietorInputError(value: PharmacyProprietorInput): string | null {
  if (value.self_nominated || ![value.first_name, value.last_name, value.mobile_number, value.ahpra_number].some(field => field?.trim())) return null;
  return [value.first_name, value.last_name, value.mobile_number, value.ahpra_number].every(field => field?.trim())
    ? null : 'Enter the proprietor pharmacist’s first name, last name, Australian mobile and AHPRA number.';
}
export function proprietorRequestIsCurrent() {
  const generation = getSessionGeneration();
  return () => generation === getSessionGeneration();
}
