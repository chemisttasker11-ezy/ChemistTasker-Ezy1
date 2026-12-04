"""M8 cancellation pay uses M6 recipients, authority locks and retained history.

Only generated synthetic parties, the local mail backend and isolated databases
are used. The separate-connection cases require real PostgreSQL.
"""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import timedelta
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from invoicing.models import Invoice
from organizations.models import PharmacyAdmin
from shifts.booking_cancellation import prepare_cancellation_invoice, submit_case_response
from shifts.test_booking_cancellation import CancellationFixture
from worker_finance.delivery import begin_delivery, reserve_delivery
from worker_finance.models import Customer, Delivery
from worker_finance.services import save_draft, invoice_defaults, record_revision_state


class CancellationInvoiceFixture(CancellationFixture):
    legacy_worker_penalty = False

    def setUp(self):
        super().setUp()
        for target in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            mocker = patch(target)
            mocker.start()
            self.addCleanup(mocker.stop)
        self.manager = make_user('PHARMACY_MANAGER')
        self.admin = PharmacyAdmin.objects.create(user=self.manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER, is_active=True)
        if self.legacy_worker_penalty:
            self.case = self.seed_pre_correction_worker_invoice()
        else:
            self.case = prepare_cancellation_invoice(self.worker, case_id=self.cancel(actor=self.owner).pk,
                                                     request_key=uuid4())
        self.invoice = self.case.invoice
        self.client = client_for(self.manager if self.legacy_worker_penalty else self.worker)
        self.url = f'/api/v1/finance/invoices/{self.invoice.pk}/'
        self.received_url = f'/api/v1/finance/received-invoices/{self.invoice.pk}/'

    def seed_pre_correction_worker_invoice(self):
        """Historic bad financial data must remain readable, never collectible.

        This fixture intentionally bypasses the corrected M8 preparation gate;
        no current cancellation command is allowed to create this obligation.
        """
        case = self.cancel()
        customer = Customer.objects.create(owner=self.manager, name=self.worker.get_full_name(), email=self.worker.email)
        data = {**invoice_defaults(self.manager), 'request_key': str(uuid4()), 'customer_id': customer.pk,
            'invoice_date': str(timezone.localdate()), 'due_date': str(timezone.localdate() + timedelta(days=14)),
            'issuer_name': self.pharmacy.name, 'issuer_entity_type': 'company', 'gst_registered': False,
            'price_mode': 'exclusive', 'super_mode': 'none', 'super_confirmed': False,
            'lines': [{'description': 'Historic pre-correction worker fine', 'category_code': 'Miscellaneous',
                       'unit': 'Item', 'quantity': '1.00', 'unit_price': '72.00', 'discount': '0.00',
                       'tax_code': 'OUT_OF_SCOPE', 'super_eligible': False}]}
        invoice = save_draft(self.manager, data)
        invoice.source_snapshot = {'source': 'BOOKING_CANCELLATION', 'cancellation_id': str(case.pk),
            'fee_amount': '72.00', 'customer_created_for_cancellation': True, 'policy': 'pre-correction-test-only'}
        invoice.save(update_fields=['source_snapshot'])
        record_revision_state(invoice)
        case.invoice, case.fee_amount = invoice, 72
        case.snapshot = {**case.snapshot, 'fee_recipient': 'pharmacy', 'fee_amount': '72.00'}
        case.save(update_fields=['invoice', 'snapshot', 'fee_amount', 'updated_at'])
        return case

    def publish(self):
        # A synthetic already-delivered revision for recipient tests. The send
        # tests below exercise the actual durable claim and local mail backend.
        Delivery.objects.create(invoice=self.invoice, version=self.invoice.version, purpose='invoice',
            recipient=self.invoice.payload['customer']['email'], status='sent', sent_at=timezone.now())
        self.invoice.status = 'sent'
        self.invoice.save(update_fields=['status'])
        record_revision_state(self.invoice)

    def revoke(self):
        PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)

    def payload(self, **changes):
        return {**deepcopy(self.invoice.payload), 'version': self.invoice.version, **changes}

    def reserve(self):
        with transaction.atomic():
            invoice = Invoice.objects.select_for_update().get(pk=self.invoice.pk)
            return reserve_delivery(invoice, invoice.payload['customer']['email'])[0]


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationInvoiceAccessTests(CancellationInvoiceFixture, TestCase):
    legacy_worker_penalty = True

    def test_authorized_named_board_and_current_issuer_read_keep_private_contacts_out(self):
        board = self.client.get('/api/v1/booking-cancellations/').data
        case = next(row for row in board['cases'] if row['id'] == str(self.case.pk))
        self.assertEqual((case['worker_name'], case['pharmacy_name']),
                         (self.worker.get_full_name(), self.pharmacy.name))
        self.assertNotIn(self.worker.email, str(case))
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIn('no-store', response['Cache-Control'])

    def test_revocation_hides_list_history_pdf_and_case_created_customer(self):
        self.revoke()
        for path in (self.url, self.url + 'revisions/1/', self.url + 'revisions/1/pdf/', self.url + 'pdf/',
                     f'/api/v1/invoices/{self.invoice.pk}/', f'/api/v1/invoices/{self.invoice.pk}/pdf/',
                     f'/api/v1/finance/customers/{self.invoice.customer_id}/'):
            with self.subTest(path=path), patch('worker_finance.documents.render_pdf') as pdf:
                response = self.client.get(path)
                self.assertIn(response.status_code, (403, 404), response.content)
                self.assertNotIn(self.worker.email, response.content.decode())
                pdf.assert_not_called()
        for path in ('/api/v1/finance/invoices/', '/api/v1/invoices/', '/api/v1/finance/customers/'):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertNotIn(self.worker.email, str(response.data))
        worksheet = self.client.get('/api/v1/finance/bas-worksheet/', {
            'start': timezone.localdate(), 'end': timezone.localdate(), 'basis': 'accrual'})
        self.assertEqual(worksheet.status_code, 200, worksheet.data)
        self.assertEqual(worksheet.data['G1'], '0.00')

    def test_revocation_refuses_edit_send_duplicate_super_payment_and_reminder(self):
        self.revoke()
        commands = [('patch', self.url, self.payload()),
            ('post', self.url + 'send/', {'version': 1, 'confirmed': True}),
            ('post', self.url + 'issue/', {'version': 1, 'confirmed': True}),
            ('post', self.url + 'duplicate/', {'request_key': str(uuid4())}),
            ('post', self.url + 'super-document/', {'version': 1}),
            ('post', self.url + 'mark-paid/', {'version': 1}),
            ('post', self.url + 'payments/', {'request_key': str(uuid4()), 'date': str(timezone.localdate()), 'amount': '1.00'}),
            ('post', self.url + 'remind/', {'version': 1, 'confirmed': True, 'request_key': str(uuid4())}),
            ('post', f'/api/v1/invoices/{self.invoice.pk}/send/', {})]
        with patch('django.core.mail.EmailMessage.send') as smtp, patch('invoicing.tasks.queue_invoice_email') as queue:
            for method, path, data in commands:
                with self.subTest(path=path):
                    response = getattr(self.client, method)(path, data, format='json')
                    self.assertIn(response.status_code, (403, 404), response.content)
            smtp.assert_not_called()
            queue.assert_not_called()
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.version, 1)
        self.assertEqual(self.invoice.revisions.count(), 1)
        self.assertFalse(self.invoice.payments.exists())
        self.assertFalse(Delivery.objects.exists())

    def test_revoked_case_only_contact_cannot_be_reused_to_preview_or_create_external_invoice(self):
        self.revoke()
        for path in ('/api/v1/finance/invoices/preview/', '/api/v1/finance/invoices/'):
            response = self.client.post(path, self.payload(request_key=str(uuid4())), format='json')
            self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(Invoice.objects.count(), 1)

    def test_reusing_a_case_customer_does_not_turn_it_into_a_permanent_personal_contact(self):
        # A financial snapshot remains an audited financial snapshot; it does
        # not authorize later browsing/editing of the case-derived live contact.
        personal = save_draft(self.manager, self.payload(request_key=str(uuid4())))
        self.assertEqual(personal.customer_id, self.invoice.customer_id)
        self.revoke()
        response = self.client.get(f'/api/v1/finance/customers/{self.invoice.customer_id}/')
        self.assertEqual(response.status_code, 404, response.data)
        response = self.client.get('/api/v1/finance/customers/')
        self.assertNotIn(self.worker.email, str(response.data))

    def test_dispute_blocks_both_send_paths_and_fee_revisions_without_rewriting_history(self):
        submit_case_response(self.worker, case_id=self.case.pk, kind='dispute', message='Please review the fee',
            evidence='Synthetic private proof', request_key=uuid4())
        with patch('django.core.mail.EmailMessage.send') as smtp, patch('invoicing.tasks.queue_invoice_email') as queue:
            for path in (self.url + 'send/', f'/api/v1/invoices/{self.invoice.pk}/send/'):
                response = self.client.post(path, {'version': 1, 'confirmed': True}, format='json')
                self.assertEqual(response.status_code, 400, response.data)
            smtp.assert_not_called()
            queue.assert_not_called()
        edited = self.client.patch(self.url, self.payload(notes='New note'), format='json')
        self.assertEqual(edited.status_code, 400, edited.data)
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.version, 1)
        self.assertEqual(self.invoice.revisions.count(), 1)
        self.assertFalse(Delivery.objects.exists())

    def test_legacy_worker_penalty_cannot_be_revised_sent_or_recorded_as_paid(self):
        before = deepcopy(self.invoice.revisions.get().payload)
        for path, data in ((self.url + 'send/', {'version': 1, 'confirmed': True}),
                           (self.url + 'mark-paid/', {'version': 1}),
                           (self.url + 'payments/', {'request_key': str(uuid4()), 'date': str(timezone.localdate()), 'amount': '72.00'})):
            with self.subTest(path=path), patch('django.core.mail.EmailMessage.send') as smtp:
                response = self.client.post(path, data, format='json')
                self.assertEqual(response.status_code, 400, response.data)
                smtp.assert_not_called()
        self.assertEqual(self.client.patch(self.url, self.payload(notes='Cannot legitimize the fine'), format='json').status_code, 400)
        self.assertEqual(self.invoice.revisions.get().payload, before)
        self.assertFalse(self.invoice.payments.exists())
        delivery = self.reserve()
        self.assertEqual(begin_delivery(delivery.pk), (False, False))
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, 'cancelled')


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class ApprovedCancellationInvoiceAccessTests(CancellationInvoiceFixture, TestCase):
    def test_legacy_self_initiated_pharmacy_cancellation_is_readable_but_never_collectible(self):
        from shifts.booking_cancellation import resolve_cancellation_case
        original = deepcopy(self.invoice.revisions.get().payload)
        # Synthetic historical row from the old dual-role creation bypass. New
        # case commands cannot create this counterparty authorization.
        self.case.original_actor_id, self.case.requested_by = self.worker.pk, self.worker
        self.case.save(update_fields=['original_actor_id', 'requested_by', 'updated_at'])
        self.assertEqual(self.client.get(self.url).status_code, 200)
        projection = self.client.get(f'/api/v1/booking-cancellations/{self.case.pk}/').data
        self.assertEqual(projection['fee_state'], 'review')
        self.assertFalse(projection['can_invoice'])
        for action, payload in (('send', {'version': 1, 'confirmed': True}), ('mark-paid', {'version': 1})):
            with self.subTest(action=action), patch('django.core.mail.EmailMessage.send') as smtp:
                result = self.client.post(self.url + action + '/', payload, format='json')
                self.assertEqual(result.status_code, 400, result.data)
                smtp.assert_not_called()
        self.assertEqual(self.client.patch(self.url, self.payload(notes='Cannot legitimize self approval'), format='json').status_code, 400)
        with self.assertRaisesMessage(Exception, 'cannot authorize'):
            prepare_cancellation_invoice(self.worker, case_id=self.case.pk, request_key=uuid4())
        reviewed = resolve_cancellation_case(self.support, case_id=self.case.pk, outcome='uphold',
            summary='Incident review cannot approve the original self-initiated money', request_key=uuid4())
        self.assertEqual(reviewed.fee_state, 'review')
        delivery = self.reserve()
        self.assertEqual(begin_delivery(delivery.pk), (False, False))
        self.assertEqual(self.invoice.revisions.get().payload, original)
        self.assertFalse(self.invoice.payments.exists())

    def test_edit_preserves_agreed_net_fee_original_customer_and_no_super(self):
        other = self.client.post('/api/v1/finance/customers/', {'name': 'Unrelated customer'}, format='json').data
        for changes in ({'customer_id': other['id']}, {'super_mode': 'summary', 'super_confirmed': True},
                        {'lines': [{**self.invoice.payload['lines'][0], 'unit_price': '99.00'}]}):
            with self.subTest(changes=changes):
                response = self.client.patch(self.url, self.payload(**changes), format='json')
                self.assertEqual(response.status_code, 400, response.data)
        correct = self.client.patch(self.url, self.payload(notes='Reviewed cancellation pay', bank_account_name='Worker business',
            bsb='123456', account_number='12345678'), format='json')
        self.assertEqual(correct.status_code, 200, correct.data)
        self.assertEqual(correct.data['version'], 2)
        self.assertEqual(correct.data['calculation']['subtotal'], '72.00')
        self.assertEqual(correct.data['calculation']['super'], '0.00')
        self.assertEqual(self.invoice.revisions.count(), 2)

    def test_recipient_can_review_only_delivered_invoice_and_current_scope_controls_history(self):
        manager = client_for(self.manager)
        self.assertEqual(manager.get(self.received_url).status_code, 404)
        before = manager.get(f'/api/v1/booking-cancellations/{self.case.pk}/').data
        self.assertIsNone(before['invoice_id'])
        self.publish()
        for client in (client_for(self.owner), manager):
            response = client.get(self.received_url)
            self.assertEqual(response.status_code, 200, response.data)
            case = client.get(f'/api/v1/booking-cancellations/{self.case.pk}/').data
            self.assertEqual((case['invoice_id'], case['invoice_workspace']), (self.invoice.pk, 'received'))
        own = self.client.get(f'/api/v1/booking-cancellations/{self.case.pk}/').data
        self.assertEqual(own['invoice_workspace'], 'issued')
        self.assertEqual(client_for(self.other_owner).get(self.received_url).status_code, 404)
        changed = self.client.patch(self.url, self.payload(notes='Private unsent revision'), format='json')
        self.assertEqual(changed.status_code, 200, changed.data)
        history = manager.get(self.received_url)
        self.assertEqual(history.data['version'], 1)
        self.assertNotIn('Private unsent revision', str(history.data))
        self.assertEqual(manager.get(self.received_url + 'revisions/2/').status_code, 404)
        self.revoke()
        for path in (self.received_url, self.received_url + 'revisions/1/', self.received_url + 'pdf/'):
            self.assertEqual(manager.get(path).status_code, 404)
        self.assertEqual(self.client.get(self.url).status_code, 200)

    def test_current_recipient_can_mark_paid_with_receipt_and_removed_manager_cannot(self):
        self.publish()
        paid = client_for(self.manager).post(self.received_url + 'mark-paid/', {'version': 1}, format='json')
        self.assertEqual(paid.status_code, 200, paid.data)
        self.assertEqual(paid.data['status'], 'paid')
        self.assertEqual(self.invoice.payments.count(), 1)
        self.revoke()
        self.assertEqual(client_for(self.manager).post(self.received_url + 'mark-paid/', {'version': 1}, format='json').status_code, 404)
        self.assertEqual(self.invoice.payments.count(), 1)

    def test_canonical_case_invoice_cannot_be_duplicated_or_gain_super_companion(self):
        for path, data in ((self.url + 'duplicate/', {'request_key': str(uuid4())}),
                           (self.url + 'super-document/', {'version': 1})):
            response = self.client.post(path, data, format='json')
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(Invoice.objects.count(), 1)

    def test_worker_beneficiary_personal_invoice_does_not_require_pharmacy_membership(self):
        row = self.book(self.now + timedelta(hours=22))
        case = prepare_cancellation_invoice(self.worker, case_id=self.cancel(actor=self.owner, assignment=row).pk,
                                             request_key=uuid4())
        client = client_for(self.worker)
        response = client.get(f'/api/v1/finance/invoices/{case.invoice_id}/')
        self.assertEqual(response.status_code, 200, response.data)
        type(self.worker).objects.filter(pk=self.worker.pk).update(is_active=False)
        self.assertEqual(client.get(f'/api/v1/finance/invoices/{case.invoice_id}/').status_code, 403)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class CancellationInvoiceDeliveryTests(CancellationInvoiceFixture, TransactionTestCase):
    def test_worker_can_commit_and_send_one_canonical_pharmacy_cancellation_invoice(self):
        from django.core import mail
        with patch('worker_finance.documents.render_pdf', return_value=b'synthetic invoice pdf'):
            response = self.client.post(self.url + 'send/', {'version': 1, 'confirmed': True}, format='json')
            repeated = self.client.post(self.url + 'send/', {'version': 1, 'confirmed': True}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(repeated.status_code, 200, repeated.data)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.invoice.payload['customer']['email']])
        self.assertEqual(Delivery.objects.get().status, 'sent')

    def test_revocation_during_pdf_preparation_cancels_before_smtp_without_returning_private_document(self):
        def render_then_revoke(_record, *, for_delivery=False):
            self.assertTrue(for_delivery)
            type(self.worker).objects.filter(pk=self.worker.pk).update(is_active=False)
            return b'synthetic pdf'
        with patch('worker_finance.documents.render_pdf', side_effect=render_then_revoke), \
                patch('django.core.mail.EmailMessage.send') as smtp:
            response = self.client.post(self.url + 'send/', {'version': 1, 'confirmed': True}, format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertNotIn(self.worker.email, str(response.data))
        smtp.assert_not_called()
        self.assertEqual(Delivery.objects.get().status, 'cancelled')
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.status, 'draft')

    def test_dispute_after_reservation_cancels_pending_delivery_before_smtp(self):
        delivery = self.reserve()
        submit_case_response(self.worker, case_id=self.case.pk, kind='dispute', message='Please review',
            evidence='Synthetic proof', request_key=uuid4())
        self.assertEqual(begin_delivery(delivery.pk), (False, False))
        delivery.refresh_from_db()
        self.assertEqual(delivery.status, 'cancelled')


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL authority mutation contention')
@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationAuthorityMutationTests(CancellationInvoiceFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        self.publish()

    def assert_revocation_serializes_with_claim(self, revoke, expected_status, *, booking_scope=False):
        """Pause after actual authorization of a received-invoice mutation.

        A worker cannot issue a monetary penalty. These races therefore use the
        valid pharmacy-cancellation invoice and its current pharmacy recipient.
        """
        from shifts import booking_cancellation
        from users.models import User
        from shifts.models import Shift
        checked, finish_policy, attempted = Event(), Event(), Event()
        original = booking_cancellation.cancellation_invoice_policy
        def policy(*args, actor=None, **kwargs):
            result = original(*args, actor=actor, **kwargs)
            if getattr(actor, 'pk', None) == self.manager.pk and result['accessible']:
                checked.set()
                if not finish_policy.wait(10):
                    raise AssertionError('Policy-gate release deadline exceeded')
            return result
        def invoke(action, *, observe=False):
            close_old_connections()
            def gate(execute, sql, params, many, context):
                if (booking_scope and f'FROM "{Shift._meta.db_table}"' in sql and 'FOR UPDATE' in sql) or (
                        not booking_scope
                        and f'FROM "{User._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql):
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                if observe:
                    with connection.execute_wrapper(gate):
                        response = action()
                        return response.status_code, getattr(response, 'data', None)
                response = action()
                return response.status_code, getattr(response, 'data', None)
            finally:
                connections.close_all()
        with patch.object(booking_cancellation, 'cancellation_invoice_policy', side_effect=policy), \
                patch('users.api_organizations.deliver_email_best_effort'), \
                patch('memberships.notifications.async_task'), \
                patch('organizations.claims._notify_org_of_claim_response'), ThreadPoolExecutor(max_workers=2) as pool:
            claim = pool.submit(invoke, lambda: client_for(self.manager).post(self.received_url + 'approve-payment/',
                {'version': 1, 'note': 'Reviewed the delivered cancellation invoice'}, format='json'))
            try:
                self.assertTrue(checked.wait(5), 'The recipient action must reach the real current-policy read')
                removal = pool.submit(invoke, revoke, observe=True)
                self.assertTrue(attempted.wait(5), 'The real revocation endpoint must attempt its authority mutation lock')
                self.assertFalse(removal.done(), 'Revocation cannot commit inside an already authorized financial action')
            finally:
                finish_policy.set()
            status, data = claim.result(timeout=15)
            self.assertEqual(status, 200, data)
            status, data = removal.result(timeout=15)
            self.assertEqual(status, expected_status, data)
        self.assertFalse(original(self.invoice.pk, actor=self.manager)['accessible'])
        self.assertEqual(client_for(self.manager).get(self.received_url).status_code, 404)

    def member(self):
        from memberships.models import Membership
        member = Membership.objects.create(user=self.manager, pharmacy=self.pharmacy, role='CONTACT',
            employment_type='FULL_TIME', status=Membership.Status.ACCEPTED, is_active=True)
        self.admin.membership = member
        self.admin.save(update_fields=['membership'])
        return member

    def organization_authority(self):
        from organizations.models import Organization, Pharmacy
        from users.models import OrganizationMembership
        self.revoke()
        organization = Organization.objects.create(name='Synthetic authority organization', slug=f'authority-{uuid4().hex}')
        self.pharmacy.organization = organization
        self.pharmacy.save(update_fields=['organization'])
        other = Pharmacy.objects.create(name='Another scoped pharmacy', organization=organization)
        actor = make_user('ORG_STAFF')
        OrganizationMembership.objects.create(user=actor, organization=organization, role='ORG_ADMIN')
        member = OrganizationMembership.objects.create(user=self.manager, organization=organization,
            role='REGION_ADMIN', region='North', job_title='Regional manager', admin_level='MANAGER')
        member.pharmacies.add(self.pharmacy)
        return actor, organization, member, other

    def test_admin_revoke_waits_until_the_authorized_financial_action_commits(self):
        self.assert_revocation_serializes_with_claim(
            lambda: client_for(self.owner).delete(f'/api/v1/pharmacy-admins/{self.admin.pk}/'), 204)

    def test_membership_quit_waits_until_the_authorized_financial_action_commits(self):
        member = self.member()
        self.assert_revocation_serializes_with_claim(
            lambda: client_for(self.manager).post(f'/api/v1/my-memberships/{member.pk}/quit/', {}, format='json'), 200)

    def test_chain_removal_waits_until_the_authorized_financial_action_commits(self):
        from organizations.models import Chain
        self.member()
        chain = Chain.objects.create(owner=self.pharmacy.owner, name='Synthetic chain')
        chain.pharmacies.add(self.pharmacy)
        self.assert_revocation_serializes_with_claim(lambda: client_for(self.owner).post(
            f'/api/v1/chains/{chain.pk}/remove_user/', {'user_id': self.manager.pk}, format='json'), 204)

    def test_organization_level_change_waits_until_the_authorized_financial_action_commits(self):
        actor, _organization, member, _other = self.organization_authority()
        self.assert_revocation_serializes_with_claim(lambda: client_for(actor).patch(
            f'/api/v1/users/organization-memberships/{member.pk}/', {'admin_level': 'COMMUNICATION_MANAGER'}, format='json'), 200, booking_scope=True)

    def test_organization_pharmacy_scope_change_waits_until_the_authorized_financial_action_commits(self):
        actor, _organization, member, other = self.organization_authority()
        self.assert_revocation_serializes_with_claim(lambda: client_for(actor).patch(
            f'/api/v1/users/organization-memberships/{member.pk}/', {'pharmacy_ids': [other.pk]}, format='json'), 200, booking_scope=True)

    def test_organization_membership_removal_waits_until_the_authorized_financial_action_commits(self):
        actor, _organization, member, _other = self.organization_authority()
        self.assert_revocation_serializes_with_claim(lambda: client_for(actor).delete(
            f'/api/v1/users/organization-memberships/{member.pk}/'), 204, booking_scope=True)

    def test_organization_reinvite_scope_change_waits_until_the_authorized_financial_action_commits(self):
        actor, organization, _member, other = self.organization_authority()
        self.assert_revocation_serializes_with_claim(lambda: client_for(actor).post('/api/v1/users/invite-org-user/', {
            'email': self.manager.email, 'organization': organization.pk, 'role': 'REGION_ADMIN',
            'region': 'North', 'job_title': 'Regional manager', 'admin_level': 'MANAGER',
            'pharmacies': [other.pk]}, format='json'), 201, booking_scope=True)

    def test_pharmacy_claim_rejection_waits_until_the_authorized_financial_action_commits(self):
        from organizations.models import PharmacyClaim
        actor, organization, _member, _other = self.organization_authority()
        claim = PharmacyClaim.objects.create(pharmacy=self.pharmacy, organization=organization, requested_by=actor)
        # Claim decisions now acquire the booking scope before the pharmacy
        # mutation, so the held financial action blocks at this earlier lock.
        self.assert_revocation_serializes_with_claim(lambda: client_for(self.owner).patch(
            f'/api/v1/pharmacy-claims/{claim.pk}/', {'status': 'REJECTED'}, format='json'), 200, booking_scope=True)

    def test_pharmacy_claim_transfer_waits_until_the_authorized_financial_action_commits(self):
        from organizations.models import Organization, PharmacyClaim
        actor, _organization, _member, _other = self.organization_authority()
        destination = Organization.objects.create(name='New pharmacy organization', slug=f'new-{uuid4().hex}')
        claim = PharmacyClaim.objects.create(pharmacy=self.pharmacy, organization=destination, requested_by=actor)
        self.assert_revocation_serializes_with_claim(lambda: client_for(self.owner).patch(
            f'/api/v1/pharmacy-claims/{claim.pk}/', {'status': 'ACCEPTED'}, format='json'), 200, booking_scope=True)

    def test_recipient_action_rechecks_manager_authority_after_waiting_for_invoice_lock(self):
        entered = Event()
        def claim():
            close_old_connections()
            def gate(execute, sql, params, many, context):
                if f'FROM "{Invoice._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                    entered.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(gate):
                    response = client_for(self.manager).post(self.received_url + 'approve-payment/',
                        {'version': 1}, format='json')
                    return response.status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Invoice.objects.select_for_update().get(pk=self.invoice.pk)
                future = pool.submit(claim)
                self.assertTrue(entered.wait(5))
                self.assertFalse(future.done())
                self.revoke()
            self.assertIn(future.result(timeout=15), (403, 404))
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.review_status, 'NONE')

    def test_parent_deletion_does_not_hold_pharmacy_while_waiting_for_a_booking(self):
        from organizations.models import Organization, Pharmacy
        from shifts.models import Shift
        from users.models import OrganizationMembership
        organization = Organization.objects.create(name='Deletion lock test', slug=f'delete-{uuid4().hex}')
        self.pharmacy.organization = organization
        self.pharmacy.save(update_fields=['organization'])
        OrganizationMembership.objects.create(user=self.owner, organization=organization, role='ORG_ADMIN')
        for url in (f'/api/v1/pharmacies/{self.pharmacy.pk}/', f'/api/v1/organizations/{organization.pk}/'):
            attempted = Event()
            def remove():
                close_old_connections()
                def gate(execute, sql, params, many, context):
                    if f'FROM "{Shift._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                        attempted.set()
                    return execute(sql, params, many, context)
                try:
                    with connection.execute_wrapper(gate):
                        response = client_for(self.owner).delete(url)
                        return response.status_code, response.data
                finally:
                    connections.close_all()
            with self.subTest(url=url), ThreadPoolExecutor(max_workers=1) as pool:
                with transaction.atomic():
                    Shift.objects.select_for_update().get(pk=self.shift.pk)
                    future = pool.submit(remove)
                    self.assertTrue(attempted.wait(5))
                    # With the previous parent-first order this NOWAIT raised:
                    # deletion held Pharmacy while this booking held Shift.
                    Pharmacy.objects.select_for_update(no_key=True, nowait=True).get(pk=self.pharmacy.pk)
                    self.assertFalse(future.done())
                status, data = future.result(timeout=15)
                self.assertEqual(status, 409, data)
        self.assertTrue(Invoice.objects.filter(pk=self.invoice.pk).exists())

    def test_new_posting_during_parent_wait_refuses_delete_without_reversing_lock_order(self):
        from organizations.models import Pharmacy
        from shifts.models import Shift
        attempted = Event()
        def remove():
            close_old_connections()
            def gate(execute, sql, params, many, context):
                if f'FROM "{Pharmacy._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(gate):
                    response = client_for(self.owner).delete(f'/api/v1/pharmacies/{self.pharmacy.pk}/')
                    return response.status_code, response.data
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Pharmacy.objects.select_for_update().get(pk=self.pharmacy.pk)
                future = pool.submit(remove)
                self.assertTrue(attempted.wait(5))
                new = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST')
            status, data = future.result(timeout=15)
            self.assertEqual(status, 409, data)
            self.assertIn('bookings changed', str(data))
        self.assertTrue(Shift.objects.filter(pk=new.pk).exists())
