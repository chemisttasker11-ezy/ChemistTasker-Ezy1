"""Real PostgreSQL lock waits for invoice money notices; no provider calls."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier
from time import monotonic
from queue import Queue
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_user
from invoicing import payment_notifications as notices
from invoicing.models import Invoice, InvoicePaymentStatusChange
from invoicing.test_payment_notifications import InvoiceNoticeFixture
from notifications.models import AlertEvent
from organizations.models import PharmacyAdmin
from worker_finance.models import Payment
from worker_finance.services import save_draft


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL row/FK locks.')
class InvoicePaymentNoticeRaces(InvoiceNoticeFixture, TransactionTestCase):
    def _thread(self, call, *, pids=None):
        close_old_connections()
        try:
            with connection.cursor() as cursor:
                cursor.execute("SET lock_timeout = '6s'")
                cursor.execute("SET statement_timeout = '12s'")
                if pids is not None:
                    cursor.execute('SELECT pg_backend_pid()')
                    pids.put(cursor.fetchone()[0])
            return call()
        finally:
            connection.close()

    def _assert_blocked(self, waiter, holder):
        deadline = monotonic() + 4
        blockers = []
        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_blocking_pids(%s)', [waiter])
                blockers = cursor.fetchone()[0]
            if holder in blockers:
                break
        self.assertIn(holder, blockers, 'The request did not reach the held PostgreSQL row lock.')

    def test_opposite_actors_can_record_and_notify_each_other_without_fk_deadlock(self):
        other = make_user('PHARMACIST')
        for user in (self.worker, other):
            PharmacyAdmin.objects.create(user=user, pharmacy=self.pharmacy, is_active=True,
                admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        first = self.invoice()
        second = self.invoice(user=other)
        entered = Barrier(2)
        original = notices.record_payment_alert

        def overlap(**kwargs):
            # Both transactions have their actor, invoice and payment locks.
            # Each receipt then references the opposite, currently locked User.
            entered.wait(timeout=8)
            return original(**kwargs)

        with patch('invoicing.payment_notifications.record_payment_alert', side_effect=overlap):
            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(self._thread, lambda row=row: self.receipt(row))
                           for row in (first, second)]
                for future in futures:
                    future.result(timeout=15)
        self.assertEqual(Payment.objects.count(), 2)
        self.assertEqual(AlertEvent.objects.filter(kind=notices.PAYMENT_KIND).count(), 8)
        for user, invoice in ((self.worker, second), (other, first)):
            self.assertTrue(AlertEvent.objects.filter(user=user,
                event_key=notices._payment_key(invoice.payments.get())).exists())

    def test_different_payers_racing_mark_paid_record_only_one_remaining_payment(self):
        invoice = self.invoice()
        ready = Barrier(2)

        def pay(actor, resource):
            def wait_before_invoice(execute, sql, params, many, context):
                if 'FOR UPDATE' in sql and 'FROM "invoicing_invoice"' in sql:
                    if not getattr(wait_before_invoice, 'waited', False):
                        wait_before_invoice.waited = True
                        ready.wait(timeout=8)
                return execute(sql, params, many, context)
            with connection.execute_wrapper(wait_before_invoice):
                response = client_for(actor).post(
                    f'/api/v1/finance/{resource}/{invoice.pk}/mark-paid/', {'version': 1}, format='json')
            return response.status_code, response.data

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self._thread, lambda actor=actor, resource=resource: pay(actor, resource))
                       for actor, resource in ((self.worker, 'invoices'), (self.manager, 'received-invoices'))]
            results = [future.result(timeout=15) for future in futures]
        self.assertEqual([status for status, _ in results], [200, 200], results)
        self.assertEqual(invoice.payments.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind=notices.PAYMENT_KIND).count(), 3)

    def test_revoked_manager_after_invoice_wait_cannot_change_legacy_or_finance_status(self):
        for legacy in (False, True):
            with self.subTest(legacy=legacy):
                invoice = self.legacy() if legacy else self.invoice()
                PharmacyAdmin.objects.filter(pk=self.grant.pk).update(is_active=True)
                pids = Queue()

                def update():
                    client = client_for(self.manager)
                    if legacy:
                        response = client.patch(f'/api/v1/invoices/{invoice.pk}/', {'status': 'paid'}, format='json')
                    else:
                        response = client.post(f'/api/v1/finance/received-invoices/{invoice.pk}/mark-paid/',
                                               {'version': 1}, format='json')
                    return response.status_code, response.data

                with ThreadPoolExecutor(max_workers=1) as pool:
                    with transaction.atomic():
                        Invoice.objects.select_for_update().get(pk=invoice.pk)
                        with connection.cursor() as cursor:
                            cursor.execute('SELECT pg_backend_pid()')
                            holder = cursor.fetchone()[0]
                        future = pool.submit(self._thread, update, pids=pids)
                        self._assert_blocked(pids.get(timeout=4), holder)
                        PharmacyAdmin.objects.filter(pk=self.grant.pk).update(is_active=False)
                    result = future.result(timeout=15)
                self.assertEqual(result[0], 403, result)
                invoice.refresh_from_db()
                self.assertEqual((invoice.status, invoice.review_status), ('sent', 'NONE'))
                self.assertFalse(invoice.payments.exists())
                self.assertFalse(invoice.payment_status_changes.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_payment_waits_for_save_actor_before_taking_invoice_and_binds_resulting_revision(self):
        invoice, data = self.saved_external()
        pids = Queue()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                # Save's existing account-first lock must remain compatible with
                # the new command. Invoice-first would fail the NOWAIT below.
                type(self.worker).objects.select_for_update().get(pk=self.worker.pk)
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_backend_pid()')
                    holder = cursor.fetchone()[0]
                future = pool.submit(self._thread, lambda: self.receipt(invoice), pids=pids)
                self._assert_blocked(pids.get(timeout=4), holder)
                Invoice.objects.select_for_update(nowait=True).get(pk=invoice.pk)
                payload = deepcopy(data)
                payload.update(version=invoice.version, notes='Saved before payment')
                saved = save_draft(self.worker, payload, invoice.pk)
                self.assertEqual(saved.version, 2)
            future.result(timeout=15)
        payment = invoice.payments.get()
        self.assertEqual(payment.invoice_version, 2)
        event = AlertEvent.objects.get(user=self.worker, event_key=notices._payment_key(payment))
        self.assertTrue(notices.authorize_invoice_payment_alert(event))

    def test_both_http_mark_paid_actions_wait_for_the_actor_before_taking_invoice(self):
        for actor, resource in ((self.worker, 'invoices'), (self.manager, 'received-invoices')):
            with self.subTest(resource=resource):
                invoice = self.invoice()
                pids = Queue()

                def update():
                    response = client_for(actor).post(f'/api/v1/finance/{resource}/{invoice.pk}/mark-paid/',
                                                     {'version': 1}, format='json')
                    return response.status_code, response.data

                with ThreadPoolExecutor(max_workers=1) as pool:
                    with transaction.atomic():
                        type(actor).objects.select_for_update().get(pk=actor.pk)
                        with connection.cursor() as cursor:
                            cursor.execute('SELECT pg_backend_pid()')
                            holder = cursor.fetchone()[0]
                        future = pool.submit(self._thread, update, pids=pids)
                        self._assert_blocked(pids.get(timeout=4), holder)
                        Invoice.objects.select_for_update(nowait=True).get(pk=invoice.pk)
                    result = future.result(timeout=15)
                self.assertEqual(result[0], 200, result)
                self.assertEqual(invoice.payments.count(), 1)

    def test_committed_recipient_revocation_during_emission_preserves_payment_and_status(self):
        original = notices.invoice_payment_content

        def revoke_recipient(**kwargs):
            if kwargs['user_id'] == self.manager.pk:
                # A real independent commit must survive the unavailable
                # recipient's savepoint rollback in emit_financial_alert.
                with ThreadPoolExecutor(max_workers=1) as pool:
                    pool.submit(self._thread, lambda: PharmacyAdmin.objects.filter(
                        pk=self.grant.pk).update(is_active=False)).result(timeout=10)
            return original(**kwargs)

        invoice, legacy = self.invoice(), self.legacy()
        for row, kind in ((invoice, notices.PAYMENT_KIND), (legacy, notices.STATUS_KIND)):
            PharmacyAdmin.objects.filter(pk=self.grant.pk).update(is_active=True)
            with patch('invoicing.payment_notifications.invoice_payment_content', side_effect=revoke_recipient):
                if kind == notices.PAYMENT_KIND:
                    self.receipt(row)
                else:
                    response = self.change(row, self.worker, 'paid')
                    self.assertEqual(response.status_code, 200, response.data)
            self.grant.refresh_from_db()
            self.assertFalse(self.grant.is_active)
            self.assertEqual(set(AlertEvent.objects.filter(kind=kind).values_list('user_id', flat=True)),
                             {self.worker.pk, self.owner.pk})
        self.assertEqual(invoice.payments.count(), 1)
        legacy.refresh_from_db()
        self.assertEqual(legacy.status, 'paid')
        self.assertEqual(legacy.payment_status_changes.count(), 1)

    def test_opposite_legacy_status_actors_can_notify_each_other(self):
        other = make_user('PHARMACIST')
        for user in (self.worker, other):
            PharmacyAdmin.objects.create(user=user, pharmacy=self.pharmacy, is_active=True,
                admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        first, second = self.legacy(), self.legacy(user=other)
        entered = Barrier(2)
        original = notices.record_payment_status_alert

        def overlap(**kwargs):
            entered.wait(timeout=8)
            return original(**kwargs)

        with patch('invoicing.payment_notifications.record_payment_status_alert', side_effect=overlap):
            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(self._thread, lambda row=row: self.change(row, row.user, 'paid'))
                           for row in (first, second)]
                results = [future.result(timeout=15) for future in futures]
        self.assertEqual([response.status_code for response in results], [200, 200])
        self.assertEqual(InvoicePaymentStatusChange.objects.count(), 2)
        self.assertEqual(AlertEvent.objects.filter(kind=notices.STATUS_KIND).count(), 8)
