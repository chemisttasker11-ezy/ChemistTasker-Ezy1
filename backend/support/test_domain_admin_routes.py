"""Resolved OTP-protected admin routes, forms, privacy and response recovery."""
import json
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.test import Client, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from support.case_history import case_choices
from support.models import AdminAction, DomainAction
from onboarding.models import AhpraCheck, PharmacistOnboarding


class SensitiveAdministrationRouteTests(TestCase):
    def setUp(self):
        self.staff = get_user_model().objects.create_superuser(email='route-admin@example.test', password='synthetic', role='OWNER')
        self.subject = get_user_model().objects.create_user(email='route-private@example.test', password='synthetic', role='PHARMACIST')
        self.url = reverse('otpadmin:users_user_change', args=[self.subject.pk])
        self.export_url = reverse('otpadmin:support_domainaction_export_case')

    def client_for(self, verified=True, *, staff=None):
        staff = staff if staff is not None else self.staff
        client = Client(enforce_csrf_checks=True)
        client.force_login(staff, backend='django.contrib.auth.backends.ModelBackend')
        if verified:
            device = TOTPDevice.objects.create(user=staff, confirmed=True, name='Administration')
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

    def test_case_export_get_links_to_case_activity_only_for_existing_view_permission(self):
        staff = get_user_model().objects.create_user(
            email='route-case-export-only@example.test', password='synthetic', role='OWNER', is_staff=True,
        )
        permissions = Permission.objects.filter(content_type__app_label='support')
        staff.user_permissions.add(permissions.get(codename='export_domainaction'))
        client = self.client_for(staff=staff)
        list_url = reverse('otpadmin:support_domainaction_changelist')

        export_only = client.get(self.export_url, secure=True)
        self.assertContains(export_only, 'You need permission to view case history before you can export it.')
        self.assertContains(export_only, 'Back to administration')
        self.assertNotContains(export_only, 'Export requested case history')
        self.assertNotContains(export_only, 'name="target_type"')
        self.assertNotContains(export_only, 'View the case activity list')
        self.assertIsNone(export_only.context['case_activity_url'])
        self.assertContains(export_only, reverse('otpadmin:index'))
        self.assertTrue({'private', 'no-store'}.issubset(set(export_only['Cache-Control'].split(', '))))

        denied = client.post(self.export_url, {
            'target_type': 'users.User', 'target_reference': self.subject.pk,
            'subject_reference': self.subject.pk, 'requested_by_account': 'on',
            'csrfmiddlewaretoken': client.cookies['csrftoken'].value,
        }, secure=True, HTTP_REFERER=f'https://testserver{self.export_url}')
        self.assertEqual(denied.status_code, 403)
        self.assertNotIn('Content-Disposition', denied)
        self.assertEqual(AdminAction.objects.filter(
            actor_reference=str(staff.pk), operation='support_domainaction_export_case', response_status=403,
        ).count(), 1)

        staff.user_permissions.add(permissions.get(codename='view_domainaction'))
        with_view = client.get(self.export_url, {'q': 'fictional-case'}, secure=True)
        self.assertContains(with_view, 'View the case activity list')
        self.assertEqual(with_view.context['case_activity_url'], list_url)
        self.assertContains(with_view, 'Export requested case history')
        self.assertContains(with_view, 'name="csrfmiddlewaretoken"')
        self.assertTrue({'private', 'no-store'}.issubset(set(with_view['Cache-Control'].split(', '))))
        self.assertEqual(client.get(list_url, secure=True).status_code, 200)
        self.assertFalse(DomainAction.objects.exists())

    def test_case_export_get_labels_leave_registry_values_and_order_intact(self):
        default_choices = case_choices()
        client = self.client_for()
        response = client.get(self.export_url, secure=True)
        self.assertEqual(response.status_code, 200)
        choices = list(response.context['form'].fields['target_type'].choices)
        self.assertEqual([value for value, _ in choices], [value for value, _ in default_choices])
        self.assertTrue(all(value != label for value, label in choices))
        self.assertContains(response, '<option value="billing.FulfillmentCheckout">Shift booking checkout</option>', html=True)
        self.assertContains(response, '<option value="shifts.BookingCancellation">Booking cancellation or no-show</option>', html=True)
        self.assertContains(response, 'name="csrfmiddlewaretoken"')
        self.assertEqual(case_choices(), default_choices)
        self.assertFalse(DomainAction.objects.exists())

    def test_case_export_get_retains_the_display_label_for_a_future_case_type(self):
        client = self.client_for()
        future_choice = ('example.FutureCase', 'Future case category')
        choices = [*case_choices(), future_choice]
        with patch('support.admin.case_choices', return_value=choices):
            response = client.get(self.export_url, secure=True)
        self.assertContains(response, '<option value="example.FutureCase">Future case category</option>', html=True)
        self.assertEqual(list(response.context['form'].fields['target_type'].choices)[-1], future_choice)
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
