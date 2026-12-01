from datetime import date, time, timedelta
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from shifts.engagement import (
    build_shift_engagement_terms,
    PAYMENT_ABN,
    PAYMENT_TFN,
    SETTLEMENT_INVOICE,
    SETTLEMENT_PAYROLL,
    SETTLEMENT_TIMESHEET_ONLY,
    staff_assignment_defaults,
)
from memberships.models import Membership, MembershipApplication, MembershipInviteLink
from client_profile.models import (
    OtherStaffOnboarding,
    PharmacistOnboarding,
    OwnerOnboarding,
    Pharmacy,
    Shift,
    ShiftOffer,
    ShiftSlot,
    ShiftSlotAssignment,
)
from memberships.serializers import (
    MembershipApplicationReviewSerializer,
    MembershipApplicationSerializer,
)
from workforce.roster.serializers import RosterAssignmentSerializer
from invoicing.services import validate_internal_invoice_shifts
from memberships.views import MembershipApplicationViewSet, SubmitMembershipApplication
from shifts.offers import ShiftOfferViewSet
from shifts.finalize import finalize_shift_offer
from workforce.models import RosterPeriod, Timesheet, TimesheetPeriod
from workforce.timesheets import build_timesheet


User = get_user_model()


class MembershipApplicationIntegrityTests(TestCase):
    def setUp(self):
        self.manager = User.objects.create_user(
            email="manager@example.com",
            password="test-pass",
            role="OWNER",
        )
        self.owner_profile = OwnerOnboarding.objects.create(
            user=self.manager,
            phone_number="0400000000",
            role="MANAGER",
        )
        self.pharmacy = Pharmacy.objects.create(name="Integrity Pharmacy", owner=self.owner_profile)
        self.staff_link = MembershipInviteLink.objects.create(
            pharmacy=self.pharmacy,
            created_by=self.manager,
            category="FULL_PART_TIME",
            expires_at=timezone.now() + timedelta(days=7),
        )
        self.favourite_link = MembershipInviteLink.objects.create(
            pharmacy=self.pharmacy,
            created_by=self.manager,
            category="LOCUM_CASUAL",
            expires_at=timezone.now() + timedelta(days=7),
        )

    def _payload(self, *, link=None, email="candidate@example.com", mobile="0412345678"):
        target_link = link or self.staff_link
        return {
            "invite_link": target_link.pk,
            "role": "PHARMACIST",
            "first_name": "Alex",
            "last_name": "Smith",
            "username": "alex.smith",
            "mobile_number": mobile,
            "date_of_birth": "1990-01-02",
            "job_title": "Pharmacist" if target_link.category == "FULL_PART_TIME" else "",
            "email": email,
        }

    def test_same_email_cannot_create_two_pending_applications_for_pharmacy(self):
        first = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(first.is_valid(), first.errors)
        first.save()

        second = MembershipApplicationSerializer(
            data=self._payload(mobile="0499999999"),
        )
        self.assertFalse(second.is_valid())
        self.assertIn("email", second.errors)
        self.assertEqual(
            MembershipApplication.objects.filter(
                pharmacy=self.pharmacy,
                status="PENDING",
            ).count(),
            1,
        )

    def test_same_mobile_and_dob_cannot_create_second_pending_identity(self):
        first = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(first.is_valid(), first.errors)
        first.save()

        second = MembershipApplicationSerializer(
            data=self._payload(
                email="candidate2@example.com",
                mobile="0412345678",
            ),
        )
        self.assertFalse(second.is_valid())
        self.assertIn("mobile_number", second.errors)

    def test_review_locks_identifiers_and_audits_employment_changes(self):
        serializer = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(serializer.is_valid(), serializer.errors)
        app = serializer.save()

        request = SimpleNamespace(user=self.manager)
        locked = MembershipApplicationReviewSerializer(
            instance=app,
            data={"email": "changed@example.com"},
            partial=True,
            context={"request": request},
        )
        self.assertFalse(locked.is_valid())
        self.assertIn("email", locked.errors)

        review = MembershipApplicationReviewSerializer(
            instance=app,
            data={"job_title": "Senior Pharmacist"},
            partial=True,
            context={"request": request},
        )
        self.assertTrue(review.is_valid(), review.errors)
        updated = review.save()
        self.assertEqual(updated.job_title, "Senior Pharmacist")
        self.assertEqual(len(updated.review_changes), 1)
        self.assertEqual(updated.review_changes[0]["field"], "job_title")
        self.assertEqual(updated.review_changes[0]["from"], "Pharmacist")
        self.assertEqual(updated.review_changes[0]["to"], "Senior Pharmacist")
        self.assertEqual(updated.reviewed_by_id, self.manager.id)

    def test_owner_review_edit_queues_applicant_notification(self):
        serializer = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(serializer.is_valid(), serializer.errors)
        app = serializer.save()

        factory = APIRequestFactory()
        request = factory.patch(
            f"/membership-applications/{app.id}/",
            {"job_title": "Senior Pharmacist"},
            format="json",
        )
        force_authenticate(request, user=self.manager)

        with patch("memberships.views.async_task") as queued:
            with self.captureOnCommitCallbacks(execute=True):
                response = MembershipApplicationViewSet.as_view({"patch": "partial_update"})(
                    request,
                    pk=app.id,
                )

        self.assertEqual(response.status_code, 200)
        queued.assert_called_once()
        args = queued.call_args.args
        self.assertEqual(
            args[0],
            "client_profile.tasks.email_membership_application_review_updated",
        )
        self.assertEqual(args[1], app.id)
        self.assertEqual(args[2][0]["field"], "job_title")
        self.assertEqual(args[2][0]["to"], "Senior Pharmacist")

    def test_public_application_succeeds_when_notification_queue_is_unavailable(self):
        factory = APIRequestFactory()
        payload = self._payload()
        payload.pop("invite_link")
        request = factory.post(
            f"/magic/memberships/{self.staff_link.token}/apply/",
            payload,
            format="json",
        )

        with patch(
            "memberships.views.async_task",
            side_effect=ConnectionError("notification queue unavailable"),
        ):
            with self.captureOnCommitCallbacks(execute=True):
                response = SubmitMembershipApplication.as_view()(
                    request,
                    token=str(self.staff_link.token),
                )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            MembershipApplication.objects.filter(
                pharmacy=self.pharmacy,
                email="candidate@example.com",
                status="PENDING",
            ).count(),
            1,
        )

    def test_payment_profile_summary_is_safe_and_reports_tfn_readiness(self):
        worker = User.objects.create_user(
            email="candidate@example.com",
            password="test-pass",
            role="PHARMACIST",
        )
        PharmacistOnboarding.objects.create(
            user=worker,
            payment_preference="TFN",
            tfn_number="123456789",
            super_fund_name="Example Super",
            super_usi="EXAMPLE123",
            super_member_number="MEMBER-SECRET",
        )
        serializer = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(serializer.is_valid(), serializer.errors)
        app = serializer.save()

        status_data = MembershipApplicationSerializer(app).data["payment_profile_status"]

        self.assertEqual(status_data["payment_preference"], "TFN")
        self.assertTrue(status_data["payroll_ready"])
        self.assertEqual(status_data["missing_fields"], [])
        self.assertNotIn("tfn_number", status_data)
        self.assertNotIn("super_member_number", status_data)
        self.assertNotIn("123456789", str(status_data))
        self.assertNotIn("MEMBER-SECRET", str(status_data))

    def test_staff_approval_rejects_abn_source_profile(self):
        worker = User.objects.create_user(
            email="candidate@example.com",
            password="test-pass",
            role="PHARMACIST",
        )
        PharmacistOnboarding.objects.create(
            user=worker,
            payment_preference="ABN",
            abn="51824753556",
            abn_verified=True,
            abn_entity_confirmed=True,
        )
        serializer = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(serializer.is_valid(), serializer.errors)
        app = serializer.save()

        factory = APIRequestFactory()
        request = factory.post(
            f"/membership-applications/{app.id}/approve/",
            {"employment_type": "CASUAL"},
            format="json",
        )
        force_authenticate(request, user=self.manager)
        response = MembershipApplicationViewSet.as_view({"post": "approve"})(request, pk=app.id)

        self.assertEqual(response.status_code, 400)
        self.assertIn("payment_profile", response.data)
        app.refresh_from_db()
        self.assertEqual(app.status, "PENDING")

    def test_approval_rejects_explicit_invalid_employment_type(self):
        serializer = MembershipApplicationSerializer(data=self._payload())
        self.assertTrue(serializer.is_valid(), serializer.errors)
        app = serializer.save()

        factory = APIRequestFactory()
        request = factory.post(
            f"/membership-applications/{app.id}/approve/",
            {"employment_type": "CONTRACTOR"},
            format="json",
        )
        force_authenticate(request, user=self.manager)
        response = MembershipApplicationViewSet.as_view({"post": "approve"})(request, pk=app.id)

        self.assertEqual(response.status_code, 400)
        self.assertIn("employment_type", response.data)
        app.refresh_from_db()
        self.assertEqual(app.status, "PENDING")
        self.assertFalse(Membership.objects.filter(pharmacy=self.pharmacy, user__email=app.email).exists())

    def test_payroll_enabled_staff_requires_award_classification(self):
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])

        serializer = MembershipApplicationSerializer(data=self._payload())
        self.assertFalse(serializer.is_valid())
        self.assertIn("pharmacist_award_level", serializer.errors)

        with_classification = MembershipApplicationSerializer(
            data={
                **self._payload(email="classified@example.com", mobile="0411222333"),
                "pharmacist_award_level": "PHARMACIST",
            }
        )
        self.assertTrue(with_classification.is_valid(), with_classification.errors)

    def test_favourite_application_does_not_require_award_classification(self):
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])

        serializer = MembershipApplicationSerializer(
            data=self._payload(
                link=self.favourite_link,
                email="locum@example.com",
                mobile="0422333444",
            )
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)


class PayrollOptInRosterRoutingTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="staff@example.com",
            password="test-pass",
            role="PHARMACIST",
        )
        self.pharmacy = Pharmacy.objects.create(
            name="Timesheet Pharmacy",
            use_chemisttasker_payroll=False,
        )
        self.membership = Membership.objects.create(
            user=self.user,
            pharmacy=self.pharmacy,
            role="PHARMACIST",
            employment_type="FULL_TIME",
            status=Membership.Status.ACCEPTED,
            is_active=True,
        )

    def test_payroll_off_direct_staff_assignment_does_not_require_engagement_or_rates(self):
        result = staff_assignment_defaults(
            user=self.user,
            pharmacy=self.pharmacy,
            work_date=date(2026, 9, 19),
        )
        self.assertEqual(result["settlement_channel"], SETTLEMENT_TIMESHEET_ONLY)
        self.assertEqual(result["payment_preference_snapshot"], "TFN")
        self.assertFalse(result["engagement_terms_snapshot"]["payroll_enabled"])

    def test_full_time_candidate_post_still_requires_advertised_pay(self):
        with self.assertRaises(ValidationError):
            Shift.objects.create(
                pharmacy=self.pharmacy,
                created_by=self.user,
                role_needed="PHARMACIST",
                employment_type="FULL_TIME",
            )

    def test_roster_assignment_exposes_frozen_settlement_and_timesheet_context(self):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy,
            created_by=self.user,
            role_needed="PHARMACIST",
            employment_type="FULL_TIME",
            is_roster_container=True,
        )
        slot = ShiftSlot.objects.create(
            shift=shift,
            date=date(2026, 9, 22),
            start_time=time(9, 0),
            end_time=time(17, 0),
        )
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift,
            slot=slot,
            slot_date=slot.date,
            user=self.user,
            unit_rate="48.50",
            payment_preference_snapshot="TFN",
            settlement_channel=SETTLEMENT_PAYROLL,
            engagement_kind="EMPLOYEE",
            engagement_terms_snapshot={
                "payment_preference": "TFN",
                "settlement_channel": SETTLEMENT_PAYROLL,
                "engagement_kind": "EMPLOYEE",
                "employment_type": "FULL_TIME",
                "pay_basis": "ABOVE_AWARD",
                "award_code": "MA000012",
                "award_classification": "PHARMACIST",
                "employment_engagement_public_id": "00000000-0000-0000-0000-000000000001",
                "rates": {"weekday": "48.50"},
            },
            engagement_terms_accepted_at=timezone.now(),
            payroll_activated_at=timezone.now(),
        )
        period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy,
            start_date=date(2026, 9, 21),
            end_date=date(2026, 10, 4),
            timezone="Australia/Brisbane",
            created_by=self.user,
        )
        timesheet = Timesheet.objects.create(
            period=period,
            user=self.user,
            membership=self.membership,
            status=Timesheet.Status.READY,
            needs_rebuild=False,
            rostered_minutes=480,
            worked_minutes=465,
            reviewed_minutes=465,
            blocking_checks=0,
            warning_checks=1,
        )

        data = RosterAssignmentSerializer(assignment).data
        workforce = data["workforce_status"]

        self.assertEqual(workforce["settlement_channel"], SETTLEMENT_PAYROLL)
        self.assertEqual(workforce["engagement_kind"], "EMPLOYEE")
        self.assertEqual(workforce["pay_basis"], "ABOVE_AWARD")
        self.assertEqual(workforce["award_classification"], "PHARMACIST")
        self.assertEqual(workforce["agreed_rate"], "48.50")
        self.assertTrue(workforce["payroll_ready"])
        self.assertEqual(workforce["timesheet"]["id"], timesheet.id)
        self.assertEqual(workforce["timesheet"]["status"], Timesheet.Status.READY)
        self.assertEqual(workforce["timesheet"]["worked_minutes"], 465)
        self.assertEqual(workforce["timesheet"]["reviewed_minutes"], 465)

        colleague = User.objects.create_user(
            email="colleague@example.com",
            password="test-pass",
            role="PHARMACIST",
        )
        worker_view = RosterAssignmentSerializer(
            assignment,
            context={"request": SimpleNamespace(user=colleague)},
        ).data
        self.assertIsNone(worker_view["workforce_status"])
        self.assertNotIn("engagement_terms_snapshot", worker_view)

    def test_payroll_on_keeps_strict_payment_profile_and_engagement_path(self):
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])

        with self.assertRaises(ValidationError):
            staff_assignment_defaults(
                user=self.user,
                pharmacy=self.pharmacy,
                work_date=date(2026, 9, 19),
            )


