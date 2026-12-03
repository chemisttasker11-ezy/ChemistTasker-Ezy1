"""Exercise resolved model-admin URLs, not a manually wrapped test callable."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, RequestFactory, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from core.admin_site import otp_admin_site
from support.models import AdminAction
from users.models import ContactMessage


class AdministrationRouteSecurityTests(TestCase):
    def setUp(self):
        self.staff = get_user_model().objects.create_user(email='admin-route@example.test', password='synthetic',
            role='OWNER', is_staff=True, is_superuser=True)
        self.contact = ContactMessage.objects.create(name='Synthetic sender', email='synthetic@example.test',
            subject='Before review', message='Synthetic contact only', source=ContactMessage.Source.WEB)
        self.url = reverse('otpadmin:users_contactmessage_change', args=[self.contact.pk])
        self.data = {'name': self.contact.name, 'email': self.contact.email, 'subject': 'Reviewed contact',
                    'message': self.contact.message, 'source': ContactMessage.Source.WEB, 'user': '', 'phone': '',
                    'page_url': '', 'app_version': '', '_save': 'Save'}

    def client_for(self, *, verified=False, csrf=False):
        client = Client(enforce_csrf_checks=csrf)
        client.force_login(self.staff, backend='django.contrib.auth.backends.ModelBackend')
        if verified:
            device = TOTPDevice.objects.create(user=self.staff, name='Administration', confirmed=True)
            session = client.session
            session[DEVICE_ID_SESSION_KEY] = device.persistent_id
            session.save()
        return client

    def test_actual_model_read_and_write_require_verified_otp(self):
        client = self.client_for()
        for method, path in [('get', reverse('otpadmin:users_contactmessage_changelist')), ('get', self.url), ('post', self.url)]:
            with self.subTest(method=method, path=path):
                response = getattr(client, method)(path, self.data if method == 'post' else {})
                self.assertEqual(response.status_code, 302)
                self.assertIn('login', response.url)
        self.contact.refresh_from_db()
        self.assertEqual(self.contact.subject, 'Before review')
        self.assertFalse(AdminAction.objects.exists())

    def test_actual_verified_model_mutation_persists_actor_and_target_history(self):
        client = self.client_for(verified=True, csrf=True)
        self.assertEqual(client.get(self.url).status_code, 200)
        token = client.cookies['csrftoken'].value
        response = client.post(self.url, {**self.data, 'csrfmiddlewaretoken': token})
        self.assertEqual(response.status_code, 302)
        self.contact.refresh_from_db()
        self.assertEqual(self.contact.subject, 'Reviewed contact')
        action = AdminAction.objects.get(operation='users_contactmessage_change')
        self.assertEqual(action.actor_reference, str(self.staff.pk))
        self.assertEqual(action.target_type, 'users.ContactMessage')
        self.assertEqual(action.target_reference, str(self.contact.pk))

    def test_real_csrf_failure_and_audit_failure_cannot_commit_the_model_change(self):
        client = self.client_for(verified=True, csrf=True)
        self.assertEqual(client.post(self.url, self.data).status_code, 403)
        self.contact.refresh_from_db()
        self.assertEqual(self.contact.subject, 'Before review')
        client.get(self.url)
        with patch('core.admin_site.record_admin_request', side_effect=RuntimeError('Synthetic audit outage')):
            with self.assertRaisesMessage(RuntimeError, 'Synthetic audit outage'):
                client.post(self.url, {**self.data, 'csrfmiddlewaretoken': client.cookies['csrftoken'].value})
        self.contact.refresh_from_db()
        self.assertEqual(self.contact.subject, 'Before review')
        self.assertFalse(AdminAction.objects.exists())

    def test_registered_model_admins_and_constructed_inlines_use_otp_site(self):
        from shifts.models import Shift
        # URL reversal already built the actual namespace and its model routes.
        self.assertTrue(all(model_admin.admin_site is otp_admin_site for model_admin in otp_admin_site._registry.values()))
        request = RequestFactory().get(self.url)
        request.user = self.staff
        inlines = otp_admin_site._registry[Shift].get_inline_instances(request)
        self.assertTrue(inlines)
        self.assertTrue(all(inline.admin_site is otp_admin_site for inline in inlines))

    def test_actual_verified_admin_loses_access_when_paused_or_pending_deletion(self):
        from users.models import AccountLifecycle
        client = self.client_for(verified=True, csrf=True)
        self.assertEqual(client.get(self.url).status_code, 200)
        token = client.cookies['csrftoken'].value
        state = AccountLifecycle.objects.create(user=self.staff, state='PAUSED')
        for value in ('PAUSED', 'DELETION_PENDING'):
            state.state = value; state.save(update_fields=['state'])
            for response in (client.get(self.url), client.post(self.url, {**self.data, 'csrfmiddlewaretoken': token})):
                self.assertEqual(response.status_code, 302)
                self.assertIn('login', response.url)
        self.contact.refresh_from_db()
        self.assertEqual(self.contact.subject, 'Before review')
        self.assertFalse(AdminAction.objects.exists())

    def test_actual_verified_explorer_is_denied_without_changing_legacy_privileges(self):
        client = self.client_for(verified=True, csrf=True)
        self.assertEqual(client.get(self.url).status_code, 200)
        token = client.cookies['csrftoken'].value
        get_user_model().objects.filter(pk=self.staff.pk).update(role='EXPLORER')
        for response in (client.get(reverse('otpadmin:index')), client.get(self.url),
                         client.post(self.url, {**self.data, 'csrfmiddlewaretoken': token})):
            self.assertEqual(response.status_code, 302)
            self.assertIn('login', response.url)
        self.staff.refresh_from_db()
        self.contact.refresh_from_db()
        self.assertTrue(self.staff.is_staff and self.staff.is_superuser)
        self.assertEqual(self.staff.role, 'EXPLORER')
        self.assertEqual(self.contact.subject, 'Before review')
        self.assertFalse(AdminAction.objects.exists())

    def test_role_scoped_onboarding_list_and_change_never_render_private_tfn(self):
        from django.contrib.auth.models import Permission
        from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding

        viewer = get_user_model().objects.create_user(
            email='onboarding-reviewer@example.test', password='synthetic', role='OWNER', is_staff=True,
        )
        client = Client()
        client.force_login(viewer, backend='django.contrib.auth.backends.ModelBackend')
        device = TOTPDevice.objects.create(user=viewer, name='Administration', confirmed=True)
        session = client.session
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()
        for model, role, fixture_tfn in (
            (PharmacistOnboarding, 'PHARMACIST', '731654289'),
            (OtherStaffOnboarding, 'OTHER_STAFF', '296351748'),
        ):
            worker = get_user_model().objects.create_user(email=f'{role.lower()}-privacy@example.test',
                password='synthetic', role=role)
            profile = model.objects.create(user=worker, tfn_number=fixture_tfn)
            name = model._meta.model_name
            permissions = Permission.objects.filter(content_type__app_label='client_profile',
                codename__in=(f'view_{name}', f'change_{name}'))
            prefix = f'otpadmin:client_profile_{name}'
            detail = reverse(f'{prefix}_change', args=[profile.pk])
            self.assertEqual(client.get(detail).status_code, 403)
            self.assertEqual(permissions.count(), 2)
            viewer.user_permissions.add(*permissions)
            for route in (reverse(f'{prefix}_changelist'), detail):
                with self.subTest(model=name, route=route):
                    response = client.get(route)
                    self.assertContains(response, worker.email)
                    self.assertNotContains(response, fixture_tfn)
                    self.assertNotContains(response, 'name="tfn_number"')
            profile.refresh_from_db()
            self.assertEqual(profile.tfn_number, fixture_tfn)
