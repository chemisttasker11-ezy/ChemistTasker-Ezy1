"""Current review and payroll rules must survive actual approval lock waits."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from threading import Event
from unittest import mock

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership, MembershipApplication, MembershipInviteLink
from onboarding.models import PharmacistOnboarding
from organizations.models import Pharmacy


class ApplicationApprovalFreshnessTests(TransactionTestCase):
    def setUp(self):
        super().setUp()
        if connection.vendor != 'postgresql':
            self.skipTest('Real PostgreSQL row locking required.')
        self.owner, self.pharmacy = make_owner_with_pharmacy('Current approval pharmacy')
        self.enterContext(mock.patch('memberships.applications.async_task'))
        self.enterContext(mock.patch('memberships.invites.async_task'))

    def application(self, *, category='LOCUM_CASUAL', payroll_ready=False):
        worker = make_user('PHARMACIST', mobile_number='0400111222')
        PharmacistOnboarding.objects.create(user=worker, date_of_birth=date(1990, 4, 5),
            payment_preference='TFN', **({'tfn_number': '123456789', 'super_fund_name': 'Synthetic Super',
                'super_usi': 'SYNTHETIC123', 'super_member_number': 'SYNTHETIC'} if payroll_ready else {}))
        link = MembershipInviteLink.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            category=category, expires_at=timezone.now() + timedelta(days=1))
        return MembershipApplication.objects.create(invite_link=link, pharmacy=self.pharmacy,
            category=category, submitted_by=worker, role='PHARMACIST', first_name=worker.first_name,
            last_name=worker.last_name, email=worker.email, date_of_birth=date(1990, 4, 5),
            mobile_number=worker.mobile_number, job_title='Pharmacist' if category == 'FULL_PART_TIME' else '')

    def approve(self, application, waiting):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if f'FROM "{Pharmacy._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                waiting.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return client_for(self.owner).post(
                    f'/api/v1/membership-applications/{application.pk}/approve/', {}, format='json')
        finally:
            close_old_connections()

    def test_payroll_enabled_during_pharmacy_lock_wait_rechecks_readiness_and_required_terms(self):
        for payroll_ready, refused_field in ((False, 'payment_profile'), (True, 'employment_engagement')):
            with self.subTest(payroll_ready=payroll_ready):
                Pharmacy.objects.filter(pk=self.pharmacy.pk).update(use_chemisttasker_payroll=False)
                application = self.application(category='FULL_PART_TIME', payroll_ready=payroll_ready)
                waiting = Event()
                with ThreadPoolExecutor(max_workers=1) as pool:
                    with transaction.atomic():
                        pharmacy = Pharmacy.objects.select_for_update().get(pk=self.pharmacy.pk)
                        future = pool.submit(self.approve, application, waiting)
                        self.assertTrue(waiting.wait(10))
                        self.assertFalse(future.done())
                        pharmacy.use_chemisttasker_payroll = True
                        pharmacy.save(update_fields=['use_chemisttasker_payroll'])
                    response = future.result(timeout=20)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(refused_field, response.data)
                application.refresh_from_db()
                self.assertEqual(application.status, 'PENDING')
                self.assertIsNone(application.approved_membership_id)
                self.assertFalse(Membership.objects.filter(user=application.submitted_by).exists())

                # The established payroll-off employee pathway still approves
                # this same TFN applicant without inventing employment terms.
                Pharmacy.objects.filter(pk=self.pharmacy.pk).update(use_chemisttasker_payroll=False)
                accepted = client_for(self.owner).post(
                    f'/api/v1/membership-applications/{application.pk}/approve/', {}, format='json')
                self.assertEqual(accepted.status_code, 200, accepted.data)
                member = Membership.objects.get(pk=accepted.data['membership_id'])
                self.assertEqual((member.user_id, member.status, member.is_active, member.employment_type),
                    (application.submitted_by_id, 'ACCEPTED', True, 'CASUAL'))
                self.assertIsNone(accepted.data['employment_engagement_public_id'])

    def test_review_role_changed_during_pharmacy_lock_wait_uses_current_default_employment(self):
        application = self.application()
        waiting = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Pharmacy.objects.select_for_update().get(pk=self.pharmacy.pk)
                future = pool.submit(self.approve, application, waiting)
                self.assertTrue(waiting.wait(10))
                self.assertFalse(future.done())
                reviewed = client_for(self.owner).patch(
                    f'/api/v1/membership-applications/{application.pk}/', {'role': 'ASSISTANT'}, format='json')
                self.assertEqual(reviewed.status_code, 200, reviewed.data)
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 200, response.data)
        member = Membership.objects.get(pk=response.data['membership_id'])
        self.assertEqual((member.user_id, member.role, member.employment_type, member.status, member.is_active),
            (application.submitted_by_id, 'ASSISTANT', 'SHIFT_HERO', 'ACCEPTED', True))
        application.refresh_from_db()
        self.assertEqual((application.status, application.approved_membership_id), ('APPROVED', member.pk))
        self.assertEqual(application.role, 'ASSISTANT')
        self.assertTrue(any(change['field'] == 'role' for change in application.review_changes))
