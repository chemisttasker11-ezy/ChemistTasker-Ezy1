"""Real PostgreSQL parent/account waits at the actual claim-mail boundary."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import make_owner_with_pharmacy
from organizations.claim_delivery import deliver_current_claim_email
from organizations.models import Organization, Pharmacy
from organizations.test_claim_delivery import ClaimDeliveryFixture
from users.models import User


@skipUnless(connection.vendor == 'postgresql', 'Real claim delivery/account contention')
class ClaimEmailPostgresTests(ClaimDeliveryFixture, TransactionTestCase):
    def invoke(self, operation, *, attempted=None, table=None):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if attempted and f'FROM "{table}"' in sql and 'FOR ' in sql:
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return operation()
        finally:
            connections.close_all()

    def test_owner_erasure_wins_while_worker_waits_for_current_identity(self):
        attempted = Event()
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.owner.pk)
                future = pool.submit(self.invoke, lambda: deliver_current_claim_email(self.claim.pk, self.owner.pk),
                                     attempted=attempted, table=User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.erase(self.owner)
            self.assertFalse(future.result(timeout=15))
        smtp.assert_not_called()

    def test_response_membership_revoked_during_user_wait_is_reread(self):
        self.claim.mark_rejected(self.owner, 'Private response')
        attempted = Event()
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.admin.pk)
                future = pool.submit(self.invoke,
                    lambda: deliver_current_claim_email(self.claim.pk, self.admin.pk, response=True),
                    attempted=attempted, table=User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.membership.delete()
            self.assertFalse(future.result(timeout=15))
        smtp.assert_not_called()

    def test_parent_wait_does_not_redirect_a_captured_owner_job(self):
        _, replacement = make_owner_with_pharmacy('Replacement owner')
        attempted = Event()
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update().get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: deliver_current_claim_email(self.claim.pk, self.owner.pk),
                                     attempted=attempted, table=Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=replacement.owner)
            self.assertFalse(future.result(timeout=15))
        smtp.assert_not_called()

    def test_started_smtp_handoff_finishes_before_final_erasure(self):
        entered, release, erasure_attempted = Event(), Event(), Event()

        def provider(*args, **kwargs):
            entered.set()
            if not release.wait(10):
                raise TimeoutError('Synthetic SMTP handoff release expired')
            return 1

        with patch('django.core.mail.message.EmailMultiAlternatives.send', side_effect=provider) as smtp, \
                ThreadPoolExecutor(max_workers=2) as pool:
            delivery = pool.submit(self.invoke, lambda: deliver_current_claim_email(self.claim.pk, self.owner.pk))
            try:
                self.assertTrue(entered.wait(5))
                erasure = pool.submit(self.invoke, lambda: self.erase(self.owner),
                    attempted=erasure_attempted, table=User._meta.db_table)
                self.assertTrue(erasure_attempted.wait(5))
                self.assertFalse(erasure.done())
            finally:
                release.set()
            self.assertTrue(delivery.result(timeout=15))
            erasure.result(timeout=15)
        smtp.assert_called_once()
        self.owner.refresh_from_db()
        self.assertIsNotNone(self.owner.deleted_at)
