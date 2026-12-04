"""One canonical referee request for signed email and authenticated app journeys."""
from contextlib import contextmanager
from datetime import timedelta
import hashlib
import json
from uuid import UUID, NAMESPACE_URL, uuid5

from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.signing import BadSignature, TimestampSigner, b62_decode
from django.db import OperationalError, transaction
from django.dispatch import Signal
from django.utils import timezone
from rest_framework.exceptions import NotAuthenticated, PermissionDenied, ValidationError

from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding, RefereeResponse
from onboarding.referee_models import RefereeRequest
from onboarding.verification.reminders import cancel_referee_reminder
from users.lifecycle_policy import current_account_can_participate, require_current_account_participation
from users.normalization import normalize_email
from users.role_labels import other_staff_role_label

KIND = 'referee_request'
DECLINED_KIND = 'referee_declined'
referee_invited = Signal()
SALT = 'onboarding.referee-request.v1'
PROFILE_MODELS = {model._meta.model_name: model for model in (ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding)}


def current_profile(user, *, lock=False):
    model = {'EXPLORER': ExplorerOnboarding, 'OTHER_STAFF': OtherStaffOnboarding, 'PHARMACIST': PharmacistOnboarding}.get(user.role)
    if model is None:
        raise PermissionDenied('This candidate no longer has an available reference request.')
    query = model.objects.select_for_update() if lock else model.objects
    row = query.filter(user_id=user.pk).first()
    if row is None:
        raise PermissionDenied('This reference request is no longer available.')
    return row


def contact_fingerprint(profile, index):
    values = [profile.user_id, index, *[str(getattr(profile, f'referee{index}_{name}', '') or '').strip()
        for name in ('name', 'relation', 'workplace')], normalize_email(getattr(profile, f'referee{index}_email', ''))]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def _state(profile, index):
    exists = RefereeResponse.objects.filter(content_type=ContentType.objects.get_for_model(profile),
        object_id=profile.pk, referee_index=index).exists()
    if exists or getattr(profile, f'referee{index}_confirmed', False):
        return 'SUBMITTED'
    return 'DECLINED' if getattr(profile, f'referee{index}_rejected', False) else 'OPEN'


def request_token(row):
    return TimestampSigner(salt=SALT).sign(str(row.pk))


def request_path(row):
    return f'/referee/questionnaire/{row.pk}'


def _notify(row):
    if row.referee_id:
        referee_invited.send(sender=RefereeRequest, event_key=f'referee:{row.pk}', kind=KIND,
            recipient_ids=[row.referee_id], action_url=request_path(row))


@transaction.atomic
def issue_request(profile, index):
    if index not in (1, 2):
        raise ValidationError('Invalid referee index.')
    user = get_user_model().objects.select_for_update().get(pk=profile.user_id)
    require_current_account_participation(user)
    profile = current_profile(user, lock=True)
    if _state(profile, index) != 'OPEN':
        return None
    email = normalize_email(getattr(profile, f'referee{index}_email', ''))
    if not email or email == normalize_email(user.email):
        raise ValidationError('A different current referee email is required.')
    fingerprint = contact_fingerprint(profile, index)
    now = timezone.now()
    current = RefereeRequest.objects.select_for_update().filter(candidate=user, referee_index=index, state='OPEN').first()
    # The profile API already owns its candidate User. Never wait for another
    # identity in reverse order: a concurrent erasure/completion may own it.
    try:
        with transaction.atomic():
            referee = get_user_model().objects.select_for_update(nowait=True).filter(
                email__iexact=email).first()
    except OperationalError as error:
        if getattr(error.__cause__, 'sqlstate', None) != '55P03':
            raise
        raise ValidationError({'detail': 'The referee account is being updated. Try sending again.'}) from error
    if referee is not None and not current_account_can_participate(referee.pk):
        raise ValidationError({'detail': 'This referee account cannot receive a new request.'})
    if (current and current.contact_fingerprint == fingerprint and current.expires_at > now
            and current.referee_id == getattr(referee, 'pk', None)):
        return current
    if current:
        current.state = RefereeRequest.State.REVOKED
        current.save(update_fields=['state'])
    row = RefereeRequest.objects.create(candidate=user, referee=referee, referee_index=index,
        recipient_email=email, contact_fingerprint=fingerprint, expires_at=now + timedelta(days=14))
    transaction.on_commit(lambda row=row: _notify(row), robust=True)
    return row


