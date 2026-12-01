"""Real lock contention for QR rotation, scope changes and connection retries."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier, Event
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership, MembershipApplication, MembershipInviteLink
from memberships.profile_qr_models import ProfileQRCode, ProfileQRActionReceipt
from onboarding.models import PharmacistOnboarding
from organizations.models import Pharmacy, PharmacyAdmin
from users.models import User


API = "/api/v1/profile-qr/"


class ProfileQRConcurrencyTests(TransactionTestCase):
    def setUp(self):
        super().setUp()
        if connection.vendor != "postgresql":
            self.skipTest("Real PostgreSQL row locking required.")
        cache.clear()
        self.owner, self.pharmacy = make_owner_with_pharmacy("Concurrent QR Pharmacy")
        self.worker = make_user("PHARMACIST", username="concurrent-qr", mobile_number="0400111222")
        PharmacistOnboarding.objects.create(user=self.worker, date_of_birth=date(1990, 4, 5))
        self.worker_code = ProfileQRCode.objects.create(user=self.worker, kind="worker")
        self.owner_code = ProfileQRCode.objects.create(user=self.owner, kind="pharmacy")
        self.owner_code.pharmacies.add(self.pharmacy)

    def payload(self, token):
        return {"token": str(token), "pharmacy_id": self.pharmacy.pk, "request_id": str(uuid4())}

    def threaded(self, user, path, data, *, barrier=None, observing=None, method="post"):
        close_old_connections()
        try:
            if barrier:
                barrier.wait(10)
            if observing:
                with connection.execute_wrapper(observing):
                    return getattr(client_for(user), method)(path if path.startswith('/') else API + path, data, format="json")
            return getattr(client_for(user), method)(path if path.startswith('/') else API + path, data, format="json")
        finally:
            close_old_connections()

    def concurrent(self, user, action, data):
        barrier = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = [pool.submit(self.threaded, user, action, data, barrier=barrier) for _ in range(2)]
            return [future.result(timeout=20) for future in responses]

    def test_identical_simultaneous_invitations_create_one_canonical_membership_and_notification(self):
        with mock.patch("memberships.invites.async_task") as notify:
            responses = self.concurrent(self.owner, "invite/", self.payload(self.worker_code.token))
        self.assertEqual([r.status_code for r in responses], [200, 200], [r.data for r in responses])
        self.assertEqual(len({r.data["id"] for r in responses}), 1)
        self.assertEqual(Membership.objects.filter(user=self.worker).count(), 1)
        self.assertEqual(ProfileQRActionReceipt.objects.count(), 1)
        self.assertEqual(notify.call_count, 1)

    def test_identical_simultaneous_applications_create_one_application_link_and_notification(self):
        with mock.patch("memberships.applications.async_task") as notify:
            responses = self.concurrent(self.worker, "apply/", self.payload(self.owner_code.token))
        self.assertEqual([r.status_code for r in responses], [200, 200], [r.data for r in responses])
        self.assertEqual(len({r.data["id"] for r in responses}), 1)
        self.assertEqual(MembershipApplication.objects.count(), 1)
        self.assertEqual(MembershipInviteLink.objects.count(), 1)
        self.assertEqual(ProfileQRActionReceipt.objects.count(), 1)
        self.assertEqual(notify.call_count, 1)

    def observed_user_lock(self, event):
        def observed(execute, sql, params, many, context):
            if f'FROM "{User._meta.db_table}"' in sql and "FOR " in sql:
                event.set()
            return execute(sql, params, many, context)
        return observed

    def test_rotation_while_an_invitation_waits_invalidates_old_code_before_write(self):
        waiting = Event()
        data = self.payload(self.worker_code.token)
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.worker.pk)
                future = pool.submit(self.threaded, self.owner, "invite/", data, observing=self.observed_user_lock(waiting))
                self.assertTrue(waiting.wait(10))
                self.assertFalse(future.done())
                rotated = client_for(self.worker).post(API + "rotate/", {"kind": "worker"}, format="json")
                self.assertEqual(rotated.status_code, 200, rotated.data)
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 404, response.data)
        self.assertFalse(Membership.objects.filter(user=self.worker).exists())

    def test_manager_revocation_while_application_waits_refuses_current_scope(self):
        manager = make_user("OWNER")
        assignment = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level="MANAGER", is_active=True)
        code = ProfileQRCode.objects.create(user=manager, kind="pharmacy")
        code.pharmacies.add(self.pharmacy)
        waiting = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=manager.pk)
                future = pool.submit(self.threaded, self.worker, "apply/", self.payload(code.token), observing=self.observed_user_lock(waiting))
                self.assertTrue(waiting.wait(10))
                assignment.is_active = False
                assignment.save(update_fields=["is_active"])
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(MembershipApplication.objects.exists())

    def test_pharmacy_selection_wait_does_not_hold_user_lock_needed_by_invitation(self):
        self.owner_code.pharmacies.clear()
        waiting = Event()
        def observed(execute, sql, params, many, context):
            if f'FROM "{Pharmacy._meta.db_table}"' in sql and "FOR UPDATE" in sql:
                waiting.set()
            return execute(sql, params, many, context)
        with mock.patch("memberships.invites.async_task"), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Pharmacy.objects.select_for_update().get(pk=self.pharmacy.pk)
                future = pool.submit(self.threaded, self.owner, "", {"kind": "pharmacy", "pharmacy_ids": [self.pharmacy.pk]},
                                     observing=observed, method="patch")
                self.assertTrue(waiting.wait(10))
                self.assertFalse(future.done())
                # This transaction owns the pharmacy and can still acquire the
                # owner's User row: the waiting configuration did not invert it.
                invited = client_for(self.owner).post(API + "invite/", self.payload(self.worker_code.token), format="json")
                self.assertEqual(invited.status_code, 200, invited.data)
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["pharmacy_ids"], [self.pharmacy.pk])

    def test_application_decisions_recheck_manager_authority_after_user_lock_wait(self):
        manager = make_user("OWNER")
        assignment = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level="MANAGER", is_active=True)
        with mock.patch("memberships.applications.async_task"):
            submitted = client_for(self.worker).post(API + 'apply/', self.payload(self.owner_code.token), format='json')
        self.assertEqual(submitted.status_code, 200, submitted.data)
        for decision in ('approve', 'reject'):
            with self.subTest(decision=decision):
                assignment.is_active = True
                assignment.save(update_fields=['is_active'])
                waiting = Event()
                with ThreadPoolExecutor(max_workers=1) as pool:
                    with transaction.atomic():
                        User.objects.select_for_update().get(pk=manager.pk)
                        future = pool.submit(self.threaded, manager,
                            f"/api/v1/membership-applications/{submitted.data['id']}/{decision}/", {},
                            observing=self.observed_user_lock(waiting))
                        self.assertTrue(waiting.wait(10))
                        self.assertFalse(future.done())
                        assignment.is_active = False
                        assignment.save(update_fields=['is_active'])
                    response = future.result(timeout=20)
                self.assertEqual(response.status_code, 403, response.data)
                self.assertEqual(MembershipApplication.objects.get(pk=submitted.data['id']).status, 'PENDING')
                self.assertFalse(Membership.objects.filter(user=self.worker).exists())

    def test_approval_waits_for_pharmacy_without_holding_application_lock(self):
        with mock.patch("memberships.applications.async_task"):
            submitted = client_for(self.worker).post(API + 'apply/', self.payload(self.owner_code.token), format='json')
        self.assertEqual(submitted.status_code, 200, submitted.data)
        waiting = Event()
        def observed(execute, sql, params, many, context):
            if f'FROM "{Pharmacy._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                waiting.set()
            return execute(sql, params, many, context)
        with mock.patch("memberships.applications.async_task"), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Pharmacy.objects.select_for_update().get(pk=self.pharmacy.pk)
                future = pool.submit(self.threaded, self.owner,
                    f"/api/v1/membership-applications/{submitted.data['id']}/approve/", {}, observing=observed)
                self.assertTrue(waiting.wait(10))
                MembershipApplication.objects.select_for_update(nowait=True).get(pk=submitted.data['id'])
            response = future.result(timeout=20)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(Membership.objects.get(pk=response.data['membership_id']).is_active)
