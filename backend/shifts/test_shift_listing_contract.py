"""Who sees which shift on every shift listing endpoint, and the assigned-profile view.

One fixture of shifts in different states (open, confirmed, past, public, anonymous, dedicated, salaried) and users in
different relationships to the pharmacy. Each listing endpoint is called as each user and the visible shifts are
compared to the expected matrix. The matrix was recorded from the code before the browse module was split, so it pins
the visibility rules exactly while the views move.
"""
from datetime import date, datetime, time, timedelta, timezone
from unittest import mock

from django.test import TestCase, override_settings

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding, OtherStaffOnboarding
from organizations.models import Chain, Organization, Pharmacy, PharmacyAdmin
from shifts.models import Shift, ShiftProfileAccessAudit, ShiftSlot, ShiftSlotAssignment

API = "/api/v1/"
SOON = date.today() + timedelta(days=7)
PAST = date.today() - timedelta(days=7)


class ShiftVisibilitySafetyTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Visibility safety')
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.worker = make_user('PHARMACIST')
        PharmacistOnboarding.objects.create(user=self.worker, verified=True)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
                                          employment_type='LOCUM', visibility='PLATFORM', single_user_only=False)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=SOON, start_time=time(9), end_time=time(17))

    def rows(self, user, endpoint):
        response = client_for(user).get(f'{API}{endpoint}')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data.get('results', []) if isinstance(response.data, dict) else response.data

    def test_widening_through_five_audiences_keeps_earlier_members(self):
        org = Organization.objects.create(name='Five audience organization')
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=['organization'])
        same_owner = Pharmacy.objects.create(name='Chain pharmacy', owner=self.pharmacy.owner)
        _, same_org = make_owner_with_pharmacy('Organization pharmacy')
        same_org.organization = org
        same_org.save(update_fields=['organization'])
        chain = Chain.objects.create(name='Owner chain', owner=self.pharmacy.owner)
        chain.pharmacies.add(self.pharmacy, same_owner)

        audience = (
            ('FULL_PART_TIME', self.pharmacy, 'FULL_TIME'),
            ('LOCUM_CASUAL', self.pharmacy, 'LOCUM'),
            ('OWNER_CHAIN', same_owner, 'FULL_TIME'),
            ('ORG_CHAIN', same_org, 'FULL_TIME'),
            ('PLATFORM', None, None),
        )
        for entry_tier, pharmacy, employment in audience:
            worker = make_user('PHARMACIST')
            if pharmacy:
                Membership.objects.create(user=worker, pharmacy=pharmacy, role='PHARMACIST', employment_type=employment)
            eligible = False
            for visibility, _, _ in audience:
                eligible = eligible or visibility == entry_tier
                for anonymous in (False, True):
                    with self.subTest(entry_tier=entry_tier, visibility=visibility, anonymous=anonymous):
                        self.shift.visibility, self.shift.post_anonymously = visibility, anonymous
                        self.shift.save(update_fields=['visibility', 'post_anonymously'])
                        endpoint = 'public-shifts/' if visibility == 'PLATFORM' else 'community-shifts/'
                        self.assertEqual(any(row['id'] == self.shift.id for row in self.rows(worker, endpoint)), eligible)
                        if visibility == 'PLATFORM' and not anonymous:
                            community_ids = {row['id'] for row in self.rows(worker, 'community-shifts/')}
                            self.assertEqual(self.shift.id in community_ids, entry_tier != 'PLATFORM')
                        response = client_for(worker).get(f'{API}shifts/{self.shift.id}/')
                        self.assertEqual(response.status_code, 200 if eligible else 404)

    def test_f01_n1_only_manager_and_the_worker_see_booking_identities(self):
        from shifts.models import ShiftOffer
        booked = make_user('PHARMACIST')
        pending = make_user('PHARMACIST')
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=SOON, user=booked)
        pay_by = datetime.combine(SOON, time(8), timezone.utc)
        ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=pending, pay_by_at=pay_by,
                                  status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        for viewer, assigned, awaiting in [(self.worker, [], []), (booked, [booked.id], []),
                                           (pending, [], [pending.id]), (self.owner, [booked.id], [pending.id])]:
            response = client_for(viewer).get(f'{API}shifts/{self.shift.id}/')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual([row['user_id'] for row in response.data['slot_assignments']], assigned)
            self.assertEqual([row['candidate_user_id'] for row in response.data['payment_options']], awaiting)
            self.assertEqual([row['pay_by_at'] for row in response.data['payment_options']],
                             [pay_by.isoformat()] if awaiting else [])

    def test_c021_n6_public_detail_hides_internal_documents_from_browsers(self):
        self.pharmacy.sops = 'private/sop.pdf'
        self.pharmacy.induction_guides = 'private/induction.pdf'
        self.pharmacy.save(update_fields=['sops', 'induction_guides'])
        for viewer, visible in [(self.worker, False), (self.owner, True)]:
            response = client_for(viewer).get(f'{API}shifts/{self.shift.id}/')
            self.assertEqual(response.status_code, 200, response.data)
            detail = response.data['pharmacy_detail']
            if visible:
                self.assertIn('private/sop.pdf', detail['sops'])
            else:
                self.assertFalse({'sops', 'induction_guides', 'qld_sump_docs', 'methadone_s8_protocols'} & detail.keys())

    def test_b41_pending_and_rejected_members_cannot_browse_private_shifts(self):
        self.shift.visibility = 'FULL_PART_TIME'
        self.shift.save(update_fields=['visibility'])
        membership = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                               employment_type='FULL_TIME', is_active=True)
        for state in (Membership.Status.PENDING, Membership.Status.REJECTED, Membership.Status.ACCEPTED):
            membership.status = state
            membership.save(update_fields=['status'])
            response = client_for(self.worker).get(f'{API}shifts/{self.shift.id}/')
            self.assertEqual(response.status_code, 200 if state == Membership.Status.ACCEPTED else 404)
            rows = self.rows(self.worker, 'community-shifts/')
            self.assertEqual([row['id'] for row in rows], [self.shift.id] if state == Membership.Status.ACCEPTED else [])

    def test_b65_pricing_preview_requires_pharmacy_management(self):
        for user, expected in ((self.worker, 403), (self.owner, 200)):
            response = client_for(user).post(f'{API}shifts/calculate-rates/',
                                             {'pharmacyId': self.pharmacy.id, 'role': 'PHARMACIST', 'slots': []}, format='json')
            self.assertEqual(response.status_code, expected, response.data)

    def test_c020_n3_recurring_vacancy_remains_on_all_boards_after_start_date(self):
        self.slot.date = PAST - timedelta(days=7)
        self.slot.is_recurring = True
        self.slot.recurring_days = list(range(7))
        self.slot.recurring_end_date = SOON
        self.slot.save()
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='FULL_TIME', status=Membership.Status.ACCEPTED, is_active=True)
        for endpoint in ('community-shifts/', 'public-shifts/', 'public-job-board/'):
            self.assertIn(self.shift.id, [row['id'] for row in self.rows(self.worker, endpoint)])
            dated = f'{endpoint}?start_date={SOON - timedelta(days=1)}&end_date={SOON}'
            self.assertIn(self.shift.id, [row['id'] for row in self.rows(self.worker, dated)])
        self.slot.recurring_end_date = PAST
        self.slot.save(update_fields=['recurring_end_date'])
        for endpoint in ('community-shifts/', 'public-shifts/', 'public-job-board/'):
            self.assertNotIn(self.shift.id, [row['id'] for row in self.rows(self.worker, endpoint)])

    def test_worker_confirmed_occurrences_are_date_specific_and_private(self):
        """A recurring template date is not the date a worker actually accepted."""
        future = SOON + timedelta(days=2)
        self.slot.date = PAST
        self.slot.is_recurring = True
        self.slot.recurring_days = list(range(7))
        self.slot.recurring_end_date = future + timedelta(days=7)
        self.slot.save()
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=SOON, user=self.worker,
            engagement_terms_snapshot={'occurrences': [{
                'slot_id': self.slot.pk, 'date': str(SOON),
                'start_time': '10:00:00', 'end_time': '18:00:00',
            }]},
        )
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=future, user=self.worker)
        other = make_user('PHARMACIST')
        ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=SOON + timedelta(days=1), user=other,
        )

        response = client_for(self.worker).get(f'{API}my-confirmed-shifts/')
        self.assertEqual(response.status_code, 200, response.data)
        shifts = response.data['results'] if isinstance(response.data, dict) else response.data
        row = next(item for item in shifts if item['id'] == self.shift.id)
        occurrences = row['assigned_occurrences']
        self.assertEqual([item['date'] for item in occurrences], [str(SOON), str(future)])
        self.assertEqual(occurrences[0]['start_time'], '10:00:00')
        self.assertEqual(occurrences[0]['end_time'], '18:00:00')
        self.assertTrue(all(item['timezone'] == 'Australia/Sydney' for item in occurrences))
        self.assertTrue(all(item['display_timezone'] == 'Australia/Sydney' for item in occurrences))
        self.assertTrue(all(set(item) == {'assignment_id','arrival_stamp_available','slot_id','date',
                                         'start_time','end_time','timezone','display_timezone'} for item in occurrences))
        self.assertEqual({item['assignment_id'] for item in occurrences},
                         set(ShiftSlotAssignment.objects.filter(user=self.worker, shift=self.shift)
                             .values_list('pk', flat=True)))
        self.assertTrue(all(item['arrival_stamp_available'] is True for item in occurrences))
        self.assertNotIn(str(PAST), [item['date'] for item in occurrences])

    @override_settings(TIME_ZONE='Australia/Brisbane')
    def test_confirmed_display_zone_distinguishes_sealed_unknown_and_known_booked_locations(self):
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.slot.date = PAST
        self.slot.is_recurring = True
        self.slot.recurring_days = list(range(7))
        self.slot.recurring_end_date = SOON + timedelta(days=7)
        self.slot.save()
        for day, site in (
            (SOON, {'street_address': 'Unknown historical synthetic site'}),
            (SOON + timedelta(days=1), {'timezone': 'Australia/Perth'}),
        ):
            ShiftSlotAssignment.objects.create(
                shift=self.shift, slot=self.slot, slot_date=day, user=self.worker,
                engagement_terms_snapshot={'booking_site': site, 'occurrences': [{
                    'slot_id': self.slot.pk, 'date': str(day),
                    'start_time': '10:00:00', 'end_time': '18:00:00',
                }]},
            )
        rows = self.rows(self.worker, 'my-confirmed-shifts/')
        occurrences = next(row['assigned_occurrences'] for row in rows if row['id'] == self.shift.id)
        self.assertEqual([row['date'] for row in occurrences], [str(SOON), str(SOON + timedelta(days=1))])
        self.assertEqual([row['display_timezone'] for row in occurrences], [None, 'Australia/Perth'])
        # Keep the existing calculation and accepted wall-time contract intact.
        self.assertEqual([row['timezone'] for row in occurrences], ['Australia/Brisbane', 'Australia/Perth'])
        self.assertEqual([(row['start_time'], row['end_time']) for row in occurrences],
                         [('10:00:00', '18:00:00'), ('10:00:00', '18:00:00')])

    def test_c021_n5_boards_and_lifecycle_use_each_pharmacy_clock(self):
        from datetime import datetime, timezone as dt_timezone
        stamp = datetime(2026, 10, 26, 9, 0, tzinfo=dt_timezone.utc)
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.slot.date = stamp.date()
        self.slot.save(update_fields=['date'])
        with mock.patch('django.utils.timezone.now', return_value=stamp):
            for endpoint in ('public-shifts/', 'public-job-board/', 'shifts/active/'):
                viewer = self.owner if endpoint == 'shifts/active/' else self.worker
                self.assertNotIn(self.shift.id, [row['id'] for row in self.rows(viewer, endpoint)])
            assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot,
                                                             slot_date=self.slot.date, user=self.worker)
            for endpoint, viewer in (('shifts/confirmed/', self.owner), ('my-confirmed-shifts/', self.worker)):
                self.assertNotIn(self.shift.id, [row['id'] for row in self.rows(viewer, endpoint)])
            assignment.delete()
            self.pharmacy.timezone = 'Australia/Perth'
            self.pharmacy.save(update_fields=['timezone'])
            self.slot.end_time = time(18)
            self.slot.save(update_fields=['end_time'])
            for endpoint in ('public-shifts/', 'public-job-board/', 'shifts/active/'):
                viewer = self.owner if endpoint == 'shifts/active/' else self.worker
                self.assertIn(self.shift.id, [row['id'] for row in self.rows(viewer, endpoint)])

