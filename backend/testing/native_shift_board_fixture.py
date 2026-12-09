"""Seed and verify one installed-client application in the disposable native test backend."""
from datetime import time, timedelta
import hashlib
import json
import os
from pathlib import Path
import re

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from testing.native_engine_fixture import guard as native_guard
from testing.package_c_native_fixture import financial_snapshot

ACTOR = 'native-smoke@example.test'
OWNER = 'native-j04-owner@acceptance.example.test'
TARGET = 'Native J04 Board Pharmacy'
DECOY = 'Native J04 Out-of-scope Pharmacy'
BASELINE = '/tmp/native-j04-shift-board-baseline.json'
FLOW = '/tmp/native-j04-shift-board-application.yaml'
HTTP = '/tmp/native-j04-shift-board-http.jsonl'

BOARD = '/api/v1/public-job-board/'
INTERESTS = '/api/v1/shift-interests/'
SHIFT_PATH = re.compile(r'/api/v1/shifts/[1-9]\d*/(?:express_interest/)?\Z')


def guard():
    native_guard()
    if getattr(settings, 'NATIVE_SHIFT_BOARD_ACCEPTANCE', False) is not True:
        raise RuntimeError('J04 fixtures require explicit isolated native Shift Board acceptance.')


def write_json(path, value, *, append=False):
    mode = os.O_APPEND if append else os.O_TRUNC
    with os.fdopen(os.open(str(path), os.O_CREAT | os.O_WRONLY | mode, 0o600), 'w') as stream:
        stream.write(json.dumps(value, sort_keys=True) + '\n')


def _number(value):
    return int(value) if isinstance(value, str) and re.fullmatch(r'[1-9]\d{0,17}', value) else None


class NativeShiftBoardAcceptanceMiddleware:
    """Capture only bounded synthetic route facts, never request bodies or auth."""
    def __init__(self, get_response):
        guard()
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        path = request.path
        if path not in {BOARD, INTERESTS} and not SHIFT_PATH.fullmatch(path):
            return response
        guard()
        scope = (_number(request.GET.get('organization')) if path == BOARD else
                 _number(request.GET.get('user')) if path == INTERESTS else None)
        write_json(getattr(settings, 'NATIVE_SHIFT_BOARD_HTTP_PATH', HTTP),
                   {'method': request.method, 'path': path, 'status': response.status_code,
                    'scope': scope}, append=True)
        return response


@transaction.atomic
def seed_native_shift_board(*, baseline_path=BASELINE, flow_path=FLOW):
    guard()
    from onboarding.models import OwnerOnboarding, PharmacistOnboarding
    from organizations.models import Organization, Pharmacy
    from organizations.proprietor_test_support import verified_publication_proprietor
    from shifts.models import Shift, ShiftSlot
    from users.models import User

    actor = User.objects.get(email=ACTOR, role='PHARMACIST', is_otp_verified=True,
                             is_mobile_verified=True, accepted_terms=True)
    PharmacistOnboarding.objects.get(user=actor, verified=True, ahpra_verified=True)
    if User.objects.filter(email=OWNER).exists():
        raise RuntimeError('Use a fresh disposable native database for J04.')
    owner = User.objects.create_user(email=OWNER, password=None, role='OWNER',
                                     first_name='Native J04', last_name='Owner')
    profile = OwnerOnboarding.objects.create(user=owner, role='MANAGER')
    org = Organization.objects.create(name='Native J04 Board Group')
    starts = timezone.localdate() + timedelta(days=10)

    def posting(name, *, organization=None):
        pharmacy = Pharmacy.objects.create(name=name, owner=profile, organization=organization,
            verified=True, timezone='Australia/Brisbane', state='QLD', suburb='Brisbane')
        verified_publication_proprietor(pharmacy, owner)
        shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner, visibility='PLATFORM',
            role_needed='PHARMACIST', employment_type='LOCUM', rate_type='FIXED', fixed_rate='70.00',
            single_user_only=True, post_anonymously=False)
        ShiftSlot.objects.create(shift=shift, date=starts, start_time=time(9), end_time=time(17), rate='70.00')
        return shift

    target = posting(TARGET, organization=org)
    decoy = posting(DECOY)
    template = Path(settings.BASE_DIR).parent / 'frontend_mobile/.maestro/native-shift-board-application.yaml'
    source = template.read_text(encoding='utf-8')
    assert source.count('__NATIVE_J04_ORG__') == 2
    source = source.replace('__NATIVE_J04_ORG__', str(org.pk))
    Path(flow_path).write_text(source, encoding='utf-8')
    http = Path(getattr(settings, 'NATIVE_SHIFT_BOARD_HTTP_PATH', HTTP))
    write_json(baseline_path, {'actor': actor.pk, 'organization': org.pk, 'target': target.pk,
        'decoy': decoy.pk, 'http_offset': http.stat().st_size if http.exists() else 0,
        'financial': financial_snapshot(), 'flow_sha256': hashlib.sha256(source.encode()).hexdigest()})
    print('NATIVE_J04_SHIFT_BOARD_FIXTURE=READY')


