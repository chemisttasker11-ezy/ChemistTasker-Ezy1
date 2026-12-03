"""Catalogue and idempotent entry point for domain alert producers.

A producer supplies the same opaque event_key for every retry and only supplies
recipient IDs it has already authorized. Private content is supplied only by
the registered domain resolver, independently of optional app receipts.
"""
from django.contrib.auth import get_user_model
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from datetime import datetime, timezone as dt_timezone

from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import deliver_created_notification
from notifications.delivery_port import BOOKING_REMINDER_KINDS, authorize_alert_delivery
from notifications.content_port import CONTENT_KINDS, resolve_alert_content
from users.authority_lock import lock_authority_users
from notifications.recipient_lock import lock_notification_recipients

# kind: (category, mandatory, title)
CATALOGUE = {
    'referee_request': ('offers', False, 'A candidate requested a reference'),
    'referee_declined': ('offers', False, 'A referee declined your request'),
    'shift_post_withdrawn': ('offers', False, 'A shift post was withdrawn'),
    'shift_post_reopened': ('offers', False, 'A shift post is open again'),
    'shift_interest_withdrawn': ('offers', False, 'An application was withdrawn'),
    'booking_note_added': ('offers', False, 'A note was added to your booked shift'),
    'platform_payment_recorded': ('money', True, 'A platform payment was recorded'),
    'platform_refund_recorded': ('money', True, 'A platform refund was recorded'),
    'subscription_payment_recorded': ('money', True, 'A subscription invoice was recorded paid'),
    'availability_review_due': ('reminders', False, 'Review your saved availability'),
    'shift_completion_review_due': ('reminders', False, 'How did the completed shift go?'),
    'offer_withdrawn': ('offers', False, 'An offer was withdrawn'),
    'offer_requirements_changed': ('offers', False, 'An offer has updated profile requirements'),
    'offer_declined': ('offers', False, 'An offer was declined'),
    'offer_expired': ('offers', False, 'An offer expired'),
    'acceptance_awaiting_payment': ('money', True, 'Payment is needed to confirm a booking'),
    'booking_confirmed': ('confirmations', True, 'A booking was confirmed'),
    'booking_cancellation_update': ('confirmations', True, 'A booking cancellation case was updated'),
    'booking_cancellation_support_due': ('moderation', True, 'A cancellation case needs a support response'),
    'booking_reliability_warning': ('confirmations', True, 'Your public booking reliability needs attention'),
    'urgent_replacement_match': ('offers', False, 'An urgent replacement shift matches your availability'),
    'member_shift_widened': ('offers', False, 'New shift available to your group'),
    'public_shift_availability_match': ('offers', False, 'A shift that matches your availability is now public'),
    'competing_offer_displaced': ('offers', False, 'An offer is no longer available'),
    'application_not_selected': ('offers', False, 'A shift you applied for was filled'),
    'clashing_intent_closed': ('offers', False, 'Overlapping pending work was closed'),
    'account_intent_closed': ('offers', False, 'Pending work was closed'),
    'amendment_proposed': ('offers', False, 'A confirmed booking change needs your response'),
    'amendment_declined': ('offers', False, 'A proposed booking change was declined'),
    'amendment_confirmed': ('confirmations', True, 'A booking change was confirmed'),
    'suspension_cancellation_confirmed': ('confirmations', True, 'A booking cancellation was confirmed'),
    'duplicate_payment_refund': ('money', True, 'A platform payment refund was confirmed'),
    'invoice_payment_recorded': ('money', True, 'An invoice payment was recorded'),
    'invoice_payment_status_changed': ('money', True, 'An invoice payment status changed'),
    'reduced_date_proposed': ('offers', False, 'A booking date change needs your response'),
    'reduced_date_accepted': ('offers', False, 'A booking date change was accepted'),
    'reduced_date_declined': ('offers', False, 'A booking date change was declined'),
    'roster_published': ('roster', False, 'Your roster was published'),
    'roster_republished': ('roster', False, 'Your roster was updated'),
    'roster_cover_invited': ('roster', False, 'A colleague invited you to cover a shift'),
    'roster_cover_responded': ('roster', False, 'A colleague responded to a cover request'),
    'timesheet_correction_requested': ('roster', False, 'A shift needs timesheet review'),
    'timesheet_correction_responded': ('roster', False, 'Your timesheet request has a response'),
    'employment_terms_expiring': ('roster', False, 'Employment terms need review'),
    'award_rates_updated': ('roster', False, 'Award rates are ready for payroll review'),
    'booking_reminder_24h': ('reminders', False, 'Your booking starts within 24 hours'),
    'booking_reminder_2h': ('reminders', False, 'Your booking starts within 2 hours'),
    'unfilled_shift_reminder_48h': ('reminders', False, 'Your shift still needs cover'),
    'talent_renewal_due': ('reminders', False, 'Your Talent listing expires soon'),
    'talent_availability_confirmation_due': ('reminders', False, 'Confirm your undated availability within 7 days'),
    'hub_tag': ('hub_tags', False, 'You were mentioned in ChemistTasker'),
    'chat_report_created': ('moderation', True, 'A chat report needs review'),
    'chat_report_assigned': ('moderation', True, 'A chat report is assigned to you'),
    'subscription_payment_failed': ('money', True, 'A subscription renewal needs payment'),
    'subscription_grace_ended': ('money', True, 'A subscription payment grace period ended'),
    'pill_balance_changed': ('rewards', True, 'Your Pills balance changed'),
    'credential_problem': ('restrictions_security', True, 'Worker credentials need review'),
    'pill_booking_returned': ('rewards', True, 'Pills returned after booking cancellation'),
    'rating_received': ('ratings', False, 'A new rating was received'),
    'rating_updated': ('ratings', False, 'A rating was updated'),
    'repeat_feedback_received': ('ratings', False, 'New repeat-work feedback was received'),
    'marketplace_update': ('marketplace', True, 'Your marketplace has an update'),
    'marketplace_terms_changed': ('marketplace', True, 'The marketplace terms have changed'),
    'marketplace_moderation': ('marketplace', True, 'A marketplace review has an update'),
}

