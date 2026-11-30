"""Current, scoped credential notices backed by the existing AHPRA check receipt.

Business decisions stay in verification.state. A check/state/affected-scope key
deduplicates both the synchronous transaction receipt and legacy retry adapters.
No register number, register evidence, or unrelated pharmacy is in the payload.
"""
from django.apps import apps
from django.conf import settings
from django.contrib.auth import get_user_model

from notifications.alerts import emit_alert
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
    emit_alert(event_key=f'{prefix}:self', kind=KIND, recipient_ids=[profile.user_id],
               action_url=WORKER_PATHS.get(profile.user.role, '/dashboard/alerts'))
    booking_pharmacies = {row['pharmacy_id'] for group in (bookings or {}).values()
                         for row in group if isinstance(row, dict) and row.get('pharmacy_id')}
    for scope in credential_notice_scopes().affected_pharmacies(profile.user_id, booking_pharmacies):
        emit_alert(event_key=f'{prefix}:{scope["source"]}:{scope["id"]}', kind=KIND,
                   recipient_ids=scope['recipient_ids'], action_url='/dashboard/alerts')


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
    scope = _scope(event.kind, event.event_key, event.user_id)
    if scope is None:
        return False
    profile, pharmacy, _state = scope
    expected = '/dashboard/alerts' if pharmacy is not None else WORKER_PATHS.get(profile.user.role, '/dashboard/alerts')
    return event.action_url == expected