def verify_native_shift_board(*, baseline_path=BASELINE, flow_path=FLOW):
    guard()
    from shifts.models import ShiftInterest, ShiftOffer, ShiftSlotAssignment
    from users.models import User

    data = json.loads(Path(baseline_path).read_text(encoding='utf-8'))
    actor = User.objects.get(pk=data['actor'], email=ACTOR, role='PHARMACIST')
    assert hashlib.sha256(Path(flow_path).read_bytes()).hexdigest() == data['flow_sha256']
    shift_ids = [data['target'], data['decoy']]
    saved = list(ShiftInterest.objects.filter(shift_id__in=shift_ids).values_list('shift_id', 'slot_id', 'user_id'))
    assert saved == [(data['target'], None, actor.pk)], 'Expected one whole-shift interest for the chosen posting and actor.'
    assert not ShiftOffer.objects.filter(shift_id__in=shift_ids).exists(), 'Applying is not an offer.'
    assert not ShiftSlotAssignment.objects.filter(shift_id__in=shift_ids).exists(), 'Applying is not a booking.'
    assert financial_snapshot() == data['financial'], 'Applying must not alter money records.'

    http = Path(getattr(settings, 'NATIVE_SHIFT_BOARD_HTTP_PATH', HTTP))
    with http.open('rb') as stream:
        assert data['http_offset'] <= os.fstat(stream.fileno()).st_size, 'The HTTP evidence was truncated.'
        stream.seek(data['http_offset'])
        rows = [json.loads(line) for line in stream]
    detail = f"/api/v1/shifts/{data['target']}/"
    post = detail + 'express_interest/'
    writes = [row for row in rows if row['method'] != 'GET']
    assert writes == [{'method': 'POST', 'path': post, 'status': 201, 'scope': None}], 'Expected exactly one accepted application write, without replay.'
    write_index = rows.index(writes[0])
    scoped_board = {'method': 'GET', 'path': BOARD, 'status': 200, 'scope': data['organization']}
    detail_read = {'method': 'GET', 'path': detail, 'status': 200, 'scope': None}
    interest_read = {'method': 'GET', 'path': INTERESTS, 'status': 200, 'scope': actor.pk}
    before = rows[:write_index]
    after = rows[write_index + 1:]
    assert scoped_board in before and detail_read in before[before.index(scoped_board) + 1:], 'Apply must start from the scoped Board.'
    assert scoped_board in after, 'Board did not reload after submitting the application.'
    reopened = after[after.index(scoped_board) + 1:]
    assert detail_read in reopened and interest_read in reopened, 'Expected fresh exact detail and authenticated status reads after Board reopen.'
    print('NATIVE_J04_SCOPED_BOARD_APPLICATION_AND_REOPEN=PASS')
