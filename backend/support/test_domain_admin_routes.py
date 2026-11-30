"""Resolved OTP-protected admin routes, forms, privacy and response recovery."""
import json

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from support.models import AdminAction, DomainAction
from onboarding.models import AhpraCheck, PharmacistOnboarding


class SensitiveAdministrationRouteTests(TestCase):
    def setUp(self):
        self.staff = get_user_model().objects.create_superuser(email='route-admin@example.test', password='synthetic', role='OWNER')
        self.subject = get_user_model().objects.create_user(email='route-private@example.test', password='synthetic', role='PHARMACIST')
        self.url = reverse('otpadmin:users_user_change', args=[self.subject.pk])
        self.export_url = reverse('otpadmin:support_domainaction_export_case')

    def client_for(self, verified=True):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.staff, backend='django.contrib.auth.backends.ModelBackend')
        if verified:
            device = TOTPDevice.objects.create(user=self.staff, confirmed=True, name='Administration')
            session = client.session
            session[DEVICE_ID_SESSION_KEY] = device.persistent_id
            session.save()
        return client

    def form_data(self, client):
        page = client.get(self.url)
        self.assertEqual(page.status_code, 200)
        return {'username': '', 'first_name': 'Private corrected name', 'last_name': '',
            'history_reason': 'SUPPORT_CORRECTION',
            'history_version': page.context['adminform'].form.initial['history_version'],
            'csrfmiddlewaretoken': client.cookies['csrftoken'].value, '_save': 'Save'}

    def test_unverified_staff_cannot_reach_sensitive_form_or_case_export(self):
        client = self.client_for(False)
        for url in (self.url, self.export_url):
            response = client.get(url)
            self.assertEqual(response.status_code, 302)
            self.assertIn('login', response.url)
        self.assertFalse(DomainAction.objects.exists())

    def test_real_user_form_has_required_reason_and_preserves_sensitive_states(self):
        client = self.client_for()
        data = self.form_data(client)
        response = client.post(self.url, {**data, 'history_reason': ''})
        self.assertEqual(response.status_code, 200)
        self.assertIn('history_reason', response.context['adminform'].form.errors)
        self.assertFalse(DomainAction.objects.exists())
        response = client.post(self.url, {**data, 'is_superuser': 'on', 'accepted_terms': 'on'})
        self.assertEqual(response.status_code, 302)
        self.subject.refresh_from_db()
        self.assertEqual(self.subject.first_name, data['first_name'])
        self.assertFalse(self.subject.is_superuser or self.subject.accepted_terms)
        self.assertEqual(DomainAction.objects.get().reason_code, 'SUPPORT_CORRECTION')
        self.assertEqual(AdminAction.objects.filter(operation='users_user_change').count(), 2)

    def test_real_case_export_requires_confirmed_request_and_omits_private_identity(self):
        client = self.client_for()
        data = self.form_data(client)
        self.assertEqual(client.post(self.url, data).status_code, 302)
        page = client.get(self.export_url)
        self.assertContains(page, 'Personal documents, staff identities and unrelated accounts are excluded')
        selection = {'target_type': 'users.User', 'target_reference': self.subject.pk,
            'subject_reference': self.subject.pk, 'csrfmiddlewaretoken': client.cookies['csrftoken'].value}
        response = client.post(self.export_url, selection)
        self.assertEqual(response.status_code, 200)
        self.assertIn('requested_by_account', response.context['form'].errors)
        response = client.post(self.export_url, {**selection, 'requested_by_account': 'on'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/json')
        # The real OTP AdminSite adds never-cache directives around this view.
        self.assertTrue({'private', 'no-store'}.issubset(set(response['Cache-Control'].split(', '))))
        value = json.loads(response.content)
        self.assertEqual(len(value['records']), 1)
        self.assertNotIn('Private corrected name', response.content.decode())
        self.assertNotIn('route-private', response.content.decode())
        self.assertNotIn('actor_reference', response.content.decode())
        self.assertEqual(DomainAction.objects.filter(category='export').count(), 1)

    def test_stale_real_form_has_actionable_validation_without_an_overwrite(self):
        client = self.client_for()
        data = self.form_data(client)
        get_user_model().objects.filter(pk=self.subject.pk).update(username='intervening')
        response = client.post(self.url, data)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'This record changed. Reload it')
        self.subject.refresh_from_db()
        self.assertEqual(self.subject.username, 'intervening')
        self.assertEqual(self.subject.first_name, '')
        self.assertFalse(DomainAction.objects.exists())

    def test_real_verification_action_requires_reason_and_records_canonical_decision(self):
        profile = PharmacistOnboarding.objects.create(user=self.subject, ahpra_number='PHA0001234567')
        check = AhpraCheck.objects.create(model_name='PharmacistOnboarding', object_pk=profile.pk,
            registration_number='PHA0001234567', reason='onboarding')
        client = self.client_for()
        url = reverse('otpadmin:client_profile_ahpracheck_changelist')
        self.assertEqual(client.get(url).status_code, 200)
        data = {'action': 'mark_verified', '_selected_action': str(check.pk), 'select_across': '0',
            'index': '0', 'csrfmiddlewaretoken': client.cookies['csrftoken'].value}
        response = client.post(url, data)
        self.assertEqual(response.status_code, 302)
        profile.refresh_from_db()
        self.assertFalse(profile.ahpra_verified)
        self.assertFalse(DomainAction.objects.exists())
        response = client.post(url, {**data, 'history_reason': 'EVIDENCE_REVIEW'})
        self.assertEqual(response.status_code, 302)
        profile.refresh_from_db()
        check.refresh_from_db()
        self.assertTrue(profile.ahpra_verified)
        self.assertEqual(check.reviewed_by_id, self.staff.pk)
        row = DomainAction.objects.get()
        self.assertFalse(row.before['ahpra_verified'])
        self.assertTrue(row.after['ahpra_verified'])
        self.assertEqual(row.reason_code, 'EVIDENCE_REVIEW')
        self.assertNotIn('PHA0001234567', json.dumps(row.before) + json.dumps(row.after))