def _request_id(token):
    try:
        return UUID(str(token)), True
    except (ValueError, TypeError, AttributeError):
        pass
    try:
        return UUID(TimestampSigner(salt=SALT).unsign(token, max_age=timedelta(days=14))), False
    except (BadSignature, ValueError, TypeError, AttributeError):
        return None, False


def _legacy_request_id(token):
    return uuid5(NAMESPACE_URL, 'chemisttasker:legacy-referee:' + hashlib.sha256(token.encode()).hexdigest())


def _locked_identities(candidate_id, bound_referee_id, email, actor_id=None):
    """Capture recipient scope before sorted locks; never follow a changed holder."""
    matched_id = get_user_model().objects.filter(email__iexact=email).values_list('pk', flat=True).first()
    ids = {candidate_id, bound_referee_id, matched_id, actor_id} - {None}
    users = {u.pk: u for u in get_user_model().objects.select_for_update().filter(pk__in=ids).order_by('pk')}
    if get_user_model().objects.filter(email__iexact=email).values_list('pk', flat=True).first() != matched_id:
        raise PermissionDenied('The referee account changed. Open the current invitation again.')
    require_current_account_participation(users.get(candidate_id))
    for user_id in {bound_referee_id, matched_id} - {None}:
        user = users.get(user_id)
        if user is None or normalize_email(user.email) != email or not current_account_can_participate(user.pk):
            raise PermissionDenied('The referee account or invitation is no longer available.')
    return users


@contextmanager
def resolve_request(token, actor):
    """Lock the subject before its profile/request; both routes use the same terminal state."""
    request_id, account = _request_id(token)
    with transaction.atomic():
        if request_id is not None:
            original = RefereeRequest.objects.filter(pk=request_id).values('candidate_id', 'referee_id', 'recipient_email').first()
            if original is None:
                raise PermissionDenied('This reference link is invalid or has expired.')
            actor_id = getattr(actor, 'pk', None) if getattr(actor, 'is_authenticated', False) else None
            if account and not actor_id:
                raise NotAuthenticated('Sign in to the account that received this request.')
            users = _locked_identities(original['candidate_id'], original['referee_id'], original['recipient_email'], actor_id)
            row = RefereeRequest.objects.select_for_update().filter(pk=request_id).first()
            if row is None or (row.candidate_id, row.referee_id, row.recipient_email) != (original['candidate_id'], original['referee_id'], original['recipient_email']):
                raise PermissionDenied('This request changed. Open its current invitation.')
            candidate = users.get(row.candidate_id)
            require_current_account_participation(candidate)
            profile = current_profile(candidate, lock=True)
            if row.state == 'REVOKED' or row.expires_at <= timezone.now() or row.contact_fingerprint != contact_fingerprint(profile, row.referee_index):
                raise PermissionDenied('This reference link is invalid or has expired.')
            if account:
                user = users.get(actor_id)
                require_current_account_participation(user)
                if not user.is_otp_verified or normalize_email(user.email) != row.recipient_email or (row.referee_id and row.referee_id != user.pk):
                    raise PermissionDenied('This request belongs to a different account.')
            yield row, profile, row.referee_index
            return

        # Issued historical links remain bounded to their original recipient slot.
        try:
            model_name, pk, index = TimestampSigner().unsign(token, max_age=timedelta(days=14)).split(':')
            index, pk = int(index), int(pk)
            model = PROFILE_MODELS[model_name.lower()]
            if index not in (1, 2):
                raise ValueError
            original = model.objects.filter(pk=pk).first()
            if original is None:
                raise ValueError
            observed_profile = current_profile(original.user)
            observed_email = normalize_email(getattr(observed_profile, f'referee{index}_email', ''))
            users = _locked_identities(original.user_id, None, observed_email)
            user = users[original.user_id]
            profile = current_profile(user, lock=True)
            if normalize_email(getattr(profile, f'referee{index}_email', '')) != observed_email:
                raise ValueError
            existing = RefereeRequest.objects.select_for_update().filter(candidate=user, referee_index=index)
            legacy = existing.filter(pk=_legacy_request_id(token)).first()
            if existing.exists() and legacy is None:
                raise ValueError
            if legacy and (legacy.state == 'REVOKED' or legacy.expires_at <= timezone.now()
                    or legacy.contact_fingerprint != contact_fingerprint(profile, index)):
                raise ValueError
            sent = getattr(profile, f'referee{index}_last_sent', None)
            issued_second = b62_decode(token.rsplit(':', 2)[1])
            if _state(profile, index) == 'OPEN' and (not sent or not getattr(profile, f'referee{index}_email', None) or issued_second + 1 < sent.timestamp()):
                raise ValueError
        except (BadSignature, ValueError, TypeError, KeyError, AttributeError):
            raise PermissionDenied('This reference link is invalid or has expired.')
        yield legacy, profile, index


