"""Identifier-only referee delivery; private contents are rebuilt under identity locks."""
from urllib.parse import urlsplit
from django.conf import settings
from django.contrib.auth.models import AnonymousUser
from rest_framework.exceptions import APIException
from onboarding.referee_models import RefereeRequest
from onboarding.referee_requests import (
    DECLINED_KIND, _current_open, current_profile, referee_invited,
    request_token, resolve_request, authorize_referee_email,
)
from users.navigation import get_frontend_dashboard_url
from users.tasks import send_email_now


def queue_decline_notice(request_id):
    from onboarding.tasks import deliver_referee_message
    row = RefereeRequest.objects.select_related('candidate').filter(pk=request_id, state='DECLINED').first()
    if row is None:
        return
    referee_invited.send(sender=RefereeRequest, event_key=f'referee-declined:{row.pk}', kind=DECLINED_KIND,
        recipient_ids=[row.candidate_id], action_url=urlsplit(get_frontend_dashboard_url(row.candidate)).path)
    deliver_referee_message.delay(request_id, declined=True)


def deliver_current_referee_message(request_id, *, reminder=False, declined=False):
    row = RefereeRequest.objects.filter(pk=request_id).first()
    if row is None:
        return
    try:
        # The capability is created within the trusted worker; row expiry and
        # fresh identity/fingerprint checks still apply. Locks span SMTP.
        with resolve_request(request_token(row), AnonymousUser()) as (row, profile, index):
            if declined:
                template = 'emails/referee_declined_candidate'
                payload = dict(subject='One of your referees declined', recipient_list=[profile.user.email],
                    context={'referee_request_id': str(row.pk),
                        'candidate_first_name': profile.user.first_name or profile.user.username,
                        'referee_index': index, 'dashboard_url': get_frontend_dashboard_url(profile.user)})
            else:
                if _current_open(row) is None:
                    return
                template = 'emails/referee_reminder' if reminder else 'emails/referee_request'
                token = request_token(row)
                origin = settings.FRONTEND_BASE_URL.rstrip('/')
                context = {'referee_request_id': str(row.pk),
                    **{f'referee_{name}': getattr(profile, f'referee{index}_{name}', '')
                        for name in ('name', 'relation', 'workplace')},
                    'candidate_name': profile.user.get_full_name(), 'candidate_first_name': profile.user.first_name,
                    'candidate_last_name': profile.user.last_name,
                    'confirm_url': f'{origin}/referee/questionnaire/{token}',
                    'reject_url': f'{origin}/onboarding/referee-reject/{token}'}
                from onboarding.emails import get_candidate_role
                context['position_applied_for'] = get_candidate_role(profile)
                payload = dict(subject=(f'Gentle Reminder: Reference Request for {profile.user.get_full_name()}'
                    if reminder else 'Reference Request: Please Complete for ChemistTasker'),
                    recipient_list=[row.recipient_email], context=context)
            payload.update(template_name=template + '.html', text_template=template + '.txt')
            if authorize_referee_email(template_name=payload['template_name'], recipient_list=payload['recipient_list'], context=payload['context']):
                send_email_now(**payload)
    except APIException:
        return  # Replaced/expired/erased requests are a terminal no-op.
