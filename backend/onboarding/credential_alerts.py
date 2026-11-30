"""Current, scoped credential notices backed by the existing AHPRA check receipt.

Business decisions stay in verification.state. A check/state/affected-scope key
deduplicates both the synchronous transaction receipt and legacy retry adapters.
No register number, register evidence, or unrelated pharmacy is in the payload.
"""
from django.apps import apps
from django.conf import settings
from django.contrib.auth import get_user_model

from notifications.alerts import emit_alert_for_current_recipients
from notifications.models import Notification
from onboarding.models import AhpraCheck
from onboarding.verification.ahpra_numbers import full_registration_number
from onboarding.credential_scope_port import credential_notice_scopes


KIND = 'credential_problem'
PROBLEM_STATES = frozenset({'suspended', 'type_not_accepted', 'not_found', 'rejected'})
PROFILE_MODELS = frozenset({'OwnerOnboarding', 'PharmacistOnboarding', 'OtherStaffOnboarding'})
WORKER_PATHS = {
    'OWNER': '/dashboard/owner/onboarding',
    'PHARMACIST': '/onboarding/pharmacist?step=basic',
    'OTHER_STAFF': '/onboarding/otherstaff?step=regulatory%20docs',
}


def record_credential_problem(profile, state, bookings=None):
    from onboarding.verification.state import _completed_checks
    if not settings.AHPRA_ENFORCEMENT_ENABLED or state.get('state') not in PROBLEM_STATES:
        return
    check = _completed_checks(profile, full_registration_number(profile.ahpra_number)).first()
    if check is None:
        return
    prefix = f'credential:{check.pk}:{state["state"]}'
    emit_alert_for_current_recipients(event_key=f'{prefix}:self', kind=KIND, recipient_ids=[profile.user_id],
               action_url=WORKER_PATHS.get(profile.user.role, '/dashboard/alerts'))
    booking_pharmacies = {row['pharmacy_id'] for group in (bookings or {}).values()
                         for row in group if isinstance(row, dict) and row.get('pharmacy_id')}
    for scope in credential_notice_scopes().affected_pharmacies(profile.user_id, booking_pharmacies):
        emit_alert_for_current_recipients(event_key=f'{prefix}:{scope["source"]}:{scope["id"]}', kind=KIND,
                   recipient_ids=scope['recipient_ids'], action_url='/dashboard/alerts')


def record_booking_credential_problem(*, shift_id, worker_id, credentials):
    """Adapt the existing internal-booking warning, once per worker and shift.

    The caller has already made the booking decision under its normal locks.
    The same read-only check is repeated for current content and delivery; it
    never changes that decision or schedules verification work.
    """
    if not isinstance(credentials, dict) or credentials.get('ok') is not False:
        return
    scope = credential_notice_scopes().booking_notice_scope(shift_id=shift_id, worker_id=worker_id)
    if scope is None:
        return
    prefix = f'booking-credential:{shift_id}:{worker_id}'
    emit_alert_for_current_recipients(event_key=f'{prefix}:self', kind=KIND, recipient_ids=[worker_id],
               action_url=WORKER_PATHS.get(scope['worker_role'], '/dashboard/alerts'))
    # A retried historical booking must not repeat a manager's existing legacy
    # warning. New warnings use the durable unique event/recipient receipt.
    legacy_recipients = set(Notification.objects.filter(
        user_id__in=scope['recipient_ids'], payload__notification_kind='shift_worker_credentials_notice',
        payload__shift_id=shift_id, payload__worker_id=worker_id,
    ).values_list('user_id', flat=True))
    emit_alert_for_current_recipients(event_key=f'{prefix}:pharmacy:{scope["pharmacy_id"]}', kind=KIND,
               recipient_ids=[pk for pk in scope['recipient_ids'] if pk not in legacy_recipients],
               action_url='/dashboard/alerts')


def _booking_scope(kind, event_key, user_id):
    if kind != KIND:
        return None
    parts = event_key.split(':')
    if (len(parts) not in (4, 5) or parts[0] != 'booking-credential'
            or any(not value.isascii() or not value.isdecimal() or str(int(value)) != value for value in parts[1:3])
            or (len(parts) == 4 and parts[3] != 'self')
            or (len(parts) == 5 and (parts[3] != 'pharmacy' or not parts[4].isascii()
                or not parts[4].isdecimal() or str(int(parts[4])) != parts[4]))):
        return None
    scope = credential_notice_scopes().booking_notice_scope(shift_id=int(parts[1]), worker_id=int(parts[2]))
    if scope is None:
        return None
    if len(parts) == 4:
        return (scope, False) if scope['worker_id'] == user_id else None
    return (scope, True) if (scope['pharmacy_id'] == int(parts[4]) and user_id in scope['recipient_ids']) else None


