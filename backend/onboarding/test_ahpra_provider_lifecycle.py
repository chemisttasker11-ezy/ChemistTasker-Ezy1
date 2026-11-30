"""Selected server providers cannot write through a changed or erased profile."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TestCase, TransactionTestCase, override_settings

from client_profile.characterization_support import client_for, make_user
from onboarding.models import PharmacistOnboarding
from onboarding.tasks import verify_ahpra_task
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle
from users.test_lifecycle_support import LifecycleTestBindings

NUMBER = 'PHA0001234567'
REPLACEMENT = 'PHA0007654321'


def register_html(path):
    with open(path, 'w', encoding='utf-8') as page:
        page.write('''<div class="practitioner-detail-header">
          <h2 class="practitioner-name">Synthetic Person</h2>
          <div class="reg-types"><span>General</span></div></div>
          <div class="practitioner-detail-body"><div class="practitioner-detail-section">
          <div class="section-row"><div class="field-title">Registration number</div>
          <div class="field-entry">PHA0001234567</div></div>
          <div class="section-row"><div class="field-title">Registration status</div>
          <div class="field-entry">Registered</div></div>
          <div class="section-row"><div class="field-title">Profession</div>
          <div class="field-entry">Pharmacy</div></div>
          <div class="section-row"><div class="field-title">Expiry date</div>
          <div class="field-entry">30/11/2099</div></div></div></div>''')


class ProviderProfileFixture(LifecycleTestBindings):
    def setUp(self):
        super().setUp()
        self.user = make_user('PHARMACIST', first_name='Synthetic', last_name='Person')
        self.profile = PharmacistOnboarding.objects.create(user=self.user, ahpra_number=NUMBER)

    def run_task(self, number=NUMBER):
        return verify_ahpra_task.run('PharmacistOnboarding', self.profile.pk,
                                    number, 'Synthetic', 'Person', self.user.email)

    def request_erasure(self):
        response = client_for(self.user).delete('/api/v1/account/',
            {'reason': 'Synthetic departure', 'pause_offered': True}, format='json')
        self.assertEqual(response.status_code, 202, response.data)
        return AccountLifecycle.objects.get(user=self.user).deletion_due_at

    def assert_unverified(self):
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.ahpra_verified)
        self.assertFalse(self.profile.ahpra_verification_note)
        self.assertFalse(self.profile.ahpra_registration_status)


@override_settings(AHPRA_SOURCE='scrapingbee')
class ServerProviderNumberTests(ProviderProfileFixture, TestCase):
    def test_old_queued_number_stops_before_clear_or_provider_access(self):
        PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(
            ahpra_number=REPLACEMENT, ahpra_verification_note='Current pending request')
        with patch('onboarding.tasks.ahpra_lookup') as lookup:
            self.run_task()
        lookup.assert_not_called()
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.ahpra_number, REPLACEMENT)
        self.assertEqual(self.profile.ahpra_verification_note, 'Current pending request')

    def test_equivalent_number_format_still_uses_the_current_registration(self):
        with patch('onboarding.tasks.ahpra_lookup', side_effect=lambda number, path, **kwargs: register_html(path)) as lookup:
            self.run_task('1234567')
        lookup.assert_called_once()
        self.profile.refresh_from_db()
        self.assertTrue(self.profile.ahpra_verified)


@skipUnless(connection.vendor == 'postgresql', 'Actual provider/profile row-lock waits require PostgreSQL.')
@override_settings(AHPRA_SOURCE='scrapingbee')
class ServerProviderLifecyclePostgresTests(ProviderProfileFixture, TransactionTestCase):
    def invoke(self, attempted, *, result=False):
        close_old_connections()
        locks = 0
        def observe(execute, sql, params, many, context):
            nonlocal locks
            if f'FROM "{PharmacistOnboarding._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                locks += 1
                if locks == (2 if result else 1):
                    attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                self.run_task()
        finally:
            connections.close_all()

    def change_during_clear(self, *, erase=False):
        due = self.request_erasure() if erase else None
        attempted = Event()
        with patch('onboarding.tasks.ahpra_lookup') as lookup, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                PharmacistOnboarding.objects.select_for_update().get(pk=self.profile.pk)
                future = pool.submit(self.invoke, attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                if erase:
                    self.assertTrue(finalize_account_deletion(self.user.pk, now=due))
                else:
                    PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_number=REPLACEMENT)
            future.result(timeout=10)
        lookup.assert_not_called()
        self.assert_unverified()
        self.assertEqual(self.profile.ahpra_number, NUMBER if erase else REPLACEMENT)
        if erase:
            self.user.refresh_from_db()
            self.assertIsNotNone(self.user.deleted_at)

    def change_during_result(self, *, erase=False):
        due = self.request_erasure() if erase else None
        requested, release, attempted = Event(), Event(), Event()
        def lookup(number, path, **kwargs):
            register_html(path)
            requested.set()
            if not release.wait(8):
                raise AssertionError('Synthetic provider was not released.')
        with patch('onboarding.tasks.ahpra_lookup', side_effect=lookup), ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(self.invoke, attempted, result=True)
            try:
                self.assertTrue(requested.wait(5))
                with transaction.atomic():
                    PharmacistOnboarding.objects.select_for_update().get(pk=self.profile.pk)
                    release.set()
                    self.assertTrue(attempted.wait(5))
                    self.assertFalse(future.done())
                    if erase:
                        self.assertTrue(finalize_account_deletion(self.user.pk, now=due))
                    else:
                        PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_number=REPLACEMENT)
                future.result(timeout=10)
            finally:
                release.set()
        self.assert_unverified()
        self.assertEqual(self.profile.ahpra_number, NUMBER if erase else REPLACEMENT)
        if erase:
            self.user.refresh_from_db()
            self.assertIsNotNone(self.user.deleted_at)

    def test_number_change_while_waiting_for_clear_prevents_provider_access(self):
        self.change_during_clear()

    def test_number_change_while_result_waits_discards_old_verification(self):
        self.change_during_result()

    def test_completed_erasure_while_waiting_for_clear_prevents_provider_access(self):
        self.change_during_clear(erase=True)

    def test_completed_erasure_while_result_waits_discards_private_result(self):
        self.change_during_result(erase=True)
