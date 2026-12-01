"""Isolated installed-client QR journeys. Codes identify synthetic people only.

The actual app must create its own permanent code and submit both canonical
connections. The camera preview is observed; image decoding remains a physical
device obligation because simulator deep links enter the same resolution path.
"""
from datetime import date
import hashlib
import json
import os
from pathlib import Path

from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction

from testing.native_engine_fixture import guard as native_guard
from testing.package_c_native_fixture import financial_snapshot

ACTOR = 'native-smoke@example.test'
WORKER = 'native-qr-worker@acceptance.example.test'
OWNER = 'native-qr-owner@acceptance.example.test'
BASELINE = '/tmp/native-profile-qr-baseline.json'
FLOW = '/tmp/native-profile-qr-acceptance.yaml'
HTTP = '/tmp/native-profile-qr-http.jsonl'


def guard():
    native_guard()
    if getattr(settings, 'NATIVE_PROFILE_QR_ACCEPTANCE', False) is not True:
        raise RuntimeError('Profile QR fixtures require explicit isolated native acceptance.')


def _write(path, value):
    with os.fdopen(os.open(str(path), os.O_CREAT | os.O_TRUNC | os.O_WRONLY, 0o600), 'w') as stream:
        stream.write(json.dumps(value, cls=DjangoJSONEncoder, sort_keys=True, indent=2) + '\n')


def _bookings():
    from shifts.models import ShiftSlotAssignment
    rows = list(ShiftSlotAssignment.objects.order_by('pk').values())
    return hashlib.sha256(json.dumps(rows, cls=DjangoJSONEncoder, sort_keys=True).encode()).hexdigest()


class NativeProfileQrMiddleware:
    def __init__(self, get_response):
        guard()
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith('/api/v1/profile-qr/'):
            guard()
            # Never log request bodies, opaque profile tokens, names or credentials.
            row = {'method': request.method, 'path': request.path, 'status': response.status_code}
            path = getattr(settings, 'NATIVE_PROFILE_QR_HTTP_PATH', HTTP)
            with os.fdopen(os.open(path, os.O_CREAT | os.O_APPEND | os.O_WRONLY, 0o600), 'a') as stream:
                stream.write(json.dumps(row, sort_keys=True) + '\n')
        return response


@transaction.atomic
def seed_native_profile_qr(*, baseline_path=BASELINE, flow_path=FLOW):
    guard()
    from memberships.profile_qr import create_own_code, update_own_code
    from memberships.profile_qr_models import ProfileQRCode
    from onboarding.models import OwnerOnboarding, PharmacistOnboarding
    from organizations.models import Pharmacy
    from users.models import User

    actor = User.objects.get(email=ACTOR, role='PHARMACIST')
    pharmacy = Pharmacy.objects.get(name='Native Pharmacy A')
    if ProfileQRCode.objects.filter(user=actor).exists():
        raise RuntimeError('The installed client must create its own first profile code.')
    # Private synthetic facts belong to this disposable actor, never to a real account.
    actor.mobile_number = '0400000000'
    actor.save(update_fields=['mobile_number'])
    profile = PharmacistOnboarding.objects.get(user=actor)
    profile.date_of_birth = date(1990, 1, 1)
    profile.save(update_fields=['date_of_birth'])
    worker = User.objects.create_user(email=WORKER, password=None, role='PHARMACIST',
        username='native-qr-worker', first_name='Native QR', last_name='Worker',
        is_otp_verified=True, is_mobile_verified=True, accepted_terms=True)
    PharmacistOnboarding.objects.create(user=worker, verified=True, ahpra_verified=True,
                                       date_of_birth=date(1990, 1, 2))
    owner = User.objects.create_user(email=OWNER, password=None, role='OWNER',
        first_name='Native QR', last_name='Owner', is_otp_verified=True,
        is_mobile_verified=True, accepted_terms=True)
    owner_profile = OwnerOnboarding.objects.create(user=owner, phone_number='0400000001', role='MANAGER')
    destination = Pharmacy.objects.create(name='Native QR Application Pharmacy', owner=owner_profile,
        verified=True, timezone='Australia/Brisbane', state='QLD', suburb='Brisbane')
    worker_code = create_own_code(worker, 'worker')
    owner_code = create_own_code(owner, 'pharmacy')
    update_own_code(owner, {'kind': 'pharmacy', 'pharmacy_ids': [destination.pk]})
    template = Path(settings.BASE_DIR).parent / 'frontend_mobile/.maestro/native-profile-qr-acceptance.yaml'
    source = template.read_text()
    replacements = {'WORKER_TOKEN': worker_code['token'], 'OWNER_TOKEN': owner_code['token'],
                    'PHARMACY': str(pharmacy.pk)}
    for key, value in replacements.items():
        source = source.replace(f'__NATIVE_PROFILE_QR_{key}__', value)
    assert '__NATIVE_PROFILE_QR_' not in source
    Path(flow_path).write_text(source)
    _write(baseline_path, {'actor': actor.pk, 'worker': worker.pk, 'owner': owner.pk,
        'invite_pharmacy': pharmacy.pk, 'application_pharmacy': destination.pk,
        'financial': financial_snapshot(), 'bookings': _bookings(),
        'flow_sha256': hashlib.sha256(source.encode()).hexdigest()})
    print('NATIVE_PROFILE_QR_SYNTHETIC_FIXTURE=READY')


