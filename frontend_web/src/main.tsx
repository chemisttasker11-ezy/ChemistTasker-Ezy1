import React from 'react';
import ReactDOM from 'react-dom/client';
// The same bundled typefaces and weights used by the Next.js public app.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import { Outlet, Navigate } from 'react-router-dom';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { WorkspaceProvider } from './contexts/WorkspaceContext'; // Add this import
import { ToastProvider } from './contexts/ToastContext';
import { initSharedCoreApi } from './config/api';
import './index.css';

import { createBrowserRouter, redirect, replace, RouterProvider } from 'react-router-dom';

import App from './App';
import AlertsPage from './pages/AlertsPage';
import ShareQrPage from './pages/ShareQrPage';
import MobileInstallPrompt from './components/MobileInstallPrompt';
import PublicRouteBridge from './components/PublicRouteBridge';
function WebRoot(){return <PublicRouteBridge><App/><MobileInstallPrompt path={window.location.pathname} /></PublicRouteBridge>;}
function bookingReminderLinkLoader({ request }: { request: Request }) {
  const params = new URL(request.url).searchParams;
  if (!params.has('reminder_assignment_id')) return null;
  const scoped = new URLSearchParams();
  for (const key of ['reminder_assignment_id', 'reminder_version']) {
    for (const value of params.getAll(key)) scoped.append(key, value);
  }
  return redirect(`/dashboard/booking-reminder?${scoped}`);
}

// Explorers have no Community or Confirmed sections. Canonicalize those old
// paths before the dashboard shell can apply a pharmacy workspace to the URL.
const explorerPublicBoardLoader = () => replace('/dashboard/explorer/shifts/public');

let readPendingRouteLocation: () => Pick<Location, 'pathname' | 'search' | 'hash'> | undefined = () => undefined;
function explorerHistoryLoader({ request }: { request: Request }) {
  const url = new URL(request.url);
  // Router loader requests omit fragments. Match the pending navigation first,
  // then the address bar for cold bookmarks, without borrowing a different URL's hash.
  const hash = [readPendingRouteLocation(), window.location]
    .find(location => location?.pathname === url.pathname && location.search === url.search)?.hash ?? '';
  return replace(`/dashboard/explorer/shifts/public${url.search}${hash}`);
}
import { shiftCenterIndexLoader } from './pages/dashboard/shiftCenter/ShiftCenterNavigation';
import RouteLoadingState from './components/ui/RouteLoadingState';
import RouteErrorState from './components/RouteErrorState';
// Fetch home graphics alongside the session check, without loading them on app routes.
const initialLanding = window.location.pathname === '/' ? import('./pages/LandingPage') : null;
const LandingPage = React.lazy(() => initialLanding ?? import('./pages/LandingPage'));
import PricingPage from './pages/PricingPage';
import OrganizationPricingPage from './pages/OrganizationPricingPage';
import Login from './pages/login';
import Register from './pages/register';
import OTPVerify from './pages/OTPVerify';
import ResetPasswordPage from './pages/ResetPasswordPage';
import PasswordResetRequestPage from './pages/PasswordResetRequestPage';
import TermsOfServicePage from './pages/TermsOfServicePage';
import PrivacyPolicyPage from './pages/PrivacyPolicyPage';
import NotFoundPage from './pages/NotFoundPage';
import MobileOTPVerify from './pages/MobileOTPVerify';
import MobileCheckoutReturnPage from './pages/MobileCheckoutReturnPage';
import AccountDeletionPage from './pages/AccountDeletionPage';

const PublicJobBoardPage = React.lazy(() => import('./pages/PublicJobBoardPage'));
const PublicTalentBoardPage = React.lazy(() => import('./pages/PublicTalentBoardPage'));
const SharedShiftLandingPage = React.lazy(() => import('./pages/SharedShiftLandingPage'));
const MembershipApplyPage = React.lazy(() => import('./pages/MembershipApplyPage'));
const PublicOrganizationPage = React.lazy(() => import('./pages/PublicOrganizationPage'));

// Orgnization
const OrganizationOverviewPage = React.lazy(() => import('./pages/dashboard/organization/OrganizationOverviewPage'));
const InviteStaffPage = React.lazy(() => import('./pages/dashboard/organization/InviteStaffPage'));
const OrganizationDashboardWrapper = React.lazy(() => import('./layouts/OrganizationDashboardWrapper'));

