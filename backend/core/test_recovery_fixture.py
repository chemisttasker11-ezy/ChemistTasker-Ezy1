"""Synthetic PostgreSQL backup evidence; never operate against application databases."""
import hashlib
import json
import os
from pathlib import Path
from django.conf import settings
from django.db import connection

SYNTHETIC_EMAIL = 'recovery-fixture@release.example.test'
RECOVERY_CASE_ID = '0f81b769-c7e6-42ec-9035-3a2c3b07a001'
RECOVERY_REPLACEMENT_KEY = '0f81b769-c7e6-42ec-9035-3a2c3b07a002'
RECOVERY_REFEREE_ID = '0f81b769-c7e6-42ec-9035-3a2c3b07a003'
RECOVERY_CALENDAR_DEVICE = '0f81b769-c7e6-42ec-9035-3a2c3b07a004'
RECOVERY_CALENDAR_CONSENT = '0f81b769-c7e6-42ec-9035-3a2c3b07a005'
RECOVERY_FOUNDATION_EVENT = 'recovery:pharmacy-foundation'


def guard():
    db = connection.settings_dict
    if (os.environ.get('APP_ENV') != 'test' or connection.vendor != 'postgresql'
            or not db['NAME'].startswith('ct_release_') or db['HOST'] not in {'127.0.0.1', 'localhost'}):
        raise RuntimeError('Recovery evidence requires the isolated ct_release_ PostgreSQL database')


def seed_baseline():
    guard()
    from django.contrib.auth import get_user_model
    from onboarding.models import PharmacistOnboarding
    user = get_user_model().objects.create_user(email=SYNTHETIC_EMAIL, role='PHARMACIST', password='disposable-rehearsal')
    PharmacistOnboarding.objects.create(user=user, tfn_number='123456782')
    verify_identity()


def verify_identity():
    guard()
    from onboarding.models import PharmacistOnboarding
    from client_profile.fields import EncryptedTextField
    row = PharmacistOnboarding.objects.get(user__email=SYNTHETIC_EMAIL)
    field = row._meta.get_field('tfn_number')
    assert row.tfn_number == '123456782'
    assert isinstance(field, EncryptedTextField)
    assert field.deconstruct()[1] == 'client_profile.fields.EncryptedTextField'
    with connection.cursor() as cursor:
        cursor.execute(f'SELECT tfn_number FROM {connection.ops.quote_name(row._meta.db_table)} WHERE id = %s', [row.pk])
        raw = cursor.fetchone()[0]
    assert raw.startswith('enc1$') and '123456782' not in raw
    return hashlib.sha256(raw.encode()).hexdigest()


def seed_candidate():
    guard()
    from django.contrib.auth import get_user_model
    from billing.models import FulfillmentCheckout, FulfillmentReservation, ShiftPayment
    from client_profile.characterization_support import make_owner_with_pharmacy, make_assignment
    from django.utils import timezone
    from onboarding.models import PharmacistOnboarding
    from worker_finance.services import internal_invoice_prefill, save_draft
    owner, pharmacy = make_owner_with_pharmacy('Synthetic recovery only')
    user = get_user_model().objects.get(email=SYNTHETIC_EMAIL)
    shift, slot, assignment = make_assignment(pharmacy, owner, user)
    payment = ShiftPayment.objects.create(owner=owner, shift=shift, stripe_payment_intent_id='pi_synthetic_restore',
        amount_aud='30.00', payment_type='fulfillment', payment_method='card', status='paid', paid_at=timezone.now(),
        reconciliation_required=True, reconciliation_reason='locked_payroll_period')
    attempt = FulfillmentCheckout.objects.create(shift=shift, original_shift_id=shift.pk, actor=owner, offer_ids=[],
        parameters={'metadata': {'synthetic_recovery': True}}, parameter_hash='synthetic', expected_amount_cents=3000,
        state=FulfillmentCheckout.State.COMPLETE, stripe_session_id='cs_synthetic_restore', payment=payment)
    FulfillmentReservation.objects.create(checkout=attempt, occurrence_key=f'{shift.pk}:{slot.pk}:{slot.date}')
    PharmacistOnboarding.objects.filter(user=user).update(payment_preference='ABN', abn='51824753556',
        abn_entity_confirmed=True, gst_registered=True)
    assignment.unit_rate = '70.00'
    assignment.payment_preference_snapshot = 'ABN'
    assignment.settlement_channel = 'INVOICE'
    assignment.engagement_kind = 'INDEPENDENT_CONTRACTOR'
    assignment.engagement_terms_accepted_at = timezone.now()
    assignment.engagement_terms_snapshot = {'gst_registered': True, 'super_payable_confirmed': False,
        'occurrences': [{'slot_id': slot.pk, 'date': str(slot.date), 'agreed_rate': '70.00'}]}
    assignment.save()
    record = save_draft(user, internal_invoice_prefill(user, [assignment.pk]))
    payload = dict(record.payload, version=record.version)
    payload['lines'][0]['quantity'] = '7.50'
    save_draft(user, payload, record.pk)
    seed_package_c(user, owner, pharmacy)
    # Candidate-only imports: the baseline checkout receives this file alone.
    from testing.recovery_engine_fixture import seed_engines
    seed_engines()
    verify_candidate()