def _context(row, profile, index):
    user = profile.user
    role = 'Pharmacist' if profile._meta.model_name == 'pharmacistonboarding' else (
        other_staff_role_label(getattr(profile, 'role_type', None)) if user.role == 'OTHER_STAFF' else 'New to pharmacy')
    state = _state(profile, index)
    if row is not None and row.state != 'OPEN':
        state = row.state
    return {'state': state,
        'candidate_name': (user.get_full_name() or user.username or 'Candidate')[:255],
        'position_applied_for': role[:255], 'referee_name': str(getattr(profile, f'referee{index}_name', '') or '')[:255]}


def read_request(token, actor):
    with resolve_request(token, actor) as (row, profile, index):
        return _context(row, profile, index)


def complete_request(token, actor, serializer=None):
    with resolve_request(token, actor) as (row, profile, index):
        state = _context(row, profile, index)['state']
        if state != 'OPEN':
            # A later decline must never overwrite a previously submitted reference.
            if serializer is not None:
                previous = RefereeResponse.objects.filter(content_type=ContentType.objects.get_for_model(profile),
                    object_id=profile.pk, referee_index=index).first()
                # A historical answer is not a receipt for this capability.
                # Only this exact request's submitted state can acknowledge a retry.
                if previous is not None and (row is None or row.state != 'SUBMITTED'):
                    raise ValidationError({'detail': 'A reference has already been submitted for this candidate.'})
                # Only the identical validated response is an acknowledged retry.
                if state != 'SUBMITTED' or previous is None or any(
                    getattr(previous, name) != serializer.validated_data.get(name, RefereeResponse._meta.get_field(name).get_default())
                    for name in serializer.Meta.fields
                ):
                    raise ValidationError({'detail': 'This reference request has already been answered.'})
            return _context(row, profile, index), False
        if row is None:
            # Record the exact used historical capability so its identical retry
            # is safe, while newly issued requests invalidate older capabilities.
            row = RefereeRequest.objects.create(id=_legacy_request_id(token), candidate=profile.user,
                referee_index=index, recipient_email=normalize_email(getattr(profile, f'referee{index}_email')),
                contact_fingerprint=contact_fingerprint(profile, index),
                expires_at=timezone.datetime.fromtimestamp(b62_decode(token.rsplit(':', 2)[1]), tz=timezone.get_default_timezone()) + timedelta(days=14))
        if serializer is not None:
            ct = ContentType.objects.get_for_model(profile)
            previous = RefereeResponse.objects.filter(content_type=ct, object_id=profile.pk, referee_index=index).first()
            if previous is not None:
                raise ValidationError({'detail': 'A reference has already been submitted for this candidate.'})
            answer = serializer.save(content_type=ct, object_id=profile.pk, referee_index=index)
            confirmed = answer.would_rehire.strip().lower() != 'no'
            final_state = 'SUBMITTED'
        else:
            confirmed, final_state = False, 'DECLINED'
        setattr(profile, f'referee{index}_confirmed', confirmed)
        setattr(profile, f'referee{index}_rejected', not confirmed)
        profile.save(update_fields=[f'referee{index}_confirmed', f'referee{index}_rejected'])
        if row:
            row.state, row.completed_at = final_state, timezone.now()
            row.save(update_fields=['state', 'completed_at'])
        cancel_referee_reminder(profile._meta.model_name, profile.pk, index)
        if final_state == 'DECLINED':
            from onboarding.referee_delivery import queue_decline_notice
            transaction.on_commit(lambda request_id=str(row.pk): queue_decline_notice(request_id), robust=True)
        return _context(row, profile, index), True


