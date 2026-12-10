#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

run_id="${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}"
backend_image="chemisttasker-qa-backend:${run_id}"
qa_network="chemisttasker-qa-${run_id}"
pg_container="chemisttasker-qa-postgres-${run_id}"

cleanup() {
  docker rm -f "$pg_container" >/dev/null 2>&1 || true
  docker network rm "$qa_network" >/dev/null 2>&1 || true
  docker image rm "$backend_image" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "== JavaScript / TypeScript QA =="
docker run --rm   -v "$ROOT_DIR:/src:ro"   -e CI=1   -e SHARED_CORE_AUDIT_BASE   node:22-bookworm   bash -lc '
    set -euo pipefail
    cp -a /src /work
    cd /work
    node --test scripts/audit-shared-core-boundary.test.mjs scripts/resolve-staging-qa-base.test.mjs

    cd shared-core
    npm ci
    npm run typecheck
    npm run test:ci
    npm run build
    mkdir -p ../.qa-artifacts
    npm pack --pack-destination ../.qa-artifacts

    cd ../frontend_web
    npm ci
    npm install --no-save --package-lock=false --ignore-scripts ../.qa-artifacts/chemisttasker-shared-core-1.1.1.tgz
    # The web cohort exercises Next redirects with its real locked runtime.
    cd landing_next
    npm ci
    npm install --no-save --package-lock=false --ignore-scripts ../../.qa-artifacts/chemisttasker-shared-core-1.1.1.tgz
    cd ..
    npx tsc -p tsconfig.app.json --noEmit
    # Match the executable web cohort in Shared Core Consolidation.
    node --test \
      scripts/account-lifecycle.test.mjs \
      src/features/cancellations/cancellations.test.mjs \
      src/features/cancellations/routes.test.mjs \
      landing_next/shared/referees/referees.test.mjs \
      landing_next/shared/publicNewcomerBoard.test.mjs \
      landing_next/shared/explorerLearning.test.mjs \
      scripts/explorer-invitation-consent.test.mjs \
      scripts/shared-shift-audience.test.mjs \
      scripts/personal-calendar-busy.test.mjs \
      scripts/auth-flow.test.mjs \
      scripts/legal-agreements.test.mjs \
      scripts/ws-url.test.mjs \
      src/pages/ShareQrPage.test.mjs \
      src/pages/attendance/KioskEvidenceReview.test.mjs \
      src/pages/attendance/KioskPairingDialog.test.mjs \
      src/pages/attendance/KioskDoubleClock.test.mjs \
      src/pages/attendance/WorkerDoubleClock.test.mjs \
      src/pages/attendance/WorkerAttendancePinGuidance.test.mjs \
      src/pages/attendance/KioskLocumGuidance.test.mjs \
      src/pages/attendance/ManagerLocumReview.test.mjs \
      src/pages/attendance/WorkerCoverTerms.test.mjs \
      src/features/ratings/ShiftCompletionReviewsPage.test.mjs \
      src/pages/dashboard/sidebar/ActiveShiftsPage/utils/m5Audience.test.mjs \
      src/pages/dashboard/sidebar/ActiveShiftsPage/utils/candidateCivilDates.test.mjs \
      src/features/shifts/postLifecycle.test.mjs \
      src/features/booking-notes/bookingNotes.test.mjs \
      src/pages/marketplaceAlerts.test.mjs \
      src/features/workforce/TimesheetRosteredRecoveryDialog.test.mjs \
      scripts/post-shift-time-validation.test.mjs \
      scripts/talent-storage.test.mjs \
      shared/postShift/m4CalendarPreview.test.mjs \
      shared/postShift/PrivatePostingDrafts.test.mjs \
      shared/postShift/m4CalendarTimezoneIsolation.test.mjs \
      shared/postShift/useShiftDescriptionTemplate.test.mjs \
      src/pages/dashboard/sidebar/WorkerShiftDetailPage.test.mjs \
      src/layouts/m4TopBarAccountRace.test.mjs \
      src/pages/attendance/m4Correction.test.mjs \
      src/pages/dashboard/shiftCenter/m4Explorer.test.mjs \
      src/pages/dashboard/shiftCenter/BookingOutcomes.test.mjs \
      src/pages/m4PublicDiscovery.test.mjs \
      src/pages/finance/m4Finance.test.mjs \
      src/pages/finance/m4WorksheetDownload.test.mjs \
      src/features/offers/offerRequirements.test.mjs \
      src/features/workforce/myHoursHistory.test.mjs \
      src/pages/finance/invoiceReminders.test.mjs \
      src/pages/dashboard/sidebar/owner/subscriptionGrace.test.mjs \
      src/pages/dashboard/sidebar/owner/subscriptionCancellation.test.mjs \
      src/pages/dashboard/sidebar/owner/organizationBillingScope.test.mjs \
      scripts/post-shift-window.test.mjs \
      scripts/manager-leave-staffing.test.mjs \
      scripts/roster-cover-actions.test.mjs
    VITE_API_URL=http://127.0.0.1:8000 VITE_API_BASE_URL=http://127.0.0.1:8000 npx vite build

    cd landing_next
    npm run typecheck
    node --test \
      lib/api-root.test.mjs \
      migrated/components/accessRequest.test.mjs \
      lib/public-route-contract.test.mjs \
      shared/mobile-store-links.test.mjs \
      features/marketplace/relistCancellation.test.mjs \
      features/marketplace/agreementTerms.test.mjs \
      features/marketplace/catalogueProposals.test.mjs \
      features/marketplace/m4Review.test.mjs \
      features/marketplace/receivingTransfers.test.mjs \
      app/hubs/m4Community.test.mjs \
      lib/platform-proxy.test.mjs
    npm run build

    cd ../../frontend_mobile
    npm ci
    npm install --no-save --package-lock=false --ignore-scripts ../.qa-artifacts/chemisttasker-shared-core-1.1.1.tgz
    npm run lint
    npx tsc --noEmit
    # Includes actual web/native continuation controls and account-scope races.
    node --test \
      scripts/booking-cancellations.test.cjs \
      roles/shared/shifts/publicShiftRoute.test.mjs \
      features/referees/referees.test.cjs \
      scripts/referee-notification-routing.test.cjs \
      app/kiosk-link.test.mjs \
      scripts/personal-calendar*.test.cjs \
      scripts/color-scheme.test.cjs \
      scripts/dark-control-contrast.test.cjs \
      scripts/no-raw-hex-colours.test.cjs \
      scripts/location-attendance.test.cjs \
      scripts/profile-qr*.test.cjs \
      scripts/legacy-interests-routing.test.cjs \
      scripts/membership-review-scope.test.cjs \
      scripts/standalone-leave-administration.test.cjs \
      scripts/leave-pending-web.test.cjs \
      scripts/leave-pending-native.test.cjs \
      scripts/leave-pay-treatment.test.cjs \
      scripts/leave-balance-presentation.test.cjs \
      scripts/posting-purchase-clients.test.cjs \
      scripts/workforce-request-isolation.test.cjs \
      scripts/roster-outside-cover.test.cjs \
      scripts/roster-hours-warning.test.cjs \
      scripts/m4-attendance.test.cjs \
      scripts/my-roster-global-scope.test.cjs \
      utils/authReturnRoute.test.mjs \
      scripts/contact-navigation.test.cjs \
      scripts/auth-root-shared-aliases.test.cjs \
      scripts/explorer-finance-access.test.cjs \
      scripts/shift-board-timezone.test.cjs \
      scripts/m5-board-counter-offer.test.cjs \
      scripts/admin-workspace-refresh.test.cjs \
      scripts/calendar-request-budget.test.cjs \
      scripts/calendar-operations.test.cjs \
      scripts/attendance-double-clock.test.cjs \
      scripts/planned-breaks.test.cjs \
      scripts/attendance-pin-guidance.test.cjs \
      scripts/invoice-generation.test.cjs \
      scripts/native-file-bytes.test.cjs \
      scripts/transport-session.test.cjs \
      scripts/m4-finance.test.cjs \
      scripts/invoice-pdf-auth.test.cjs \
      scripts/finance-revision-history.test.cjs \
      scripts/marketplace-parity.test.cjs \
      scripts/marketplace-terms.test.cjs \
      scripts/ethical-scope.test.cjs \
      features/parity/marketplaceBrowseModel.test.mjs \
      features/support/contactModel.test.mjs \
      scripts/worker-roster-ack.test.cjs \
      scripts/timesheet-workspace-scope.test.cjs \
      roles/shared/timesheets/timesheetDetailPolicy.test.mjs \
      roles/shared/timesheets/timesheetDetailRoutes.test.mjs \
      roles/shared/timesheets/timesheetAdjustmentPolicy.test.mjs \
      roles/shared/messages/messageHistory.test.mjs \
      roles/shared/messages/messageHistoryRoutes.test.mjs \
      scripts/chat-attachment-auth.test.cjs \
      roles/shared/chat/pharmacyChats.test.mjs \
      roles/explorer/explorerHomeModel.test.mjs \
      roles/explorer/explorerDashboardRoutes.test.mjs \
      roles/explorer/explorerHomeAndLearning.test.cjs \
      roles/pharmacist/learningSearch.test.mjs \
      features/parity/attendanceLocum.test.mjs \
      features/parity/attendanceCoverTerms.test.mjs \
      roles/shared/pharmacies/membershipApi.test.mjs \
      roles/shared/pharmacies/organizationClaims.test.mjs \
      roles/shared/calendar/calendarScope.test.mjs \
      roles/shared/availability/availabilityModel.test.mjs \
      roles/shared/shifts/activeShifts.test.mjs \
      roles/shared/shifts/confirmedPayroll.test.mjs \
      roles/shared/shifts/workerShiftPermissions.test.mjs \
      roles/shared/memberships/magicApply.test.mjs \
      scripts/member-removal-review.test.cjs \
      scripts/employment-lifecycle.test.cjs \
      scripts/applicant-pagination.test.cjs \
      scripts/shift-board-next24.test.cjs \
      scripts/offer-overlap-warning.test.cjs \
      scripts/marketplace-relist.test.cjs \
      scripts/marketplace-agreement.test.cjs \
      scripts/marketplace-notifications.test.cjs \
      scripts/catalogue-proposals.test.cjs \
      scripts/team-cover-notification-routing.test.cjs \
      scripts/marketplace-price.test.cjs \
      scripts/marketplace-transfers.test.cjs \
      scripts/receipt-session-race.test.cjs \
      scripts/m5-post-shift.test.cjs \
      features/parity/marketplaceReviewAccountRace.test.mjs \
      features/parity/marketplaceReviewSubmission.test.mjs \
      scripts/m4-marketplace-step-races.test.cjs \
      roles/shared/shifts/PostShiftScreen.patterns.test.mjs \
      roles/shared/shifts/PrivatePostingDrafts.fresh.test.mjs \
      roles/shared/shifts/PostingPatterns.component.test.mjs \
      roles/shared/shifts/PostShiftScreen.replay.test.mjs \
      roles/shared/shifts/ShiftsBoard/hooks/useCounterOffers.replay.test.mjs \
      features/parity/marketplaceReplay.test.mjs \
      scripts/public-hub-browser-handoff.test.cjs \
      scripts/m4-public-hubs.test.cjs \
      scripts/hub-context-recovery.test.cjs \
      features/explore/webLinks.test.mjs \
      utils/notificationHubRouting.test.mjs \
      scripts/received-ratings.test.cjs \
      features/nextShift/offlineShiftMarkers.test.mjs \
      features/nextShift/offlineActions.test.mjs \
      scripts/offline-banner.test.cjs \
      scripts/brand-status-strip.test.cjs \
      scripts/gm01-auth-clients.test.cjs \
      scripts/auth-startup.test.cjs scripts/login-biometric-prompt.test.cjs \
      scripts/availability-unsaved-guard.test.cjs \
      scripts/availability-delete-confirmation.test.cjs \
      scripts/billing-notification-routing.test.cjs \
      scripts/m4-notifications.test.cjs \
      scripts/pharmacy-worker-block.test.cjs \
      scripts/m5-active-shifts.test.cjs \
      scripts/m5-assigned-boards.test.cjs \
      scripts/m6-posting-fee-preview.test.cjs \
      scripts/m5-post-shift-components.test.cjs \
      features/nextShift/nextShiftModel.test.mjs \
      features/nextShift/offlineConfirmedShifts.test.mjs \
      features/share/shareCode.test.mjs \
      utils/appLock.test.mjs \
      scripts/mobile-settings.test.cjs \
      scripts/notification-push-preferences.test.cjs \
      scripts/saved-contact-sync.test.cjs \
      scripts/app-lock-settings.test.cjs \
      scripts/next-shifts-access.test.cjs \
      scripts/public-worker-qr.test.cjs \
      scripts/public-articles.test.cjs \
      scripts/public-community.test.cjs \
      scripts/w8-legal-and-editorial.test.cjs \
      scripts/parity-p2-navigation.test.cjs \
      scripts/parity-p2-qr.test.cjs \
      scripts/parity-p2-roster.test.cjs

    cd ..
    node scripts/audit-shared-core-boundary.mjs --strict
    node scripts/audit-architecture-boundaries.mjs
  '

echo "== Backend QA =="
# Dockerfile COPY directives refer to both backend/ and shared-core/.
docker build -f backend/Dockerfile -t "$backend_image" .

common_env=(
  -e WAIT_FOR_REDIS=0
  -e RUN_MIGRATIONS=0
  -e COLLECT_STATIC=0
  -e SECRET_KEY=qa-only-secret-key
  -e ADMIN_URL=admin/
  -e EMAIL_HOST_USER=qa@example.test
  -e EMAIL_HOST_PASSWORD=qa-placeholder
  -e DEFAULT_FROM_EMAIL=qa@example.test
  -e RECAPTCHA_SECRET_KEY=qa-placeholder
  -e AZURE_OCR_ENDPOINT=https://example.test
  -e AZURE_OCR_KEY=qa-placeholder
  -e SCRAPINGBEE_API_KEY=qa-placeholder
  -e MOBILEMESSAGE_USERNAME=qa-placeholder
  -e MOBILEMESSAGE_PASSWORD=qa-placeholder
  -e MOBILEMESSAGE_SENDER=ChemistTasker
)

backend_run() {
  # Architecture contracts read the checked-in review ledgers beside /app.
  docker run --rm -v "$ROOT_DIR/docs:/docs:ro" \
    -v "$ROOT_DIR/frontend_mobile/.maestro:/frontend_mobile/.maestro:ro" \
    "${common_env[@]}" "$backend_image" "$@"
}

backend_run python manage.py check --settings=core.contract_test_settings
backend_run python manage.py test core.test_asgi_deadlock --settings=core.contract_test_settings
backend_run python manage.py makemigrations --check --dry-run --settings=core.contract_test_settings
backend_run python manage.py test billing.test_locum_subscription_pricing billing.test_recruitment_policy billing.test_recruitment_access billing.test_recruitment_fulfillment billing.test_recruitment_replay_review users.tests users.test_task_dispatch_boundary users.test_membership_read_boundary users.test_organization_boundary billing.tests billing.test_posting_purchases billing.test_posting_purchase_lifecycle billing.test_posting_purchase_recovery billing.test_cancellation_policy_evidence shifts.test_operational_outages billing.test_checkout_reservations --settings=core.contract_test_settings
backend_run python manage.py test shifts.test_dependency_boundary core.test_task_dispatch_registration core.test_task_contracts --settings=core.contract_test_settings
backend_run python manage.py test chat.test_api.ChatAttachmentTests core.test_client_profile_api_composition core.test_serializer_values_boundary core.test_encrypted_field_boundary core.test_runtime_ownership_cleanup core.test_serializer_runtime_boundary users.test_cross_client_authority_contract users.test_worker_organization_boundary --settings=core.contract_test_settings
# organizations discovers both public-posting policy modules; its concurrency
# companion requires the actual PostgreSQL row-lock cohort below.
backend_run python manage.py test organizations memberships client_profile.test_admin_invitations client_profile.test_characterization_chains client_profile.test_characterization_claims --settings=core.contract_test_settings
# Explicitly execute the follow-up contract modules; users.tests alone does not
# discover users/test_current_user_newcomer_contract.py or shifts listing contracts.
backend_run python manage.py test users.test_current_user_newcomer_contract shifts.test_shift_listing_contract.AssignedProfileTests --settings=core.contract_test_settings
backend_run python manage.py test marketplace.tests ethical_marketplace.tests --settings=core.contract_test_settings
backend_run python manage.py test public_hub.tests --settings=public_hub.test_settings
backend_run python manage.py test client_profile.test_membership_application_integrity invoicing.test_integrity worker_finance.test_preview_source worker_finance.test_error_privacy invoicing.test_smtp_protocol core.test_invoice_acceptance_fixture testing.test_package_c_native_fixture testing.test_referee_acceptance_fixture testing.test_native_engine_fixture --settings=core.contract_test_settings
backend_run python manage.py test shifts.test_locum_commercial_rates shifts.test_recruitment_terms shifts.test_post_lifecycle shifts.test_post_lifecycle_producers shifts.test_booking_notes shifts.test_booking_reminders shifts.test_booking_reminder_dispatch --settings=core.contract_test_settings
backend_run python manage.py test shifts.test_posting_copy shifts.test_posting_templates --settings=core.contract_test_settings
backend_run python manage.py test billing.test_posted_booking_policy client_profile.tests core.test_serializer_decomposition notifications.test_alert_foundation notifications.test_delivery_isolation onboarding.test_ahpra_access onboarding.test_review3_fixes talent.test_availability_api --settings=core.contract_test_settings
# workforce.tests discovers leave administration, standalone authority, accrual
# jobs and receipt identity; real PostgreSQL companions remain mandatory below.
backend_run python manage.py test workforce.tests worker_finance.tests --settings=core.contract_test_settings
backend_run python manage.py test worker_finance.tests --settings=worker_finance.tests.settings

echo "== PostgreSQL migration / concurrency QA =="
# GitHub Actions provides the healthy PostgreSQL service on localhost.
# Backend tests stay containerised; host networking lets that container use
# the same proven database service as the canonical consolidation workflow.
docker run --rm \
  --network host \
  "${common_env[@]}" \
  -e USE_PROD_DB=False \
  -e LOCAL_DB_NAME=chemisttasker_ci \
  -e LOCAL_DB_USER=postgres \
  -e LOCAL_DB_PASSWORD=postgres \
  -e LOCAL_DB_HOST=127.0.0.1 \
  -e LOCAL_DB_PORT=5432 \
  "$backend_image" \
  python manage.py migrate --noinput --settings=core.postgres_test_settings

docker run --rm \
  --network host \
  -v "$ROOT_DIR/scripts:/scripts:ro" \
  -v "$ROOT_DIR/frontend_mobile/.maestro:/frontend_mobile/.maestro:ro" \
  "${common_env[@]}" \
  -e USE_PROD_DB=False \
  -e LOCAL_DB_NAME=chemisttasker_ci \
  -e LOCAL_DB_USER=postgres \
  -e LOCAL_DB_PASSWORD=postgres \
  -e LOCAL_DB_HOST=127.0.0.1 \
  -e LOCAL_DB_PORT=5432 \
  "$backend_image" \
  python manage.py test \
    billing.test_locum_subscription_pricing \
    billing.test_locum_pricing_postgres \
    billing.test_recruitment_policy \
    billing.test_recruitment_postgres \
    billing.test_recruitment_access \
    billing.test_recruitment_fulfillment billing.test_recruitment_replay_review \
    shifts.test_locum_commercial_rates \
    shifts.test_recruitment_terms \
    organizations.test_publication_policy \
    organizations.test_publication_policy_postgres \
    workforce.tests.test_leave_administration \
    workforce.tests.test_leave_administration_postgres \
    workforce.tests.test_standalone_leave \
    workforce.tests.test_standalone_leave_postgres \
    workforce.tests.test_leave_accrual_jobs \
    workforce.tests.test_leave_receipt_identity \
    workforce.tests.test_leave_corrections \
    workforce.tests.test_leave_corrections_postgres \
    workforce.tests.test_leave_dated_hours \
    billing.test_posting_purchases \
    billing.test_posting_purchase_lifecycle \
    billing.test_posting_purchase_recovery \
    billing.test_posting_purchases_postgres \
    billing.test_posting_purchase_recovery_postgres \
    workforce.tests.test_leave_balances \
    workforce.tests.test_leave_balances_postgres \
    billing.test_cancellation_finance \
    core.test_referee_log_privacy \
    core.test_recovery_package_c \
    core.test_recovery_engines \
    testing.test_package_c_native_fixture \
    testing.test_native_profile_qr_fixture \
    testing.test_native_location_fixture \
    worker_finance.test_error_privacy \
    organizations.test_proprietor_verification \
    users.test_email_log_privacy \
    organizations.test_explorer_authority_inventory \
    organizations.test_claim_foundation_postgres \
    organizations.test_claim_creation_postgres \
    shifts.test_cancellation_accepted_breaks \
    shifts.test_cancellation_replacements \
    billing.test_booking_cancellation_consent \
    memberships.test_account_lifecycle_fences \
    memberships.test_profile_qr \
    memberships.test_profile_qr_postgres \
    memberships.test_profile_qr_approval_freshness_postgres \
    attendance.test_location_attendance \
    attendance.test_location_attendance_postgres \
    onboarding.test_account_erasure_fences \
    onboarding.test_admin_erasure_postgres \
    onboarding.test_referee_requests \
    onboarding.test_referee_recipient_postgres \
    onboarding.test_provider_configuration \
    onboarding.test_ahpra_provider_lifecycle \
    onboarding.test_ahpra_server_providers \
    onboarding.test_ahpra_server_postgres \
    onboarding.test_ahpra_provider_handover \
    onboarding.test_role_tabs_contract \
    onboarding.test_tab_capabilities_contract \
    onboarding.test_profile_draft_postgres \
    organizations.test_claim_delivery \
    organizations.test_claim_delivery_postgres \
    organizations.test_authority_mutation_postgres \
    organizations.test_admin_authority \
    organizations.test_admin_authority_postgres \
    organizations.test_foundation_admin \
    organizations.test_foundation_admin_postgres \
    organizations.test_org_admin_api_postgres \
    organizations.test_explorer_runtime_authority \
    shifts.test_account_intents \
    shifts.test_booking_cancellation \
    shifts.test_booking_cancellation_postgres \
    shifts.test_cancellation_admin \
    shifts.test_cancellation_admin_routes \
    shifts.test_offer_pay_review \
    shifts.test_cancellation_referrals \
    shifts.test_public_sitemap \
    shifts.test_public_newcomer_board \
    shifts.test_worker_cancellation_approval \
    support.test_domain_admin \
    support.test_domain_admin_routes \
    support.test_domain_history \
    support.test_domain_history_postgres \
    users.test_account_lifecycle \
    users.test_contact_erasure \
    users.test_composed_account_erasure \
    users.test_private_write_erasure_postgres \
    notifications.test_account_erasure_postgres \
    users.test_calendar_logout \
    worker_finance.test_cancellation_access \
    core.test_package_c_composition \
    shifts.test_post_lifecycle \
    shifts.test_post_lifecycle_producers \
    shifts.test_booking_notes \
    workforce.tests.test_leave_pay_treatment \
    shifts.test_post_lifecycle_postgres \
    shifts.test_booking_notes_postgres \
    workforce.tests.test_leave_pay_treatment_postgres \
    workforce.tests.test_leave_roster_concurrency \
    workforce.tests.test_roster_escalation_lock \
    workforce.tests.test_rostered_corrections \
    workforce.tests.test_roster_hours_comparison \
    shifts.test_offer_requirements \
    workforce.tests.test_correction_context \
    workforce.tests.test_correction_context_postgres \
    workforce.tests.test_planned_breaks \
    attendance.test_break_kind \
    billing.test_money_alerts \
    shifts.test_credential_alerts \
    onboarding.test_credential_alerts \
    rewards.test_ledger_alerts \
    workforce.tests.test_award_updates \
    ratings.test_completion_reviews \
    workforce.tests.test_member_removal \
    workforce.tests.test_cover_vacancies \
    shifts.test_clashing_intents \
    shifts.test_unfilled_reminders \
    shifts.test_booking_reminders \
    shifts.test_booking_reminder_dispatch \
    shifts.test_next_24_hours \
    shifts.test_applicant_ordering \
    talent.test_availability_review \
    talent.test_availability_dates_off \
    talent.test_pharmacy_unavailability \
    attendance.test_clock_out_notes \
    attendance.test_rostered_corrections \
    workforce.tests.test_employment_lifecycle \
    workforce.tests.test_worker_request_timing \
    workforce.tests.test_rostered_recovery \
    workforce.tests.test_team_cover \
    workforce.tests.test_team_cover_alert_delivery \
    marketplace.test_catalogue_proposals \
    marketplace.test_notification_producers \
    marketplace.test_relist \
    testing.test_marketplace_acceptance_fixture \
    marketplace.test_agreement_terms \
    marketplace.test_current_trade_policy \
    team_calendar \
    shifts.test_offer_withdrawals \
    shifts.test_withdrawal_checkout \
    shifts.test_offer_withdrawals_postgres \
    shifts.test_posting_drafts_postgres \
    shifts.test_agreement_delivery_postgres \
    shifts.test_agreements \
    notifications.test_rating_receipt_navigation \
    marketplace.test_owner_publication \
    marketplace.test_receiving_manager \
    users.test_legal_agreements \
    users.test_access_requests \
    shifts.test_posting_drafts \
    shifts.test_posting_copy \
    shifts.test_posting_templates \
    ratings.test_notifications \
    client_profile.test_postgres_concurrency \
    ratings.test_private_blocks \
    testing.test_ratings_acceptance_fixture \
    ratings.test_private_block_cover \
    shifts.test_owner_worker_offers \
    shifts.test_opportunity_delivery \
    billing.test_fulfillment_fee_postgres \
    billing.test_platform_invoices_postgres \
    billing.test_subscription_purchase_postgres \
    billing.test_subscription_grace_postgres \
    billing.test_subscription_cancellation_postgres \
    attendance.test_offline_evidence_postgres \
    attendance.test_offline_extension \
    rewards.test_rewards \
    billing.test_pr201_finance_pg \
    billing.test_checkout_reservations_postgres \
    worker_finance.test_preview_source \
    ethical_marketplace.test_pr201_b31_pg \
    marketplace.tests \
    marketplace.test_pr201_b24_b25 \
    marketplace.test_m4_submission \
    attendance.test_approval_locking \
    attendance.test_kiosk_pairing \
    attendance.test_kiosk_review \
    attendance.test_clock_locking \
    attendance.test_pin_eligibility \
    attendance.test_unbooked_locum_cover \
    attendance.test_cover_terms_acceptance \
    attendance.test_cover_terms_concurrency \
    attendance.test_cover_terms_review \
    invoicing.test_payment_notifications \
    invoicing.test_payment_notifications_postgres \
    invoicing.test_assignment_terms_postgres \
    invoicing.test_delivery_postgres \
    invoicing.test_serializer_runtime \
    worker_finance.test_reminders \
    workforce.tests.test_leave_staffing \
    workforce.tests.test_cover_terms_authority \
    workforce.tests.test_locum_approval_gate \
    attendance_tests.test_double_clock_guard \
    onboarding.test_verification_transitions \
    shifts.test_shift_actions_contract \
    shifts.test_offer_terms_version_postgres \
    shifts.test_m5_posting_scope \
    shifts.test_posting_date_window \
    workforce.tests.test_sibling_posting_window \
    workforce.tests.test_publication_contract \
    workforce.tests.test_roster_slot_concurrency \
    workforce.tests.test_payroll_export \
    workforce.tests.test_timesheets \
    workforce.tests.test_timesheet_state_machine \
    workforce.tests.test_payroll_activation_locking \
    workforce.tests.test_assignment_freeze \
    workforce.tests.test_assignment_freeze_postgres \
    client_profile.test_membership_application_integrity.DeferredPayrollActivationTests \
    talent.test_pitch_idempotency \
    shifts.test_submission_replay \
    shifts.test_submission_replay_postgres \
    client_profile.test_shift_submission_receipt \
    marketplace.test_replay \
    --settings=core.postgres_test_settings

echo "== Tauri / Rust QA =="
docker run --rm   -v "$ROOT_DIR:/src:ro"   rust:1-bookworm   bash -lc '
    set -euo pipefail
    apt-get update
    apt-get install -y --no-install-recommends       build-essential       libayatana-appindicator3-dev       libgtk-3-dev       librsvg2-dev       libssl-dev       libwebkit2gtk-4.1-dev       libxdo-dev       patchelf
    cp -a /src/frontend_web/src-tauri /work
    cd /work
    CARGO_TARGET_DIR=/tmp/chemisttasker-cargo-target /usr/local/cargo/bin/cargo test --locked
  '

echo "QA_SUITE=PASS"