def verify_candidate():
    guard()
    from billing.models import FulfillmentCheckout, ShiftPayment
    from invoicing.models import Invoice
    from worker_finance.documents import render_document_pdf
    from worker_finance.services import serialize_revision
    payment = ShiftPayment.objects.get(stripe_payment_intent_id='pi_synthetic_restore')
    assert payment.reconciliation_required and payment.amount_aud == 30
    attempt = FulfillmentCheckout.objects.get(payment=payment)
    assert attempt.reservations.filter(active=True).count() == 1
    record = Invoice.objects.get(user__email=SYNTHETIC_EMAIL, request_key__isnull=False)
    assert record.version == 2 and record.revisions.count() == 2
    for revision in record.revisions.all():
        assert render_document_pdf(serialize_revision(record, revision)).startswith(b'%PDF-')
    verify_package_c()
    from testing.recovery_engine_fixture import verify_engines
    verify_engines()


def seed_package_c(user, owner, pharmacy):
    """Candidate-only durable C records, with synthetic identities and no delivery.

    All new model imports stay in this candidate phase. The same file is copied
    to the historical checkout for seed_baseline()/inventory(), where these
    models do not exist. Direct case/referee fixtures exercise preservation;
    they do not pretend to execute the cancellation or invitation journey.
    """
    guard()
    from datetime import datetime, time, timedelta
    from uuid import UUID, uuid4
    from zoneinfo import ZoneInfo
    from django.contrib.auth import get_user_model
    from django.db import transaction
    from django.utils import timezone
    from billing.account_retention import preserve_account_financial_identity
    from client_profile.characterization_support import make_assignment
    from onboarding.models import PharmacistOnboarding
    from onboarding.referee_models import RefereeRequest
    from onboarding.referee_requests import contact_fingerprint
    from organizations.foundation_facts import foundation_snapshot
    from organizations.models import Organization
    from shifts.cancellation_models import (BookingCancellation, CancellationAction,
        CancellationOccurrence, CancellationReplacementOccurrence)
    from shifts.models import ShiftSlot
    from support.domain_history import record_domain_action
    from talent.personal_calendar import connect, synchronize

    with transaction.atomic():
        zone = ZoneInfo(pharmacy.timezone or 'Australia/Sydney')
        day = timezone.now().astimezone(zone).date()
        released = datetime.combine(day, time(10), zone)
        shift, slot, assignment = make_assignment(pharmacy, owner, user, day=day)
        shift.visibility = 'PLATFORM'
        shift.save(update_fields=['visibility'])
        slot.rate, slot.planned_break_minutes = '70.00', 30
        slot.save(update_fields=['rate', 'planned_break_minutes'])
        accepted = {'slot_id': slot.pk, 'date': day.isoformat(), 'start_time': '09:00:00',
                    'end_time': '17:00:00', 'agreed_rate': '70.00', 'unpaid_break_minutes': 30}
        terms = {'booking_source': 'PUBLIC', 'source_visibility': 'PLATFORM', 'occurrences': [accepted]}
        assignment.unit_rate = '70.00'
        assignment.engagement_terms_accepted_at = released - timedelta(days=1)
        assignment.engagement_terms_snapshot = terms
        assignment.cover_released_at = released
        assignment.save()
        facts = {**accepted, 'start_at': datetime.combine(day, time(9), zone).isoformat(),
                 'end_at': datetime.combine(day, time(17), zone).isoformat(), 'timezone': zone.key,
                 'terms_fingerprint': hashlib.sha256(json.dumps(terms, sort_keys=True,
                     separators=(',', ':')).encode()).hexdigest()}
        case = BookingCancellation.objects.create(id=RECOVERY_CASE_ID, shift=shift, pharmacy=pharmacy,
            worker=user, requested_by=user, original_actor_id=user.pk, request_key=uuid4(),
            request_fingerprint='a' * 64, initiator='worker', kind='cancel', state='cancelled',
            reason='Synthetic remaining-work recovery fixture.', cancelled_at=released,
            platform_remedy='choice_required', public_origin=True,
            snapshot={'occurrences': [facts], 'pharmacy_owner_user_id': owner.pk, 'fee_recipient': 'none'})
        occurrence = CancellationOccurrence.objects.create(case=case, assignment=assignment,
            original_assignment_id=assignment.pk, snapshot=facts)
        replacement = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(10, 30),
            end_time=time(17), rate='70.00', planned_break_minutes=15, unpublished_at=released)
        CancellationReplacementOccurrence.objects.create(case=case, original_occurrence=occurrence,
            slot=replacement, actor=owner, original_actor_id=owner.pk, request_key=RECOVERY_REPLACEMENT_KEY,
            snapshot={'date': day.isoformat(), 'start_time': '10:30:00', 'end_time': '17:00:00',
                      'start_at': datetime.combine(day, time(10, 30), zone).isoformat(),
                      'end_at': facts['end_at'], 'timezone': zone.key,
                      'agreed_rate': '70.00', 'unpaid_break_minutes': 15})
        CancellationAction.objects.create(case=case, actor=owner, original_actor_id=owner.pk,
            request_key=RECOVERY_REPLACEMENT_KEY, kind='remaining_prepared',
            summary='Synthetic remaining window prepared for recovery verification.',
            before={'state': 'cancelled'}, after={'state': 'cancelled', 'platform_remedy': 'choice_required'})

        referee = get_user_model().objects.create_user(email='referee-recovery@release.example.test',
            password='disposable-rehearsal', role='PHARMACIST')
        profile = PharmacistOnboarding.objects.get(user=user)
        profile.referee1_name, profile.referee1_relation = 'Synthetic referee', 'Supervisor'
        profile.referee1_workplace, profile.referee1_email = 'Synthetic recovery pharmacy', referee.email
        profile.save(update_fields=['referee1_name', 'referee1_relation', 'referee1_workplace', 'referee1_email'])
        RefereeRequest.objects.create(id=RECOVERY_REFEREE_ID, candidate=user, referee=referee,
            referee_index=1, recipient_email=referee.email, contact_fingerprint=contact_fingerprint(profile, 1),
            expires_at=timezone.now() + timedelta(days=14))

        operator = get_user_model().objects.create_user(email='operator-recovery@release.example.test',
            password='disposable-rehearsal', role='OWNER', is_staff=True)
        before = foundation_snapshot(pharmacy)
        pharmacy.organization = Organization.objects.create(name='Synthetic recovery organization',
                                                            slug='synthetic-recovery-organization')
        pharmacy.save(update_fields=['organization'])
        record_domain_action(actor=operator, category='foundation', operation='admin_change',
            reason_code='SUPPORT_CORRECTION', target_type=pharmacy._meta.label,
            target_reference=pharmacy.pk, subject_references=[owner.pk], before=before,
            after=foundation_snapshot(pharmacy), changed_fields=['organization'],
            event_key=RECOVERY_FOUNDATION_EVENT)
        preserve_account_financial_identity(user, ['invoicing.Invoice'])

        device, consent = UUID(RECOVERY_CALENDAR_DEVICE), UUID(RECOVERY_CALENDAR_CONSENT)
        connect(user, device, {'account_id': user.pk, 'consent_id': str(consent),
            'expected_consent_id': None, 'export_enabled': True, 'import_enabled': True})
        window = timezone.now().replace(second=0, microsecond=0) - timedelta(days=1)
        synchronize(user, device, {'account_id': user.pk, 'consent_id': str(consent), 'sequence': 7,
            'window_start': window.isoformat(), 'window_end': (window + timedelta(days=7)).isoformat(),
            'busy': [{'start_at': (window + timedelta(days=days, hours=1)).isoformat(),
                      'end_at': (window + timedelta(days=days, hours=2)).isoformat()} for days in (2, 4)]})


