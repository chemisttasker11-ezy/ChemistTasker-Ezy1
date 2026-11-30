"""Concurrent agreement tasks must not both claim the same SMTP attempt."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections
from django.test import TransactionTestCase
from django.utils import timezone

from shifts import test_agreements as fixtures
from shifts.agreement_delivery import deliver_agreement
from shifts.agreements import record_booking_agreement
from shifts.models import BookingAgreementDelivery, ShiftOffer


@skipUnless(connection.vendor == 'postgresql', 'PostgreSQL durable email claim race')
class AgreementDeliveryPostgresTests(fixtures.AgreementFixture, TransactionTestCase):
    def test_parallel_delivery_tasks_have_one_committed_smtp_claim(self):
        self.offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        self.offer.engagement_terms_accepted_at = timezone.now()
        self.offer.engagement_terms_snapshot = self.terms
        self.offer.save(update_fields=['status', 'engagement_terms_accepted_at', 'engagement_terms_snapshot'])
        agreement = record_booking_agreement(self.offer)
        delivery = agreement.deliveries.get(user=self.worker)
        barrier = Barrier(2)
        table = f'FROM "{BookingAgreementDelivery._meta.db_table}"'

        def send():
            close_old_connections()
            touched = False
            def gate(execute, sql, params, many, context):
                nonlocal touched
                if not touched and table in sql and 'FOR UPDATE' in sql:
                    touched = True
                    barrier.wait(timeout=10)
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(gate):
                    return deliver_agreement(delivery.pk)
            finally:
                connections.close_all()

        with patch('shifts.agreement_delivery.render_agreement_pdf', return_value=b'%PDF-accepted-version'), \
                patch('shifts.agreement_delivery.EmailMessage.send', return_value=1) as smtp, \
                ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(send) for _ in range(2)]
            results = [future.result(timeout=20) for future in futures]
        smtp.assert_called_once()
        self.assertIn('sent', results)
        self.assertTrue(all(result in ('preparing', 'sending', 'sent') for result in results), results)
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, 'sent')
        self.assertEqual(delivery.attempts, 1)
        self.assertIsNotNone(delivery.sent_at)
