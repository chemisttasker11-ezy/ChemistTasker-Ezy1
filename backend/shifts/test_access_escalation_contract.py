"""Who manages a pharmacy, which shift roles a worker sees, and how shift visibility escalates.

These rules are used by shifts, offers, roster, chat, rewards, worker finance and the organization serializers. The
tests go through the historical entry points (BaseShiftViewSet static methods, ShiftSerializer.build_allowed_tiers,
organizations.serializers.user_can_view_full_pharmacy), so the same assertions hold while the rules move to their
owners.
"""
from datetime import date, time, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from onboarding.models import OtherStaffOnboarding
from organizations.models import Chain, Organization, Pharmacy, PharmacyAdmin
from organizations.serializers import user_can_view_full_pharmacy
from shifts.base import BaseShiftViewSet, _shift_roles_visible_to_user, _user_can_perform_shift_role
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.serializers import ShiftSerializer
from shifts.tasks import process_due_audience_escalations
from users.models import OrganizationMembership


class ManagePharmacyRuleTests(TestCase):
    def test_b08_manager_notifications_respect_region_scope(self):
        from shifts.notifications import shift_manager_recipients
        inside = self.org_member('REGION_ADMIN', [self.pharmacy])
        outside = self.org_member('REGION_ADMIN', [self.other])
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST', employment_type='LOCUM')
        ids = {user.id for user in shift_manager_recipients(shift)}
        self.assertIn(inside.id, ids)
        self.assertIn(self.owner.id, ids)
        self.assertNotIn(outside.id, ids)

    def test_b41_announcement_audience_requires_accepted_membership(self):
        from memberships.models import Membership
        from shifts.announcements import _collect_membership_users
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST', employment_type='LOCUM')
        worker = make_user('PHARMACIST')
        member = Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST', employment_type='FULL_TIME', is_active=True)
        for state in (Membership.Status.PENDING, Membership.Status.REJECTED, Membership.Status.ACCEPTED):
            member.status = state
            member.save(update_fields=['status'])
            recipients = _collect_membership_users(shift, [self.pharmacy.id], ['FULL_TIME'])
            self.assertEqual([user.id for user in recipients], [worker.id] if state == Membership.Status.ACCEPTED else [])

    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Managed")
        self.organization = Organization.objects.create(name="Org", slug="org-access")
        self.pharmacy.organization = self.organization
        self.pharmacy.save(update_fields=["organization"])
        _other_owner, self.other = make_owner_with_pharmacy("Other")

    def admin(self, level):
        user = make_user("OWNER")
        PharmacyAdmin.objects.create(user=user, pharmacy=self.pharmacy, admin_level=level)
        return user

    def org_member(self, role, pharmacies=()):
        user = make_user("OWNER")
        membership = OrganizationMembership.objects.create(user=user, organization=self.organization, role=role)
        membership.pharmacies.set(pharmacies)
        return user

    def test_who_can_manage_a_pharmacy(self):
        cases = {
            "owner": (self.owner, True),
            "org admin": (self.org_member("ORG_ADMIN"), True),
            "chief admin of the pharmacy": (self.org_member("CHIEF_ADMIN", [self.pharmacy]), True),
            # Chief admins are organisation-wide: no pharmacy assignment is needed.
            "chief admin without assignments": (self.org_member("CHIEF_ADMIN"), True),
            "region admin of the pharmacy": (self.org_member("REGION_ADMIN", [self.pharmacy]), True),
            "region admin elsewhere": (self.org_member("REGION_ADMIN", [self.other]), False),
            "manager admin": (self.admin(PharmacyAdmin.AdminLevel.MANAGER), True),
            "roster manager admin": (self.admin(PharmacyAdmin.AdminLevel.ROSTER_MANAGER), True),
            "communication manager admin": (self.admin(PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER), False),
            "stranger": (make_user("PHARMACIST"), False),
        }
        for label, (user, expected) in cases.items():
            with self.subTest(label):
                self.assertEqual(BaseShiftViewSet._user_can_manage_pharmacy(user, self.pharmacy), expected)
                self.assertEqual(user_can_view_full_pharmacy(user, self.pharmacy), expected)

    def test_serializer_rule_refuses_anonymous_and_missing_pharmacy(self):
        from django.contrib.auth.models import AnonymousUser

        self.assertFalse(user_can_view_full_pharmacy(AnonymousUser(), self.pharmacy))
        self.assertFalse(user_can_view_full_pharmacy(self.owner, None))

    def test_managed_pharmacies(self):
        managed = lambda user: set(BaseShiftViewSet._managed_pharmacies(user).values_list("id", flat=True))  # noqa: E731
        self.assertEqual(managed(self.owner), {self.pharmacy.id})
        self.assertEqual(managed(self.org_member("ORG_ADMIN")), {self.pharmacy.id})
        self.assertEqual(managed(self.admin(PharmacyAdmin.AdminLevel.ROSTER_MANAGER)), {self.pharmacy.id})
        self.assertEqual(managed(self.admin(PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)), set())
        # Chief admins are organisation-wide admins, so their managed listing is the whole organisation.
        self.assertEqual(managed(self.org_member("CHIEF_ADMIN")), {self.pharmacy.id})
        # Region admins' managed listing matches the manage rule above: their assigned pharmacies only.
        self.assertEqual(managed(self.org_member("REGION_ADMIN", [self.pharmacy])), {self.pharmacy.id})
        self.assertEqual(managed(self.org_member("REGION_ADMIN", [self.other])), set())
        self.assertEqual(managed(make_user("PHARMACIST")), set())