ENDPOINTS = [
    "community-shifts/",
    "public-shifts/",
    "shifts/active/",
    "shifts/confirmed/",
    "shifts/history/",
    "shifts/",
    "my-confirmed-shifts/",
    "my-history-shifts/",
    "public-job-board/",
]

EXPECTED = {
    "community-shifts/": {
        "owner": [],
        "roster_admin": [],
        "comms_admin": [],
        "staff": ["confirmed", "ft_salaried", "member_only", "open_locum", "public"],
        "locum": ["dedicated", "open_locum", "public"],
        "outsider": [],
        "anonymous": None,
    },
    "public-shifts/": {
        "owner": ["anonymous_public", "public"],
        "roster_admin": ["anonymous_public", "public"],
        "comms_admin": ["anonymous_public", "public"],
        "staff": ["anonymous_public", "public"],
        "locum": ["anonymous_public", "public"],
        "outsider": ["anonymous_public", "public"],
        "anonymous": None,
    },
    "shifts/active/": {
        "owner": ["anonymous_public", "dedicated", "ft_salaried", "member_only", "open_locum", "public"],
        "roster_admin": ["anonymous_public", "dedicated", "ft_salaried", "member_only", "open_locum", "public"],
        "comms_admin": [],
        "staff": [],
        "locum": [],
        "outsider": [],
        "anonymous": None,
    },
    "shifts/confirmed/": {
        "owner": ["confirmed"],
        "roster_admin": ["confirmed"],
        "comms_admin": [],
        "staff": [],
        "locum": [],
        "outsider": [],
        "anonymous": None,
    },
    "shifts/history/": {
        "owner": ["confirmed", "past"],
        "roster_admin": ["confirmed", "past"],
        "comms_admin": [],
        "staff": [],
        "locum": [],
        "outsider": [],
        "anonymous": None,
    },
    "shifts/": {
        "owner": ["anonymous_public", "confirmed", "dedicated", "ft_salaried", "member_only", "open_locum", "past", "public"],
        "roster_admin": ["anonymous_public", "confirmed", "dedicated", "ft_salaried", "member_only", "open_locum", "past", "public"],
        "comms_admin": ["anonymous_public", "public"],
        "staff": ["anonymous_public", "confirmed", "ft_salaried", "member_only", "open_locum", "past", "public"],
        "locum": ["anonymous_public", "dedicated", "open_locum", "public"],
        "outsider": ["anonymous_public", "public"],
        "anonymous": None,
    },
    "my-confirmed-shifts/": {
        "owner": None,
        "roster_admin": None,
        "comms_admin": None,
        "staff": ["confirmed"],
        "locum": [],
        "outsider": [],
        "anonymous": None,
    },
    "my-history-shifts/": {
        "owner": None,
        "roster_admin": None,
        "comms_admin": None,
        "staff": ["confirmed", "past"],
        "locum": [],
        "outsider": [],
        "anonymous": None,
    },
    "public-job-board/": {
        "owner": ["anonymous_public", "public"],
        "roster_admin": ["anonymous_public", "public"],
        "comms_admin": ["anonymous_public", "public"],
        "staff": ["anonymous_public", "public"],
        "locum": ["anonymous_public", "public"],
        "outsider": ["anonymous_public", "public"],
        "anonymous": ["anonymous_public", "public"],
    },
}


