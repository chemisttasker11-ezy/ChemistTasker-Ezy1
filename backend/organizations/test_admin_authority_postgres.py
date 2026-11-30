"""Real PostgreSQL interleavings through resolved OTP/CSRF grant routes.

No lock or authority predicate is replaced. SQL wrappers only expose the point
at which the real request waits; synthetic ledger delay retains the real writer.
"""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import make_assignment, make_owner_with_pharmacy, make_user
from organizations.models import Organization, Pharmacy
from organizations.test_admin_authority import AuthorityRouteFixture
from support import authority_history
from support.models import DomainAction
from users.authority_lock import lock_authority_users
from users.models import OrganizationMembership, User


@skipUnless(connection.vendor == "postgresql", "Real PostgreSQL admin authority contention")
class AuthorityHistoryPostgresTests(AuthorityRouteFixture, TransactionTestCase):
    def invoke(self, operation, attempted, table):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if f'FROM "{table}"' in sql and ("FOR UPDATE" in sql or "FOR NO KEY UPDATE" in sql):
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                response = operation()
                return response.status_code
        finally:
            connections.close_all()

    def test_permission_removed_while_waiting_is_rechecked_before_scalar_and_m2m_write(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk], region="Denied after wait")
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.staff.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.grant), data),
                    attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                User.objects.filter(pk=self.staff.pk).update(is_superuser=False)
            self.assertEqual(future.result(timeout=15), 403)
        self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_subject_becoming_explorer_during_wait_is_not_hidden_by_form_fk_cache(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.pharmacy.pk, self.second.pk])
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.subject.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.grant), data),
                    attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                User.objects.filter(pk=self.subject.pk).update(role="EXPLORER")
            self.assertEqual(future.result(timeout=15), 400)
        self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_grant_reassignment_during_wait_fails_closed_without_late_subject_locks(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk])
        other = make_user("ORG_STAFF")
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.staff.pk, self.subject.pk, other.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.grant), data),
                    attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                OrganizationMembership.objects.filter(pk=self.grant.pk).update(user=other)
                self.assertFalse(future.done())
            self.assertEqual(future.result(timeout=15), 409)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.user_id, other.pk)
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_owner_change_during_foundation_wait_revalidates_current_pharmacy(self):
        new_owner_user, owned_elsewhere = make_owner_with_pharmacy("Owner transition fixture")
        new_owner = owned_elsewhere.owner
        self.assignment.user = new_owner_user
        self.assignment.save(update_fields=["user", "updated_at"])
        shift, _, _ = make_assignment(self.pharmacy, self.owner, make_user("OTHER_STAFF"))
        client = self.verified_client()
        data = self.assignment_data(client, job_title="Must not demote new owner")
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(shift).objects.select_for_update().get(pk=shift.pk)
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.assignment), data),
                    attempted, type(shift)._meta.db_table)
                self.assertTrue(attempted.wait(5))
                # The owning foundation transaction commits the owner change
                # before the waiting admin request acquires that foundation.
                Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=new_owner)
                self.assertFalse(future.done())
            self.assertEqual(future.result(timeout=15), 400)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.job_title, "")
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_user_mutex_is_retained_until_m2m_and_permanent_history_commit(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk])
        recorded, release, attempted = Event(), Event(), Event()
        original = authority_history.record_domain_action
        def pause_after_real_history(**kwargs):
            row = original(**kwargs)
            if kwargs.get("category") == "authority":
                recorded.set()
                if not release.wait(10):
                    raise AssertionError("Synthetic ledger release deadline exceeded")
            return row
        def revoke_actor():
            with transaction.atomic():
                lock_authority_users([self.staff.pk])
                User.objects.filter(pk=self.staff.pk).update(is_superuser=False)
            return type("Result", (), {"status_code": 204})()
        with patch.object(authority_history, "record_domain_action", side_effect=pause_after_real_history), \
                ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: client.post(self.url(self.grant), data),
                Event(), User._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, revoke_actor, attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(second.done())
                # A separate connection cannot observe uncommitted scope/history.
                self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
                self.assertFalse(DomainAction.objects.filter(category="authority").exists())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302)
            self.assertEqual(second.result(timeout=15), 204)
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.after["pharmacy_references"], [str(self.second.pk)])
        self.assertEqual(client.get(self.url(self.grant)).status_code, 403)

    def test_concurrent_reasoned_revoke_cannot_erase_a_new_scope_or_its_history(self):
        first_client, second_client = self.verified_client(), self.verified_client()
        data = self.grant_data(first_client, pharmacies=[self.second.pk])
        revoke = self.revoke_data(second_client, self.grant)
        recorded, release, attempted = Event(), Event(), Event()
        original = authority_history.record_domain_action
        def pause_after_real_history(**kwargs):
            row = original(**kwargs)
            if kwargs.get("operation") == "admin_change":
                recorded.set()
                if not release.wait(10):
                    raise AssertionError("Synthetic scope release deadline exceeded")
            return row
        with patch.object(authority_history, "record_domain_action", side_effect=pause_after_real_history), \
                ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: first_client.post(self.url(self.grant), data),
                Event(), Organization._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, lambda: second_client.post(self.url(self.grant, "revoke"), revoke),
                    attempted, Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(second.done())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302)
            self.assertEqual(second.result(timeout=15), 409)
        self.assertTrue(OrganizationMembership.objects.filter(pk=self.grant.pk).exists())
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.second.pk])
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.operation, "admin_change")
        self.assertEqual(row.after["pharmacy_references"], [str(self.second.pk)])

    def test_admin_revoke_serializes_with_api_self_demotion_of_the_last_other_admin(self):
        from client_profile.characterization_support import client_for
        self.grant.role, self.grant.admin_level = "ORG_ADMIN", "MANAGER"
        self.grant.save(update_fields=["role", "admin_level"])
        other = make_user("ORG_STAFF")
        other_grant = OrganizationMembership.objects.create(user=other, organization=self.organization,
            role="ORG_ADMIN", admin_level="MANAGER")
        client = self.verified_client()
        revoke = self.revoke_data(client, self.grant)
        recorded, release, attempted = Event(), Event(), Event()
        original = authority_history.record_domain_action
        def pause_after_real_history(**kwargs):
            row = original(**kwargs)
            if kwargs.get("operation") == "admin_revoke":
                recorded.set()
                if not release.wait(10):
                    raise AssertionError("Synthetic revoke release deadline exceeded")
            return row
        def demote_other():
            return client_for(other).patch(f"/api/v1/users/organization-memberships/{other_grant.pk}/", {
                "role": "REGION_ADMIN", "admin_level": "MANAGER", "job_title": "Scoped manager",
                "region": "Synthetic", "pharmacy_ids": [self.pharmacy.pk],
            }, format="json")
        with patch.object(authority_history, "record_domain_action", side_effect=pause_after_real_history), \
                ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, lambda: client.post(self.url(self.grant, "revoke"), revoke),
                Event(), User._meta.db_table)
            try:
                self.assertTrue(recorded.wait(5))
                second = pool.submit(self.invoke, demote_other, attempted, Organization._meta.db_table)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(second.done())
            finally:
                release.set()
            self.assertEqual(first.result(timeout=15), 302)
            self.assertEqual(second.result(timeout=15), 403)
        other_grant.refresh_from_db()
        self.assertEqual(other_grant.role, "ORG_ADMIN")
        self.assertFalse(OrganizationMembership.objects.filter(pk=self.grant.pk).exists())
        self.assertEqual(DomainAction.objects.get(category="authority").operation, "admin_revoke")

    def test_subject_deactivated_during_wait_cannot_reactivate_an_inactive_grant(self):
        self.assignment.is_active = False
        self.assignment.save(update_fields=["is_active", "updated_at"])
        client = self.verified_client()
        data = self.assignment_data(client)
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.worker.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.assignment), data),
                    attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                User.objects.filter(pk=self.worker.pk).update(is_active=False)
                self.assertFalse(future.done())
            self.assertEqual(future.result(timeout=15), 400)
        self.assignment.refresh_from_db()
        self.assertFalse(self.assignment.is_active)
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_new_org_admin_discovered_after_mutex_selection_requires_reload(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk])
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_authority_users([self.staff.pk])
                future = pool.submit(self.invoke, lambda: client.post(self.url(self.grant), data),
                    attempted, User._meta.db_table)
                self.assertTrue(attempted.wait(5))
                # The FK key-share is compatible with the nondeleting parent
                # lock. The new holder was not in the earlier sorted User set.
                OrganizationMembership.objects.create(user=make_user("ORG_STAFF"),
                    organization=self.organization, role="ORG_ADMIN", admin_level="MANAGER")
                self.assertFalse(future.done())
            self.assertEqual(future.result(timeout=15), 409)
        self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())
