/**
 * Shared-Core Package Entry Point
 * Exports everything from the package
 */

// Legacy application-wide configuration and existing API functions remain
// exported for backwards compatibility while clients migrate domain-by-domain.
import { configureApi as configureCoreApi } from './api';
import type { FinanceConfig } from './finance';
export function configureApi(config: FinanceConfig): void {
  configureCoreApi(config);
}
export * from './finance';
export * from './financePresentation';
export * from './api';
export { getMembershipErrorMessage } from './domains/memberships/errors';
export { chainPharmacyUpdateMessage, settleChainPharmacyBatch } from './domains/organizations/chainPharmacyUpdates';
export * from './talent';
export * from './domains/talent/pendingPitch';
export { getApiConfig } from './transport/application';
export { fetchAllPages } from './utils/serialization';

// Request-scoped/shared transport. Use createApiClient/createChemistTaskerApi
// for new cross-platform work (especially Next.js SSR).
export * from './transport/client';
export * from './platformApi';
export * from './contracts/publicContent';
export * from './contracts/marketplace';
export * from './marketplaceAgreement';
export * from './contracts/ethicalMarketplace';
export * from './contracts/attendanceRoster';
export * from './contracts/offlineActions';
export * from './contracts/workforce';
export * from './contracts/workforceLeave';
export * from './domains/workforce/leaveAdministration';
export * from './domains/workforce/leaveAdministrationForms';
export * from './domains/workforce/leaveAdministrationWorkspace';
export * from './domains/workforce/leavePendingStorage';
export * from './domains/workforce/correctionRequests';
export * from './domains/workforce/leavePayTreatment';
export * from './domains/workforce/leaveBalance';

// Re-export all types
export * from './types';

// Re-export all domain helpers
export * from './domain';

// Transitional domain namespaces. These let new work use stable domain seams
// while legacy top-level exports remain backwards compatible.
export * as authDomain from './domains/auth';
export * from './domains/auth/legal';
export * as shiftsDomain from './domains/shifts';
export * as pharmaciesDomain from './domains/pharmacies';
export * as chatDomain from './domains/chat';

// Re-export storage helpers
export * from './storage';

// Re-export all constants. API_ENDPOINTS is the legacy catalogue; the new
// platform surfaces live in PLATFORM_ENDPOINTS until the catalogues are merged.
export * from './constants/endpoints';
export * from './constants/platformEndpoints';
export * from './constants/roles';
export * from './constants/capabilities';
export * from './constants/colors';
export * from './constants/personas';
export * from './constants/brandIdentity';

// Shared cross-client authorization/persona policy.
export * from './policy/accessPolicy';
export * from './policy/marketplacePolicy';
export * from './policy/rosterPolicy';

// Re-export pricing utils
export * from './utils/pricing';
export * from './utils/attendanceDisplay';
export { correctionTimestamp, attendanceWallTime, isValidAttendanceLocal } from './utils/correctionTimestamp';

// Shared mobile/desktop offline kiosk protocol.
export * from './kioskProtocol';

export * from './domains/rosterPublication';

export { createAsyncScope, StaleAsyncScopeError } from "./utils/asyncScope";
export type { AsyncScope, AsyncScopeTicket } from "./utils/asyncScope";

export type {CurrentUserApi, OnboardingApi} from './contracts/accounts';
export type {InvoiceDetailApi, InvoiceLineItemApi} from './contracts/invoiceDetail';
export * from './contracts/invoiceGeneration';

export * from './skills';
export * from './pharmacyProfile';
export * from './domains/organizations/pharmacyMultipart';
export * from './domains/organizations/proprietor';
export * from './domains/organizations/regionalEscalation';
export type { PharmacyProprietorInput, PharmacyProprietorStatus, PublicPharmacistAdvertisingStatus, RegionalEscalationPolicy } from './contracts/organizations';
export * from './domains/shifts/skillPresets';
export * from './domains/shifts/visibility';
export * from './domains/shifts/postingDraft';
export * from './domains/shifts/commercialRates';
export * from './domains/shifts/namedPatterns';
export * from './domains/billing/locumPricing';
export * from './domains/shifts/privateDrafts';
export * from './domains/billing/postingPurchases';
export * from './domains/billing/postingPurchaseRecovery';
export * from './domains/billing/postingPurchaseController';
export * from './domains/billing/postingPurchasePresentation';
export * from './domains/shifts/agreements';
export * from './domains/shifts/offerWithdrawals';
export * from './domains/shifts/offerRequirements';
export * from './domains/shifts/paymentCountdown';
export * from './domains/shifts/postLifecycle';
export * from './domains/shifts/bookingNotes';
export * from './domains/shifts/audience';
export * from './domains/shifts/postingWindow';
export * from './domains/shifts/descriptionTemplates';
export * from './domains/shifts/workProfile';
export * from './domains/shifts/draftSlots';
export * from './domains/talent/presentation';
export * from './domains/talent/pharmacyUnavailability';
export * from './domains/roster/teamCover';
export { rosterCoverRequiresFreshReview } from './domains/roster/coverRecovery';
export * from './domains/roster/workerRequestTiming';
export * from './domains/onboarding/qualifications';
export * from './domains/onboarding/verification';
export * from './domains/onboarding/ahpra';
export * from './domains/onboarding/newcomer';
export * from './domains/moderation/reports';

export * from './domains/shifts/bookedRate';
export * from './domains/shifts/holidays';

export { countOwnedPharmaciesFromUser } from './domains/onboarding/ownerSetup';

export * from './domains/shifts/bookingSelection';
export * from './domains/ratings/privateWorkerBlock';

export * from './domains/calendar/operations';
export * from './domains/calendar/presentation';

export * from './domains/talent/availabilityReview';
export * from './domains/talent/availabilityDatesOff';
export * from './domains/ratings/completionReviews';

export * from './domains/talent/personalCalendar';
export * from './domains/shifts/cancellations';
export * from './domains/shifts/bookingHistoryOutcomes';
export * from './domains/shifts/remainingWork';
export * from './domains/shifts/sharedHandoff';
export * from './domains/shifts/sharedShiftReadRecovery';

export * from './domains/onboarding/refereeDraft';
export { refereePathToken, refereeUsesAccount } from './domains/onboarding/referees';

export * from './domains/shifts/publicJobRoles';

export * from './domains/calendar/drafts';
export * from './domains/calendar/targets';
export * from "./utils/slotDisplay";