SUBSCRIPTION_KINDS = frozenset({'subscription_payment_failed', 'subscription_grace_ended'})
APP_ONLY_KINDS = frozenset({'referee_request', 'referee_declined', 'pill_balance_changed', 'pill_booking_returned', 'rating_received', 'rating_updated',
                            'repeat_feedback_received'})
EMAIL_ONLY_KINDS = frozenset({'public_shift_availability_match'})


def configurable_alert_channels(kind):
    category, mandatory, _ = CATALOGUE[kind]
    if mandatory or kind in APP_ONLY_KINDS:
        return ()
    return ('email_enabled',) if category == 'hub_tags' or kind in EMAIL_ONLY_KINDS else ('app_enabled', 'email_enabled')


def alert_delivery_channels(kind, preference):
    configurable = configurable_alert_channels(kind)
    overrides = preference.event_overrides.get(kind, {}) if preference else {}
    app_enabled = kind not in EMAIL_ONLY_KINDS and (
        'app_enabled' not in configurable or overrides.get('app_enabled', preference.app_enabled if preference else True)
    )
    email_enabled = kind not in APP_ONLY_KINDS and (
        'email_enabled' not in configurable or overrides.get('email_enabled', preference.email_enabled if preference else True)
    )
    return app_enabled, email_enabled


class AlertRecipientUnavailable(ValueError):
    """A domain resolver found that this recipient no longer has its audience."""


def emit_alert_for_current_recipients(*, recipient_ids, **kwargs):
    """Skip only an explicitly unavailable audience; persistence errors propagate.

An authorized financial/credential command must not be undone because another
recipient lost access between selection and private content resolution. Each
recipient uses a savepoint so no partial receipt survives that refusal.
"""
    for user_id in dict.fromkeys(recipient_ids):
        try:
            with transaction.atomic():
                emit_alert(recipient_ids=[user_id], **kwargs)
        except AlertRecipientUnavailable:
            continue


def emit_financial_alert(**kwargs):
    if CATALOGUE.get(kwargs.get('kind'), (None,))[0] != 'money':
        raise ValueError('This entry point is restricted to financial notices.')
    return emit_alert_for_current_recipients(**kwargs)


