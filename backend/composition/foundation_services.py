"""Bind foundation use cases to their feature owners after model discovery.

Bindings are configuration only. Live lookup preserves the former function-local
imports' behavior when an owning operation is replaced (including test patches).
Business transactions, exception handling and callback timing stay in the caller.
"""
from functools import partial

from attendance import account_cleanup as attendance_account_cleanup
from billing import utils as billing_utils
from billing import subscription_grace, money_alerts
from billing import cancellation_eligibility, cancellation_finance
from billing import checkout_reservations
from invoicing import events as invoice_events, payment_notifications
from marketplace import public_sitemap as marketplace_sitemap
from marketplace import notification_events as marketplace_notifications
from marketplace.notification_port import configure_marketplace_notifications
from notifications.receivers import receive_booking_alert, receive_current_recipient_alert, receive_current_booking_alert, receive_financial_alert
from notifications.delivery_port import configure_alert_delivery_policy, configure_chat_delivery_policy, configure_email_delivery_policy
from notifications.content_port import configure_alert_content
from pharmacy_hub import tag_alerts
from chat import moderation, realtime
from public_hub import permissions as content_permissions, sitemap_sources as content_sitemap
from rewards import registration, services as reward_services, alerts as reward_alerts
from rewards import cancellation as reward_cancellation
from onboarding import credential_alerts
from onboarding import referee_requests
from onboarding.services import upgrade as onboarding_upgrade
from memberships.upgrade_port import ExplorerUpgradeServices, configure_explorer_upgrade_services
from onboarding.credential_scope_port import CredentialNoticeScopes, configure_credential_notice_scopes
from composition import credential_scopes
from ratings import private_blocks as rating_private_blocks
from ratings import events as rating_events
from ratings import completion_reviews
from ratings import policy as rating_policy
from ratings import reliability
from shifts.cancellation_port import CancellationServices, configure_cancellation_services
from shifts import booking_cancellation
from shifts import cancellation_notifications
from shifts.private_block_port import PrivateBlockPolicy, configure_private_block_policy
from shifts import access, assignment, cancellation, deletion, engagement, events, holidays, interest, pharmacy_changes, pricing_data
from shifts import public_sitemap as shift_sitemap
from shifts import talent_availability
from shifts import opportunity_delivery
from shifts import offer_withdrawals
from shifts import offer_requirements
from shifts import booking_notes, booking_note_alerts
from shifts import reminders, unfilled_reminders
from shifts import clashing_intents, post_lifecycle_alerts
from talent import account_cleanup, availability_review
from workforce import award_rates, award_updates, employment_lifecycle, member_removal, membership_services, permissions as workforce_permissions
from workforce.roster import team_cover
from workforce import correction_notices
from workforce import timesheet_transitions
from worker_finance import events as finance_events
from worker_finance import cancellation_invoices, cancellation_access
from worker_finance.cancellation_port import configure_cancellation_invoice_policy

from core.sitemap_port import SitemapSources, configure_sitemap_sources
from memberships.employment_port import EmploymentServices, configure_employment_services
from onboarding.feature_port import VerificationFeatures, configure_verification_features
from organizations.feature_port import PharmacyFeatures, configure_pharmacy_features
from organizations import claim_delivery
from users.feature_port import UserFeatures, configure_user_features
from talent.personal_calendar_port import configure_personal_work_calendar
from workforce import personal_calendar as workforce_personal_calendar
from talent.booking_port import TalentBookingServices, configure_talent_booking_services


def _call(module, name, *args, **kwargs):
    return getattr(module, name)(*args, **kwargs)


def _live(module, name):
    return partial(_call, module, name)