def verify_native_profile_qr(*, baseline_path=BASELINE, flow_path=FLOW):
    guard()
    from memberships.models import Membership, MembershipApplication
    from memberships.profile_qr_models import ProfileQRCode, ProfileQRActionReceipt
    from notifications.models import Notification
    from users.models import User

    data = json.loads(Path(baseline_path).read_text())
    actor = User.objects.get(pk=data['actor'], email=ACTOR)
    assert hashlib.sha256(Path(flow_path).read_bytes()).hexdigest() == data['flow_sha256']
    own = ProfileQRCode.objects.get(user=actor, kind='worker')
    assert own.enabled and not own.pharmacies.exists(), 'The installed client must create its own worker QR.'
    receipts = ProfileQRActionReceipt.objects.filter(actor=actor)
    assert receipts.count() == 2, 'Both native directions must submit exactly one canonical connection.'
    invitation = receipts.get(result_kind='invitation')
    membership = Membership.objects.get(pk=invitation.result_id)
    assert (membership.user_id, membership.pharmacy_id, membership.status, membership.is_active,
            membership.employment_type) == (data['worker'], data['invite_pharmacy'], 'PENDING', False, 'LOCUM')
    assert membership.is_favorite_staff_member
    application = MembershipApplication.objects.get(pk=receipts.get(result_kind='application').result_id)
    assert (application.submitted_by_id, application.pharmacy_id, application.category, application.status) == (
        actor.pk, data['application_pharmacy'], 'LOCUM_CASUAL', 'PENDING')
    assert not application.invite_link.is_active, 'QR intake must not mint a reusable public invitation.'
    assert not Membership.objects.filter(user=actor, pharmacy_id=data['application_pharmacy']).exists(), 'Applying cannot grant membership.'
    assert Notification.objects.filter(user_id=data['worker'], title='Invitation to join Native Pharmacy A').count() == 1
    assert Notification.objects.filter(user_id=data['owner'],
        title='New membership application: Native QR Application Pharmacy',
        payload__application_id=application.pk).count() == 1, 'The pharmacy owner must receive the canonical application notification.'
    records = [json.loads(line) for line in Path(getattr(settings, 'NATIVE_PROFILE_QR_HTTP_PATH', HTTP)).read_text().splitlines()]
    assert all(row['status'] == 200 for row in records), 'A native profile QR request failed.'
    for path, count in (('/api/v1/profile-qr/', 1), ('/api/v1/profile-qr/resolve/', 2),
                        ('/api/v1/profile-qr/invite/', 1), ('/api/v1/profile-qr/apply/', 1)):
        assert sum(row['method'] == 'POST' and row['path'] == path for row in records) == count, path
    assert financial_snapshot() == data['financial'], 'Networking cannot alter money records.'
    assert _bookings() == data['bookings'], 'Networking cannot alter booked shifts.'
    print('NATIVE_PROFILE_QR_OWN_INVITE_APPLY_AWAITING_CONSENT=PASS')
