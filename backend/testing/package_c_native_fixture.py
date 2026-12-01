"""Disposable C route acceptance data; no provider calls or financial actions."""
import hashlib
import json
import os
from datetime import datetime, time, timedelta
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

from django.apps import apps
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.utils import timezone

CASE_ID = '3be3a885-1605-4441-bd19-225c3ef1a001'
REQUEST_ID = '3be3a885-1605-4441-bd19-225c3ef1a002'
REPLACEMENT_KEY = '3be3a885-1605-4441-bd19-225c3ef1a003'
CASE_KEY = '3be3a885-1605-4441-bd19-225c3ef1a004'
WORKER_EMAIL = 'native-smoke@example.test'
REFEREE_EMAIL = 'native-referee@acceptance.example.test'
REFEREE_PASSWORD = 'NativeReferee1234'
CANDIDATE_EMAIL = 'native-reference-candidate@acceptance.example.test'
CANDIDATE_NAME = 'Native Reference Candidate'
CASE_REASON = 'Native C original case reason'
DISPUTE_MESSAGE = 'Native C dispute review'
PRIVATE_EVIDENCE = 'Native C private support evidence'
BASELINE_PATH = '/tmp/package-c-native-baseline.json'


def guard():
    if (os.environ.get('APP_ENV') != 'test'
            or os.environ.get('DJANGO_SETTINGS_MODULE') != 'core.native_smoke_settings'
            or settings.EMAIL_BACKEND != 'django.core.mail.backends.locmem.EmailBackend'):
        raise RuntimeError('Package C native fixtures require isolated native settings and captured email')


def financial_snapshot():
    """Exact row fingerprints before C and before the separate invoice journey."""
    guard()
    result = {}
    for model in apps.get_models():
        if model._meta.app_label not in {'billing', 'invoicing', 'worker_finance'} and model.__name__ not in {
                'PillLedgerEntry', 'SuspensionRepostCredit', 'ShiftEscalationCheckoutAttempt', 'ShiftEscalationReservation'}:
            continue
        rows = list(model.objects.order_by('pk').values())
        encoded = json.dumps(rows, cls=DjangoJSONEncoder, sort_keys=True, separators=(',', ':')).encode()
        result[model._meta.label_lower] = {'rows': len(rows), 'sha256': hashlib.sha256(encoded).hexdigest()}
    assert result and 'invoicing.invoice' in result and 'rewards.pillledgerentry' in result
    return result


@transaction.atomic
def seed_package_c_native(worker, pharmacy, *, baseline_path=BASELINE_PATH):
    guard()
    if (worker.email != WORKER_EMAIL or worker.role != 'PHARMACIST'
            or pharmacy.name != 'Native Pharmacy A' or pharmacy.owner_id is None):
        raise RuntimeError('Package C native fixtures require the existing synthetic native worker and pharmacy')
    from onboarding.models import PharmacistOnboarding
    from onboarding.referee_models import RefereeRequest
    from onboarding.referee_requests import contact_fingerprint
    from shifts.cancellation_models import BookingCancellation, CancellationOccurrence, CancellationReplacementOccurrence
    from shifts.cancellation_policy import occurrence_financial_facts
    from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment

    owner, zone = pharmacy.owner.user, ZoneInfo(pharmacy.timezone)
    day = timezone.now().astimezone(zone).date() - timedelta(days=3)
    released = datetime.combine(day, time(10), zone)
    shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST',
                                employment_type='LOCUM', visibility='PLATFORM')
    slot = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(9), end_time=time(17),
                                   rate='70.00', planned_break_minutes=30)
    accepted = {'slot_id': slot.pk, 'date': day.isoformat(), 'start_time': '09:00:00',
                'end_time': '17:00:00', 'agreed_rate': '70.00', 'unpaid_break_minutes': 30}
    terms = {'booking_source': 'PUBLIC', 'source_visibility': 'PLATFORM', 'occurrences': [accepted]}
    assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=day, user=worker,
        unit_rate='70.00', engagement_terms_accepted_at=released - timedelta(days=1),
        engagement_terms_snapshot=terms, cover_released_at=released)
    facts = occurrence_financial_facts(assignment, released, fee_applies=False)
    case = BookingCancellation.objects.create(id=CASE_ID, shift=shift, pharmacy=pharmacy, worker=worker,
        requested_by=worker, original_actor_id=worker.pk, request_key=CASE_KEY, request_fingerprint='c' * 64,
        initiator='worker', kind='cancel', state='cancelled', reason=CASE_REASON, cancelled_at=released,
        fee_amount=0, fee_state='assessed', incident_state='none', public_origin=True,
        platform_remedy='not_requested', snapshot={'occurrences': [facts], 'fee_recipient': 'none',
            'pharmacy_owner_user_id': owner.pk, 'fee_amount': '0.00', 'super_amount': '0.00'})
    original = CancellationOccurrence.objects.create(case=case, assignment=assignment,
        original_assignment_id=assignment.pk, snapshot=facts)
    replacement = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(10, 30), end_time=time(17),
        rate='70.00', planned_break_minutes=15, unpublished_at=released)
    CancellationReplacementOccurrence.objects.create(case=case, original_occurrence=original,
        slot=replacement, actor=owner, original_actor_id=owner.pk, request_key=REPLACEMENT_KEY,
        snapshot={'date': day.isoformat(), 'start_time': '10:30:00', 'end_time': '17:00:00',
            'start_at': datetime.combine(day, time(10, 30), zone).isoformat(), 'end_at': facts['end_at'],
            'timezone': zone.key, 'agreed_rate': '70.00', 'unpaid_break_minutes': 15})

    referee = get_user_model().objects.create_user(email=REFEREE_EMAIL, password=REFEREE_PASSWORD,
        role='PHARMACIST', first_name='Native', last_name='Invited Referee', is_otp_verified=True,
        is_mobile_verified=True, accepted_terms=True)
    PharmacistOnboarding.objects.create(user=referee, verified=True, ahpra_verified=True)
    candidate = get_user_model().objects.create_user(email=CANDIDATE_EMAIL, password=None,
        role='PHARMACIST', first_name='Native Reference', last_name='Candidate', is_otp_verified=True,
        is_mobile_verified=True, accepted_terms=True)
    profile = PharmacistOnboarding.objects.create(user=candidate, referee1_name='Native Invited Referee',
        referee1_email=REFEREE_EMAIL, referee1_relation='SUPERVISOR', referee1_workplace='Native Pharmacy A')
    RefereeRequest.objects.create(id=REQUEST_ID, candidate=candidate, referee=referee, referee_index=1,
        recipient_email=REFEREE_EMAIL, contact_fingerprint=contact_fingerprint(profile, 1),
        expires_at=timezone.now() + timedelta(days=14))
    baseline = {'case_id': CASE_ID, 'request_id': REQUEST_ID, 'worker_id': worker.pk,
                'referee_id': referee.pk, 'candidate_id': candidate.pk, 'financial': financial_snapshot()}
    Path(baseline_path).write_text(json.dumps(baseline, sort_keys=True, indent=2) + '\n')
    print('NATIVE_PACKAGE_C_SYNTHETIC_FIXTURE=READY')


