/**
 * Auth/session domain facade.
 * New consumers should prefer this namespace over importing the monolithic API surface.
 */
export {
  login,
  register,
  refreshToken,
  verifyOtp,
  resendOtp,
  mobileRequestOtp,
  mobileVerifyOtp,
  mobileResendOtp,
  skipMobileOverseas,
  getCurrentUser,
  getAccountLifecycle,
  updateAccountLifecycle,
  deleteAccount,
  AccountLifecycleState,
  AccountLifecycleStatus,
  AccountBookingObligation,
  passwordReset,
  passwordResetConfirm,
} from './api';
export * from './sessionSecurity';
export * from './legal';
export * from './accessRequest';
export {
  getOnboarding,
  updateOnboarding,
  getOnboardingDetail,
  updateOnboardingForm,
} from '../onboarding/api';