def emit_alert(*, event_key, kind, recipient_ids, action_url='', deadline=None):
    if kind not in CATALOGUE or not isinstance(event_key, str) or not event_key or len(event_key) > 200:
        raise ValueError('A catalogue kind and stable event key are required')
    # Reject ambiguous/browser-normalized paths before persisting to any channel.
    # Authorization is still enforced by the destination.
    if not isinstance(action_url, str) or len(action_url) > 512 or (
        action_url and (
            not action_url.startswith('/') or action_url.startswith('//')
            or '\\' in action_url or any(char.isspace() or ord(char) < 32 or ord(char) == 127 for char in action_url)
        )
    ):
        raise ValueError('Alert action URL must be a local path')
    category, mandatory, title = CATALOGUE[kind]
    body = 'Open ChemistTasker for details.'
    if kind in SUBSCRIPTION_KINDS:
        if not isinstance(deadline, datetime) or not timezone.is_aware(deadline):
            raise ValueError('Subscription alerts require an aware, persisted deadline')
        cutoff = deadline.astimezone(dt_timezone.utc).strftime('%d %b %Y at %H:%M UTC')
        body = (f'The seven-day grace period for a missed subscription renewal ended on {cutoff}. '
                'The affected subscription benefits are unavailable until payment is resolved. Review billing on the website.'
                if kind == 'subscription_grace_ended' else
                f'A subscription renewal payment is overdue. Your seven-day grace period ends on {cutoff}. '
                'Review billing on the website before then to retain the affected subscription benefits.')
    elif deadline is not None:
        raise ValueError('Only subscription alerts accept a payment deadline')
    for observed in get_user_model().objects.filter(pk__in=set(recipient_ids), is_active=True).order_by('pk'):
        with transaction.atomic():
            user = lock_notification_recipients([observed.pk]).get(observed.pk)
            if user is None:
                continue
            recipient_body = body
            if kind in CONTENT_KINDS:
                recipient_body = resolve_alert_content(kind=kind, event_key=event_key, user_id=user.pk)
                if recipient_body is None:
                    raise AlertRecipientUnavailable('The recipient cannot receive this domain alert')
            event, created = AlertEvent.objects.get_or_create(user=user, event_key=event_key, defaults={'kind': kind, 'action_url': action_url})
            if not created:
                if event.kind != kind:
                    raise ValueError('Event key already used for another alert kind')
                continue
            pref = AlertPreference.objects.filter(user=user, category=category).first()
            app_enabled, email_enabled = alert_delivery_channels(kind, pref)
            if app_enabled:
                event.notification = Notification.objects.create(
                    user=user, type=Notification.Type.ALERT, title=title,
                    body=recipient_body, action_url=action_url,
                    payload={'kind': kind, 'category': category, 'important': mandatory},
                )
                transaction.on_commit(lambda n=event.notification: deliver_created_notification(n), robust=True)
            event.email_status = 'pending' if email_enabled and user.email else 'skipped'
            event.save(update_fields=['notification', 'email_status'])
            if event.email_status == 'pending':
                transaction.on_commit(lambda pk=event.pk: queue_alert_email(pk), robust=True)


def deliver_alert_email(event_id):
    # Claim before sending. A crash or transport exception leaves 'uncertain',
    # never automatically resent: SMTP cannot guarantee exactly-once delivery.
    claimed = AlertEvent.objects.filter(pk=event_id, email_status='pending').update(email_status='uncertain')
    if not claimed:
        return
    observed = AlertEvent.objects.filter(pk=event_id).values('user_id').first()
    if observed is None:
        return
    # Keep the claim durable before this mutex and before SMTP. A worker crash
    # still leaves 'uncertain'; erasure can safely win before current delivery.
    with transaction.atomic():
        user = lock_authority_users([observed['user_id']]).get(observed['user_id'])
        event = AlertEvent.objects.select_for_update().filter(
            pk=event_id, user_id=observed['user_id'], email_status='uncertain').first()
        if event is None:
            return
        if user is None or not user.is_active or user.deleted_at is not None:
            event.email_status = 'skipped'
            event.save(update_fields=['email_status'])
            return
        event.user = user
        _deliver_current_alert_email(event)