// Other users types
const OwnerOnboarding = React.lazy(() => import('./pages/onboarding/OwnerOnboarding'));
const RefereeQuestionnairePage = React.lazy(() => import('./pages/onboarding/RefereeQuestionnairePage'));
const RefereeRejectPage = React.lazy(() => import('./pages/onboarding/RefereeRejectPage'));
const RosterOwnerPage = React.lazy(() => import('./pages/dashboard/sidebar/RosterOwnerPage'));
const RosterWorkerPage = React.lazy(() => import('./pages/dashboard/sidebar/RosterWorkerPage'));
const KioskPage = React.lazy(() => import('./pages/attendance/KioskPage'));
const KioskNoticeCode = React.lazy(() => import('./pages/attendance/KioskNoticeCode'));
const WorkerAttendancePage = React.lazy(() => import('./pages/attendance/WorkerAttendancePage'));
const ManagerAttendanceReviewPage = React.lazy(() => import('./pages/attendance/ManagerAttendanceReviewPage'));
const TimesheetsPage = React.lazy(() => import('./features/workforce/TimesheetsPage'));
const MyHoursPage = React.lazy(() => import('./features/workforce/MyHoursPage'));
const ShiftCompletionReviewsPage = React.lazy(() => import('./features/ratings/ShiftCompletionReviewsPage'));
const ReceivedRatingsPage = React.lazy(() => import('./features/ratings/ReceivedRatingsPage'));
const BookingReminderPage = React.lazy(() => import('./pages/dashboard/sidebar/BookingReminderPage'));
const BookingCancellationsPage = React.lazy(() => import('./features/cancellations/BookingCancellationsPage'));
const ReplacementReferralPage = React.lazy(() => import('./features/cancellations/ReplacementReferralPage'));
const CancellationInvoicePage = React.lazy(() => import('./features/cancellations/CancellationInvoicePage'));
const TeamCoverPage = React.lazy(() => import('./features/workforce/TeamCoverPage'));
const OfferRequirementsPage = React.lazy(() => import('./features/offers/OfferRequirements'));
const MyLeavePage = React.lazy(() => import('./features/workforce/MyLeavePage'));
const ManagerLeavePage = React.lazy(() => import('./features/workforce/ManagerLeavePage'));
const LeaveAdministrationPage = React.lazy(() => import('./features/workforce/LeaveAdministrationPage'));
const WorkforceSettingsPage = React.lazy(() => import('./features/workforce/WorkforceSettingsPage'));




import ProtectedRoute from './components/ProtectedRoute';
import OwnerDashboardGate from './components/OwnerDashboardGate';
const OwnerDashboardWrapper = React.lazy(() => import('./layouts/ownerDashboard'));
const AdminOverview = React.lazy(() => import('./pages/dashboard/admin/AdminOverview'));
const AdminManagePharmaciesPage = React.lazy(() => import('./pages/dashboard/admin/AdminManagePharmaciesPage'));
const AdminRosterPage = React.lazy(() => import('./pages/dashboard/admin/AdminRosterPage'));
const AdminPostShiftPage = React.lazy(() => import('./pages/dashboard/admin/AdminPostShiftPage'));
const AdminActiveShiftsPage = React.lazy(() => import('./pages/dashboard/admin/AdminActiveShiftsPage'));
const AdminConfirmedShiftsPage = React.lazy(() => import('./pages/dashboard/admin/AdminConfirmedShiftsPage'));
const AdminHistoryShiftsPage = React.lazy(() => import('./pages/dashboard/admin/AdminHistoryShiftsPage'));
const AdminPosterShiftDetailPage = React.lazy(() => import('./pages/dashboard/admin/AdminPosterShiftDetailPage'));
const AdminDashboardWrapper = React.lazy(() => import('./layouts/adminDashboard'));
const PharmacistDashboardWrapper = React.lazy(() => import('./layouts/pharmacistDashboard'));
const HubDashboardWrapper = React.lazy(() => import('./layouts/HubDashboardWrapper'));
const SharedDashboardWrapper = React.lazy(() => import('./layouts/SharedDashboardWrapper'));
const LegalAgreementsPage = React.lazy(() => import('./pages/LegalAgreementsPage'));
const OtherstaffDashboardWrapper = React.lazy(() => import('./layouts/otherStaffDashboard'));
const ExplorerDashboardWrapper = React.lazy(() => import('./layouts/explorerDashboard'));
const OwnerShiftCenterPage = React.lazy(() => import('./pages/dashboard/shiftCenter/ShiftCenterPage').then((module) => ({ default: module.OwnerShiftCenterPage })));
const OrganizationShiftCenterPage = React.lazy(() => import('./pages/dashboard/shiftCenter/ShiftCenterPage').then((module) => ({ default: module.OrganizationShiftCenterPage })));
const AdminShiftCenterPage = React.lazy(() => import('./pages/dashboard/shiftCenter/ShiftCenterPage').then((module) => ({ default: module.AdminShiftCenterPage })));