def _current_open(row):
    if row is None or row.state != 'OPEN' or row.expires_at <= timezone.now() or not current_account_can_participate(row.candidate_id):
        return None
    try:
        profile = current_profile(row.candidate)
    except PermissionDenied:
        return None
    return profile if row.contact_fingerprint == contact_fingerprint(profile, row.referee_index) and _state(profile, row.referee_index) == 'OPEN' else None


def authorize_referee_alert(event):
    if event.kind != KIND or not event.event_key.startswith('referee:'):
        return False
    try:
        row = RefereeRequest.objects.select_related('candidate', 'referee').filter(pk=UUID(event.event_key[8:])).first()
    except ValueError:
        return False
    return bool(row and _current_open(row) and row.referee_id == event.user_id
        and current_account_can_participate(event.user_id) and row.referee.is_otp_verified
        and normalize_email(row.referee.email) == row.recipient_email and event.action_url == request_path(row))


def referee_alert_content(*, kind, event_key, user_id):
    from types import SimpleNamespace
    try:
        request_id = UUID(event_key[8:]) if event_key.startswith('referee:') else None
    except ValueError:
        return None
    event = SimpleNamespace(kind=kind, event_key=event_key, user_id=user_id, action_url=f'/referee/questionnaire/{request_id}')
    if not authorize_referee_alert(event):
        return None
    return 'A candidate has asked you for a reference. Open the request to review their details and choose whether to respond.'


def authorize_referee_email(*, template_name, recipient_list, context, cc=None):
    if cc or not isinstance(context, dict):
        return False
    try:
        row = RefereeRequest.objects.select_related('candidate', 'referee').filter(pk=UUID(str(context.get('referee_request_id')))).first()
    except (ValueError, TypeError, AttributeError):
        return False
    if template_name == 'emails/referee_declined_candidate.html':
        if row is None or row.state != 'DECLINED' or not current_account_can_participate(row.candidate_id):
            return False
        try:
            profile = current_profile(row.candidate)
        except PermissionDenied:
            return False
        return (row.contact_fingerprint == contact_fingerprint(profile, row.referee_index)
            and [normalize_email(v) for v in recipient_list] == [normalize_email(profile.user.email)]
            and context.get('referee_index') == row.referee_index
            and context.get('candidate_first_name') == (profile.user.first_name or profile.user.username))
    profile = _current_open(row)
    if profile is None or [normalize_email(v) for v in recipient_list] != [row.recipient_email]:
        return False
    if row.referee_id and (not current_account_can_participate(row.referee_id) or normalize_email(row.referee.email) != row.recipient_email):
        return False
    return context.get('candidate_name') == profile.user.get_full_name() and context.get('referee_name') == getattr(profile, f'referee{row.referee_index}_name', '')


def authorize_decline_alert(event):
    if event.kind != DECLINED_KIND or not event.event_key.startswith('referee-declined:'):
        return False
    try:
        row = RefereeRequest.objects.select_related('candidate').filter(pk=UUID(event.event_key[len('referee-declined:'):])).first()
    except ValueError:
        return False
    if row is None or row.candidate_id != event.user_id or row.state != 'DECLINED' or not current_account_can_participate(row.candidate_id):
        return False
    from users.navigation import get_frontend_dashboard_url
    from urllib.parse import urlsplit
    try:
        profile = current_profile(row.candidate)
    except PermissionDenied:
        return False
    return (row.contact_fingerprint == contact_fingerprint(profile, row.referee_index)
        and event.action_url == urlsplit(get_frontend_dashboard_url(row.candidate)).path)


def decline_alert_content(*, kind, event_key, user_id):
    from types import SimpleNamespace
    from users.navigation import get_frontend_dashboard_url
    from urllib.parse import urlsplit
    user = get_user_model().objects.filter(pk=user_id).first()
    if user is None:
        return None
    event = SimpleNamespace(kind=kind, event_key=event_key, user_id=user_id,
        action_url=urlsplit(get_frontend_dashboard_url(user)).path)
    return 'A referee declined your request. Open your profile to nominate a replacement.' if authorize_decline_alert(event) else None
