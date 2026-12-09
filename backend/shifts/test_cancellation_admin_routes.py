"""Resolved OTP/CSRF cancellation actions and privacy-bounded affected export."""
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.test import Client, RequestFactory, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from billing.models import FulfillmentCheckout, ShiftPayment
from billing.payment_events import handle_charge_refunded
from shifts.test_booking_cancellation import CancellationFixture
from client_profile.characterization_support import make_user
from shifts.booking_cancellation import submit_case_response
from shifts.cancellation_models import is_payer_remedy_action
from shifts.support_history import cancellation_action_reference
from support.case_history import export_case_history
from support.models import DomainAction


class CancellationAdministrationRouteTests(CancellationFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.case = self.cancel()
        self.url = reverse('otpadmin:shifts_bookingcancellation_resolve', args=[self.case.pk])

    def client_for(self, verified=True, actor=None):
        actor = actor or self.support
        client = Client(enforce_csrf_checks=True)
        client.force_login(actor, backend='django.contrib.auth.backends.ModelBackend')
        if verified:
            device = TOTPDevice.objects.create(user=actor, confirmed=True, name='Administration')
            session = client.session; session[DEVICE_ID_SESSION_KEY] = device.persistent_id; session.save()
        return client

    def data(self, client):
        self.assertEqual(client.get(self.url).status_code, 200)
        return {'outcome': 'uphold', 'summary': 'Reviewed both parties without private evidence disclosure.',
                'request_key': str(uuid4()), 'reason_code': 'EVIDENCE_REVIEW',
                'csrfmiddlewaretoken': client.cookies['csrftoken'].value}

    def test_real_route_requires_otp_csrf_and_reason_before_canonical_resolution(self):
        self.assertEqual(self.client_for(False).get(self.url).status_code, 302)
        client = self.client_for()
        data = self.data(client)
        self.assertEqual(client.post(self.url, {**data, 'csrfmiddlewaretoken': ''}).status_code, 403)
        response = client.post(self.url, {**data, 'reason_code': ''})
        self.assertContains(response, 'This field is required')
        self.case.refresh_from_db(); self.assertEqual(self.case.state, 'cancelled')
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        action = self.case.actions.get(kind='resolution_uphold')
        row = DomainAction.objects.get(category='sanction')
        self.assertEqual(row.event_key, cancellation_action_reference(action))
        self.assertEqual(row.reason_code, 'EVIDENCE_REVIEW')
        self.assertNotIn('invoice_id', row.after)
        self.assertNotIn('replacement_worker_id', row.after)

    def test_unavailable_no_show_decision_links_to_current_case_without_submitting_again(self):
        assignment = self.book(self.now - timedelta(minutes=15))
        self.case = self.cancel(actor=self.owner, assignment=assignment, kind='no_show')
        self.url = reverse('otpadmin:shifts_bookingcancellation_resolve', args=[self.case.pk])
        case_url = reverse('otpadmin:shifts_bookingcancellation_change', args=[self.case.pk])
        client = self.client_for()
        before = self.case.actions.count()
        response = client.post(self.url, self.data(client))
        self.assertContains(response, 'The worker must receive the full 48-hour no-show response window.')
        self.assertContains(response, f'<a href="{case_url}">Review the latest case and decisions</a>', html=True)
        self.assertContains(response, 'Opening the case history does not submit this form.')
        self.assertContains(response, 'Reviewed both parties without private evidence disclosure.')
        self.assertEqual(client.get(case_url).status_code, 200)
        self.case.refresh_from_db()
        self.assertEqual(self.case.state, 'response_due')
        self.assertEqual(self.case.actions.count(), before)
        self.assertFalse(DomainAction.objects.filter(operation='resolution_uphold').exists())

    def test_first_review_uses_protected_post_without_deciding_or_sending(self):
        client = self.client_for()
        self.assertContains(client.get(self.url), 'Record first support review without deciding the case')
        self.case.refresh_from_db()
        self.assertIsNone(self.case.support_first_reviewed_at)
        data = {**self.data(client), 'outcome': 'first_review'}
        self.assertEqual(client.post(self.url, {**data, 'csrfmiddlewaretoken': ''}).status_code, 403)
        self.assertContains(client.post(self.url, {**data, 'reason_code': ''}), 'This field is required')
        with patch('shifts.cancellation_admin.record_domain_action', side_effect=RuntimeError('Synthetic ledger outage')):
            with self.assertRaises(RuntimeError):
                client.post(self.url, data)
        self.case.refresh_from_db()
        self.assertIsNone(self.case.support_first_reviewed_at)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.case.refresh_from_db()
        self.assertEqual(self.case.state, 'cancelled')
        self.assertIsNotNone(self.case.support_first_reviewed_at)
        self.assertIsNone(self.case.resolved_at)
        self.assertEqual(self.case.actions.filter(kind='support_first_review').count(), 1)
        self.assertEqual(DomainAction.objects.filter(operation='support_first_review').count(), 1)

    def test_fourth_public_incident_enters_admin_and_stays_out_of_participant_history(self):
        from ratings.reliability import reliability_summary
        from shifts.booking_cancellation import resolve_cancellation_case
        from shifts.cancellation_views import case_projection

        cases = []
        for days in (20, 15, 10, 5, 0):
            moment = self.now - timedelta(days=days)
            row = self.book(moment + timedelta(hours=20))
            case = self.cancel(assignment=row, now=moment)
            resolve_cancellation_case(self.support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                      request_key=uuid4(), now=moment)
            cases.append(case)
        self.assertEqual([case.actions.filter(kind='reliability_review_referred').count() for case in cases],
                         [0, 0, 0, 1, 0])
        self.case = cases[3]
        self.case.refresh_from_db()
        self.url = reverse('otpadmin:shifts_bookingcancellation_resolve', args=[self.case.pk])
        client = self.client_for()
        queue = reverse('otpadmin:shifts_bookingcancellation_changelist') + '?follow_up_review=reliability'
        self.assertContains(client.get(queue), str(self.case.pk))
        self.assertContains(client.get(self.url), 'Close reliability review without a restriction')
        self.assertNotIn('reliability_review_referred', str(case_projection(self.case, self.worker)['actions']))
        data = {**self.data(client), 'outcome': 'reliability_close', 'summary': ''}
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.assertNotContains(client.get(queue), str(self.case.pk))
        action = DomainAction.objects.get(operation='reliability_review_closed')
        self.assertEqual(action.subject_references, [])
        self.assertIsNone(reliability_summary(self.worker.pk, now=self.now)['restriction'])

    def test_private_evidence_review_requires_appeal_expiry_and_clearance(self):
        from shifts.booking_cancellation import resolve_cancellation_case

        submit_case_response(self.owner, case_id=self.case.pk, kind='dispute', message='Review this case',
                             evidence='PRIVATE objection', request_key=uuid4(), now=self.now)
        self.case = resolve_cancellation_case(self.support, case_id=self.case.pk, outcome='uphold', summary='Reviewed',
                                              request_key=uuid4(), now=self.now)
        client = self.client_for()
        data = {**self.data(client), 'outcome': 'evidence_remove', 'summary': ''}
        self.assertNotContains(client.get(self.url), 'Remove private evidence after retention review')
        self.case.appeal_until = self.now - timedelta(seconds=1)
        self.case.save(update_fields=['appeal_until'])
        self.assertContains(client.get(self.url), 'Remove private evidence after retention review')
        self.assertContains(client.post(self.url, data), 'no active hold')
        self.assertEqual(client.post(self.url, {**data, 'retention_cleared': 'on'}).status_code, 302)
        self.assertFalse(self.case.actions.exclude(private_evidence='').exists())
        self.assertEqual(self.case.actions.filter(kind='resolution_uphold').count(), 1)
        self.assertEqual(DomainAction.objects.filter(operation='evidence_redacted').count(), 1)

    def test_domain_history_failure_rolls_back_case_and_canonical_action(self):
        client = self.client_for(); data = self.data(client)
        with patch('shifts.cancellation_admin.record_domain_action', side_effect=RuntimeError('Synthetic domain ledger outage')):
            with self.assertRaisesMessage(RuntimeError, 'Synthetic domain ledger outage'):
                client.post(self.url, data)
        self.case.refresh_from_db(); self.assertEqual(self.case.state, 'cancelled')
        self.assertFalse(self.case.actions.filter(kind='resolution_uphold').exists())

    def test_actual_affected_account_export_deduplicates_review_and_omits_third_party_ids(self):
        client = self.client_for(); data = self.data(client)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        url = reverse('otpadmin:support_domainaction_export_case')
        self.assertEqual(client.get(url).status_code, 200)
        payload = {'target_type': 'shifts.BookingCancellation', 'target_reference': str(self.case.pk),
            'subject_reference': str(self.worker.pk), 'requested_by_account': 'on',
            'csrfmiddlewaretoken': client.cookies['csrftoken'].value}
        result = client.post(url, payload)
        self.assertEqual(result.status_code, 200)
        rows = json.loads(result.content)['records']
        self.assertEqual(len([row for row in rows if row['operation'] == 'resolution_uphold']), 1)
        for forbidden in ('original_actor_id', 'actor_reference', 'invoice_id', 'replacement_worker_id', 'private_evidence'):
            self.assertNotIn(forbidden, result.content.decode())
        self.assertEqual(client.post(url, {**payload, 'subject_reference': self.other_owner.pk}).status_code, 404)

    def test_refunded_case_exports_support_resolution_with_remedy_only_for_owner(self):
        payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='45.00', stripe_payment_intent_id=f'pi_{uuid4().hex}')
        FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk, actor=self.owner,
            offer_ids=[self.assignment.source_offer_id], parameter_hash='synthetic', expected_amount_cents=4500,
            state='complete', payment=payment)
        handle_charge_refunded(SimpleNamespace(data=SimpleNamespace(object={
            'payment_intent': payment.stripe_payment_intent_id, 'amount_refunded': 4500})))
        client = self.client_for()
        reason_code = 'PROVIDER_RECONCILIATION'
        self.assertEqual(client.post(self.url, {**self.data(client), 'reason_code': reason_code}).status_code, 302)
        decision = DomainAction.objects.get(operation='resolution_uphold')
        self.assertIn(str(self.worker.pk), decision.subject_references)
        self.assertEqual(decision.after['platform_remedy'], 'refund_confirmed')

        request = RequestFactory().post('/admin/support/domainaction/export-case/')
        request.user = self.support
        for account in (self.owner, self.worker):
            with self.subTest(account=account.pk):
                rows = export_case_history(request=request, target_type='shifts.BookingCancellation',
                    target_reference=self.case.pk, subject_reference=account.pk)['records']
                resolution, = [row for row in rows if row['reference'] == decision.event_key]
                self.assertEqual(resolution['operation'], 'resolution_uphold')
                self.assertEqual(resolution['after']['state'], 'resolved')
                remedies = [row['operation'] for row in rows if is_payer_remedy_action(row['operation'])]
                if account == self.owner:
                    self.assertEqual(resolution['reason_code'], reason_code)
                    self.assertEqual(resolution['after']['platform_remedy'], 'refund_confirmed')
                    self.assertIn('provider_refund_recorded', remedies)
                else:
                    self.assertEqual(remedies, [])
                    for row in rows:
                        self.assertNotIn('platform_remedy', row['before'])
                        self.assertNotIn('platform_remedy', row['after'])

    def test_pending_request_reply_uses_canonical_service_and_permanent_history_without_release(self):
        assignment = self.book(self.now + timedelta(days=2))
        self.case = self.cancel(assignment=assignment, approve=False)
        self.case.support_due_at = self.now; self.case.save(update_fields=['support_due_at'])
        self.url = reverse('otpadmin:shifts_bookingcancellation_resolve', args=[self.case.pk])
        client = self.client_for()
        self.assertContains(client.get(self.url), 'booking remains confirmed')
        data = {'outcome': 'reply_pending', 'summary': 'We have contacted the pharmacy about the request.',
                'request_key': str(uuid4()), 'reason_code': 'EVIDENCE_REVIEW',
                'csrfmiddlewaretoken': client.cookies['csrftoken'].value}
        with patch('shifts.cancellation_admin.record_domain_action', side_effect=RuntimeError('Synthetic ledger interruption')):
            with self.assertRaises(RuntimeError): client.post(self.url, data)
        self.case.refresh_from_db()
        self.assertEqual(self.case.support_due_at, self.now)
        self.assertFalse(self.case.actions.filter(kind='support_request_response').exists())
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        self.case.refresh_from_db(); assignment.refresh_from_db()
        self.assertEqual((self.case.state, self.case.fee_amount, self.case.incident_state, self.case.platform_remedy),
                         ('awaiting_approval', 0, 'none', 'not_requested'))
        self.assertIsNone(self.case.support_due_at); self.assertIsNone(assignment.cover_released_at)
        self.assertEqual(self.case.actions.filter(kind='support_request_response').count(), 1)
        self.assertEqual(DomainAction.objects.filter(operation='support_request_response').count(), 1)
        # The canonical projection must remain correct even without the admin
        # ledger's deduplication overriding the service action's classification.
        from shifts.support_history import cancellation_case_history
        projected = cancellation_case_history(str(self.case.pk), str(self.worker.pk), 100)
        reply = next(row for row in projected if row['operation'] == 'support_request_response')
        self.assertEqual((reply['actor'], reply['reason_code']), ('platform_support', 'EVIDENCE_REVIEW'))
        self.assertNotIn('We have contacted', json.dumps(reply))

    def test_support_enabled_participant_cannot_read_or_export_opposing_private_evidence(self):
        submit_case_response(self.owner, case_id=self.case.pk, kind='dispute', message='Please review',
                             evidence='PRIVATE opposing proof', request_key=uuid4(), now=self.now)
        type(self.worker).objects.filter(pk=self.worker.pk).update(is_staff=True, is_superuser=True)
        self.worker.refresh_from_db()
        client = self.client_for(actor=self.worker)
        urls = [self.url, reverse('otpadmin:shifts_bookingcancellation_change', args=[self.case.pk]),
                reverse('otpadmin:shifts_bookingcancellation_export', args=[self.case.pk]) + '?include_evidence=1']
        for url in urls:
            with self.subTest(url=url):
                response = client.get(url)
                self.assertEqual(response.status_code, 403)
                self.assertNotIn(b'PRIVATE opposing proof', response.content)

    def test_independent_read_only_support_can_view_proof_without_mutation_permission(self):
        from django.contrib.auth.models import Permission
        submit_case_response(self.owner, case_id=self.case.pk, kind='dispute', message='Please review',
                             evidence='PRIVATE independent proof', request_key=uuid4(), now=self.now)
        reviewer = make_user('OWNER', is_staff=True)
        reviewer.user_permissions.add(*Permission.objects.filter(content_type__app_label='shifts',
            codename__in=['view_bookingcancellation', 'view_cancellationaction']))
        client = self.client_for(actor=reviewer)
        response = client.get(reverse('otpadmin:shifts_bookingcancellation_export', args=[self.case.pk]) + '?include_evidence=1')
        self.assertEqual(response.status_code, 200)
        self.assertIn(b'PRIVATE independent proof', response.content)
        self.assertEqual(client.get(self.url).status_code, 403)

    def history_export_form(self):
        client = self.client_for()
        url = reverse('otpadmin:support_domainaction_export_case')
        self.assertEqual(client.get(url).status_code, 200)
        payload = {'target_type': 'users.User', 'target_reference': str(self.worker.pk),
            'subject_reference': str(self.worker.pk), 'requested_by_account': 'on',
            'csrfmiddlewaretoken': client.cookies['csrftoken'].value}
        return client, url, payload

    def record_account_history(self, *, subjects=None, target=None, target_type='users.User'):
        from support.domain_history import record_domain_action
        return record_domain_action(actor=self.support, category='account', operation='support_correction',
            reason_code='SUPPORT_CORRECTION', target_type=target_type,
            target_reference=self.worker.pk if target is None else target,
            subject_references=[self.worker.pk] if subjects is None else subjects,
            before={'is_active': True}, after={'is_active': True})

    def test_portable_export_matches_the_last_allowed_subject_and_preserves_writer_bound(self):
        from django.core.exceptions import ValidationError
        from django.db import connection
        from support.domain_history import MAX_SUBJECT_REFERENCES

        # Retained references need no live-account FK. These valid numeric
        # references sort before the real positive worker ID.
        others = [f'0{index:04d}' for index in range(1, MAX_SUBJECT_REFERENCES)]
        row = self.record_account_history(subjects=[*others, self.worker.pk])
        self.assertEqual(len(row.subject_references), MAX_SUBJECT_REFERENCES)
        self.assertEqual(row.subject_references[-1], str(self.worker.pk))
        client, url, payload = self.history_export_form()
        # Exercise the fallback on PostgreSQL too; the existing route test
        # continues to exercise native containment on supporting databases.
        with patch.object(connection.features, 'supports_json_field_contains', False):
            response = client.post(url, payload)
        self.assertEqual(response.status_code, 200)
        records = json.loads(response.content)['records']
        self.assertEqual([item['reference'] for item in records], [str(row.pk)])
        self.assertNotIn('subject_references', response.content.decode())
        self.assertNotIn('actor_reference', response.content.decode())
        with self.assertRaises(ValidationError):
            self.record_account_history(subjects=[*others, self.worker.pk, '99999999999999999999'])

    def test_portable_export_keeps_exact_subject_case_and_domain_scope(self):
        from django.db import connection

        row = self.record_account_history()
        self.record_account_history(subjects=[f'{self.worker.pk}0'])
        self.record_account_history(subjects=[self.other_owner.pk])
        self.record_account_history(target=self.other_owner.pk)
        self.record_account_history(target_type='users.LegalAgreement')
        client, url, payload = self.history_export_form()
        with patch.object(connection.features, 'supports_json_field_contains', False):
            response = client.post(url, payload)
            absent = client.post(url, {**payload, 'subject_reference': f'{self.worker.pk}00'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item['reference'] for item in json.loads(response.content)['records']], [str(row.pk)])
        self.assertEqual(absent.status_code, 404)
        self.assertEqual(DomainAction.objects.filter(category='export').count(), 1)

    def test_portable_export_preserves_the_thousand_record_limit_without_partial_download(self):
        from django.db import connection

        DomainAction.objects.bulk_create([
            DomainAction(event_key=f'test:bounded-case-history:{index}',
                actor_reference=str(self.support.pk), category='account',
                operation='support_correction', reason_code='SUPPORT_CORRECTION',
                target_type='users.User', target_reference=str(self.worker.pk),
                subject_references=[str(self.worker.pk)], before={}, after={})
            for index in range(1000)
        ], batch_size=100)
        client, url, payload = self.history_export_form()
        with patch.object(connection.features, 'supports_json_field_contains', False):
            accepted = client.post(url, payload)
            self.assertEqual(accepted.status_code, 200)
            self.assertEqual(len(json.loads(accepted.content)['records']), 1000)
            self.record_account_history()
            refused = client.post(url, payload)
        self.assertContains(refused, '1000-record export limit')
        self.assertNotIn('Content-Disposition', refused)
        self.assertEqual(DomainAction.objects.filter(category='export').count(), 1)

    def staff(self, user, *codes):
        from django.contrib.auth.models import Permission
        type(user).objects.filter(pk=user.pk).update(is_staff=True)
        user.refresh_from_db()
        for code in codes:
            app, codename = code.split('.')
            user.user_permissions.add(Permission.objects.get(content_type__app_label=app, codename=codename))
        return type(user).objects.get(pk=user.pk)

    def test_staff_never_reads_domain_history_of_a_case_naming_them(self):
        client = self.client_for(); self.assertEqual(client.post(self.url, self.data(client)).status_code, 302)
        row = DomainAction.objects.get(operation='resolution_uphold')
        self.assertIn(str(self.worker.pk), row.subject_references)
        changelist = reverse('otpadmin:support_domainaction_changelist')
        change = reverse('otpadmin:support_domainaction_change', args=[row.pk])
        codes = ('support.view_domainaction', 'shifts.view_bookingcancellation')
        colleague = self.staff(make_user('OWNER'), *codes)
        party = self.staff(self.worker, *codes)
        for actor, visible in ((colleague, True), (self.support, True), (party, False)):
            with self.subTest(actor=actor.pk):
                client = self.client_for(actor=actor)
                listed = client.get(changelist)
                self.assertEqual(listed.status_code, 200)
                self.assertEqual(row in listed.context['cl'].result_list, visible)
                self.assertEqual(client.get(change).status_code == 200, visible)
        # The cancellation admin refuses a party even with the superuser flag; this follows it.
        type(party).objects.filter(pk=party.pk).update(is_superuser=True)
        client = self.client_for(actor=type(party).objects.get(pk=party.pk))
        self.assertNotIn(row, client.get(changelist).context['cl'].result_list)
        self.assertNotEqual(client.get(change).status_code, 200)

    def own_and_unrelated_payments(self):
        values = dict(owner=self.owner, payment_type='fulfillment', payment_method='card', amount_aud='45.00',
                      status='partially_refunded', refunded_amount_aud='10.00', reconciliation_required=True,
                      reconciliation_opened_at=self.now, reconciliation_reason='locked_payroll_period')
        own = ShiftPayment.objects.create(shift=self.shift, stripe_payment_intent_id=f'pi_{uuid4().hex}', **values)
        other_shift = type(self.shift).objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            visibility='PLATFORM', role_needed='PHARMACIST', employment_type='LOCUM')
        unrelated = ShiftPayment.objects.create(shift=other_shift, stripe_payment_intent_id=f'pi_{uuid4().hex}', **values)
        return own, unrelated

    def test_staff_never_lists_refund_decisions_on_their_own_booking_payment(self):
        from django.db import transaction
        from billing.payment_reconciliation import _OPERATION, _TARGET
        from support.domain_history import record_domain_action
        own, unrelated = self.own_and_unrelated_payments()
        with transaction.atomic():
            # The reconciliation writer names no subject, so only the payment's booking links it to the worker.
            decisions = {payment: record_domain_action(actor=self.support, category='payment', operation=_OPERATION,
                reason_code='EVIDENCE_REVIEW', target_type=_TARGET, target_reference=payment.pk, subject_references=(),
                before={'state': 'decision_pending'}, after={'state': 'decision_recorded', 'decision': 'REFUND'},
                changed_fields=('decision',)) for payment in (own, unrelated)}
        codes = ('support.view_domainaction', 'billing.view_shiftpayment')
        colleague = self.staff(make_user('OWNER'), *codes)
        party = self.staff(self.worker, *codes)
        changelist = reverse('otpadmin:support_domainaction_changelist')

        def check(actor, own_visible):
            client = self.client_for(actor=actor)
            listed = list(client.get(changelist).context['cl'].result_list)
            for payment, visible in ((own, own_visible), (unrelated, True)):
                with self.subTest(actor=actor.pk, payment=payment.pk):
                    self.assertEqual(decisions[payment] in listed, visible)
                    change = client.get(reverse('otpadmin:support_domainaction_change', args=[decisions[payment].pk]))
                    self.assertEqual(change.status_code == 200, visible)

        for actor, own_visible in ((colleague, True), (self.support, True), (party, False)):
            check(actor, own_visible)
        type(party).objects.filter(pk=party.pk).update(is_superuser=True)
        check(type(party).objects.get(pk=party.pk), False)

    def test_staff_never_lists_internal_reliability_decisions_on_their_own_case(self):
        from django.db import transaction
        from support.domain_history import record_domain_action
        worker, self.worker = self.worker, make_user('PHARMACIST')
        unrelated = self.cancel(assignment=self.book(self.now + timedelta(hours=30)))
        self.worker = worker
        with transaction.atomic():
            # The reliability writer names no subject (cancellation_admin.py), so only the case links it to its parties.
            decisions = {case: record_domain_action(actor=self.support, category='sanction',
                operation='reliability_review_closed', reason_code='EVIDENCE_REVIEW', target_type=case._meta.label,
                target_reference=case.pk, subject_references=(), before={'state': 'resolved'},
                after={'state': 'resolved'}) for case in (self.case, unrelated)}
        codes = ('support.view_domainaction', 'shifts.view_bookingcancellation')
        colleague = self.staff(make_user('OWNER'), *codes)
        party = self.staff(self.worker, *codes)
        owner = self.staff(self.owner, *codes)
        changelist = reverse('otpadmin:support_domainaction_changelist')

        def check(actor, own_visible, unrelated_visible=True):
            client = self.client_for(actor=actor)
            listed = list(client.get(changelist).context['cl'].result_list)
            for case, visible in ((self.case, own_visible), (unrelated, unrelated_visible)):
                with self.subTest(actor=actor.pk, case=case.pk):
                    self.assertEqual(decisions[case] in listed, visible)
                    change = client.get(reverse('otpadmin:support_domainaction_change', args=[decisions[case].pk]))
                    self.assertEqual(change.status_code == 200, visible)

        for actor, own_visible in ((colleague, True), (self.support, True), (party, False)):
            check(actor, own_visible)
        check(owner, False, unrelated_visible=False)  # the pharmacy owner is a party to both cases
        type(party).objects.filter(pk=party.pk).update(is_superuser=True)
        check(type(party).objects.get(pk=party.pk), False)

    def test_reviewer_never_exports_a_case_that_names_them(self):
        from organizations.models import PharmacyAdmin
        client = self.client_for(); self.assertEqual(client.post(self.url, self.data(client)).status_code, 302)
        self.record_account_history()
        codes = ('support.view_domainaction', 'support.export_domainaction', 'shifts.view_bookingcancellation',
                 'users.view_user')
        colleague = self.staff(make_user('OWNER'), *codes)
        party = self.staff(self.worker, *codes)
        # A pharmacy manager is a booking party without being a named subject.
        manager = self.staff(make_user('PHARMACY_MANAGER'), *codes)
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.MANAGER)
        url = reverse('otpadmin:support_domainaction_export_case')
        cancellation = {'target_type': 'shifts.BookingCancellation', 'target_reference': str(self.case.pk),
                        'subject_reference': str(self.owner.pk)}
        account = {'target_type': 'users.User', 'target_reference': str(self.worker.pk),
                   'subject_reference': str(self.worker.pk)}

        def export(actor, case):
            client = self.client_for(actor=actor)
            self.assertEqual(client.get(url).status_code, 200)
            return client.post(url, {**case, 'requested_by_account': 'on',
                                     'csrfmiddlewaretoken': client.cookies['csrftoken'].value}).status_code

        for actor, case, status in ((colleague, cancellation, 200), (self.support, cancellation, 200),
                                    (colleague, account, 200), (party, cancellation, 403), (manager, cancellation, 403),
                                    (party, account, 403)):
            with self.subTest(actor=actor.pk, case=case['target_type']):
                self.assertEqual(export(actor, case), status)
        type(party).objects.filter(pk=party.pk).update(is_superuser=True)
        type(manager).objects.filter(pk=manager.pk).update(is_superuser=True)
        for actor, case in ((party, cancellation), (manager, cancellation), (party, account)):
            with self.subTest(superuser=actor.pk, case=case['target_type']):
                self.assertEqual(export(type(actor).objects.get(pk=actor.pk), case), 403)
        self.assertEqual(DomainAction.objects.filter(category='export').count(), 3)

    def test_staff_never_reads_payments_or_refunds_of_their_own_booking(self):
        own, unrelated = self.own_and_unrelated_payments()
        codes = ('billing.view_shiftpayment',)
        colleague = self.staff(make_user('OWNER'), *codes)
        party = self.staff(self.worker, *codes)
        changelist = reverse('otpadmin:billing_shiftpayment_changelist')
        queue = reverse('otpadmin:payment_review_queue')

        def check(actor, own_visible):
            client = self.client_for(actor=actor)
            listed = list(client.get(changelist).context['cl'].result_list)
            flagged = [row[0] for row in client.get(queue).context['rows']]
            for payment, visible in ((own, own_visible), (unrelated, True)):
                with self.subTest(actor=actor.pk, payment=payment.pk):
                    self.assertEqual(payment in listed, visible)
                    self.assertEqual(payment in flagged, visible)
                    change = client.get(reverse('otpadmin:billing_shiftpayment_change', args=[payment.pk]))
                    self.assertEqual(change.status_code == 200, visible)
                    detail = client.get(reverse('otpadmin:payment_review_detail', args=[payment.pk]))
                    self.assertEqual(detail.status_code, 200 if visible else 404)

        for actor, own_visible in ((colleague, True), (self.support, True), (party, False)):
            check(actor, own_visible)
        type(party).objects.filter(pk=party.pk).update(is_superuser=True)
        check(type(party).objects.get(pk=party.pk), False)