class ShiftRoleVisibilityTests(TestCase):
    def test_roles_visible_per_worker(self):
        def other_staff(role_type):
            user = make_user("OTHER_STAFF")
            OtherStaffOnboarding.objects.create(user=user, role_type=role_type)
            return user

        cases = {
            "pharmacist": (make_user("PHARMACIST"), ["PHARMACIST"]),
            "explorer": (make_user("EXPLORER"), ["EXPLORER"]),
            "intern": (other_staff("INTERN"), ["ASSISTANT", "INTERN", "TECHNICIAN"]),
            "technician": (other_staff("TECHNICIAN"), ["ASSISTANT", "TECHNICIAN"]),
            "assistant": (other_staff("ASSISTANT"), ["ASSISTANT"]),
            "student": (other_staff("STUDENT"), ["ASSISTANT", "STUDENT", "TECHNICIAN"]),
            "owner": (make_user("OWNER"), ["PHARMACIST", "TECHNICIAN", "ASSISTANT", "EXPLORER", "INTERN", "STUDENT"]),
        }
        for label, (user, roles) in cases.items():
            with self.subTest(label):
                self.assertEqual(_shift_roles_visible_to_user(user), roles)
        pharmacist = make_user("PHARMACIST")
        self.assertTrue(_user_can_perform_shift_role(pharmacist, "pharmacist"))
        self.assertFalse(_user_can_perform_shift_role(pharmacist, "ASSISTANT"))


class EscalationRuleTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Escalating")
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=["abn_verified"])

    def shift(self, **values):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST", employment_type="LOCUM",
            visibility="FULL_PART_TIME", **values,
        )
        ShiftSlot.objects.create(shift=shift, date=date.today() + timedelta(days=5), start_time=time(9, 0),
                                 end_time=time(17, 0))
        return shift

    def test_allowed_tiers_follow_chain_and_organization(self):
        self.assertEqual(ShiftSerializer.build_allowed_tiers(self.pharmacy),
                         ["FULL_PART_TIME", "LOCUM_CASUAL", "PLATFORM"])
        chain = Chain.objects.create(owner=self.pharmacy.owner, name="Chain")
        chain.pharmacies.add(self.pharmacy)
        self.pharmacy.organization = Organization.objects.create(name="O", slug="o-escalation")
        self.pharmacy.save(update_fields=["organization"])
        self.assertEqual(ShiftSerializer.build_allowed_tiers(Pharmacy.objects.get(pk=self.pharmacy.pk)),
                         ["FULL_PART_TIME", "LOCUM_CASUAL", "OWNER_CHAIN", "ORG_CHAIN", "PLATFORM"])

    def test_current_index_and_manual_escalation_stamps(self):
        tiers = ["FULL_PART_TIME", "LOCUM_CASUAL", "PLATFORM"]
        shift = self.shift()
        self.assertEqual(BaseShiftViewSet._resolve_current_index(shift, tiers), 0)
        shift.visibility, shift.escalation_level = "ORG_CHAIN", 7  # not an allowed tier: fall back, clamped
        self.assertEqual(BaseShiftViewSet._resolve_current_index(shift, tiers), 2)
        shift = self.shift()
        stamp = timezone.now() - timedelta(minutes=5)
        self.assertEqual(BaseShiftViewSet._apply_escalation(shift, tiers, 2, timestamp=stamp), "PLATFORM")
        shift.refresh_from_db()
        self.assertEqual((shift.visibility, shift.escalation_level), ("PLATFORM", 2))
        self.assertEqual((shift.escalate_to_locum_casual, shift.escalate_to_platform), (stamp, stamp))

    def test_due_escalations_apply_via_the_scheduled_task(self):
        # Decision 5: interest alone must never prevent audience escalation.
        now = timezone.now()
        due = self.shift(escalate_to_locum_casual=now - timedelta(minutes=1))
        not_due = self.shift(escalate_to_locum_casual=now + timedelta(hours=1))
        with_interest = self.shift(escalate_to_locum_casual=now - timedelta(minutes=1))
        ShiftInterest.objects.create(shift=with_interest, user=make_user("PHARMACIST"))
        process_due_audience_escalations.run()
        for shift, expected in ((due, "LOCUM_CASUAL"), (not_due, "FULL_PART_TIME"), (with_interest, "LOCUM_CASUAL")):
            shift.refresh_from_db()
            self.assertEqual(shift.visibility, expected)

    def test_shift_reads_do_not_escalate_due_work(self):
        due = self.shift(escalate_to_locum_casual=timezone.now() - timedelta(minutes=1))
        due.refresh_from_db()
        initial_level = due.escalation_level
        client = APIClient()
        client.force_authenticate(user=self.owner)
        for path in ("/api/v1/shifts/active/", f"/api/v1/shifts/{due.pk}/"):
            with self.subTest(path=path):
                response = client.get(path)
                self.assertEqual(response.status_code, 200, response.data)
                due.refresh_from_db()
                self.assertEqual(due.visibility, "FULL_PART_TIME")
                self.assertEqual(due.escalation_level, initial_level)
        process_due_audience_escalations.run()
        due.refresh_from_db()
        self.assertEqual(due.visibility, "LOCUM_CASUAL")

    def test_pending_payment_and_partially_booked_work_can_escalate(self):
        now = timezone.now()
        due = now - timedelta(minutes=1)
        worker = make_user("PHARMACIST")
        pending = self.shift(escalate_to_locum_casual=due)
        ShiftOffer.objects.create(shift=pending, slot=pending.slots.get(), user=worker,
                                  status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        partial = self.shift(escalate_to_locum_casual=due)
        first = partial.slots.get()
        ShiftSlot.objects.create(shift=partial, date=first.date + timedelta(days=1),
                                 start_time=time(9), end_time=time(17))
        accepted = ShiftOffer.objects.create(shift=partial, slot=first, user=worker,
                                             status=ShiftOffer.Status.ACCEPTED)
        ShiftSlotAssignment.objects.create(shift=partial, slot=first, slot_date=first.date, user=worker,
                                          is_rostered=True, source_offer=accepted)
        process_due_audience_escalations.run()
        for shift in (pending, partial):
            shift.refresh_from_db()
            self.assertEqual(shift.visibility, "LOCUM_CASUAL")
        self.assertEqual(pending.offers.get().status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_filled_expired_and_private_work_never_escalate(self):
        now = timezone.now()
        due = now - timedelta(minutes=1)
        worker = make_user("PHARMACIST")
        filled = self.shift(escalate_to_locum_casual=due)
        slot = filled.slots.get()
        ShiftSlotAssignment.objects.create(shift=filled, slot=slot, slot_date=slot.date, user=worker)
        expired = self.shift(escalate_to_locum_casual=due)
        expired.slots.update(date=now.date() - timedelta(days=2))
        dedicated = self.shift(escalate_to_locum_casual=due, dedicated_user=worker)
        roster = self.shift(escalate_to_locum_casual=due, is_roster_container=True)
        draft = self.shift(escalate_to_locum_casual=due)
        draft.slots.update(unpublished_at=now)
        moderated = self.shift(escalate_to_platform=due, public_hidden_at=now)
        process_due_audience_escalations.run()
        for shift in (filled, expired, dedicated, roster, draft, moderated):
            shift.refresh_from_db()
            self.assertEqual(shift.visibility, "FULL_PART_TIME")
        self.assertEqual(filled.slot_assignments.count(), 1)

    def test_manual_escalation_rechecks_open_work_under_lock(self):
        from shifts.access import ShiftActionRefused
        from shifts.escalation import allowed_tiers, escalate_shift

        shift = self.shift()
        worker = make_user("PHARMACIST")
        slot = shift.slots.get()
        tiers = allowed_tiers(self.pharmacy)
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=worker)
        with self.assertRaises(ShiftActionRefused):
            escalate_shift(shift, allowed_tiers=tiers, target_visibility="LOCUM_CASUAL")
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, "FULL_PART_TIME")
        self.assertEqual(shift.slot_assignments.count(), 1)


class CanonicalOwnerIdentityTests(TestCase):
    """The historical entry points are the canonical rules themselves, not copies."""

    def test_historical_paths_resolve_to_the_owners(self):
        from organizations import access as organization_access
        from shifts import access as shift_access
        from shifts import base, escalation, serializers

        self.assertIs(BaseShiftViewSet._user_can_manage_pharmacy, organization_access.user_can_manage_pharmacy)
        self.assertIs(BaseShiftViewSet._managed_pharmacies, organization_access.managed_pharmacies)
        self.assertIs(user_can_view_full_pharmacy, organization_access.user_can_manage_pharmacy)
        self.assertIs(BaseShiftViewSet._resolve_current_index, escalation.resolve_current_index)
        self.assertIs(BaseShiftViewSet._apply_escalation, escalation.apply_escalation)
        self.assertIs(serializers.ShiftSerializer.build_allowed_tiers, escalation.allowed_tiers)
        self.assertIs(base.PUBLIC_LEVEL, escalation.PUBLIC_LEVEL)
        self.assertIs(base.COMMUNITY_LEVELS, escalation.COMMUNITY_LEVELS)
        self.assertIs(base._shift_roles_visible_to_user, shift_access._shift_roles_visible_to_user)
        self.assertIs(base.NON_INTERN_OTHER_STAFF_SHIFT_ROLES, shift_access.NON_INTERN_OTHER_STAFF_SHIFT_ROLES)