def verify_package_c():
    """Require the populated C graph, privacy boundary and protection metadata."""
    guard()
    from datetime import timedelta
    from django.contrib.auth import get_user_model
    from billing.models import AccountFinancialIdentity
    from onboarding.models import PharmacistOnboarding
    from onboarding.referee_models import RefereeRequest
    from onboarding.referee_requests import contact_fingerprint
    from organizations.foundation_facts import foundation_snapshot
    from shifts.cancellation_models import BookingCancellation, CancellationReplacementOccurrence
    from shifts.cancellation_replacements import replacement_slot_matches
    from support.models import DomainAction
    from talent.personal_calendar_models import PersonalCalendarConnection

    user = get_user_model().objects.get(email=SYNTHETIC_EMAIL)
    case = BookingCancellation.objects.filter(pk=RECOVERY_CASE_ID).first()
    mapping = CancellationReplacementOccurrence.objects.select_related(
        'case__pharmacy', 'slot', 'original_occurrence__assignment').filter(case_id=RECOVERY_CASE_ID).first()
    assert case is not None and mapping is not None, 'Recovered cancellation replacement is missing.'
    original = mapping.original_occurrence
    assert (case.worker_id == user.pk and original.case_id == case.pk
            and original.assignment_id == original.original_assignment_id
            and original.assignment.cover_released_at == case.cancelled_at
            and original.assignment.engagement_terms_snapshot['occurrences'][0]['unpaid_break_minutes'] == 30
            and original.snapshot == case.snapshot['occurrences'][0]
            and original.snapshot['slot_id'] != mapping.slot_id
            and mapping.snapshot['unpaid_break_minutes'] == 15
            and mapping.snapshot['end_at'] == original.snapshot['end_at']
            and str(mapping.request_key) == RECOVERY_REPLACEMENT_KEY
            and mapping.slot.unpublished_at is not None and replacement_slot_matches(mapping)
            and case.actions.filter(kind='remaining_prepared', request_key=RECOVERY_REPLACEMENT_KEY).count() == 1
            ), 'Recovered cancellation mapping or accepted history changed.'

    request = RefereeRequest.objects.select_related('referee').filter(pk=RECOVERY_REFEREE_ID).first()
    profile = PharmacistOnboarding.objects.get(user=user)
    assert (request is not None and request.candidate_id == user.pk and request.referee_id != user.pk
            and request.referee is not None and request.referee_index == 1 and request.state == 'OPEN'
            and request.recipient_email == request.referee.email == profile.referee1_email
            and request.contact_fingerprint == contact_fingerprint(profile, 1)
            and request.expires_at > request.created_at), 'Recovered referee request identity changed or is missing.'

    foundation = DomainAction.objects.filter(event_key=RECOVERY_FOUNDATION_EVENT).first()
    after = foundation_snapshot(case.pharmacy)
    before = {key: value for key, value in after.items() if key != 'organization_reference'}
    assert (foundation is not None and foundation.category == 'foundation'
            and foundation.target_type == case.pharmacy._meta.label
            and foundation.target_reference == str(case.pharmacy_id)
            and foundation.subject_references == [str(case.pharmacy.owner.user_id)]
            and foundation.reason_code == 'SUPPORT_CORRECTION' and foundation.changed_fields == ['organization']
            and foundation.before == before and foundation.after == after), 'Recovered foundation history changed.'

    retained = AccountFinancialIdentity.objects.filter(user=user).first()
    assert (retained is not None and retained.record_classes == ['invoicing.Invoice']
            and retained.required_years == 7 and retained.clock_status == 'OWNER_DECISION_PENDING'
            and json.loads(retained.identity_json) == {'first_name': user.first_name,
                'last_name': user.last_name, 'email': SYNTHETIC_EMAIL}), 'Retained financial identity changed.'
    with connection.cursor() as cursor:
        cursor.execute(f'SELECT identity_json FROM {connection.ops.quote_name(retained._meta.db_table)} WHERE id = %s', [retained.pk])
        encrypted = cursor.fetchone()[0]
    assert encrypted.startswith('enc1$') and SYNTHETIC_EMAIL not in encrypted, 'Retained financial identity lost encryption.'

    calendar = PersonalCalendarConnection.objects.filter(user=user, device_id=RECOVERY_CALENDAR_DEVICE).first()
    assert (calendar is not None and str(calendar.consent_id) == RECOVERY_CALENDAR_CONSENT
            and calendar.export_enabled and calendar.import_enabled and calendar.revoked_at is None
            and calendar.sequence == 7 and len(calendar.fingerprint) == 64 and calendar.synced_at is not None
            and calendar.window_end == calendar.window_start + timedelta(days=7)), 'Recovered calendar consent changed.'
    expected = [(calendar.window_start + timedelta(days=days, hours=1),
                 calendar.window_start + timedelta(days=days, hours=2)) for days in (2, 4)]
    assert list(calendar.busy_intervals.order_by('start_at').values_list('start_at', 'end_at')) == expected, 'Recovered calendar busy intervals changed.'

    # The existing whole-schema inventory compares tables/columns/constraints;
    # also require the recovered immutable-history triggers after restoration.
    with connection.cursor() as cursor:
        cursor.execute("SELECT c.relname, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid "
                       "JOIN pg_namespace n ON n.oid=c.relnamespace "
                       "WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O'")
        active_triggers = set(cursor.fetchall())
    assert {('shifts_cancellationreplacementoccurrence', 'shifts_cancellation_replacement_immutable'),
            ('shifts_cancellationaction', 'shifts_cancellation_action_immutable'),
            ('support_domainaction', 'support_history_immutable')} <= active_triggers, 'Recovered immutable history trigger is missing or disabled.'