def verify_package_c_native(*, baseline_path=BASELINE_PATH):
    """Require actual UI writes, then recheck exact account scope and money rows."""
    guard()
    from rest_framework.test import APIClient
    from onboarding.models import PharmacistOnboarding, RefereeResponse
    from onboarding.referee_models import RefereeRequest
    from shifts.cancellation_models import BookingCancellation
    from shifts.cancellation_replacements import replacement_slot_matches
    from talent.personal_calendar_models import PersonalCalendarConnection

    baseline = json.loads(Path(baseline_path).read_text())
    worker = get_user_model().objects.get(email=WORKER_EMAIL, pk=baseline['worker_id'])
    referee = get_user_model().objects.get(email=REFEREE_EMAIL, pk=baseline['referee_id'])
    candidate = get_user_model().objects.get(email=CANDIDATE_EMAIL, pk=baseline['candidate_id'])
    assert baseline['case_id'] == CASE_ID and baseline['request_id'] == REQUEST_ID
    case = BookingCancellation.objects.get(pk=CASE_ID)
    assert case.state == 'disputed' and case.support_due_at is not None, 'Native cancellation dispute was not recorded.'
    action = case.actions.get(kind='dispute')
    assert (case.actions.count() == 1 and action.actor_id == worker.pk and action.original_actor_id == worker.pk
            and action.summary == DISPUTE_MESSAGE and action.private_evidence == PRIVATE_EVIDENCE
            and isinstance(action.request_key, UUID)), 'Native dispute identity or exact submitted fields changed.'
    assert (case.fee_amount == 0 and case.invoice_id is None and case.platform_remedy == 'not_requested'
            and case.reason == CASE_REASON and case.worker_id == worker.pk), 'Native case money or ownership changed.'
    mapping = case.replacement_occurrence
    original = mapping.original_occurrence
    assert (mapping.snapshot['unpaid_break_minutes'] == 15 and replacement_slot_matches(mapping)
            and original.assignment.engagement_terms_snapshot['occurrences'][0]['unpaid_break_minutes'] == 30
            and original.snapshot == case.snapshot['occurrences'][0]
            and original.assignment.cover_released_at == case.cancelled_at), 'Native accepted/replacement history changed.'

    request = RefereeRequest.objects.get(pk=REQUEST_ID)
    profile = PharmacistOnboarding.objects.get(user=candidate)
    assert (request.state == 'DECLINED' and request.completed_at is not None
            and request.candidate_id == candidate.pk and request.referee_id == referee.pk
            and request.recipient_email == REFEREE_EMAIL and profile.referee1_rejected
            and not profile.referee1_confirmed), 'Native invited-account decline was not recorded.'
    assert not RefereeResponse.objects.exists(), 'The decline journey unexpectedly submitted a questionnaire.'
    assert not PersonalCalendarConnection.objects.exists(), 'Permission checks must not create calendar consent.'

    wrong = APIClient(); wrong.force_authenticate(user=worker)
    response = wrong.get(f'/api/v1/onboarding/submit-reference/{REQUEST_ID}/')
    assert response.status_code == 403 and CANDIDATE_NAME not in str(response.data), 'Wrong account received candidate context.'
    invited = APIClient(); invited.force_authenticate(user=referee)
    response = invited.get(f'/api/v1/onboarding/submit-reference/{REQUEST_ID}/')
    assert response.status_code == 200 and response.data['state'] == 'DECLINED'
    response = invited.get(f'/api/v1/booking-cancellations/{CASE_ID}/')
    assert response.status_code == 404 and CASE_REASON not in str(response.data), 'Other account received the original case.'
    response = invited.get('/api/v1/booking-cancellations/')
    assert response.status_code == 200 and not response.data['cases'] and CASE_REASON not in str(response.data)
    response = wrong.get(f'/api/v1/booking-cancellations/{CASE_ID}/')
    assert response.status_code == 200 and PRIVATE_EVIDENCE not in str(response.data), 'Private evidence leaked into ordinary case history.'
    assert financial_snapshot() == baseline['financial'], 'Financial rows changed during the Package C route journey.'
    print(f'NATIVE_PACKAGE_C_DISPUTE_DECLINE_SCOPE_NO_FINANCE=PASS case={CASE_ID} request={REQUEST_ID}')
