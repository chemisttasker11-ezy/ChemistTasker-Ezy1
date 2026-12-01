"""Populated recovered-C fixtures must survive the release recovery contract."""
import os
from unittest import skipUnless
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.db import DatabaseError, IntegrityError, connection, transaction
from django.test import TestCase

from billing.models import AccountFinancialIdentity
from core import test_recovery_fixture as fixture
from onboarding.referee_models import RefereeRequest
from organizations.models import Organization, Pharmacy
from shifts.cancellation_models import CancellationReplacementOccurrence
from support.models import DomainAction
from talent.personal_calendar_models import PersonalCalendarBusyInterval, PersonalCalendarConnection


def disposable_test_database():
    """Only adapt the fixture's ct_release_ guard to Django's isolated test DB.

    The real rehearsal still uses its original, unmodified loopback ct_release_
    guard. Django creates a separate test_* database for these regression tests.
    """
    if (os.environ.get('APP_ENV') != 'test' or connection.vendor != 'postgresql'
            or not connection.settings_dict['NAME'].startswith('test_')
            or connection.settings_dict['HOST'] not in {'127.0.0.1', 'localhost'}):
        raise RuntimeError('The fixture controls require a disposable local test database.')


@skipUnless(connection.vendor == 'postgresql', 'Recovery constraints require PostgreSQL')
class RecoveryPackageCTests(TestCase):
    def setUp(self):
        self.guard = patch.object(fixture, 'guard', disposable_test_database)
        self.guard.start()
        self.addCleanup(self.guard.stop)
        self.network = patch('requests.sessions.Session.request',
                             side_effect=AssertionError('Recovery fixtures cannot contact providers.'))
        self.network.start()
        self.addCleanup(self.network.stop)
        fixture.seed_baseline()
        fixture.seed_candidate()

    def test_candidate_rehearsal_seeds_every_recovered_domain(self):
        self.assertEqual(CancellationReplacementOccurrence.objects.count(), 1)
        self.assertEqual(RefereeRequest.objects.count(), 1)
        self.assertEqual(DomainAction.objects.filter(category='foundation').count(), 1)
        self.assertEqual(AccountFinancialIdentity.objects.count(), 1)
        self.assertEqual(PersonalCalendarConnection.objects.count(), 1)
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 2)
        fixture.verify_candidate()

    def test_missing_referee_request_is_not_accepted_as_a_restore(self):
        RefereeRequest.objects.all().delete()
        with self.assertRaisesMessage(AssertionError, 'referee request'):
            fixture.verify_candidate()

    def test_lost_or_reassigned_busy_time_is_not_accepted_as_a_restore(self):
        PersonalCalendarBusyInterval.objects.all().delete()
        with self.assertRaisesMessage(AssertionError, 'calendar busy'):
            fixture.verify_candidate()

    def test_changed_foundation_relationship_does_not_pass_its_recorded_history(self):
        pharmacy = Pharmacy.objects.get(name='Synthetic recovery only')
        other = Organization.objects.create(name='Unrelated synthetic organization', slug='recovery-wrong-org')
        Pharmacy.objects.filter(pk=pharmacy.pk).update(organization=other)
        with self.assertRaisesMessage(AssertionError, 'foundation history'):
            fixture.verify_candidate()

    def test_populated_records_retain_database_immutability(self):
        for model, column, value in (
            (CancellationReplacementOccurrence, 'snapshot', '{}'),
            (DomainAction, 'reason_code', 'USER_REQUEST'),
        ):
            with self.subTest(model=model._meta.label), self.assertRaises(DatabaseError):
                with transaction.atomic(), connection.cursor() as cursor:
                    cursor.execute(f'UPDATE {connection.ops.quote_name(model._meta.db_table)} '
                                   f'SET {connection.ops.quote_name(column)} = %s', [value])
        # Financial identity has an application-level immutable save contract;
        # do not claim its model guard is a PostgreSQL UPDATE trigger.
        retained = AccountFinancialIdentity.objects.get()
        with self.assertRaises(ValidationError):
            retained.clock_status = 'INVENTED_CLOCK'
            retained.save()
        fixture.verify_candidate()

    def test_referee_identity_and_calendar_interval_constraints_stay_live(self):
        referee = RefereeRequest.objects.get()
        with self.assertRaises(IntegrityError), transaction.atomic():
            RefereeRequest.objects.create(candidate=referee.candidate, referee=referee.referee,
                referee_index=referee.referee_index, recipient_email=referee.recipient_email,
                contact_fingerprint=referee.contact_fingerprint, expires_at=referee.expires_at)
        calendar = PersonalCalendarConnection.objects.get()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PersonalCalendarBusyInterval.objects.create(connection=calendar,
                start_at=calendar.window_start, end_at=calendar.window_start)
        fixture.verify_candidate()

    def test_missing_history_trigger_is_not_accepted_as_a_restore(self):
        with connection.cursor() as cursor:
            cursor.execute('ALTER TABLE support_domainaction DISABLE TRIGGER support_history_immutable')
        try:
            with self.assertRaisesMessage(AssertionError, 'history trigger'):
                fixture.verify_candidate()
        finally:
            with connection.cursor() as cursor:
                cursor.execute('ALTER TABLE support_domainaction ENABLE TRIGGER support_history_immutable')
        fixture.verify_candidate()
