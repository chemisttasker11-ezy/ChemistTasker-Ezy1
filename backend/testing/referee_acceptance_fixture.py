"""Capture canonical signed referee mail for one disposable browser run.

The seed prepares open invitations only. Browser actions must submit or decline
them; this is not evidence of a candidate requesting references through the UI.
"""
import json
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.core import mail
from django.db import transaction
from django.test import override_settings

CANDIDATE_EMAIL = 'referee-candidate@browser-acceptance.example.test'
CANDIDATE_NAME = 'Referee Browser Candidate'
RECIPIENTS = {
    'submit': ('referee-submit@browser-acceptance.example.test', 'Browser Submission Referee'),
    'decline': ('referee-decline@browser-acceptance.example.test', 'Browser Decline Referee'),
}
# Vite's existing .env.* deny rule also keeps the same-user dev server from
# exposing this private JSON through its otherwise allowed /@fs run directory.
MANIFEST_NAME = '.env.referee-links.json'


def isolated_referee_required():
    if (os.environ.get('APP_ENV') != 'test'
            or os.environ.get('DJANGO_SETTINGS_MODULE') != 'core.e2e_acceptance_settings'
            or not getattr(settings, 'E2E_REFEREE_ACCEPTANCE', False)
            or settings.EMAIL_BACKEND != 'django.core.mail.backends.locmem.EmailBackend'
            or settings.CELERY_BROKER_URL != 'memory://'
            or settings.CELERY_TASK_ALWAYS_EAGER is not True):
        raise RuntimeError('Referee acceptance requires the opted-in isolated stack and captured eager mail')
    try:
        run_id = os.environ['E2E_AUTH_RUN_ID']
        parsed_id = UUID(run_id)
        origin = os.environ['E2E_REFEREE_ORIGIN']
        parsed_origin = urlsplit(origin)
        root = Path(os.environ['E2E_TEST_ROOT'])
        valid = (str(parsed_id) == run_id and parsed_id.version == 4
                 and parsed_origin.scheme == 'http' and parsed_origin.hostname == '127.0.0.1'
                 and parsed_origin.port and origin == f'http://127.0.0.1:{parsed_origin.port}'
                 and origin in settings.CSRF_TRUSTED_ORIGINS
                 and root == root.resolve() and root.is_dir()
                 and root.name == f'run-{run_id}'
                 and root.parent.name == 'authenticated' and root.parent.parent.name == '.e2e')
    except (KeyError, ValueError):
        valid = False
    if not valid:
        raise RuntimeError('Referee acceptance requires this run’s private directory and loopback Next origin')
    manifest = root / MANIFEST_NAME
    if manifest.exists() or manifest.is_symlink():
        raise RuntimeError('Refusing to replace an existing referee capability manifest')
    return run_id, origin, manifest


def captured_links(message, *, origin, request, referee_name):
    """Read actual rendered text links; never mint a substitute capability."""
    from onboarding.referee_requests import read_request

    if message.to != [request.recipient_email] or message.cc or message.bcc:
        raise RuntimeError('Captured referee mail has unexpected recipients')
    result = {}
    for key, prefix in (('questionnaire_url', '/referee/questionnaire/'),
                        ('decline_url', '/onboarding/referee-reject/')):
        links = [line.strip() for line in message.body.splitlines() if line.strip().startswith(origin + prefix)]
        if len(links) != 1:
            raise RuntimeError('Captured referee mail must contain one original link for each action')
        parsed = urlsplit(links[0])
        token = parsed.path.removeprefix(prefix)
        if (parsed.scheme + '://' + parsed.netloc != origin or parsed.query or parsed.fragment
                or not token.startswith(str(request.pk) + ':') or '/' in token):
            raise RuntimeError('Captured referee link is not bound to the expected request and origin')
        context = read_request(token, AnonymousUser())
        if context != {'state': 'OPEN', 'candidate_name': CANDIDATE_NAME,
                       'position_applied_for': 'Pharmacist', 'referee_name': referee_name}:
            raise RuntimeError('Captured referee link does not resolve to the open synthetic request')
        result[key] = links[0]
    if urlsplit(result['questionnaire_url']).path.rsplit('/', 1)[1] != urlsplit(result['decline_url']).path.rsplit('/', 1)[1]:
        raise RuntimeError('Captured referee action links must share the same original capability')
    return result


@transaction.atomic
def seed_referee_work():
    run_id, origin, manifest_path = isolated_referee_required()
    User = get_user_model()
    if User.objects.filter(email__in=[CANDIDATE_EMAIL, *(item[0] for item in RECIPIENTS.values())]).exists():
        raise RuntimeError('Refusing to reuse existing referee acceptance identities')

    from onboarding.models import PharmacistOnboarding, RefereeResponse
    from onboarding.referee_requests import issue_request
    from onboarding.tasks import deliver_referee_message

    candidate = User.objects.create_user(
        email=CANDIDATE_EMAIL, password=None, role='PHARMACIST',
        first_name='Referee Browser', last_name='Candidate',
        is_otp_verified=True, is_mobile_verified=True,
    )
    profile = PharmacistOnboarding.objects.create(user=candidate, **{
        f'referee{index}_{field}': value
        for index, (_, (email, name)) in enumerate(RECIPIENTS.items(), 1)
        for field, value in (('name', name), ('email', email), ('relation', 'Manager'), ('workplace', 'Synthetic Referee Pharmacy'))
    })
    requests = {}
    # Bind only this guarded fixture's invitation rendering. Application defaults,
    # Celery settings, and the later browser process remain unchanged.
    with override_settings(FRONTEND_BASE_URL=origin):
        for index, (action, (email, name)) in enumerate(RECIPIENTS.items(), 1):
            row = issue_request(profile, index)
            before = len(getattr(mail, 'outbox', []))
            deliver_referee_message.delay(str(row.pk)).get(propagate=True)
            delivered = mail.outbox[before:]
            if len(delivered) != 1:
                raise RuntimeError('Expected exactly one locally captured canonical referee email')
            requests[action] = {
                'request_id': str(row.pk), 'recipient': email, 'referee_name': name,
                **captured_links(delivered[0], origin=origin, request=row, referee_name=name),
            }
    if candidate.issued_reference_requests.exclude(state='OPEN').exists() or RefereeResponse.objects.filter(
            object_id=profile.pk, content_type__model='pharmacistonboarding').exists():
        raise RuntimeError('Referee preparation must leave both browser actions unperformed')
    manifest = {'schema_version': 1, 'run_id': run_id, 'next_origin': origin,
                'candidate_name': CANDIDATE_NAME, 'requests': requests}
    # Exclusive creation and 0600 keep this run's synthetic capabilities private;
    # the file stays inside the existing disposable, non-served backend bind mount.
    fd = os.open(manifest_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as output:
        # Docker's seed may run as root while Playwright owns the host directory.
        # Transfer only this new descriptor to that directory's existing owner;
        # never relax capability permissions or change another file/directory.
        owner, created = manifest_path.parent.stat(), os.fstat(output.fileno())
        if (created.st_uid, created.st_gid) != (owner.st_uid, owner.st_gid):
            os.fchown(output.fileno(), owner.st_uid, owner.st_gid)
        json.dump(manifest, output, sort_keys=True)
        output.write('\n')
    return manifest
