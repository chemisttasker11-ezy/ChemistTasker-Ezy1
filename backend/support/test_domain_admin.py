"""Actual sensitive admin adapters, failure rollback and stale edits."""
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.test import RequestFactory, TestCase
from django.utils import timezone

from billing.admin import FulfillmentCheckoutAdmin, OwnerSubscriptionAdmin, ShiftPaymentAdmin
from billing.models import FulfillmentCheckout, FulfillmentReservation, OwnerSubscription, ShiftPayment
from onboarding.admin import AhpraCheckAdmin, OwnerOnboardingAdmin
from onboarding.models import AhpraCheck, OwnerOnboarding
from support.admin_history import AdminRecordChanged, model_version
from support.models import DomainAction
from users.admin import LegalAgreementAdmin, UserAdmin
from users.models import LegalAgreement


class SensitiveDomainAdminTests(TestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_superuser(email='domain-reviewer@example.test', password='synthetic', role='OWNER')
        self.subject = get_user_model().objects.create_user(email='subject-private@example.test', password='synthetic', role='OWNER')
        self.request = RequestFactory().post('/admin/', {'history_reason': 'EVIDENCE_REVIEW'})
        self.request.user = self.actor
        self.user_admin = UserAdmin(get_user_model(), admin.site)

    def user_form(self, **values):
        data = {'username': self.subject.username or '', 'first_name': 'Corrected', 'last_name': '',
                'history_reason': 'SUPPORT_CORRECTION', 'history_version': model_version(self.subject), **values}
        form = self.user_admin.get_form(self.request, self.subject)(data, instance=self.subject)
        return form

    def test_user_correction_requires_reason_and_records_no_contact_or_name_values(self):
        form = self.user_form(history_reason='')
        self.assertFalse(form.is_valid())
        self.assertIn('history_reason', form.errors)
        self.subject.refresh_from_db()
        form = self.user_form()
        self.assertTrue(form.is_valid(), form.errors)
        obj = form.save(commit=False)
        self.user_admin.save_model(self.request, obj, form, True)
        self.subject.refresh_from_db()
        self.assertEqual(self.subject.first_name, 'Corrected')
        row = DomainAction.objects.get()
        self.assertEqual(row.reason_code, 'SUPPORT_CORRECTION')
        self.assertIn('first_name', row.changed_fields)
        self.assertNotIn('Corrected', str(row.before) + str(row.after))
        self.assertNotIn('subject-private', str(row.before) + str(row.after))

    def test_user_form_cannot_manufacture_legal_verification_privilege_or_deletion_state(self):
        form = self.user_form(accepted_terms='on', is_superuser='on', is_staff='on', is_otp_verified='on',
                              deleted_at='2026-11-30 12:00:00', password='raw-secret')
        self.assertTrue(form.is_valid(), form.errors)
        self.user_admin.save_model(self.request, form.save(commit=False), form, True)
        self.subject.refresh_from_db()
        self.assertFalse(self.subject.accepted_terms or self.subject.is_superuser or self.subject.is_staff or self.subject.is_otp_verified)
        self.assertIsNone(self.subject.deleted_at)
        self.assertTrue(self.subject.check_password('synthetic'))
        self.assertFalse(self.user_admin.has_add_permission(self.request))
        self.assertFalse(self.user_admin.has_delete_permission(self.request, self.subject))

    def test_direct_user_admin_save_cannot_bypass_protected_fields(self):
        form = self.user_form()
        self.assertTrue(form.is_valid(), form.errors)
        obj = form.save(commit=False)
        obj.is_superuser = True
        with self.assertRaises(PermissionDenied):
            self.user_admin.save_model(self.request, obj, form, True)
        self.subject.refresh_from_db()
        self.assertFalse(self.subject.is_superuser)
        self.assertFalse(DomainAction.objects.exists())

    def test_stale_form_does_not_overwrite_an_intervening_support_correction(self):
        form = self.user_form()
        self.assertTrue(form.is_valid(), form.errors)
        get_user_model().objects.filter(pk=self.subject.pk).update(username='newer-change')
        with self.assertRaises(AdminRecordChanged):
            self.user_admin.save_model(self.request, form.save(commit=False), form, True)
        self.subject.refresh_from_db()
        self.assertEqual(self.subject.username, 'newer-change')
        self.assertEqual(self.subject.first_name, '')

    def test_domain_evidence_failure_rolls_back_the_user_change(self):
        form = self.user_form()
        self.assertTrue(form.is_valid(), form.errors)
        with patch('support.admin_history.record_domain_action', side_effect=RuntimeError('audit failure')):
            with self.assertRaisesMessage(RuntimeError, 'audit failure'):
                self.user_admin.save_model(self.request, form.save(commit=False), form, True)
        self.subject.refresh_from_db()
        self.assertEqual(self.subject.first_name, '')

    def test_revoked_admin_permission_is_checked_again_before_correction(self):
        form = self.user_form()
        self.assertTrue(form.is_valid(), form.errors)
        get_user_model().objects.filter(pk=self.actor.pk).update(is_staff=False)
        with self.assertRaises(PermissionDenied):
            self.user_admin.save_model(self.request, form.save(commit=False), form, True)
        self.subject.refresh_from_db()
        self.assertEqual(self.subject.first_name, '')

    def test_financial_and_legal_rows_have_no_generic_write_or_delete_path(self):
        for cls, model in ((OwnerSubscriptionAdmin, OwnerSubscription), (ShiftPaymentAdmin, ShiftPayment),
                           (FulfillmentCheckoutAdmin, FulfillmentCheckout), (LegalAgreementAdmin, LegalAgreement)):
            model_admin = cls(model, admin.site)
            with self.subTest(model=model.__name__):
                self.assertFalse(model_admin.has_add_permission(self.request))
                self.assertFalse(model_admin.has_change_permission(self.request))
                self.assertFalse(model_admin.has_delete_permission(self.request))

    def attempt(self):
        row = FulfillmentCheckout.objects.create(original_shift_id=777, actor=self.subject,
            expected_amount_cents=3000, parameter_hash='a'*64, state='unknown')
        FulfillmentCheckout.objects.filter(pk=row.pk).update(created_at=timezone.now()-timedelta(hours=49))
        FulfillmentReservation.objects.create(checkout=row, occurrence_key='synthetic:work', active=True)
        return row

    def reconciliation_request(self, **extra):
        request = RequestFactory().post('/admin/', {'history_reason': 'PROVIDER_RECONCILIATION',
            'confirmed_no_provider_payment': 'on', **extra})
        request.user = self.actor
        return request

    def test_canonical_reconciliation_records_locked_before_after_without_provider_objects(self):
        row = self.attempt()
        model_admin = FulfillmentCheckoutAdmin(FulfillmentCheckout, admin.site)
        with patch.object(model_admin, 'message_user'):
            model_admin.mark_expired_after_reconciliation(self.reconciliation_request(), FulfillmentCheckout.objects.filter(pk=row.pk))
        row.refresh_from_db()
        self.assertEqual(row.state, 'expired')
        action = DomainAction.objects.get()
        self.assertEqual(action.before, {'state': 'unknown', 'reservation_count': 1, 'amount_cents': 3000})
        self.assertEqual(action.after, {'state': 'expired', 'reservation_count': 0, 'amount_cents': 3000, 'provider_confirmed': True})
        self.assertFalse(row.reservations.get().active)

    def test_reconciliation_requires_explicit_provider_confirmation_and_preserves_service_guards(self):
        row = self.attempt()
        model_admin = FulfillmentCheckoutAdmin(FulfillmentCheckout, admin.site)
        with patch.object(model_admin, 'message_user'):
            model_admin.mark_expired_after_reconciliation(self.reconciliation_request(confirmed_no_provider_payment=''), FulfillmentCheckout.objects.filter(pk=row.pk))
            row.refresh_from_db()
            self.assertEqual(row.state, 'unknown')
            row.stripe_session_id = 'synthetic-existing-provider-session'
            row.save(update_fields=['stripe_session_id'])
            model_admin.mark_expired_after_reconciliation(self.reconciliation_request(), FulfillmentCheckout.objects.filter(pk=row.pk))
        row.refresh_from_db()
        self.assertEqual(row.state, 'unknown')
        self.assertFalse(DomainAction.objects.exists())

    def test_reconciliation_evidence_failure_restores_checkout_and_reservations(self):
        row = self.attempt()
        model_admin = FulfillmentCheckoutAdmin(FulfillmentCheckout, admin.site)
        with patch.object(model_admin, 'message_user'), patch('billing.admin.record_domain_action', side_effect=RuntimeError('audit failure')):
            with self.assertRaisesMessage(RuntimeError, 'audit failure'):
                model_admin.mark_expired_after_reconciliation(self.reconciliation_request(), FulfillmentCheckout.objects.filter(pk=row.pk))
        row.refresh_from_db()
        self.assertEqual(row.state, 'unknown')
        self.assertTrue(row.reservations.get().active)

    def test_ahpra_admin_action_denies_unprivileged_actor_and_missing_reason_before_mutating(self):
        profile = OwnerOnboarding.objects.create(user=self.subject, role='MANAGER', phone_number='0400000000')
        check = AhpraCheck.objects.create(model_name='OwnerOnboarding', object_pk=profile.pk,
            registration_number='PHA0001234567', reason='onboarding')
        model_admin = AhpraCheckAdmin(AhpraCheck, admin.site)
        self.request.user = self.subject
        with self.assertRaises(PermissionDenied):
            model_admin.mark_verified(self.request, AhpraCheck.objects.filter(pk=check.pk))
        self.request.user = self.actor
        self.request.POST = self.request.POST.copy()
        self.request.POST['history_reason'] = ''
        with self.assertRaises(ValidationError):
            model_admin.mark_verified(self.request, AhpraCheck.objects.filter(pk=check.pk))
        check.refresh_from_db()
        self.assertEqual(check.status, 'pending')
        self.assertFalse(DomainAction.objects.exists())

    def test_erased_user_and_profile_cannot_be_repopulated_by_admin_or_verification_action(self):
        profile = OwnerOnboarding.objects.create(user=self.subject, role='MANAGER', phone_number='0400000000',
            ahpra_number='PHA0001234567')
        check = AhpraCheck.objects.create(model_name='OwnerOnboarding', object_pk=profile.pk,
            registration_number='PHA0001234567', reason='onboarding')
        self.subject.deleted_at = timezone.now()
        self.subject.save(update_fields=['deleted_at'])
        profile = OwnerOnboarding.objects.select_related('user').get(pk=profile.pk)
        self.assertFalse(self.user_admin.has_change_permission(self.request, self.subject))
        profile_admin = OwnerOnboardingAdmin(OwnerOnboarding, admin.site)
        self.assertFalse(profile_admin.has_change_permission(self.request, profile))
        with self.assertRaises(PermissionDenied):
            AhpraCheckAdmin(AhpraCheck, admin.site).mark_verified(self.request, AhpraCheck.objects.filter(pk=check.pk))
        profile.refresh_from_db()
        self.assertFalse(profile.ahpra_verified)
        self.assertFalse(DomainAction.objects.exists())
