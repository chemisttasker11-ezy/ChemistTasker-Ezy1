"""Resolved OTP/CSRF cancellation actions and privacy-bounded affected export."""
import json
from unittest.mock import patch
from uuid import uuid4

from django.test import Client, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from shifts.test_booking_cancellation import CancellationFixture
from shifts.support_history import cancellation_action_reference
from support.models import DomainAction


class CancellationAdministrationRouteTests(CancellationFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.case = self.cancel()
        self.url = reverse('otpadmin:shifts_bookingcancellation_resolve', args=[self.case.pk])

    def client_for(self, verified=True):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.support, backend='django.contrib.auth.backends.ModelBackend')
        if verified:
            device = TOTPDevice.objects.create(user=self.support, confirmed=True, name='Administration')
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