class ExternalShiftSettlementRoutingTests(TestCase):
    def setUp(self):
        patcher = patch("shifts.engagement.outside_booking_source", return_value="PUBLIC")
        patcher.start()
        self.addCleanup(patcher.stop)

    @staticmethod
    def _objects(*, payroll_enabled, payment_preference):
        pharmacy = SimpleNamespace(
            id=91,
            name="External Shift Pharmacy",
            abn="51824753556",
            state="QLD",
            public_holiday_region="QLD_BRISBANE",
            use_chemisttasker_payroll=payroll_enabled,
        )
        slot = SimpleNamespace(
            id=501,
            date=date(2026, 9, 21),
            start_time="09:00:00",
            end_time="17:00:00",
            # This routing fixture represents a full eight hours of paid work.
            planned_break_minutes=0,
            rate=None,
        )
        shift = SimpleNamespace(
            id=401,
            pharmacy=pharmacy,
            role_needed="PHARMACIST",
            employment_type="LOCUM",
            visibility="PUBLIC",
            is_roster_container=False,
            payment_preference=payment_preference,
            fixed_rate=None,
        )
        # Exercise settlement routing of an existing frozen occurrence, not
        # open-occurrence eligibility against today's clock.
        # This routing-only fixture has no persisted offer or requirement revision.
        offer = SimpleNamespace(
            pk=None,
            status="ACCEPTED",
            slot_id=slot.id,
            slot=slot,
            offered_slot_date=slot.date,
            offered_start_time=slot.start_time,
            offered_end_time=slot.end_time,
            offered_rate="72.50",
        )
        user = SimpleNamespace(
            id=301,
            email="external@example.com",
            get_full_name=lambda: "External Worker",
        )
        return pharmacy, shift, offer, user

    @patch("shifts.engagement.direct_pharmacy_staff_membership", return_value=None)
    @patch("shifts.engagement._external_payment_profile")
    def test_abn_external_shift_is_invoice_routed_with_frozen_agreed_rate(
        self,
        external_profile,
        _direct_membership,
    ):
        _, shift, offer, user = self._objects(
            payroll_enabled=True,
            payment_preference=PAYMENT_ABN,
        )
        external_profile.return_value = (
            SimpleNamespace(
                abn="51824753556",
                abn_entity_name="External Services Pty Ltd",
                gst_registered=True,
                abn_gst_registered=True,
            ),
            PAYMENT_ABN,
        )

        terms = build_shift_engagement_terms(shift=shift, user=user, offer=offer)

        self.assertEqual(terms["settlement_channel"], SETTLEMENT_INVOICE)
        self.assertEqual(terms["engagement_kind"], "INDEPENDENT_CONTRACTOR")
        self.assertEqual(terms["payment_preference"], PAYMENT_ABN)
        self.assertEqual(terms["occurrences"][0]["agreed_rate"], "72.50")
        self.assertTrue(terms["acceptance_required"])
        self.assertTrue(terms["super_review_required"])

    @patch("shifts.engagement.direct_pharmacy_staff_membership", return_value=None)
    @patch("shifts.engagement._external_payment_profile")
    def test_tfn_external_shift_can_defer_payroll_setup_without_blocking_acceptance(
        self,
        external_profile,
        _direct_membership,
    ):
        _, shift, offer, user = self._objects(
            payroll_enabled=True,
            payment_preference=PAYMENT_TFN,
        )
        external_profile.return_value = (
            SimpleNamespace(
                tfn_number=None,
                super_fund_name=None,
                super_usi=None,
                super_member_number=None,
                date_of_birth=date(1990, 1, 1),
            ),
            PAYMENT_TFN,
        )

        terms = build_shift_engagement_terms(shift=shift, user=user, offer=offer)

        self.assertEqual(terms["settlement_channel"], SETTLEMENT_TIMESHEET_ONLY)
        self.assertEqual(terms["engagement_kind"], "SHIFT_EMPLOYMENT")
        self.assertEqual(terms["payment_preference"], PAYMENT_TFN)
        self.assertEqual(terms["pay_basis"], "ABOVE_AWARD")
        self.assertEqual(terms["award_classification"], "PHARMACIST")
        self.assertEqual(terms["occurrences"][0]["agreed_rate"], "72.50")
        self.assertEqual(terms["payroll_setup_status"], "DEFERRED")
        self.assertTrue(terms["payroll_activation_required"])
        self.assertIn("tfn", terms["payroll_missing_fields"])
        self.assertTrue(terms["acceptance_required"])

    @patch("shifts.engagement.direct_pharmacy_staff_membership", return_value=None)
    @patch("shifts.engagement._external_payment_profile")
    def test_tfn_external_shift_routes_to_payroll_when_profile_is_ready(
        self,
        external_profile,
        _direct_membership,
    ):
        _, shift, offer, user = self._objects(
            payroll_enabled=True,
            payment_preference=PAYMENT_TFN,
        )
        external_profile.return_value = (
            SimpleNamespace(
                tfn_number="encrypted-value",
                super_fund_name="Example Super",
                super_usi="EXAMPLE123",
                super_member_number="MEMBER123",
                date_of_birth=date(1990, 1, 1),
            ),
            PAYMENT_TFN,
        )

        terms = build_shift_engagement_terms(shift=shift, user=user, offer=offer)

        self.assertEqual(terms["settlement_channel"], SETTLEMENT_PAYROLL)
        self.assertEqual(terms["payroll_setup_status"], "READY")
        self.assertFalse(terms["payroll_activation_required"])

        # A complete worker profile cannot certify payroll for an unknown store state.
        shift.pharmacy.state = ""
        terms = build_shift_engagement_terms(shift=shift, user=user, offer=offer)
        self.assertEqual(terms["settlement_channel"], SETTLEMENT_TIMESHEET_ONLY)
        self.assertTrue(terms["payroll_activation_required"])

    @patch("shifts.engagement.direct_pharmacy_staff_membership", return_value=None)
    @patch("shifts.engagement._external_payment_profile")
    def test_other_staff_tfn_uses_onboarding_classification_and_owner_bonus(
        self,
        external_profile,
        _direct_membership,
    ):
        pharmacy, shift, offer, user = self._objects(
            payroll_enabled=True,
            payment_preference=PAYMENT_TFN,
        )
        pharmacy.state = "QLD"
        shift.role_needed = "ASSISTANT"
        shift.owner_adjusted_rate = "2.50"
        offer.offered_rate = "35.00"
        user.role = "OTHER_STAFF"
        external_profile.return_value = (
            SimpleNamespace(
                role_type="ASSISTANT",
                classification_level="LEVEL_4",
                intern_half=None,
                student_year=None,
                date_of_birth=date(1990, 1, 1),
                tfn_number=None,
                super_fund_name=None,
                super_usi=None,
                super_member_number=None,
            ),
            PAYMENT_TFN,
        )

        terms = build_shift_engagement_terms(shift=shift, user=user, offer=offer)

        occurrence = terms["occurrences"][0]
        self.assertEqual(terms["award_classification"], "LEVEL_4")
        self.assertEqual(terms["pay_basis"], "AWARD_PLUS_BONUS")
        self.assertEqual(occurrence["award_floor_rate"], "38.33")
        self.assertEqual(occurrence["owner_bonus"], "2.50")
        self.assertEqual(occurrence["minimum_with_bonus"], "40.83")
        self.assertEqual(occurrence["agreed_rate"], "40.83")
        self.assertEqual(terms["settlement_channel"], SETTLEMENT_TIMESHEET_ONLY)

    @patch("shifts.engagement.direct_pharmacy_staff_membership", return_value=None)
    @patch("shifts.engagement._external_payment_profile")
    def test_pharmacist_tfn_must_be_above_applicable_award_floor(
        self,
        external_profile,
        _direct_membership,
    ):
        _, shift, offer, user = self._objects(
            payroll_enabled=False,
            payment_preference=PAYMENT_TFN,
        )
        offer.offered_rate = "52.18"
        external_profile.return_value = (
            SimpleNamespace(
                date_of_birth=date(1990, 1, 1),
                tfn_number=None,
                super_fund_name=None,
                super_usi=None,
                super_member_number=None,
            ),
            PAYMENT_TFN,
        )

        with self.assertRaises(ValidationError):
            build_shift_engagement_terms(shift=shift, user=user, offer=offer)

    @patch("shifts.engagement.direct_pharmacy_staff_membership", return_value=None)
    @patch("shifts.engagement._external_payment_profile")
    def test_tfn_external_shift_routes_to_timesheet_only_when_payroll_disabled(
        self,
        external_profile,
        _direct_membership,
    ):
        _, shift, offer, user = self._objects(
            payroll_enabled=False,
            payment_preference=PAYMENT_TFN,
        )
        external_profile.return_value = (
            SimpleNamespace(
                super_fund_name="Example Super",
                super_usi="EXAMPLE123",
                super_member_number="MEMBER123",
            ),
            PAYMENT_TFN,
        )

        terms = build_shift_engagement_terms(shift=shift, user=user, offer=offer)

        self.assertEqual(terms["settlement_channel"], SETTLEMENT_TIMESHEET_ONLY)
        self.assertEqual(terms["engagement_kind"], "SHIFT_EMPLOYMENT")
        self.assertEqual(terms["payment_preference"], PAYMENT_TFN)
        self.assertEqual(terms["occurrences"][0]["agreed_rate"], "72.50")
        self.assertTrue(terms["acceptance_required"])


class InvoiceSettlementBoundaryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="invoice-worker@example.com",
            password="test-pass",
            role="OTHER_STAFF",
        )
        self.pharmacy = Pharmacy.objects.create(name="Invoice Boundary Pharmacy")

    def _assignment(self, *, settlement_channel, engagement_kind, day):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy,
            role_needed="ASSISTANT",
            employment_type="LOCUM",
        )
        slot = ShiftSlot.objects.create(
            shift=shift,
            date=day,
            start_time=time(9, 0),
            end_time=time(17, 0),
        )
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift,
            slot=slot,
            slot_date=day,
            user=self.user,
            unit_rate="70.00",
            settlement_channel=settlement_channel,
            engagement_kind=engagement_kind,
            engagement_terms_accepted_at=timezone.now(),
            engagement_terms_snapshot={
                "occurrences": [{
                    "slot_id": slot.id,
                    "date": str(day),
                    "agreed_rate": "70.00",
                }]
            },
        )
        return shift, assignment

    def test_only_accepted_invoice_routed_assignment_can_enter_internal_invoice(self):
        invoice_shift, _ = self._assignment(
            settlement_channel=SETTLEMENT_INVOICE,
            engagement_kind="INDEPENDENT_CONTRACTOR",
            day=date(2026, 9, 20),
        )
        assignments = validate_internal_invoice_shifts(
            self.user,
            [invoice_shift.id],
            pharmacy_id=self.pharmacy.id,
        )
        self.assertEqual(len(assignments), 1)
        self.assertEqual(assignments[0].settlement_channel, SETTLEMENT_INVOICE)

    def test_payroll_or_timesheet_assignment_cannot_enter_internal_invoice(self):
        payroll_shift, _ = self._assignment(
            settlement_channel=SETTLEMENT_PAYROLL,
            engagement_kind="SHIFT_EMPLOYMENT",
            day=date(2026, 9, 21),
        )
        with self.assertRaises(ValidationError):
            validate_internal_invoice_shifts(
                self.user,
                [payroll_shift.id],
                pharmacy_id=self.pharmacy.id,
            )

        timesheet_shift, _ = self._assignment(
            settlement_channel=SETTLEMENT_TIMESHEET_ONLY,
            engagement_kind="SHIFT_EMPLOYMENT",
            day=date(2026, 9, 22),
        )
        with self.assertRaises(ValidationError):
            validate_internal_invoice_shifts(
                self.user,
                [timesheet_shift.id],
                pharmacy_id=self.pharmacy.id,
            )