def _scope(kind, event_key, user_id):
    from onboarding.verification.state import ahpra_state
    if not settings.AHPRA_ENFORCEMENT_ENABLED or kind != KIND:
        return None
    parts = event_key.split(':')
    if (len(parts) not in (4, 5) or parts[0] != 'credential'
            or not parts[1].isascii() or not parts[1].isdecimal() or parts[2] not in PROBLEM_STATES
            or (len(parts) == 4 and parts[3] != 'self')
            or (len(parts) == 5 and (parts[3] not in ('booking', 'team')
                or not parts[4].isascii() or not parts[4].isdecimal()))):
        return None
    check = AhpraCheck.objects.filter(pk=parts[1], status='done').first()
    if check is None or check.model_name not in PROFILE_MODELS:
        return None
    model = apps.get_model('client_profile', check.model_name)
    profile = model.objects.select_related('user').filter(pk=check.object_pk).first()
    user = get_user_model().objects.filter(pk=user_id, is_active=True).first()
    if (profile is None or user is None or not profile.user.is_active
            or check.registration_number != full_registration_number(profile.ahpra_number)
            or ahpra_state(profile)['state'] != parts[2]
            or parts[1] != str(check.pk)):
        return None
    if len(parts) == 4:
        return (profile, None, parts[2]) if user_id == profile.user_id else None
    pharmacy_id = int(parts[4])
    if parts[4] != str(pharmacy_id):
        return None
    pharmacy_name = credential_notice_scopes().authorized_pharmacy_name(
        worker_id=profile.user_id, pharmacy_id=pharmacy_id, user=user, source=parts[3])
    return (profile, pharmacy_name, parts[2]) if pharmacy_name is not None else None


def credential_alert_content(*, kind, event_key, user_id):
    if event_key.startswith('booking-credential:'):
        booking_scope = _booking_scope(kind, event_key, user_id)
        if booking_scope is None:
            return None
        scope, for_pharmacy = booking_scope
        if for_pharmacy:
            return (f'{scope["worker_name"]} did not pass the booking credential check for work at '
                    f'{scope["pharmacy_name"]}. Review the worker\u2019s current credentials. '
                    'This notice does not itself cancel or change a booking; check its current status.')
        return ('Your booking credentials need review. Open your account to review your current onboarding status '
                'and contact support if you need help. This notice does not itself cancel or change a booking.')
    scope = _scope(kind, event_key, user_id)
    if scope is None:
        return None
    profile, pharmacy, state = scope
    problem = {
        'suspended': 'is paused', 'type_not_accepted': 'does not meet the registration type required for pharmacist shifts',
        'not_found': 'could not be confirmed on the register', 'rejected': 'needs support review',
        'review': 'needs support review',
    }[state]
    if pharmacy is None:
        return (f'Your AHPRA registration {problem}. Open your AHPRA onboarding step to review the current status '
                'and contact support if you need help. Existing booking changes are shown separately.')
    name = profile.user.get_full_name() or 'A team member'
    return (f'{name}\u2019s AHPRA registration {problem}. Review affected work at {pharmacy} and contact the worker '
            'or support. This notice does not itself cancel or change a booking; check its current status.')


def authorize_credential_alert(event):
    if event.event_key.startswith('booking-credential:'):
        booking_scope = _booking_scope(event.kind, event.event_key, event.user_id)
        if booking_scope is None:
            return False
        scope, for_pharmacy = booking_scope
        expected = '/dashboard/alerts' if for_pharmacy else WORKER_PATHS.get(scope['worker_role'], '/dashboard/alerts')
        return event.action_url == expected
    scope = _scope(event.kind, event.event_key, event.user_id)
    if scope is None:
        return False
    profile, pharmacy, _state = scope
    expected = '/dashboard/alerts' if pharmacy is not None else WORKER_PATHS.get(profile.user.role, '/dashboard/alerts')
    return event.action_url == expected