def configure_foundation_services():
    for template_name in claim_delivery.EMAIL_TEMPLATES:
        configure_email_delivery_policy(template_name, _live(claim_delivery, 'authorize_claim_email'))
    referee_requests.referee_invited.connect(receive_current_recipient_alert,
        dispatch_uid='notifications.referee_request', weak=False)
    configure_alert_content(referee_requests.KIND, _live(referee_requests, 'referee_alert_content'))
    configure_alert_delivery_policy(referee_requests.KIND, _live(referee_requests, 'authorize_referee_alert'))
    configure_alert_content(referee_requests.DECLINED_KIND, _live(referee_requests, 'decline_alert_content'))
    configure_alert_delivery_policy(referee_requests.DECLINED_KIND, _live(referee_requests, 'authorize_decline_alert'))
    for template_name in ('emails/referee_declined_candidate.html', 'emails/referee_request.html', 'emails/referee_reminder.html'):
        configure_email_delivery_policy(template_name, _live(referee_requests, 'authorize_referee_email'))
    booking_notes.booking_note_notice.connect(receive_current_recipient_alert,
        dispatch_uid='notifications.booking_note_added', weak=False)
    configure_alert_content(booking_notes.KIND, _live(booking_note_alerts, 'booking_note_content'))
    configure_alert_delivery_policy(booking_notes.KIND, _live(booking_note_alerts, 'authorize_booking_note'))
    correction_notices.correction_notice.connect(receive_current_recipient_alert,
        dispatch_uid='notifications.timesheet_correction', weak=False)
    for kind in correction_notices.KINDS:
        configure_alert_content(kind, _live(correction_notices, 'correction_notice_content'))
        configure_alert_delivery_policy(kind, _live(correction_notices, 'authorize_correction_notice'))
    configure_personal_work_calendar(_live(workforce_personal_calendar, 'own_work_calendar'))
    configure_explorer_upgrade_services(ExplorerUpgradeServices(
        upgrade_newcomer=_live(onboarding_upgrade, 'upgrade_newcomer'),
        connected_profile=_live(onboarding_upgrade, 'connected_profile'),
    ))
    events.offer_requirements_alert.connect(receive_current_booking_alert,
        dispatch_uid='notifications.offer_requirements_alert', weak=False)
    configure_alert_content(offer_requirements.KIND, _live(offer_requirements, 'requirement_alert_content'))
    configure_alert_delivery_policy(offer_requirements.KIND, _live(offer_requirements, 'authorize_requirement_alert'))
    for kind in post_lifecycle_alerts.KINDS:
        configure_alert_content(kind, _live(post_lifecycle_alerts, 'posting_alert_content'))
        configure_alert_delivery_policy(kind, _live(post_lifecycle_alerts, 'authorize_posting_alert'))
    configure_cancellation_invoice_policy(_live(booking_cancellation, 'cancellation_invoice_policy'),
        lock_scope=_live(booking_cancellation, 'lock_cancellation_invoice_scope'),
        received_ids=_live(booking_cancellation, 'cancellation_invoice_received_ids'))
    configure_cancellation_services(CancellationServices(
        qualifies_public_reliability=_live(rating_policy, 'qualifies_public_reliability'),
        request_platform_remedy=_live(cancellation_finance, 'request_platform_remedy'),
        auto_prepare_pharmacy_bundle_refund=_live(cancellation_finance, 'auto_prepare_pharmacy_bundle_refund'),
        pharmacy_bundle_refund_preview=_live(cancellation_finance, 'pharmacy_bundle_refund_preview'),
        whole_post_checkout_review_scope=_live(cancellation_finance, 'whole_post_checkout_review_scope'),
        visible_refund_payment_ids=_live(cancellation_eligibility, 'visible_refund_payment_ids'),
        prepare_cancellation_invoice=_live(cancellation_invoices, 'prepare_cancellation_invoice'),
        reliability_summary=_live(reliability, 'reliability_summary'),
        cancellation_payer_ids=_live(reward_cancellation, 'cancellation_payer_ids'),
        return_cancelled_booking_pills=_live(reward_cancellation, 'return_cancelled_booking_pills'),
        release_paid_reservations=_live(checkout_reservations, 'release_cancelled_paid_work'),
        notify_reliability_warning=_live(reliability, 'notify_reliability_warning'),
        invoice_workspace=_live(cancellation_access, 'cancellation_invoice_workspace'),
    ))
    configure_alert_delivery_policy('booking_cancellation_update', _live(booking_cancellation, 'authorize_cancellation_alert'))
    configure_alert_delivery_policy('booking_cancellation_support_due', _live(cancellation_notifications, 'authorize_support_alert'))
    configure_alert_delivery_policy('urgent_replacement_match', _live(cancellation_notifications, 'authorize_match_alert'))
    configure_alert_delivery_policy('booking_reliability_warning', _live(reliability, 'authorize_reliability_warning'))
    configure_credential_notice_scopes(CredentialNoticeScopes(
        affected_pharmacies=_live(credential_scopes, 'affected_pharmacies'),
        authorized_pharmacy_name=_live(credential_scopes, 'authorized_pharmacy_name'),
        booking_notice_scope=_live(credential_scopes, 'booking_notice_scope'),
    ))
    configure_alert_content(reward_alerts.KIND, _live(reward_alerts, 'pill_alert_content'))
    configure_alert_delivery_policy(reward_alerts.KIND, _live(reward_alerts, 'authorize_pill_alert'))
    configure_alert_content(credential_alerts.KIND, _live(credential_alerts, 'credential_alert_content'))
    configure_alert_delivery_policy(credential_alerts.KIND, _live(credential_alerts, 'authorize_credential_alert'))
    money_alerts.money_alert.connect(receive_financial_alert, dispatch_uid='notifications.billing_money_alert', weak=False)
    for kind in money_alerts.KINDS:
        configure_alert_content(kind, _live(money_alerts, 'money_alert_content'))
        configure_alert_delivery_policy(kind, _live(money_alerts, 'authorize_money_alert'))
    for kind in payment_notifications.KINDS:
        configure_alert_content(kind, _live(payment_notifications, 'invoice_payment_content'))
        configure_alert_delivery_policy(kind, _live(payment_notifications, 'authorize_invoice_payment_alert'))
    finance_events.received_payment_authorized.connect(
        _live(payment_notifications, 'authorize_received_payment'),
        dispatch_uid='invoicing.received_payment_authorized', weak=False,
    )
    finance_events.payment_recorded.connect(
        _live(payment_notifications, 'record_payment_alert'),
        dispatch_uid='invoicing.payment_recorded', weak=False,
    )
    invoice_events.payment_status_changed.connect(
        _live(payment_notifications, 'record_payment_status_alert'),
        dispatch_uid='invoicing.payment_status_changed', weak=False,
    )
    configure_alert_delivery_policy('availability_review_due', _live(availability_review, 'authorize_review_alert'))
    configure_alert_content(employment_lifecycle.KIND, _live(employment_lifecycle, 'expiry_alert_content'))
    configure_alert_delivery_policy(employment_lifecycle.KIND, _live(employment_lifecycle, 'authorize_expiry_alert'))
    configure_alert_delivery_policy(completion_reviews.KIND, _live(completion_reviews, 'authorize_completion_alert'))
    configure_alert_content(completion_reviews.KIND, _live(completion_reviews, 'completion_alert_content'))
    configure_alert_content(award_updates.KIND, _live(award_updates, 'award_update_alert_content'))
    configure_alert_delivery_policy(award_updates.KIND, _live(award_updates, 'authorize_award_update_alert'))
    configure_marketplace_notifications(_live(marketplace_notifications, 'record_marketplace_update'))
    for kind in marketplace_notifications.KINDS:
        configure_alert_content(kind, _live(marketplace_notifications, 'marketplace_alert_content'))
        configure_alert_delivery_policy(kind, _live(marketplace_notifications, 'authorize_marketplace_alert'))
    for kind in ('roster_cover_invited', 'roster_cover_responded'):
        configure_alert_delivery_policy(kind, _live(team_cover, 'authorize_cover_alert'))
    configure_alert_content('offer_withdrawn', _live(offer_withdrawals, 'withdrawal_alert_content'))
    configure_alert_delivery_policy('offer_withdrawn', _live(offer_withdrawals, 'authorize_withdrawal_alert'))
    configure_alert_content(unfilled_reminders.KIND, _live(unfilled_reminders, 'unfilled_alert_content'))
    configure_alert_delivery_policy(unfilled_reminders.KIND, _live(unfilled_reminders, 'authorize_unfilled_alert'))
    booking_reminder_policy = _live(reminders, 'authorize_booking_reminder')
    for kind in reminders.KINDS:
        configure_alert_delivery_policy(kind, booking_reminder_policy,
            dispatch_policy=partial(booking_reminder_policy, dispatch=True))
    configure_alert_content(clashing_intents.KIND, _live(clashing_intents, 'closure_alert_content'))
    configure_alert_delivery_policy(clashing_intents.KIND, _live(clashing_intents, 'authorize_closure_alert'))
    configure_private_block_policy(PrivateBlockPolicy(
        blocked_pharmacy_ids=_live(rating_private_blocks, 'blocked_pharmacy_ids'),
        blocked_worker_ids=_live(rating_private_blocks, 'blocked_worker_ids'),
        is_worker_blocked=_live(rating_private_blocks, 'is_worker_blocked'),
    ))
    configure_alert_delivery_policy('hub_tag', _live(tag_alerts, 'authorize_tag_alert'))
    configure_chat_delivery_policy(
        lambda conversation_id, user_id: realtime.authorized_participant(conversation_id, user_id) is not None,
    )
    configure_alert_delivery_policy('chat_report_created', _live(moderation, 'authorize_report_alert'))
    configure_alert_delivery_policy('chat_report_assigned', _live(moderation, 'authorize_report_alert'))
    configure_alert_delivery_policy('subscription_payment_failed', _live(subscription_grace, 'authorize_renewal_alert'))
    configure_alert_delivery_policy('subscription_grace_ended', _live(subscription_grace, 'authorize_renewal_alert'))
    for template_name in ('emails/shift_posted.html', 'emails/shift_availability_match.html'):
        configure_email_delivery_policy(template_name, _live(opportunity_delivery, 'authorize_opportunity_email'))
    configure_email_delivery_policy('emails/shift_updated.html', _live(opportunity_delivery, 'authorize_shift_update_email'))
    configure_alert_delivery_policy('public_shift_availability_match',
                                    _live(opportunity_delivery, 'authorize_public_availability_alert'))
    configure_alert_content(opportunity_delivery.MEMBER_WIDENING_ALERT,
                            _live(opportunity_delivery, 'member_widening_alert_content'))
    configure_alert_delivery_policy(opportunity_delivery.MEMBER_WIDENING_ALERT,
                                    _live(opportunity_delivery, 'authorize_member_widening_alert'))
    events.booking_alert.connect(
        receive_booking_alert, dispatch_uid='notifications.booking_alert', weak=False,
    )
    rating_events.rating_alert.connect(
        receive_booking_alert, dispatch_uid='notifications.rating_alert', weak=False,
    )
    configure_talent_booking_services(TalentBookingServices(
        lock_public_shift_for_manager=_live(assignment, 'lock_public_shift_for_manager'),
        offer_shift=_live(assignment, 'offer_shift'),
        available_talent_ids=_live(talent_availability, 'available_talent_ids'),
    ))
    configure_user_features(UserFeatures(
        is_billing_active=_live(billing_utils, 'is_billing_active'),
        is_in_free_trial=_live(billing_utils, 'is_in_free_trial'),
        content_capabilities=_live(content_permissions, 'capabilities'),
        member_hubs=_live(content_permissions, 'member_hubs'),
        claim_signup_referral=_live(registration, 'claim_signup_referral'),
        delete_talent_posts=_live(account_cleanup, 'delete_user_posts'),
        delete_private_shift_evidence=_live(attendance_account_cleanup, 'delete_private_shift_evidence'),
    ))
    configure_pharmacy_features(PharmacyFeatures(
        full_day_public_holidays=_live(holidays, 'full_day_public_holidays'),
        part_day_public_holidays=_live(holidays, 'part_day_public_holidays'),
        holiday_calendar_status=_live(holidays, 'holiday_calendar_status'),
        region_details=_live(holidays, 'region_details'),
        pricing_data_error=lambda: pricing_data.PricingDataError,
        can_manage_roster_pharmacy=_live(workforce_permissions, 'can_manage_roster_pharmacy'),
        protect_pharmacy_shift_deletion=_live(deletion, 'protect_pharmacy_shift_deletion'),
        pharmacy_booking_impact=_live(pharmacy_changes, 'pharmacy_booking_impact'),
        preserve_pharmacy_bookings=_live(pharmacy_changes, 'preserve_pharmacy_bookings'),
        lock_pharmacy_booking_scope=_live(deletion, 'lock_pharmacy_booking_scope'),
        payroll_activation_preflight=_live(timesheet_transitions, 'require_payroll_activation_preflight'),
    ))
    configure_employment_services(EmploymentServices(
        worker_payment_profile_status=_live(engagement, 'worker_payment_profile_status'),
        create_engagement=_live(membership_services, 'create_engagement'),
        latest_engagement=_live(membership_services, 'latest_engagement'),
        classification_options=_live(award_rates, 'classification_options'),
        resolve_award_schedule=_live(award_rates, 'resolve_award_schedule'),
        future_confirmed_bookings=_live(pharmacy_changes, 'pharmacy_booking_impact'),
        membership_removal_impact=_live(member_removal, 'membership_removal_impact'),
        end_open_employment_engagements=_live(member_removal, 'end_open_employment_engagements'),
    ))
    configure_verification_features(VerificationFeatures(
        shift_refusal_type=lambda: access.ShiftActionRefused,
        is_shift_pharmacy_employee=_live(interest, 'is_shift_pharmacy_employee'),
        require_shift_booking_onboarding=_live(interest, 'require_shift_booking_onboarding'),
        cancel_upcoming_assignments=_live(cancellation, 'cancel_upcoming_assignments'),
        announce_bookings=_live(cancellation, 'announce_bookings'),
        award_verified_referrals=_live(reward_services, 'award_verified_referrals_for_user'),
        remove_newcomer_posts=_live(account_cleanup, 'remove_newcomer_posts'),
    ))
    configure_sitemap_sources(SitemapSources(
        active_public_shifts=_live(shift_sitemap, 'active_public_shifts'),
        content_urls=_live(content_sitemap, 'content_urls'),
        marketplace_urls=_live(marketplace_sitemap, 'listing_urls'),
    ))