class DeferredPayrollActivationTests(TestCase):
    def setUp(self):
        self.manager = User.objects.create_user(
            email="payroll-manager@example.com",
            password="test-pass",
            role="OWNER",
        )
        self.worker = User.objects.create_user(
            email="payroll-worker@example.com",
            password="test-pass",
            role="OTHER_STAFF",
        )
        self.onboarding = OtherStaffOnboarding.objects.create(
            user=self.worker,
            role_type="ASSISTANT",
            verified=True,
            classification_level="LEVEL_3",
            payment_preference="TFN",
            date_of_birth=date(1990, 1, 1),
        )
        self.pharmacy = Pharmacy.objects.create(
            name="Deferred Payroll Pharmacy",
            use_chemisttasker_payroll=True,
        )
        self.shift = Shift.objects.create(
            pharmacy=self.pharmacy,
            created_by=self.manager,
            role_needed="ASSISTANT",
            employment_type="LOCUM",
        )
        self.slot = ShiftSlot.objects.create(
            shift=self.shift,
            date=date(2026, 9, 21),
            start_time=time(9, 0),
            end_time=time(17, 0),
        )
        self.offer = ShiftOffer.objects.create(
            shift=self.shift,
            slot=self.slot,
            user=self.worker,
            status=ShiftOffer.Status.ACCEPTED,
            payment_preference_snapshot=PAYMENT_TFN,
            settlement_channel=SETTLEMENT_TIMESHEET_ONLY,
            engagement_kind="SHIFT_EMPLOYMENT",
            engagement_terms_snapshot={
                "version": 1,
                "payroll_setup_status": "DEFERRED",
                "award_payroll_review_required": False,
                "occurrences": [{
                    "slot_id": self.slot.id,
                    "date": str(self.slot.date),
                    "agreed_rate": "45.00",
                }],
            },
            engagement_terms_accepted_at=timezone.now(),
        )
        self.assignment = ShiftSlotAssignment.objects.create(
            shift=self.shift,
            slot=self.slot,
            slot_date=self.slot.date,
            user=self.worker,
            unit_rate="45.00",
            payment_preference_snapshot=PAYMENT_TFN,
            settlement_channel=SETTLEMENT_TIMESHEET_ONLY,
            engagement_kind="SHIFT_EMPLOYMENT",
            engagement_terms_snapshot=self.offer.engagement_terms_snapshot,
            engagement_terms_accepted_at=self.offer.engagement_terms_accepted_at,
            source_offer=self.offer,
        )
        self.factory = APIRequestFactory()

    def _activate(self):
        request = self.factory.post(
            f"/shift-offers/{self.offer.id}/activate-payroll/",
            {},
            format="json",
        )
        force_authenticate(request, user=self.manager)
        view = ShiftOfferViewSet.as_view({"post": "activate_payroll"})
        with patch(
            "shifts.offers.user_can_manage_pharmacy",
            return_value=True,
        ):
            return view(request, pk=self.offer.id)

    def test_activation_waits_for_tfn_and_super_but_does_not_change_accepted_terms(self):
        frozen = dict(self.offer.engagement_terms_snapshot)
        blocked = self._activate()
        self.assertEqual(blocked.status_code, 400)

        self.onboarding.tfn_number = "123456789"
        self.onboarding.super_fund_name = "Example Super"
        self.onboarding.super_usi = "EXAMPLE123"
        self.onboarding.super_member_number = "MEMBER123"
        self.onboarding.save()

        response = self._activate()
        self.assertEqual(response.status_code, 200)

        self.offer.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertEqual(self.offer.settlement_channel, SETTLEMENT_PAYROLL)
        self.assertEqual(self.assignment.settlement_channel, SETTLEMENT_PAYROLL)
        self.assertIsNotNone(self.offer.payroll_activated_at)
        self.assertIsNotNone(self.assignment.payroll_activated_at)
        self.assertEqual(self.offer.engagement_terms_snapshot, frozen)


    def test_activation_before_fulfillment_is_copied_to_later_assignment(self):
        self.onboarding.tfn_number = "123456789"
        self.onboarding.super_fund_name = "Example Super"
        self.onboarding.super_usi = "EXAMPLE123"
        self.onboarding.super_member_number = "MEMBER123"
        self.onboarding.save()

        shift = Shift.objects.create(
            pharmacy=self.pharmacy,
            created_by=self.manager,
            role_needed="ASSISTANT",
            employment_type="LOCUM",
        )
        slot = ShiftSlot.objects.create(
            shift=shift,
            date=date(2026, 9, 22),
            start_time=time(9, 0),
            end_time=time(17, 0),
        )
        offer = ShiftOffer.objects.create(
            shift=shift,
            slot=slot,
            user=self.worker,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            payment_preference_snapshot=PAYMENT_TFN,
            settlement_channel=SETTLEMENT_TIMESHEET_ONLY,
            engagement_kind="SHIFT_EMPLOYMENT",
            engagement_terms_snapshot={
                "version": 1,
                "payroll_setup_status": "DEFERRED",
                "award_payroll_review_required": False,
                "occurrences": [{
                    "slot_id": slot.id,
                    "date": str(slot.date),
                    "agreed_rate": "45.00",
                }],
            },
            engagement_terms_accepted_at=timezone.now(),
        )

        request = self.factory.post(
            f"/shift-offers/{offer.id}/activate-payroll/",
            {},
            format="json",
        )
        force_authenticate(request, user=self.manager)
        view = ShiftOfferViewSet.as_view({"post": "activate_payroll"})
        with patch(
            "shifts.offers.user_can_manage_pharmacy",
            return_value=True,
        ):
            response = view(request, pk=offer.id)

        self.assertEqual(response.status_code, 200)
        offer.refresh_from_db()
        self.assertEqual(offer.settlement_channel, SETTLEMENT_PAYROLL)
        self.assertIsNotNone(offer.payroll_activated_at)

        assignment_ids, _ = finalize_shift_offer(offer)
        assignment = ShiftSlotAssignment.objects.get(pk=assignment_ids[0])
        self.assertEqual(assignment.settlement_channel, SETTLEMENT_PAYROLL)
        self.assertEqual(assignment.payroll_activated_at, offer.payroll_activated_at)

    def _complete_payroll_profile(self):
        self.onboarding.tfn_number = "123456789"
        self.onboarding.super_fund_name = "Example Super"
        self.onboarding.super_usi = "EXAMPLE123"
        self.onboarding.super_member_number = "MEMBER123"
        self.onboarding.save()

    def _timesheet(self, *, locked=False):
        period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy,
            start_date=self.slot.date,
            end_date=self.slot.date,
            created_by=self.manager,
            status=TimesheetPeriod.Status.LOCKED if locked else TimesheetPeriod.Status.OPEN,
        )
        return Timesheet.objects.create(period=period, user=self.worker, needs_rebuild=False)

    def test_activation_invalidates_open_timesheet_settlement_routing(self):
        self._complete_payroll_profile()
        timesheet = self._timesheet()
        # A fulfilled external offer is rostered; payroll activation must also
        # work after publication without treating settlement as a roster edit.
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(is_rostered=True)
        RosterPeriod.objects.create(
            pharmacy=self.pharmacy,
            week_start=self.slot.date - timedelta(days=self.slot.date.weekday()),
            status=RosterPeriod.Status.PUBLISHED,
            created_by=self.manager,
        )
        before = build_timesheet(timesheet.pk, actor=self.manager)
        self.assertEqual(before.snapshot["roster"][0]["settlement_channel"], SETTLEMENT_TIMESHEET_ONLY)
        with patch(
            "workforce.signals.rebuild_timesheet_task.delay"
        ) as rebuild, self.captureOnCommitCallbacks(execute=True):
            response = self._activate()
        self.assertEqual(response.status_code, 200, response.data)
        timesheet.refresh_from_db()
        self.assertTrue(timesheet.needs_rebuild)
        rebuild.assert_called_once_with(timesheet.period_id, self.worker.id)
        after = build_timesheet(timesheet.pk, actor=self.manager)
        self.assertEqual(after.snapshot["roster"][0]["settlement_channel"], SETTLEMENT_PAYROLL)
        self.assertEqual(after.revision_number, before.revision_number + 1)

    def test_activation_retry_preserves_first_timestamp_and_does_not_invalidate_again(self):
        self._complete_payroll_profile()
        timesheet = self._timesheet()
        first = self._activate()
        self.assertEqual(first.status_code, 200, first.data)
        self.offer.refresh_from_db()
        self.assignment.refresh_from_db()
        activated_at = self.offer.payroll_activated_at
        Timesheet.objects.filter(pk=timesheet.pk).update(needs_rebuild=False)

        with patch("shifts.offers.timezone.now", return_value=activated_at + timedelta(hours=1)):
            second = self._activate()

        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data, first.data)
        self.offer.refresh_from_db()
        self.assignment.refresh_from_db()
        timesheet.refresh_from_db()
        self.assertEqual(self.offer.payroll_activated_at, activated_at)
        self.assertEqual(self.assignment.payroll_activated_at, activated_at)
        self.assertFalse(timesheet.needs_rebuild)

    def test_activation_refuses_locked_timesheet_without_enqueueing_rebuild(self):
        self._complete_payroll_profile()
        timesheet = self._timesheet(locked=True)
        with patch(
            "workforce.signals.rebuild_timesheet_task.delay"
        ) as rebuild, self.captureOnCommitCallbacks(execute=True):
            response = self._activate()
        self.assertEqual(response.status_code, 409, response.data)
        timesheet.refresh_from_db()
        self.assertFalse(timesheet.needs_rebuild)
        rebuild.assert_not_called()

    def test_activation_survives_rebuild_queue_outage_with_durable_dirty_marker(self):
        self._complete_payroll_profile()
        timesheet = self._timesheet()
        with patch(
            "workforce.signals.rebuild_timesheet_task.delay", side_effect=RuntimeError("queue unavailable")
        ), self.assertLogs("django.test", level="ERROR"), self.captureOnCommitCallbacks(execute=True):
            response = self._activate()
        self.assertEqual(response.status_code, 200, response.data)
        timesheet.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertTrue(timesheet.needs_rebuild)
        self.assertEqual(self.assignment.settlement_channel, SETTLEMENT_PAYROLL)

    def test_durable_invalidation_failure_rolls_back_activation(self):
        self._complete_payroll_profile()
        self._timesheet()
        with patch("workforce.signals._enqueue", side_effect=RuntimeError("invalidation failed")):
            with self.assertRaisesMessage(RuntimeError, "invalidation failed"):
                self._activate()
        self.offer.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertIsNone(self.offer.payroll_activated_at)
        self.assertIsNone(self.assignment.payroll_activated_at)
        self.assertEqual(self.offer.settlement_channel, SETTLEMENT_TIMESHEET_ONLY)
        self.assertEqual(self.assignment.settlement_channel, SETTLEMENT_TIMESHEET_ONLY)
