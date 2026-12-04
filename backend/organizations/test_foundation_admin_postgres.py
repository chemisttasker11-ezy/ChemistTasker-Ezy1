"""Real PostgreSQL waits through resolved OTP/CSRF foundation form routes."""
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import OwnerOnboarding
from organizations import foundation_history
from organizations.chains import lock_chain_pharmacies
from organizations.models import Chain, Organization, Pharmacy, PharmacyClaim
from organizations.test_foundation_admin import FoundationRouteFixture
from support.models import DomainAction
from users.authority_lock import lock_authority_users
from users.models import User


@skipUnless(connection.vendor == "postgresql", "Real PostgreSQL foundation administration contention")
class FoundationHistoryPostgresTests(FoundationRouteFixture, TransactionTestCase):
    def invoke(self, operation, attempted, table, *, insert=False):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if (f'INSERT INTO "{table}"' in sql if insert else
                    f'FROM "{table}"' in sql and ("FOR UPDATE" in sql or "FOR NO KEY UPDATE" in sql)):
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                result = operation()
                return getattr(result, "status_code", result)
        finally:
            connections.close_all()

    def test_real_route_takes_organization_shift_pharmacy_then_sorted_user_locks(self):
        shift, _, _ = make_assignment(self.pharmacy, self.owner, self.worker)
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, pharmacies=[self.second.pk])
        sqls = []
        def observe(execute, sql, params, many, context):
            if "FOR UPDATE" in sql or "FOR NO KEY UPDATE" in sql: sqls.append(sql)
            return execute(sql, params, many, context)
        with connection.execute_wrapper(observe):
            self.assert_saved(client.post(self.url(self.chain), data))
        def first(model):
            return next(index for index, sql in enumerate(sqls) if f'FROM "{model._meta.db_table}"' in sql)
        self.assertLess(first(Organization), first(type(shift)))
        self.assertLess(first(type(shift)), first(Pharmacy))
        self.assertLess(first(Pharmacy), first(User))
        self.assertLess(first(User), first(OwnerOnboarding))
        self.assertLess(first(OwnerOnboarding), first(Chain))
        self.assertIn('ORDER BY "users_user"."id" ASC', sqls[first(User)])

    def test_waiting_admin_reactivation_sees_committed_normal_owner_attachment(self):
        inactive = Chain.objects.create(owner=self.pharmacy.owner, name="Archived other site",
                                       primary_contact_email="archive@example.test", is_active=False)
        inactive.pharmacies.add(self.second)
        admin_client = self.verified_client()
        owner_client = client_for(self.owner)
        data = self.foundation_data(admin_client, inactive, is_active="on")
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_chain_pharmacies([self.second.pk])
                future = pool.submit(self.invoke, lambda: admin_client.post(self.url(inactive), data),
                                     attempted, Pharmacy._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                attached = owner_client.post(f"/api/v1/chains/{self.chain.pk}/add_pharmacy/",
                                            {"pharmacy_id": self.second.pk}, format="json")
                self.assertEqual(attached.status_code, 200, attached.data)
            self.assertEqual(future.result(timeout=15), 400)
        inactive.refresh_from_db()
        self.assertFalse(inactive.is_active)
        self.assertTrue(inactive.pharmacies.filter(pk=self.second.pk).exists())
        self.assertTrue(self.chain.pharmacies.filter(pk=self.second.pk).exists())
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_actor_permission_lost_while_waiting_refuses_scalar_and_m2m_write(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, name="Must not commit", pharmacies=[self.second.pk])
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.staff.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.chain), data), attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                User.objects.filter(pk=self.staff.pk).update(is_superuser=False)
            self.assertEqual(future.result(timeout=15), 403)
        self.chain.refresh_from_db(); self.assertEqual(self.chain.name, "Private chain name")
        self.assertEqual(list(self.chain.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_proposed_owner_becoming_explorer_during_user_wait_is_rechecked(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id)
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.other_owner.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.pharmacy), data), attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                User.objects.filter(pk=self.other_owner.pk).update(role="EXPLORER")
            self.assertEqual(future.result(timeout=15), 400)
        self.pharmacy.refresh_from_db(); self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_original_owner_change_during_shift_wait_fails_the_stale_form(self):
        shift, _, _ = make_assignment(self.pharmacy, self.owner, self.worker)
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, name="Stale private edit")
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(shift).objects.select_for_update().get(pk=shift.pk)
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.pharmacy), data), attempted, type(shift)._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=self.other_pharmacy.owner)
            self.assertEqual(future.result(timeout=15), 409)
        self.pharmacy.refresh_from_db(); self.assertEqual(self.pharmacy.owner_id, self.other_pharmacy.owner_id)
        self.assertNotEqual(self.pharmacy.name, "Stale private edit")
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_owner_identity_withdrawn_during_wait_cannot_use_the_prelock_form_cache(self):
        # The normal form first sees verified evidence, then waits on the new
        # owner's account. Validation must bind to the subsequently locked
        # onboarding row, including an identity review that was withdrawn.
        OwnerOnboarding.objects.filter(pk=self.other_pharmacy.owner_id).update(gov_id_verified=True)
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(abn_verified=True, street_address="Synthetic street",
            suburb="Synthetic suburb", postcode="2000", email="synthetic@example.test")
        self.pharmacy.refresh_from_db()
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id,
            marketplace_review_status="APPROVED", marketplace_approval_number="synthetic-approval",
            marketplace_business_phone="0400000000")
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.other_owner.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.pharmacy), data), attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                OwnerOnboarding.objects.filter(pk=self.other_pharmacy.owner_id).update(gov_id_verified=False)
            self.assertEqual(future.result(timeout=15), 400)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertEqual(self.pharmacy.marketplace_review_status, "")
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_new_chain_pharmacy_discovered_after_user_selection_requires_reload(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, pharmacies=[self.second.pk])
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.staff.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.chain), data), attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                self.chain.pharmacies.add(self.other_pharmacy)
            self.assertEqual(future.result(timeout=15), 409)
        self.assertEqual(set(self.chain.pharmacies.values_list("pk", flat=True)), {self.pharmacy.pk, self.other_pharmacy.pk})
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_owner_profile_remap_during_wait_never_takes_a_late_out_of_order_user_lock(self):
        replacement = make_user("OWNER")
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id)
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.other_owner.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.pharmacy), data), attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                OwnerOnboarding.objects.filter(pk=self.other_pharmacy.owner_id).update(user=replacement)
            self.assertEqual(future.result(timeout=15), 409)
        self.pharmacy.refresh_from_db(); self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_owner_mutex_and_private_m2m_remain_held_through_real_history_commit(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, pharmacies=[self.second.pk])
        recorded, release, attempted = Event(), Event(), Event()
        original = foundation_history.record_domain_action
        def hold_history(**kwargs):
            row = original(**kwargs)
            recorded.set()
            if not release.wait(10): raise AssertionError("Synthetic history release deadline")
            return row
        def deactivate_owner():
            with transaction.atomic():
                lock_authority_users([self.owner.pk])
                User.objects.filter(pk=self.owner.pk).update(is_active=False)
            return 204
        with patch.object(foundation_history, "record_domain_action", side_effect=hold_history), ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: client.post(self.url(self.chain), data), Event(), User._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, deactivate_owner, attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                with self.assertRaises(TimeoutError): second.result(timeout=.15)
                self.assertEqual(list(self.chain.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
                self.assertFalse(DomainAction.objects.filter(category="foundation").exists())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302); self.assertEqual(second.result(timeout=15), 204)
        self.assertEqual(DomainAction.objects.get(category="foundation").after["pharmacy_references"], [str(self.second.pk)])

    def test_new_claim_fk_waits_for_foundation_and_its_history_to_commit(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, name="Reviewed pharmacy correction")
        recorded, release, attempted = Event(), Event(), Event()
        original = foundation_history.record_domain_action
        def hold_history(**kwargs):
            row = original(**kwargs); recorded.set()
            if not release.wait(10): raise AssertionError("Synthetic history release deadline")
            return row
        def create_claim():
            PharmacyClaim.objects.create(pharmacy_id=self.pharmacy.pk, organization_id=self.organization.pk, requested_by_id=self.staff.pk)
            return 201
        with patch.object(foundation_history, "record_domain_action", side_effect=hold_history), ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: client.post(self.url(self.pharmacy), data), Event(), User._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, create_claim, attempted, PharmacyClaim._meta.db_table, insert=True)
                self.assertTrue(attempted.wait(5))
                with self.assertRaises(TimeoutError): second.result(timeout=.15)
                self.assertFalse(PharmacyClaim.objects.exists())
                self.assertFalse(DomainAction.objects.filter(category="foundation").exists())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302); self.assertEqual(second.result(timeout=15), 201)
        self.assertEqual(DomainAction.objects.filter(category="foundation").count(), 1)

    def test_actual_chain_removal_waits_until_its_prior_scope_and_history_commit(self):
        client = self.verified_client()
        api = client_for(self.owner)
        data = self.foundation_data(client, self.chain, name="Reviewed current chain")
        recorded, release, attempted = Event(), Event(), Event()
        original = foundation_history.record_domain_action
        def hold_history(**kwargs):
            row = original(**kwargs); recorded.set()
            if not release.wait(10): raise AssertionError("Synthetic history release deadline")
            return row
        def remove():
            def observe_pharmacy_lock(execute, sql, params, many, context):
                # Link mutations now wait at their shared Pharmacy lock before
                # reaching the DELETE; history still fences the full write.
                if f'FROM "{Pharmacy._meta.db_table}"' in sql and "FOR NO KEY UPDATE" in sql:
                    attempted.set()
                return execute(sql, params, many, context)
            with connection.execute_wrapper(observe_pharmacy_lock):
                return api.post(f"/api/v1/chains/{self.chain.pk}/remove_pharmacy/", {"pharmacy_id": self.pharmacy.pk}, format="json")
        with patch.object(foundation_history, "record_domain_action", side_effect=hold_history), ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: client.post(self.url(self.chain), data), Event(), User._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, remove, Event(), User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                with self.assertRaises(TimeoutError): second.result(timeout=.15)
                self.assertEqual(list(self.chain.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
                self.assertFalse(DomainAction.objects.filter(category="foundation").exists())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302); self.assertEqual(second.result(timeout=15), 200)
        self.assertEqual(DomainAction.objects.get(category="foundation").after["pharmacy_references"], [str(self.pharmacy.pk)])
        self.assertFalse(self.chain.pharmacies.exists())

    def test_competing_owner_corrections_cannot_overwrite_the_first_committed_owner(self):
        third, third_pharmacy = make_owner_with_pharmacy("Third owner")
        first_client, second_client = self.verified_client(), self.verified_client()
        first_data = self.foundation_data(first_client, self.pharmacy, owner=self.other_pharmacy.owner_id)
        second_data = self.foundation_data(second_client, self.pharmacy, owner=third_pharmacy.owner_id)
        recorded, release, attempted = Event(), Event(), Event()
        original = foundation_history.record_domain_action
        def hold_history(**kwargs):
            row = original(**kwargs); recorded.set()
            if not release.wait(10): raise AssertionError("Synthetic history release deadline")
            return row
        with patch.object(foundation_history, "record_domain_action", side_effect=hold_history), ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: first_client.post(self.url(self.pharmacy), first_data), Event(), Pharmacy._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, lambda: second_client.post(self.url(self.pharmacy), second_data), attempted, Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                with self.assertRaises(TimeoutError): second.result(timeout=.15)
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302); self.assertEqual(second.result(timeout=15), 409)
        self.pharmacy.refresh_from_db(); self.assertEqual(self.pharmacy.owner.user_id, self.other_owner.pk)
        self.assertEqual(DomainAction.objects.filter(category="foundation").count(), 1)

    def test_invitation_and_foundation_complete_without_a_reversed_parent_wait(self):
        invitee = make_user("PHARMACIST")
        api = client_for(self.owner)
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, name="Reviewed concurrent correction")
        inserting, release, attempted = Event(), Event(), Event()
        def invite():
            def pause_insert(execute, sql, params, many, context):
                if f'INSERT INTO "{Membership._meta.db_table}"' in sql:
                    inserting.set()
                    if not release.wait(10): raise AssertionError("Synthetic membership release deadline")
                return execute(sql, params, many, context)
            with connection.execute_wrapper(pause_insert):
                return api.post("/api/v1/pharmacy-admins/", {"pharmacy": self.pharmacy.pk,
                    "email": invitee.email, "admin_level": "MANAGER", "staff_role": "PHARMACIST"}, format="json")
        with patch("organizations.views.async_task"), ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, invite, Event(), User._meta.db_table)
            try:
                self.assertTrue(inserting.wait(5))
                second = pool.submit(self.invoke, lambda: client.post(self.url(self.pharmacy), data), attempted, Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                with self.assertRaises(TimeoutError): second.result(timeout=.15)
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 201)
            self.assertEqual(second.result(timeout=15), 302)
        member = Membership.objects.get(pharmacy=self.pharmacy, user=invitee)
        self.assertEqual(member.status, "PENDING"); self.assertFalse(member.is_active)
        self.assertEqual(DomainAction.objects.filter(category="foundation").count(), 1)