def inventory(destination, *, baseline=None):
    guard()
    result = {'encrypted_identity': verify_identity(), 'tables': {}, 'columns': [], 'constraints': [], 'sequences': []}
    with connection.cursor() as cursor:
        for table in sorted(connection.introspection.table_names()):
            quoted = connection.ops.quote_name(table)
            cursor.execute(f"SELECT count(*), md5(coalesce(string_agg(row_to_json(t)::text, E'\\n' ORDER BY row_to_json(t)::text), '')) FROM {quoted} t")
            result['tables'][table] = cursor.fetchone()
        cursor.execute("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")
        result['columns'] = cursor.fetchall()
        cursor.execute("SELECT conrelid::regclass::text,conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2")
        result['constraints'] = cursor.fetchall()
        cursor.execute("SELECT sequencename,start_value,increment_by,last_value FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename")
        result['sequences'] = cursor.fetchall()
        if baseline is not None:
            # A whole-row JSON hash changes when a migration adds even a NULL
            # column. Keep the complete inventory above for exact restore checks,
            # and separately hash every original column in its original order.
            before = json.loads(Path(baseline).read_text())
            result['preexisting_tables'] = {}
            for table in before['tables']:
                columns = [row[1] for row in before['columns'] if row[0] == table]
                if table not in result['tables'] or not columns or len(set(columns)) != len(columns):
                    raise AssertionError(f'Invalid or missing pre-existing table/columns: {table}')
                names = ', '.join(connection.ops.quote_name(name) for name in columns)
                qualified = f'{connection.ops.quote_name("public")}.{connection.ops.quote_name(table)}'
                cursor.execute(f"SELECT count(*), md5(coalesce(string_agg(row_to_json(t)::text, E'\\n' ORDER BY row_to_json(t)::text), '')) FROM (SELECT {names} FROM {qualified}) t")
                result['preexisting_tables'][table] = cursor.fetchone()
    Path(destination).write_text(json.dumps(result, sort_keys=True, indent=2, default=str) + '\n')
    print(f'RECOVERY_INVENTORY={len(result["tables"])} tables')