initSharedCoreApi();



// owner stub pages
// import OverviewPageOwner          from './pages/dashboard/sidebar/OverviewPageOwner';
const OwnerOverviewContainer = React.lazy(() => import('./pages/dashboard/sidebar/owner/OwnerOverviewContainer'));
const PillsPage = React.lazy(() => import('./pages/dashboard/sidebar/rewards/PillsPage'));

const OverviewPageStaff = React.lazy(() => import('./pages/dashboard/sidebar/OverviewPageStaff'));
const ChainPage = React.lazy(() => import('./pages/dashboard/sidebar/ChainPage'));
const PharmacyPage = React.lazy(() => import('./pages/dashboard/sidebar/PharmacyPage'));
const PostShiftPage = React.lazy(() => import('./pages/dashboard/sidebar/PostShiftPage'));
const importPublicShiftsPage = () => import('./pages/dashboard/sidebar/PublicShiftsPage');
const PublicShiftsPage = React.lazy(importPublicShiftsPage);
// Start fetching the board before the protected worker shell finishes mounting.
const loadWorkerPublicShifts = async () => ({ Component: (await importPublicShiftsPage()).default });
const CommunityShiftsPage = React.lazy(() => import('./pages/dashboard/sidebar/CommunityShiftsPage'));
const SetAvailabilityPage = React.lazy(() => import('./pages/dashboard/sidebar/SetAvailabilityPage'));
const TalentBoard = React.lazy(() => import('./pages/dashboard/sidebar/TalentBoard'));
const LearningMaterialsPage = React.lazy(() => import('./pages/dashboard/sidebar/LearningMaterialsPage'));
const LogoutPage = React.lazy(() => import('./pages/dashboard/sidebar/LogoutPage'));
const ActiveShiftsPage = React.lazy(() => import('./pages/dashboard/sidebar/ActiveShiftsPage'));
const ConfirmedShiftsPage = React.lazy(() => import('./pages/dashboard/sidebar/ConfirmedShiftsPage'));
const HistoryShiftsPage = React.lazy(() => import('./pages/dashboard/sidebar/HistoryShiftsPage'));
const MyConfirmedShiftsPage = React.lazy(() => import('./pages/dashboard/sidebar/MyConfirmedShiftsPage'));
const MyHistoryShiftsPage = React.lazy(() => import('./pages/dashboard/sidebar/MyHistoryShiftsPage'));
const PosterShiftDetailPage = React.lazy(() => import('./pages/dashboard/sidebar/PosterShiftDetailPage'));
const WorkerShiftDetailPage = React.lazy(() => import('./pages/dashboard/sidebar/WorkerShiftDetailPage'));
const ChatPage = React.lazy(() => import('./pages/dashboard/sidebar/chat/ChatPage'));
const HubPage = React.lazy(() => import('./pages/dashboard/sidebar/hub/HubPage'));
const InvoiceManagePage = React.lazy(() => import('./pages/dashboard/sidebar/Invoices/InvoiceManagePage'));
const InvoiceGeneratePage = React.lazy(() => import('./pages/dashboard/sidebar/Invoices/InvoiceGeneratePage'));
const InvoiceDetailPage = React.lazy(() => import('./pages/dashboard/sidebar/Invoices/InvoiceDetailPage'));
const PharmacyCalendarPage = React.lazy(() => import('./pages/dashboard/sidebar/PharmacyCalendarPage'));
const ManageMembershipsPage = React.lazy(() => import('./pages/dashboard/sidebar/ManageMembershipsPage'));