class ShiftListingFixture(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner, cls.pharmacy = make_owner_with_pharmacy("Listing Pharmacy")
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(cls.pharmacy, cls.owner)
        cls.users = {"owner": cls.owner, "anonymous": None}
        cls.users["roster_admin"] = make_user("OWNER")
        PharmacyAdmin.objects.create(user=cls.users["roster_admin"], pharmacy=cls.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        cls.users["comms_admin"] = make_user("OWNER")
        PharmacyAdmin.objects.create(user=cls.users["comms_admin"], pharmacy=cls.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER, is_active=True)
        for label, employment in (("staff", "FULL_TIME"), ("locum", "LOCUM")):
            user = make_user("PHARMACIST")
            PharmacistOnboarding.objects.create(user=user, verified=True)
            Membership.objects.create(user=user, pharmacy=cls.pharmacy, role="PHARMACIST", employment_type=employment,
                                      status=Membership.Status.ACCEPTED, is_active=True)
            cls.users[label] = user
        cls.users["outsider"] = make_user("PHARMACIST")
        PharmacistOnboarding.objects.create(user=cls.users["outsider"], verified=True)

        def shift(label, *, visibility="LOCUM_CASUAL", day=SOON, employment_type="LOCUM", slots=True, **extra):
            created = Shift.objects.create(
                pharmacy=cls.pharmacy, created_by=cls.owner, role_needed="PHARMACIST", employment_type=employment_type,
                visibility=visibility, description=label, **extra,
            )
            if slots:
                ShiftSlot.objects.create(shift=created, date=day, start_time=time(9, 0), end_time=time(17, 0))
            return created

        cls.shifts = {
            "open_locum": shift("open_locum"),
            "member_only": shift("member_only", visibility="FULL_PART_TIME"),
            "confirmed": shift("confirmed", visibility="FULL_PART_TIME"),
            "past": shift("past", visibility="FULL_PART_TIME", day=PAST),
            "public": shift("public", visibility="PLATFORM"),
            "anonymous_public": shift("anonymous_public", visibility="PLATFORM", post_anonymously=True),
            "dedicated": shift("dedicated", dedicated_user=cls.users["locum"]),
            "ft_salaried": shift("ft_salaried", visibility="FULL_PART_TIME", employment_type="FULL_TIME", slots=False,
                                 min_hourly_rate=40, max_hourly_rate=50),
        }
        for label in ("confirmed", "past"):
            target = cls.shifts[label]
            slot = target.slots.get()
            ShiftSlotAssignment.objects.create(shift=target, slot=slot, slot_date=slot.date, user=cls.users["staff"])
        cls.labels = {shift.id: label for label, shift in cls.shifts.items()}

    def visible(self, endpoint, user):
        with override_settings(CELERY_TASK_ALWAYS_EAGER=False), mock.patch("celery.app.base.Celery.send_task"):
            response = client_for(user).get(f"{API}{endpoint}")
        if response.status_code != 200:
            return None
        rows = response.data["results"] if isinstance(response.data, dict) else response.data
        return sorted(self.labels.get(row["id"], f"unknown:{row['id']}") for row in rows)


class ShiftListingMatrixTests(ShiftListingFixture):
    def test_public_search_does_not_match_anonymous_pharmacy_identity(self):
        self.pharmacy.name = "Unmistakable Pharmacy"
        self.pharmacy.street_address = "984 Secret Boulevard"
        self.pharmacy.suburb = "Brisbane"
        self.pharmacy.save(update_fields=["name", "street_address", "suburb"])
        for search in (self.pharmacy.name, self.pharmacy.street_address):
            with self.subTest(search=search):
                response = client_for().get(API + "public-job-board/", {"search": search})
                self.assertEqual(response.status_code, 200)
                self.assertEqual([row["id"] for row in response.data["results"]], [self.shifts["public"].pk])
        response = client_for().get(API + "public-job-board/", {"search": "Brisbane"})
        self.assertEqual({row["id"] for row in response.data["results"]},
                         {self.shifts["public"].pk, self.shifts["anonymous_public"].pk})
        anonymous = next(row for row in response.data["results"] if row["id"] == self.shifts["anonymous_public"].pk)
        self.assertNotIn(self.pharmacy.name, str(anonymous))
        self.assertNotIn(self.pharmacy.street_address, str(anonymous))
        # The signed-in platform browse is the same public audience.
        for search, expected in (("Unmistakable", ["public"]), ("Secret", ["public"]), ("Brisbane", ["anonymous_public", "public"])):
            with self.subTest(endpoint="public-shifts", search=search):
                self.assertEqual(self.visible(f"public-shifts/?search={search}", self.users["outsider"]), expected)

    def test_public_board_exposes_role_eligibility_without_hiding_other_roles(self):
        pharmacist = self.users['outsider']
        target = self.shifts['public']
        target.role_needed = 'TECHNICIAN'
        target.save(update_fields=['role_needed'])
        response = client_for(pharmacist).get(f'{API}public-job-board/')
        rows = response.data.get('results', response.data) if isinstance(response.data, dict) else response.data
        row = next(row for row in rows if row['id'] == target.pk)
        self.assertIs(row.get('can_apply'), False)
        target.role_needed = 'PHARMACIST'
        target.save(update_fields=['role_needed'])
        response = client_for(pharmacist).get(f'{API}public-job-board/')
        rows = response.data.get('results', response.data) if isinstance(response.data, dict) else response.data
        self.assertIs(next(row for row in rows if row['id'] == target.pk).get('can_apply'), True)

    def test_every_endpoint_and_user(self):
        actual = {
            endpoint: {name: self.visible(endpoint, user) for name, user in self.users.items()}
            for endpoint in ENDPOINTS
        }
        for endpoint in ENDPOINTS:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(actual[endpoint], EXPECTED[endpoint])

    def test_rate_preview_invalid_date_uses_stable_public_error(self):
        response = client_for(self.owner).post(
            f"{API}shifts/calculate-rates/",
            {
                "pharmacy_id": self.pharmacy.id,
                "role": "PHARMACIST",
                "slots": [{
                    "date": "definitely-not-a-date",
                    "start_time": "09:00",
                    "end_time": "17:00",
                }],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            [{"error": "Invalid date format, use YYYY-MM-DD", "rate": "0.00"}],
        )
        self.assertNotIn("time data", str(response.data))

    def test_shared_shift_link(self):
        public = self.shifts["public"]
        response = client_for(None).get(f"{API}view-shared-shift/?token={public.share_token}")
        self.assertEqual((response.status_code, response.data["id"]), (200, public.id))
        unknown = client_for(None).get(f"{API}view-shared-shift/?token=00000000-0000-0000-0000-000000000000")
        self.assertEqual(unknown.status_code, 404)
        no_token = client_for(None).get(f"{API}view-shared-shift/?id={public.id}")
        self.assertEqual(no_token.status_code, 400)


class AssignedProfileTests(ShiftListingFixture):
    def test_confirmed_and_history_assigned_profile_is_audited(self):
        staff = self.users["staff"]
        for endpoint, label in (("shifts/confirmed/", "confirmed"), ("shifts/history/", "past")):
            with self.subTest(endpoint=endpoint):
                shift = self.shifts[label]
                response = client_for(self.owner).post(f"{API}{endpoint}{shift.id}/view_assigned_profile/",
                                                       {"user_id": staff.id}, format="json")
                self.assertEqual(response.status_code, 200, response.data)
                # Both show the work profile; contact details and the CV only for upcoming booked work (owner
                # decision 2026-10-14), not in History.
                self.assertTrue({"id", "first_name", "last_name", "short_bio", "rate_preference", "skills",
                                 "profile_photo", "verification"} <= set(response.data))
                contact = {"email", "phone_number", "resume"}
                if label == "confirmed":
                    self.assertTrue(contact <= set(response.data))
                else:
                    self.assertFalse(contact & set(response.data))
                self.assertEqual(response.data["id"], staff.id)
                self.assertTrue(ShiftProfileAccessAudit.objects.filter(
                    shift=shift, target_user=staff, action=ShiftProfileAccessAudit.Action.VIEW_ASSIGNED_PROFILE,
                ).exists())

    def test_history_list_does_not_disclose_assigned_worker_email(self):
        # Detail redaction is insufficient if the list serializer still exposes contacts.
        staff = self.users['staff']
        for endpoint, label, should_expose in (
            ('shifts/confirmed/', 'confirmed', True),
            ('shifts/history/', 'past', False),
        ):
            with self.subTest(endpoint=endpoint):
                response = client_for(self.owner).get(f'{API}{endpoint}')
                self.assertEqual(response.status_code, 200, response.data)
                rows = response.data.get('results', response.data) if isinstance(response.data, dict) else response.data
                shift = next(row for row in rows if row['id'] == self.shifts[label].id)
                assignments = shift['slot_assignments']
                self.assertTrue(assignments)
                assigned = next(row['user'] for row in assignments if row['user_id'] == staff.id)
                self.assertEqual('email' in assigned, should_expose)
                self.assertNotIn(staff.email, str(shift) if not should_expose else '')

    def test_booked_profile_contact_and_cv_follow_the_current_worker_role(self):
        staff = self.users['staff']
        old = PharmacistOnboarding.objects.get(user=staff)
        old.short_bio = 'Historical pharmacist biography'
        old.resume = 'profiles/historical-pharmacist.pdf'
        old.save()
        staff.role = 'OTHER_STAFF'
        staff.save(update_fields=['role'])
        OtherStaffOnboarding.objects.create(user=staff, role_type='STUDENT',
            short_bio='Current student biography', resume='profiles/current-student.pdf',
            skills=['PRESCRIPTION_DISPENSING', 'CORUM_LOTS'])
        shift = self.shifts['confirmed']
        response = client_for(self.owner).post(
            f'{API}shifts/confirmed/{shift.id}/view_assigned_profile/',
            {'user_id': staff.id}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['role_label'], 'Pharmacy Student')
        self.assertEqual(response.data['short_bio'], 'Current student biography')
        from urllib.parse import urlsplit
        self.assertTrue(urlsplit(response.data['resume']).path.endswith('/profiles/current-student.pdf'))
        self.assertEqual(response.data['email'], staff.email)
        self.assertNotIn('Historical pharmacist', str(response.data))

    def test_assigned_profile_refusals(self):
        shift = self.shifts["confirmed"]
        url = f"{API}shifts/confirmed/{shift.id}/view_assigned_profile/"
        missing = client_for(self.owner).post(url, {}, format="json")
        self.assertEqual((missing.status_code, missing.data["detail"]), (400, "user_id is required."))
        stranger = client_for(self.owner).post(url, {"user_id": self.users["locum"].id}, format="json")
        self.assertEqual((stranger.status_code, stranger.data["detail"]), (404, "User is not assigned to any slot in this shift."))
        slot = shift.slots.get()
        wrong_slot = client_for(self.owner).post(url, {"user_id": self.users["locum"].id, "slot_id": slot.id},
                                                 format="json")
        self.assertEqual(wrong_slot.data["detail"], "User is not assigned to this specific slot.")
        history_url = f"{API}shifts/history/{self.shifts['past'].id}/view_assigned_profile/"
        no_onboarding = client_for(self.owner).post(history_url, {"user_id": self.users["outsider"].id}, format="json")
        self.assertEqual(no_onboarding.status_code, 404)

    def test_active_member_status_still_answers(self):
        shift = self.shifts["member_only"]
        response = client_for(self.owner).get(
            f"{API}shifts/active/{shift.id}/member_status/?slot_id={shift.slots.get().id}"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual({row["user_id"] for row in response.data}, {self.users["staff"].id})


@override_settings(TIME_ZONE="Australia/Sydney")
class ShiftListingTimezoneTests(ShiftListingFixture):
    def test_location_zones_keep_current_slots_visible_on_every_sibling_list(self):
        work_date = date(2026, 1, 5)
        routes = (
            ("community-shifts/", "staff", "public"),
            ("public-shifts/", "outsider", "public"),
            ("public-job-board/", "anonymous", "public"),
            ("shifts/active/", "owner", "public"),
            ("shifts/confirmed/", "owner", "confirmed"),
            ("my-confirmed-shifts/", "staff", "confirmed"),
        )
        for explicit in (None, "invalid-zone"):
            for state, postcode, utc_hour, utc_minute in (
                ("QLD", "4000", 6, 30), ("NSW", "2880", 6, 15),
            ):
                self.pharmacy.timezone, self.pharmacy.state, self.pharmacy.postcode = explicit, state, postcode
                self.pharmacy.save(update_fields=["timezone", "state", "postcode"])
                for recurring in (False, True):
                    ShiftSlot.objects.filter(shift__pharmacy=self.pharmacy).update(
                        date=work_date - timedelta(days=7) if recurring else work_date,
                        is_recurring=recurring, recurring_end_date=work_date if recurring else None,
                        recurring_days=[(work_date.weekday() + 1) % 7] if recurring else [],
                    )
                    ShiftSlotAssignment.objects.filter(shift__pharmacy=self.pharmacy).update(slot_date=work_date)
                    before_end = datetime(2026, 1, 5, utc_hour, utc_minute, tzinfo=timezone.utc)
                    for endpoint, viewer, label in routes:
                        with self.subTest(explicit=explicit, state=state, recurring=recurring, endpoint=endpoint):
                            with mock.patch("django.utils.timezone.now", return_value=before_end):
                                self.assertIn(label, self.visible(endpoint, self.users[viewer]))
                            with mock.patch("django.utils.timezone.now", return_value=before_end + timedelta(hours=1)):
                                self.assertNotIn(label, self.visible(endpoint, self.users[viewer]))
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.timezone, "invalid-zone")

    def test_overnight_slot_stays_current_until_it_ends_the_next_morning(self):
        from shifts.public_sitemap import active_public_shifts
        work_date = date(2026, 1, 5)
        self.pharmacy.timezone = "Australia/Brisbane"
        self.pharmacy.save(update_fields=["timezone"])
        ShiftSlot.objects.filter(shift__pharmacy=self.pharmacy).update(date=work_date, start_time=time(22), end_time=time(2))
        ShiftSlotAssignment.objects.filter(shift__pharmacy=self.pharmacy).update(slot_date=work_date)
        public = self.shifts["public"]
        routes = (
            ("community-shifts/", "staff", "public"),
            ("public-shifts/", "outsider", "public"),
            ("public-job-board/", "anonymous", "public"),
            ("shifts/active/", "owner", "public"),
            ("shifts/confirmed/", "owner", "confirmed"),
            ("my-confirmed-shifts/", "staff", "confirmed"),
        )
        # Brisbane is UTC+10: 05:00 and 21:00 on the work date, 01:00 and 02:01 the next morning.
        for utc_now, current in ((datetime(2026, 1, 4, 19, 0), True), (datetime(2026, 1, 5, 11, 0), True),
                                 (datetime(2026, 1, 5, 15, 0), True), (datetime(2026, 1, 5, 16, 1), False)):
            with mock.patch("django.utils.timezone.now", return_value=utc_now.replace(tzinfo=timezone.utc)):
                for endpoint, viewer, label in routes:
                    with self.subTest(now=utc_now, endpoint=endpoint):
                        self.assertEqual(label in self.visible(endpoint, self.users[viewer]), current)
                with self.subTest(now=utc_now, endpoint="active slots"):
                    rows = client_for(self.owner).get(f"{API}shifts/active/").data
                    rows = rows["results"] if isinstance(rows, dict) else rows
                    slots = next((row["slots"] for row in rows if row["id"] == public.id), [])
                    self.assertEqual(bool(slots), current)
                with self.subTest(now=utc_now, endpoint="shared link"):
                    shared = client_for(None).get(f"{API}view-shared-shift/?token={public.share_token}")
                    self.assertEqual(shared.data["is_closed"], not current)
                with self.subTest(now=utc_now, endpoint="sitemap"):
                    self.assertEqual(active_public_shifts().filter(pk=public.pk).exists(), current)

    def test_valid_explicit_zone_wins_over_store_location_for_lists(self):
        self.pharmacy.timezone, self.pharmacy.state, self.pharmacy.postcode = "Australia/Perth", "NSW", "2880"
        self.pharmacy.save(update_fields=["timezone", "state", "postcode"])
        ShiftSlot.objects.filter(shift__pharmacy=self.pharmacy).update(date=date(2026, 1, 5))
        ShiftSlotAssignment.objects.filter(shift__pharmacy=self.pharmacy).update(slot_date=date(2026, 1, 5))
        for endpoint, viewer, label in (
            ("community-shifts/", "staff", "public"),
            ("public-shifts/", "outsider", "public"),
            ("public-job-board/", "anonymous", "public"),
            ("shifts/active/", "owner", "public"),
            ("shifts/confirmed/", "owner", "confirmed"),
            ("my-confirmed-shifts/", "staff", "confirmed"),
        ):
            with self.subTest(endpoint=endpoint):
                with mock.patch("django.utils.timezone.now", return_value=datetime(2026, 1, 5, 8, 30, tzinfo=timezone.utc)):
                    self.assertIn(label, self.visible(endpoint, self.users[viewer]))
                with mock.patch("django.utils.timezone.now", return_value=datetime(2026, 1, 5, 9, 1, tzinfo=timezone.utc)):
                    self.assertNotIn(label, self.visible(endpoint, self.users[viewer]))
