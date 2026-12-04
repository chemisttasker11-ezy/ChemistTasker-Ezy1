import type { RosterCoverCommand, RosterCoverReview, RosterCoverVacancy } from '@chemisttasker/shared-core';

const audienceLabels: Record<string, string> = {
  LOCUM_CASUAL: 'Favourite locums and casuals',
  OWNER_CHAIN: 'Owner chain',
  ORG_CHAIN: 'Organisation',
  REGION: 'Region',
  PLATFORM: 'Public board',
};

export function outsideCoverOptions(review: RosterCoverReview) {
  return (review.cover_audiences || []).filter(value => value !== 'FULL_PART_TIME' && (value !== 'REGION' || !!review.cover_regions?.length))
    .map(value => ({ value, label: audienceLabels[value] || value.replace(/_/g, ' ') }));
}

export function canPrepareOutsideCover(review: RosterCoverReview) {
  return review.kind === 'INTERNAL_ROSTER' && review.can_request_cover
    && (!review.cover_vacancy || (review.cover_vacancy.status === 'OPEN' && review.cover_vacancy.audience === 'FULL_PART_TIME'))
    && outsideCoverOptions(review).length > 0;
}

export function buildOutsideCoverCommand(review: RosterCoverReview, pharmacyId: number, audience: string, rate: string, region: string): RosterCoverCommand {
  if (!canPrepareOutsideCover(review) || review.needs_unpublish) throw new Error('Refresh the roster and review an eligible unpublished assignment.');
  if (![pharmacyId, review.assignment_id, review.worker_id, review.shift_id, review.slot_id].every(value => Number.isSafeInteger(value) && value > 0)
    || !review.role || !Number.isFinite(Date.parse(review.start_at)) || !Number.isFinite(Date.parse(review.end_at))
    || Date.parse(review.end_at) <= Date.parse(review.start_at)) throw new Error('Refresh to review the exact assignment.');
  if (!outsideCoverOptions(review).some(option => option.value === audience)) throw new Error('Choose an available outside-cover audience.');
  if (audience === 'REGION' && !review.cover_regions?.includes(region)) throw new Error('Choose an available region.');
  const amount = rate.trim();
  if (review.role === 'PHARMACIST' && (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isFinite(Number(amount)) || Number(amount) <= 0))
    throw new Error('Enter a positive hourly rate with up to two decimal places.');
  return {
    assignment_id: review.assignment_id,
    expected_start_at: review.start_at,
    expected_end_at: review.end_at,
    expected_worker_id: review.worker_id,
    expected_pharmacy_id: pharmacyId,
    expected_role: review.role,
    visibility: audience,
    ...(review.role === 'PHARMACIST' ? { fixed_rate: amount } : {}),
    ...(audience === 'REGION' ? { escalation_region: region } : {}),
  };
}

export function verifyOutsideCoverResult(result: RosterCoverVacancy, review: RosterCoverReview, command: RosterCoverCommand) {
  if (result.assignment_id !== review.assignment_id || result.shift_id !== review.shift_id || result.slot_id !== review.slot_id
    || result.audience !== command.visibility || result.status !== 'OPEN') {
    throw new Error('Cover status could not be confirmed. Refresh the roster before retrying.');
  }
  return result;
}