def _deliver_current_alert_email(event):
    event_id = event.pk
    # The optional channel can be switched off between scheduling and dispatch.
    # Account deactivation and loss of a deliverable address apply even to
    # mandatory events. Never revive a skipped/uncertain delivery.
    definition = CATALOGUE.get(event.kind)
    if definition is None:
        return  # Unknown historical kind remains uncertain; no delivery.
    category, mandatory, title = definition
    preference = None if mandatory else AlertPreference.objects.filter(user_id=event.user_id, category=category).first()
    if not event.user.is_active or not event.user.email or not alert_delivery_channels(event.kind, preference)[1]:
        AlertEvent.objects.filter(pk=event_id, email_status='uncertain').update(email_status='skipped')
        return
    try:
        authorized = authorize_alert_delivery(event, dispatch=True)
    except Exception:
        # No provider call has started. A transient access-check failure is safe
        # to retry through the existing pending-event recovery task.
        AlertEvent.objects.filter(pk=event_id, email_status='uncertain').update(email_status='pending')
        return
    if not authorized:
        AlertEvent.objects.filter(pk=event_id, email_status='uncertain').update(email_status='skipped')
        return
    body = 'Open ChemistTasker for details.'
    if event.kind in CONTENT_KINDS:
        try:
            body = resolve_alert_content(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
        except Exception:
            # Content preparation has not contacted SMTP and is safe to retry.
            AlertEvent.objects.filter(pk=event_id, email_status='uncertain').update(email_status='pending')
            return
        if body is None:
            AlertEvent.objects.filter(pk=event_id, email_status='uncertain').update(email_status='skipped')
            return
    try:
        if event.kind in SUBSCRIPTION_KINDS:
            # The mandatory app receipt stores the exact original cutoff. Email
            # must not recompute or extend it when a delayed worker retries.
            if event.notification_id is None:
                return
            body = event.notification.body
        path = event.action_url
        if event.kind in BOOKING_REMINDER_KINDS or event.kind in ('referee_request', 'booking_note_added', 'shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn', 'offer_requirements_changed', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'credential_problem', 'marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation', 'unfilled_shift_reminder_48h', 'employment_terms_expiring', 'clashing_intent_closed', 'account_intent_closed', 'award_rates_updated', 'timesheet_correction_requested', 'timesheet_correction_responded', 'invoice_payment_recorded', 'invoice_payment_status_changed', 'public_shift_availability_match', 'member_shift_widened'):
            # The domain authorizer has just matched this exact finite path to
            # the persisted receipt and current recipient, including terms.
            body += '\n\nOpen ChemistTasker: ' + settings.FRONTEND_BASE_URL.rstrip('/') + path
        if (event.kind in SUBSCRIPTION_KINDS or event.kind in ('availability_review_due', 'shift_completion_review_due', 'talent_renewal_due', 'talent_availability_confirmation_due', 'hub_tag', 'roster_cover_invited', 'roster_cover_responded')) and (
            path.startswith('/dashboard/') and not path.startswith('//') and '\\' not in path
            and not any(char.isspace() for char in path)
        ):
            # The authenticated destination rechecks the user's ownership. The
            # link contains no post or user identifier, secret, or bearer token.
            label = ('Review your billing account: ' if event.kind in SUBSCRIPTION_KINDS
                     else 'Review team cover: ' if event.kind in ('roster_cover_invited', 'roster_cover_responded')
                     else 'Review your availability: ' if event.kind == 'availability_review_due'
                     else 'Review completed shifts: ' if event.kind == 'shift_completion_review_due'
                     else 'Open your hub: ' if event.kind == 'hub_tag'
                     else 'Review your saved listing: ')
            body += '\n\n' + label + settings.FRONTEND_BASE_URL.rstrip('/') + path
        sent = send_mail(title, body, None, [event.user.email])
    except Exception:
        return
    if sent:
        AlertEvent.objects.filter(pk=event_id, email_status='uncertain').update(email_status='sent')



def queue_alert_email(event_id):
    from notifications.tasks import deliver_alert_email_task
    deliver_alert_email_task.delay(event_id)