import { AuthProvider } from './contexts/AuthContext';
import { ColorModeProvider } from './theme/sleekTheme';


// Version2
const PharmacistOnboardingV2Layout = React.lazy(() => import('./pages/onboarding/onboarding_pharmacist/PharmacistOnboardingV2Layout'));
const OtherStaffOnboardingV2Layout = React.lazy(() => import('./pages/onboarding/onboarding_staff/OtherStaffOnboardingV2Layout'));
const ExplorerOnboardingV2Layout = React.lazy(() => import('./pages/onboarding/onboarding_explorer/ExplorerOnboardingV2Layout'));
const OwnerSetupOnboardingPage = React.lazy(() => import('./pages/setup/OwnerSetupOnboardingPage'));
const OwnerSetupPharmaciesPage = React.lazy(() => import('./pages/setup/OwnerSetupPharmaciesPage'));

const router = createBrowserRouter([
  // Logout is a terminal session operation, not a protected workspace. The
  // auth provider clears private state synchronously when revocation begins;
  // dashboard guards must not navigate away and abort the cookie logout request.
  { path: 'dashboard/owner/logout', element: <LogoutPage />, errorElement: <RouteErrorState /> },
  { path: 'dashboard/pharmacist/logout', element: <LogoutPage />, errorElement: <RouteErrorState /> },
  { path: 'dashboard/otherstaff/logout', element: <LogoutPage />, errorElement: <RouteErrorState /> },
  { path: 'dashboard/explorer/logout', element: <LogoutPage />, errorElement: <RouteErrorState /> },
  { path: 'dashboard/organization/logout', element: <LogoutPage />, errorElement: <RouteErrorState /> },
  { path: 'dashboard/admin/:pharmacyId/logout', element: <LogoutPage />, errorElement: <RouteErrorState /> },
  {
    Component: WebRoot,
    hydrateFallbackElement: <RouteLoadingState />,
    errorElement: <RouteErrorState />,
    children: [
      { index: true, element: <LandingPage /> },
      { path: 'pricing', element: <PricingPage /> },
      { path: 'pricing/organization', element: <OrganizationPricingPage /> },
      { path: 'login', element: <Login /> },
      { path: 'otp-verify', element: <OTPVerify /> },
      { path: 'mobile-verify', element: <MobileOTPVerify /> },
      { path: 'mobile-checkout-return', element: <MobileCheckoutReturnPage /> },
      { path: 'register', element: <Register /> },
      { path: 'password-reset', element: <PasswordResetRequestPage /> },
      { path: '/terms-of-service', element: <TermsOfServicePage /> },
      { path: '/privacy-policy', element: <PrivacyPolicyPage /> },
      { path: '/account-deletion', element: <AccountDeletionPage /> },


      { path: 'shifts/public-board', element: <PublicJobBoardPage /> },
      { path: 'talent/public-board', element: <PublicTalentBoardPage /> },
      { path: 'share/qr', element: <ShareQrPage /> },
      { path: 'shifts/link', element: <SharedShiftLandingPage /> },
      { path: 'organization/:slug', element: <PublicOrganizationPage /> },

      { path: 'membership/apply/:token', element: <MembershipApplyPage /> },

      // PUBLIC referee confirmation page (add here)
      { path: 'referee/questionnaire/:token', element: <RefereeQuestionnairePage /> },
      { path: 'onboarding/referee-reject/:token', element: <RefereeRejectPage /> },

      // Password reset confirm route
      { path: 'reset-password/:uid/:token', element: <ResetPasswordPage /> },

      // Standalone Kiosk Route (Counter Tablet PWA)
      { path: 'kiosk', element: <KioskPage /> },
      { path: 'kiosk-link', element: <ProtectedRoute><KioskNoticeCode kind="pairing" /></ProtectedRoute> },
      { path: 'attendance-pin', element: <ProtectedRoute><KioskNoticeCode kind="pin" /></ProtectedRoute> },

      // Direct routes sit outside a dashboard shell, so each brings the app theme itself (as TeamCoverPage does).
      // Direct Attendance Routes
      {
        path: 'dashboard/admin-invitations',
        element: <ProtectedRoute><ColorModeProvider><ManageMembershipsPage /></ColorModeProvider></ProtectedRoute>,
      },
      {
        // A feedback receipt has an explicit account/pharmacy target. The shared
        // workspace selector must not substitute its current pharmacy into this URL.
        path: 'dashboard/ratings',
        element: <ProtectedRoute><ColorModeProvider><ReceivedRatingsPage /></ColorModeProvider></ProtectedRoute>,
      },
      {
        path: 'dashboard/shift-reviews',
        element: <ProtectedRoute><ColorModeProvider><ShiftCompletionReviewsPage /></ColorModeProvider></ProtectedRoute>,
      },
      {
        path: 'dashboard/team-cover',
        element: <ProtectedRoute><TeamCoverPage /></ProtectedRoute>,
      },
      {
        path: 'dashboard/offer-requirements/:id',
        element: <ProtectedRoute><ColorModeProvider><OfferRequirementsPage /></ColorModeProvider></ProtectedRoute>,
      },
      {
        path: 'dashboard/attendance',
        element: (
          <ProtectedRoute>
            <ColorModeProvider><WorkerAttendancePage /></ColorModeProvider>
          </ProtectedRoute>
        ),
      },
      {
        path: 'dashboard/attendance/reviews',
        element: (
          <ProtectedRoute requiredCapability="MANAGE_ROSTER">
            <ColorModeProvider><ManagerAttendanceReviewPage /></ColorModeProvider>
          </ProtectedRoute>
        ),
      },
      // Workforce pages reached by direct URL: same dashboard shell, own guards
      {
        Component: () => (
          <ProtectedRoute>
            <SharedDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [
          { path: 'dashboard/legal-agreements', element: <LegalAgreementsPage /> },
          { path: 'dashboard/booking-reminder', element: <BookingReminderPage /> },
          { path: 'dashboard/booking-cancellations', element: <BookingCancellationsPage /> },
          { path: 'dashboard/booking-cancellations/:caseId', element: <BookingCancellationsPage /> },
          { path: 'dashboard/booking-cancellation-referral', element: <ReplacementReferralPage /> },
          { path: 'dashboard/booking-cancellation-invoice', element: <CancellationInvoicePage /> },
          { path: 'dashboard/rewards/pills', element: <PillsPage /> },
          {
            path: 'dashboard/alerts/settings',
            element: <AlertsPage /> ,
          },
          {
            path: 'dashboard/alerts',
            element: <AlertsPage /> ,
          },
          {
            path: 'dashboard/workforce/timesheets',
            element: (
              <ProtectedRoute requiredCapability="MANAGE_ROSTER">
                <TimesheetsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'dashboard/workforce/leave-balances',
            element: <ProtectedRoute><LeaveAdministrationPage /></ProtectedRoute>,
          },
          {
            path: 'dashboard/workforce/leave',
            element: (
              <ProtectedRoute requiredCapability="MANAGE_ROSTER">
                <ManagerLeavePage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'dashboard/workforce/settings',
            element: (
              <ProtectedRoute requiredAnyCapabilities={["MANAGE_STAFF", "MANAGE_ROSTER"]}>
                <WorkforceSettingsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'dashboard/my-hours',
            element: (
              <ProtectedRoute>
                <MyHoursPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'dashboard/my-leave',
            element: (
              <ProtectedRoute>
                <MyLeavePage />
              </ProtectedRoute>
            ),
          },
        ],
      },

      // Orgnization
      {
        path: 'dashboard/organization',
        Component: () => (
          <ProtectedRoute requiredRole="ORGANIZATION">
            <OrganizationDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <OrganizationOverviewPage /> },
          { path: 'overview', element: <OrganizationOverviewPage /> },
          { path: 'pills', element: <PillsPage /> },
          { path: 'invite', element: <InviteStaffPage /> },
          {
            path: 'manage-pharmacies',
            children: [
              { index: true, element: <PharmacyPage /> },
              { path: 'my-pharmacies', element: <PharmacyPage /> },
              { path: 'my-chain', element: <ChainPage /> },
              { path: 'roster', element: <RosterOwnerPage /> },
              { path: 'attendance-reviews', element: <ManagerAttendanceReviewPage /> },
            ],
          },
          { path: 'attendance-reviews', element: <ManagerAttendanceReviewPage /> },
          { path: 'post-shift', element: <PostShiftPage /> },
          { path: 'shift-center', loader: shiftCenterIndexLoader },
          { path: 'shift-center/:section', element: <OrganizationShiftCenterPage /> },
          {
            path: 'invoice',
            element: <Outlet />,
            children: [
              { index: true, element: <InvoiceManagePage /> },
              { path: 'new', element: <InvoiceGeneratePage /> },
              { path: ':id', element: <InvoiceDetailPage /> },
            ],
          },
          {
            path: 'shifts',
            children: [
              { index: true, element: <PublicShiftsPage /> },
              { path: 'public', element: <PublicShiftsPage /> },
              { path: 'community', element: <CommunityShiftsPage /> },
              { path: 'active', element: <ActiveShiftsPage /> },
              { path: 'confirmed', element: <ConfirmedShiftsPage /> },
              { path: 'history', element: <HistoryShiftsPage /> },
              { path: ':id', element: <PosterShiftDetailPage /> },

            ],
          },
          { path: 'interests', element: <TalentBoard /> },
          { path: 'learning', element: <LearningMaterialsPage /> },
          { path: 'chat', element: <ChatPage /> },
          { path: 'pharmacy-hub', element: <Navigate to="/dashboard/pharmacy-hub" replace /> },
          { path: 'calendar', element: <PharmacyCalendarPage /> },

        ],
      },

      // dashboard/pharmacy-hub (shared entry point)
      {
        path: 'dashboard/pharmacy-hub',
        Component: () => (
          <ProtectedRoute>
            <HubDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [{ index: true, element: <HubPage /> }],
      },

      // Admin 
      {
        path: 'dashboard/admin/:pharmacyId',
        Component: () => (
          <ProtectedRoute requireAdmin>
            <AdminDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <AdminOverview /> },
          { path: 'overview', element: <AdminOverview /> },
          { path: 'pills', element: <PillsPage /> },
          { path: 'manage-pharmacies', element: <AdminManagePharmaciesPage /> },
          { path: 'manage-pharmacies/my-pharmacies', element: <AdminManagePharmaciesPage /> },
          { path: 'manage-pharmacies/roster', element: <AdminRosterPage /> },
          { path: 'attendance-reviews', element: <ManagerAttendanceReviewPage /> },
          { path: 'post-shift', element: <AdminPostShiftPage /> },
          { path: 'shift-center', loader: shiftCenterIndexLoader },
          { path: 'shift-center/:section', element: <AdminShiftCenterPage /> },
          {
            path: 'invoice',
            element: <Outlet />,
            children: [
              { index: true, element: <InvoiceManagePage /> },
              { path: 'new', element: <InvoiceGeneratePage /> },
              { path: ':id', element: <InvoiceDetailPage /> },
            ],
          },
          {
            path: 'shifts',
            children: [
              { index: true, element: <AdminActiveShiftsPage /> },
              { path: 'active', element: <AdminActiveShiftsPage /> },
              { path: 'confirmed', element: <AdminConfirmedShiftsPage /> },
              { path: 'history', element: <AdminHistoryShiftsPage /> },
              { path: ':id', element: <AdminPosterShiftDetailPage /> },
            ],
          },
          { path: 'chat', element: <ChatPage /> },
          { path: 'calendar', element: <PharmacyCalendarPage delegated /> },
        ],
      },

      // standalone owner onboarding
      {
        path: 'onboarding/owner',
        element: (
          <ProtectedRoute requiredRole="OWNER">
            <OwnerOnboarding />
          </ProtectedRoute>
        ),
      },
      {
        path: 'setup/owner/onboarding',
        element: (
          <ProtectedRoute requiredRole="OWNER">
            <OwnerSetupOnboardingPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'setup/owner/pharmacies',
        element: (
          <ProtectedRoute requiredRole="OWNER">
            <OwnerSetupPharmaciesPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'onboarding/pharmacist',
        element: (
          <ProtectedRoute requiredRole="PHARMACIST">
            <PharmacistOnboardingV2Layout />
          </ProtectedRoute>
        ),
      },
      {
        path: 'onboarding/otherstaff',
        element: (
          <ProtectedRoute requiredRole="OTHER_STAFF">
            <OtherStaffOnboardingV2Layout />
          </ProtectedRoute>
        ),
      },
      {
        path: 'onboarding/explorer',
        element: (
          <ProtectedRoute requiredRole="EXPLORER">
            <ExplorerOnboardingV2Layout />
          </ProtectedRoute>
        ),
      },

      // dashboard/owner
      {
        path: 'dashboard/owner',
        Component: () => (
          <ProtectedRoute requiredRole="OWNER">
            <OwnerDashboardGate>
              <OwnerDashboardWrapper />
            </OwnerDashboardGate>
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <OwnerOverviewContainer /> },
          { path: 'overview', element: <OwnerOverviewContainer /> },
          { path: 'pills', element: <PillsPage /> },
          { path: 'onboarding', element: <OwnerOnboarding /> },
          {
            path: 'manage-pharmacies',
            children: [
              { index: true, element: <PharmacyPage /> },
              { path: 'my-pharmacies', element: <PharmacyPage /> },
              { path: 'my-chain', element: <ChainPage /> },
              { path: 'roster', element: <RosterOwnerPage /> },
              { path: 'attendance-reviews', element: <ManagerAttendanceReviewPage /> },
            ],
          },
          { path: 'attendance-reviews', element: <ManagerAttendanceReviewPage /> },
          { path: 'attendance', element: <WorkerAttendancePage /> },
          { path: 'post-shift', element: <PostShiftPage /> },
          { path: 'shift-center', loader: shiftCenterIndexLoader },
          { path: 'shift-center/:section', element: <OwnerShiftCenterPage /> },
          {
            path: 'invoice',
            element: <Outlet />,
            children: [
              { index: true, element: <InvoiceManagePage /> },
              { path: 'new', element: <InvoiceGeneratePage /> },
              { path: ':id', element: <InvoiceDetailPage /> },
            ],
          },
          {
            path: 'shifts',
            children: [
              { index: true, element: <PublicShiftsPage /> },
              { path: 'public', element: <PublicShiftsPage /> },
              { path: 'community', element: <CommunityShiftsPage /> },
              { path: 'active', element: <ActiveShiftsPage /> },
              { path: 'confirmed', element: <ConfirmedShiftsPage /> },
              { path: 'history', element: <HistoryShiftsPage /> },
              { path: ':id', element: <PosterShiftDetailPage /> },
            ],
          },
          { path: 'interests', element: <TalentBoard /> },
          { path: 'learning', element: <LearningMaterialsPage /> },
          { path: 'chat', element: <ChatPage /> },
          { path: 'pharmacy-hub', element: <Navigate to="/dashboard/pharmacy-hub" replace /> },
          { path: 'calendar', element: <PharmacyCalendarPage ownerCalendar /> },
        ],
      },

      // dashboard/pharmacist
      {
        path: 'dashboard/pharmacist',
        Component: () => (
          <ProtectedRoute requiredRole="PHARMACIST">
            <PharmacistDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <OverviewPageStaff /> },
          { path: 'overview', element: <OverviewPageStaff /> },

          // NEW: V2 onboarding (tab-per-page layout with nested routes)
          // V2 — single page with its own left-buttons + progress bar
          { path: 'onboarding', element: <PharmacistOnboardingV2Layout /> },

          {
            path: 'shifts',
            children: [
              { index: true, loader: bookingReminderLinkLoader, element: <PublicShiftsPage /> },
              { path: 'public', lazy: loadWorkerPublicShifts },
              { path: 'community', element: <CommunityShiftsPage /> },
              { path: 'confirmed', element: <MyConfirmedShiftsPage /> },
              { path: 'history', element: <MyHistoryShiftsPage /> },
              { path: ':id', element: <WorkerShiftDetailPage /> },
              { path: 'roster', element: <RosterWorkerPage /> },
            ],
          },
          { path: 'attendance', element: <WorkerAttendancePage /> },
          { path: 'availability', element: <SetAvailabilityPage /> },
          { path: 'memberships', element: <ManageMembershipsPage /> },
          {
            path: 'invoice',
            element: <Outlet />,
            children: [
              { index: true, element: <InvoiceManagePage /> },
              { path: 'new', element: <InvoiceGeneratePage /> },
              { path: ':id', element: <InvoiceDetailPage /> },
            ],
          },

          { path: 'interests', element: <TalentBoard /> },
          { path: 'learning', element: <LearningMaterialsPage /> },
          { path: 'chat', element: <ChatPage /> },
          { path: 'pharmacy-hub', element: <Navigate to="/dashboard/pharmacy-hub" replace /> },
          { path: 'calendar', element: <PharmacyCalendarPage /> },
        ],
      },

      // dashboard/OtherStaff
      {
        path: 'dashboard/otherstaff',
        Component: () => (
          <ProtectedRoute requiredRole="OTHER_STAFF">
            <OtherstaffDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <OverviewPageStaff /> },
          { path: 'overview', element: <OverviewPageStaff /> },
          { path: 'onboarding', element: <OtherStaffOnboardingV2Layout /> },
          {
            path: 'shifts',
            children: [
              { index: true, loader: bookingReminderLinkLoader, element: <PublicShiftsPage /> },
              { path: 'public', lazy: loadWorkerPublicShifts },
              { path: 'community', element: <CommunityShiftsPage /> },
              { path: 'confirmed', element: <MyConfirmedShiftsPage /> },
              { path: 'history', element: <MyHistoryShiftsPage /> },
              { path: ':id', element: <WorkerShiftDetailPage /> },
              { path: 'roster', element: <RosterWorkerPage /> },
            ],
          },
          { path: 'attendance', element: <WorkerAttendancePage /> },
          { path: 'availability', element: <SetAvailabilityPage /> },
          { path: 'memberships', element: <ManageMembershipsPage /> },
          {
            path: 'invoice',
            element: <Outlet />,
            children: [
              { index: true, element: <InvoiceManagePage /> },
              { path: 'new', element: <InvoiceGeneratePage /> },
              { path: ':id', element: <InvoiceDetailPage /> },
            ],
          },
          { path: 'interests', element: <TalentBoard /> },
          { path: 'learning', element: <LearningMaterialsPage /> },
          { path: 'chat', element: <ChatPage /> },
          { path: 'pharmacy-hub', element: <Navigate to="/dashboard/pharmacy-hub" replace /> },
          { path: 'calendar', element: <PharmacyCalendarPage /> },
        ],
      },


      // dashboard/explorer
      {
        path: 'dashboard/explorer',
        Component: () => (
          <ProtectedRoute requiredRole="EXPLORER">
            <ExplorerDashboardWrapper />
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <OverviewPageStaff /> },
          { path: 'overview', element: <OverviewPageStaff /> },
          { path: 'onboarding', element: <ExplorerOnboardingV2Layout /> },
          { path: 'memberships', element: <ManageMembershipsPage /> },
          {
            path: 'shifts',
            children: [
              { index: true, loader: bookingReminderLinkLoader, element: <PublicShiftsPage /> },
              { path: 'public', lazy: loadWorkerPublicShifts },
              { path: 'community', loader: explorerPublicBoardLoader },
              { path: 'confirmed', loader: explorerPublicBoardLoader },
              { path: 'history', loader: explorerHistoryLoader },
              { path: ':id', element: <WorkerShiftDetailPage /> },
            ],
          },
          { path: 'availability', element: <SetAvailabilityPage /> },
          { path: 'interests', element: <TalentBoard /> },
          { path: 'chat', element: <ChatPage /> },
          { path: 'learning', element: <LearningMaterialsPage /> },
          { path: 'calendar', element: <PharmacyCalendarPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

readPendingRouteLocation = () => router.state.navigation.location;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* AuthProvider must wrap RouterProvider */}
    <AuthProvider>
      <WorkspaceProvider> {/* Add this wrapper */}
        <LocalizationProvider dateAdapter={AdapterDayjs}>
          <ToastProvider>
            <React.Suspense fallback={<RouteLoadingState />}>
              <RouterProvider router={router} />
            </React.Suspense>
          </ToastProvider>
        </LocalizationProvider>
      </WorkspaceProvider> {/* Close wrapper */}
    </AuthProvider>
  </React.StrictMode>
);


