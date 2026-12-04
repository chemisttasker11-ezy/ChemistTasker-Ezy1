"""What posting and editing a shift does beyond saving it.

Posting a shift picks its escalation level, fills payment and rate defaults, creates the slots, offers a dedicated
shift to its worker, can copy the posted rates to the pharmacy's defaults, and after commit e-mails the pharmacy's
staff / favourites / chain members (as the owner chose and the visibility allows) and, for platform shifts, the
workers whose availability matches. Editing recalculates the escalation level, replaces the slots and announces the
update. The tests drive the real endpoints and capture queued e-mails at Celery's send_task.
"""
from contextlib import contextmanager
from datetime import date, time, timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.models import AlertEvent, Notification
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from organizations.models import Chain, Organization
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from talent.models import UserAvailability

API = "/api/v1/"
DAY = date.today() + timedelta(days=14)


@contextmanager
def queued_emails():
    sent = []

    def record(name, args=None, kwargs=None, **options):
        kwargs = kwargs or {}
        sent.append({
            "template": kwargs.get("template_name"),
            "to": tuple(kwargs.get("recipient_list") or []),
            "subject": kwargs.get("subject"),
        })

    with override_settings(CELERY_TASK_ALWAYS_EAGER=False), mock.patch("celery.app.base.Celery.send_task", side_effect=record):
        yield sent


class ShiftPostingFixture(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Posting Pharmacy")
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.abn_verified = True
        self.pharmacy.state = "NSW"
        self.pharmacy.suburb = "Parramatta"
        self.pharmacy.save(update_fields=["state", "suburb", "abn_verified"])

    def member(self, employment_type, *, role="PHARMACIST", user_role="PHARMACIST", pharmacy=None, is_active=True):
        user = make_user(user_role)
        Membership.objects.create(
            user=user, pharmacy=pharmacy or self.pharmacy, role=role, employment_type=employment_type,
            status=Membership.Status.ACCEPTED, is_active=is_active,
        )
        return user

    def payload(self, **overrides):
        data = {
            "pharmacy": self.pharmacy.id,
            "role_needed": "PHARMACIST",
            "employment_type": "LOCUM",
            "visibility": "LOCUM_CASUAL",
            "rate_type": "FLEXIBLE",
            "single_user_only": False,
            "description": "Cover",
            "slots": [
                {"date": str(DAY), "start_time": "09:00", "end_time": "17:00", "rate": "70"},
                {"date": str(DAY + timedelta(days=1)), "start_time": "10:00", "end_time": "18:00"},
            ],
        }
        data.update(overrides)
        return data

    def post_shift(self, user=None, **overrides):
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            response = client_for(user or self.owner).post(f"{API}shifts/", self.payload(**overrides), format="json")
        return response, sent


class PostedShiftAnnouncementTests(ShiftPostingFixture):
    def test_widening_uses_saved_choices_and_never_broadcasts_to_organisation(self):
        org = Organization.objects.create(name='Widening org')
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=['organization'])
        _, sibling = make_owner_with_pharmacy('Owner chain')
        sibling.owner = self.pharmacy.owner
        sibling.save(update_fields=['owner'])
        chain = Chain.objects.create(owner=self.pharmacy.owner, name='Widening chain')
        chain.pharmacies.add(self.pharmacy, sibling)
        _, other = make_owner_with_pharmacy('Organisation only')
        other.organization = org
        other.save(update_fields=['organization'])
        self.member('FULL_TIME')
        favorite = self.member('LOCUM')
        chain_worker = self.member('FULL_TIME', pharmacy=sibling)
        self.member('FULL_TIME', pharmacy=other)

        response, sent = self.post_shift(visibility='FULL_PART_TIME', notify_favorite_staff=True, notify_chain_members=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(sent, [])
        shift = Shift.objects.get(pk=response.data['id'])
        self.assertIs(shift.widening_notice_choices['notify_favorite_staff'], True)
        url = f'{API}shifts/{shift.pk}/escalate/'
        all_events = AlertEvent.objects.filter(kind='member_shift_widened',
            event_key__startswith=f'member_shift_widened:{shift.pk}:{shift.pharmacy_id}:')
        for tier, expected in [('LOCUM_CASUAL', [favorite.pk]), ('OWNER_CHAIN', [chain_worker.pk]),
                               ('ORG_CHAIN', [])]:
            with self.subTest(tier=tier), queued_emails() as sent, \
                    mock.patch('notifications.alerts.queue_alert_email') as dispatch, \
                    self.captureOnCommitCallbacks(execute=True):
                reply = client_for(self.owner).post(url, {'target_visibility': tier}, format='json')
                self.assertEqual(reply.status_code, 200, reply.data)
            tier_events = all_events.filter(event_key__startswith=f'member_shift_widened:{shift.pk}:{shift.pharmacy_id}:{tier}:')
            self.assertEqual(list(tier_events.values_list('user_id', flat=True)), expected)
            self.assertEqual([call.args[0] for call in dispatch.call_args_list], list(tier_events.values_list('pk', flat=True)))
            self.assertEqual(sent, [])  # No second legacy email producer.
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            reply = client_for(self.owner).post(url, {'target_visibility': 'ORG_CHAIN'}, format='json')
            self.assertEqual(reply.status_code, 400)
        self.assertCountEqual(list(all_events.values_list('user_id', flat=True)), [favorite.pk, chain_worker.pk])
        self.assertEqual(sent, [])

    def test_scheduled_public_widening_keeps_availability_opt_in_and_is_retry_safe(self):
        from shifts.escalation import auto_escalate_due_shifts

        due = timezone.now() + timedelta(hours=2)
        favorite = self.member('LOCUM')
        opted_in, opted_out = make_user('PHARMACIST'), make_user('PHARMACIST')
        for worker, enabled in [(opted_in, True), (opted_out, False)]:
            PharmacistOnboarding.objects.create(user=worker, open_to_travel=True, travel_states=['NSW'])
            UserAvailability.objects.create(user=worker, date=DAY, start_time=time(8), end_time=time(18),
                                            notify_new_shifts=enabled)
        response, sent = self.post_shift(visibility='FULL_PART_TIME', notify_favorite_staff=True,
                                         escalate_to_platform=due.isoformat())
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(sent, [])
        with queued_emails() as sent, mock.patch('notifications.alerts.queue_alert_email') as public_dispatch, \
                self.captureOnCommitCallbacks(execute=True):
            auto_escalate_due_shifts(due)
            auto_escalate_due_shifts(due)
        self.assertEqual(sent, [])  # Member and public notices both use their own durable receipt.
        member_events = AlertEvent.objects.filter(kind='member_shift_widened',
            event_key__startswith=f"member_shift_widened:{response.data['id']}:{self.pharmacy.pk}:PLATFORM:")
        self.assertEqual(list(member_events.values_list('user_id', flat=True)), [favorite.pk])
        events = AlertEvent.objects.filter(
            event_key=f"public-shift-match:{response.data['id']}", kind='public_shift_availability_match',
        )
        self.assertEqual(list(events.values_list('user_id', flat=True)), [opted_in.pk])
        event = events.get()
        self.assertIsNone(event.notification_id)
        self.assertEqual(event.email_status, 'pending')
        self.assertCountEqual([call.args[0] for call in public_dispatch.call_args_list],
                              [event.pk, member_events.get().pk])

    def test_manager_detail_projects_only_stored_widening_choices_and_partial_edit_keeps_untouched(self):
        response, _ = self.post_shift(visibility='PLATFORM', notify_favorite_staff=True)
        self.assertEqual(response.status_code, 201, response.data)
        url = f"{API}shifts/{response.data['id']}/"
        owner = client_for(self.owner)
        manager_detail = owner.get(url)
        self.assertEqual(manager_detail.status_code, 200, manager_detail.data)
        self.assertIs(manager_detail.data['widening_notice_choices']['notify_favorite_staff'], True)
        worker_detail = client_for(make_user('PHARMACIST')).get(url)
        self.assertIn(worker_detail.status_code, (200, 404))
        self.assertNotIn('widening_notice_choices', worker_detail.data)
        edited = owner.patch(url, {'notify_pharmacy_staff': False}, format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        self.assertNotIn('widening_notice_choices', edited.data)
        choices = owner.get(url).data['widening_notice_choices']
        self.assertIs(choices['notify_favorite_staff'], True)
        self.assertIs(choices['notify_pharmacy_staff'], False)

    def test_platform_chain_flag_cannot_notify_an_unrelated_chain(self):
        _, sibling = make_owner_with_pharmacy('Elsewhere')
        sibling.owner = self.pharmacy.owner
        sibling.save(update_fields=['owner'])
        chain = Chain.objects.create(owner=self.pharmacy.owner, name='Other pharmacy chain', is_active=True)
        chain.pharmacies.add(sibling)  # The posting pharmacy is not in it.
        self.member('FULL_TIME')
        self.member('LOCUM', pharmacy=sibling)
        response, sent = self.post_shift(visibility='PLATFORM', notify_chain_members=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn('OWNER_CHAIN', response.data['allowed_escalation_levels'])
        self.assertFalse(response.data['pharmacy_detail']['has_chain'])
        self.assertEqual([e for e in sent if e['template'] == 'emails/shift_posted.html'], [])
        self.assertFalse(Notification.objects.filter(title='New shift available').exists())

    def test_inactive_chain_is_unavailable_for_metadata_escalation_and_outreach(self):
        chain = Chain.objects.create(owner=self.pharmacy.owner, name='Inactive chain', is_active=False)
        chain.pharmacies.add(self.pharmacy)
        self.member('FULL_TIME')
        response, sent = self.post_shift(visibility='PLATFORM', notify_chain_members=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn('OWNER_CHAIN', response.data['allowed_escalation_levels'])
        self.assertFalse(response.data['pharmacy_detail']['has_chain'])
        self.assertEqual([e for e in sent if e['template'] == 'emails/shift_posted.html'], [])

    def test_staff_and_favourites_are_emailed_when_the_owner_asks(self):
        staff = self.member("FULL_TIME")
        locum = self.member("LOCUM")
        self.member("PART_TIME", is_active=False)
        self.member("FULL_TIME", role="ASSISTANT", user_role="OTHER_STAFF")
        response, sent = self.post_shift(notify_pharmacy_staff=True, notify_favorite_staff=True)

        self.assertEqual(response.status_code, 201, response.data)
        shift = Shift.objects.get(pk=response.data["id"])
        self.assertEqual((shift.escalation_level, shift.payment_preference, shift.created_by_id),
                         (1, "ABN", self.owner.id))
        slots = list(shift.slots.order_by("date"))
        self.assertEqual([(s.date, s.rate) for s in slots], [(DAY, Decimal("70.00")), (DAY + timedelta(days=1), None)])
        posted = sorted(e["to"] for e in sent if e["template"] == "emails/shift_posted.html")
        self.assertEqual(posted, sorted([(staff.email,), (locum.email,)]))
        self.assertEqual({e["subject"] for e in sent if e["template"] == "emails/shift_posted.html"},
                         {"New Pharmacist shift at Posting Pharmacy"})
        # each posted e-mail carries its own in-app notification, dispatched after commit
        self.assertEqual(Notification.objects.filter(user=staff, title="New shift available").count(), 1)

    def test_nobody_is_emailed_unless_asked(self):
        self.member("FULL_TIME")
        response, sent = self.post_shift()
        self.assertEqual(response.status_code, 201)
        self.assertEqual([e for e in sent if e["template"] == "emails/shift_posted.html"], [])

    def test_other_staff_member_announcements_follow_specific_role_policy(self):
        workers = {}
        for role_type in ("INTERN", "TECHNICIAN", "ASSISTANT", "STUDENT"):
            worker = make_user("OTHER_STAFF")
            OtherStaffOnboarding.objects.create(user=worker, role_type=role_type)
            Membership.objects.create(
                user=worker,
                pharmacy=self.pharmacy,
                role=role_type,
                employment_type="FULL_TIME",
                status=Membership.Status.ACCEPTED,
                is_active=True,
            )
            workers[role_type] = worker

        cases = {
            "INTERN": {workers["INTERN"].email},
            "TECHNICIAN": {workers[role].email for role in ('TECHNICIAN', 'INTERN', 'STUDENT')},
            "STUDENT": {workers["STUDENT"].email},
            "ASSISTANT": {worker.email for worker in workers.values()},
        }
        for role_needed, expected in cases.items():
            with self.subTest(role_needed=role_needed):
                response, sent = self.post_shift(
                    role_needed=role_needed,
                    employment_type="FULL_TIME",
                    visibility="FULL_PART_TIME",
                    min_hourly_rate="30.00",
                    max_hourly_rate="35.00",
                    notify_pharmacy_staff=True,
                )
                self.assertEqual(response.status_code, 201, response.data)
                recipients = {
                    item["to"][0]
                    for item in sent
                    if item["template"] == "emails/shift_posted.html"
                }
                self.assertEqual(recipients, expected)

    def test_visibility_and_anonymity_limit_who_is_emailed(self):
        staff = self.member("FULL_TIME")
        locum = self.member("LOCUM")
        cases = {
            # (visibility, anonymous, flags): recipients
            ("FULL_PART_TIME", False, ("notify_pharmacy_staff", "notify_favorite_staff")): {staff.email},
            ("LOCUM_CASUAL", True, ("notify_pharmacy_staff", "notify_favorite_staff")): {locum.email},
            ("FULL_PART_TIME", False, ("notify_favorite_staff",)): set(),
        }
        for (visibility, anonymous, flags), expected in cases.items():
            with self.subTest(visibility=visibility, anonymous=anonymous, flags=flags):
                response, sent = self.post_shift(
                    visibility=visibility, post_anonymously=anonymous, **{flag: True for flag in flags},
                )
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual({e["to"][0] for e in sent if e["template"] == "emails/shift_posted.html"}, expected)

    def test_chain_members_across_the_chain_are_emailed(self):
        # Regression: the chain query used to yield only the shift's own pharmacy, so members of the other chain
        # pharmacies were never e-mailed.
        _, sibling = make_owner_with_pharmacy("Sibling")
        sibling.owner = self.pharmacy.owner
        sibling.save(update_fields=["owner"])
        _, outsider = make_owner_with_pharmacy("Outsider")
        chain = Chain.objects.create(owner=self.pharmacy.owner, name="Chain", is_active=True)
        chain.pharmacies.set([self.pharmacy, sibling])
        sibling_locum = self.member("LOCUM", pharmacy=sibling)
        sibling_staff = self.member("CASUAL", pharmacy=sibling)
        own_staff = self.member("FULL_TIME")
        self.member("LOCUM", pharmacy=outsider)
        self.member("LOCUM", pharmacy=sibling, role="ASSISTANT", user_role="OTHER_STAFF")
        response, sent = self.post_shift(visibility="OWNER_CHAIN", notify_chain_members=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual({e["to"][0] for e in sent if e["template"] == "emails/shift_posted.html"},
                         {sibling_locum.email, sibling_staff.email, own_staff.email})

        inactive = Chain.objects.create(owner=self.pharmacy.owner, name="Old", is_active=False)
        _, old_member_pharmacy = make_owner_with_pharmacy("Old member")
        inactive.pharmacies.set([self.pharmacy, old_member_pharmacy])
        old_locum = self.member("LOCUM", pharmacy=old_member_pharmacy)
        _, sent = self.post_shift(visibility="OWNER_CHAIN", notify_chain_members=True)
        self.assertNotIn(old_locum.email, {e["to"][0] for e in sent})


class AvailabilityMatchTests(ShiftPostingFixture):
    def worker_available_on(self, day, *, travel_states=("NSW",)):
        worker = make_user("PHARMACIST")
        PharmacistOnboarding.objects.create(user=worker, open_to_travel=True, travel_states=list(travel_states))
        UserAvailability.objects.create(user=worker, date=day, start_time=time(8, 0), end_time=time(12, 0),
                                        notify_new_shifts=True)
        return worker

    def other_staff_available_on(self, day, role_type, *, travel_states=("NSW",)):
        worker = make_user("OTHER_STAFF")
        OtherStaffOnboarding.objects.create(
            user=worker,
            role_type=role_type,
            open_to_travel=True,
            travel_states=list(travel_states),
        )
        UserAvailability.objects.create(
            user=worker,
            date=day,
            start_time=time(8, 0),
            end_time=time(12, 0),
            notify_new_shifts=True,
        )
        return worker

    def test_platform_shifts_email_matching_available_workers(self):
        match = self.worker_available_on(DAY)
        self.worker_available_on(DAY + timedelta(days=5))
        self.worker_available_on(DAY, travel_states=("VIC",))
        response, sent = self.post_shift(visibility="PLATFORM")
        self.assertEqual(response.status_code, 201, response.data)
        shift = Shift.objects.get(pk=response.data["id"])
        self.assertIsNotNone(shift.escalate_to_platform)
        self.assertEqual(
            [(e["to"], e["subject"]) for e in sent if e["template"] == "emails/shift_availability_match.html"],
            [((match.email,), "New Pharmacist shift that matches your availability")],
        )

    def test_overnight_public_availability_matches_on_start_date_and_keeps_existing_fences(self):
        from shifts.announcements import find_availability_matched_shifts

        following = DAY + timedelta(days=1)
        rows = [
            (DAY, time(19), time(23)),  # Same-day partial overlap
            (DAY, time(19), time(22)),  # Inclusive start touch
            (DAY, time(18), time(21)),  # Ends before shift starts
            (following, time(1), time(4)),  # No new following-day matching policy
            (DAY, time(19), time(23)),  # Following date is explicitly off
            (DAY, time(19), time(23)),  # Existing confirmed booking overlaps
        ]
        candidates = []
        for day, start, end in rows:
            worker = make_user("PHARMACIST")
            PharmacistOnboarding.objects.create(user=worker, open_to_travel=True, travel_states=["NSW"])
            UserAvailability.objects.create(user=worker, date=day, start_time=start, end_time=end,
                                            notify_new_shifts=True)
            candidates.append(worker)
        UserAvailability.objects.create(user=candidates[4], date=following, start_time=time.min,
                                        end_time=time(23, 59), is_all_day=True, is_unavailable=True)
        existing = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST")
        slot = ShiftSlot.objects.create(shift=existing, date=DAY, start_time=time(21), end_time=time(23))
        ShiftSlotAssignment.objects.create(shift=existing, slot=slot, slot_date=DAY, user=candidates[5])

        response, sent = self.post_shift(visibility="PLATFORM", slots=[
            {"date": str(DAY), "start_time": "22:00", "end_time": "06:00", "rate": "70"},
        ])
        self.assertEqual(response.status_code, 201, response.data)
        recipients = {
            address for email in sent if email["template"] == "emails/shift_availability_match.html"
            for address in email["to"]
        }
        self.assertEqual(recipients, {worker.email for worker in candidates[:2]})
        only_overnight = Shift.objects.filter(pk=response.data["id"])
        self.assertEqual([bool(find_availability_matched_shifts(worker, only_overnight)) for worker in candidates],
                         [True, True, False, False, False, False])

    def test_public_overlap_preserves_equal_clock_and_same_day_end_touch(self):
        from talent.availability_rules import positive_slot_matches

        availability = UserAvailability(date=DAY, start_time=time(19), end_time=time(23))
        self.assertTrue(positive_slot_matches(availability, DAY, time(22), time(22)))
        self.assertFalse(positive_slot_matches(availability, DAY, time(18), time(18)))
        self.assertTrue(positive_slot_matches(availability, DAY, time(18), time(19)))

    def test_member_shifts_do_not_email_available_workers(self):
        self.worker_available_on(DAY)
        _, sent = self.post_shift(visibility="LOCUM_CASUAL")
        self.assertEqual([e for e in sent if e["template"] == "emails/shift_availability_match.html"], [])

    def test_other_staff_match_notifications_follow_specific_role_policy(self):
        intern = self.other_staff_available_on(DAY, "INTERN")
        technician = self.other_staff_available_on(DAY, "TECHNICIAN")
        assistant = self.other_staff_available_on(DAY, "ASSISTANT")
        student = self.other_staff_available_on(DAY, "STUDENT")

        cases = {
            "INTERN": {intern.email},
            "TECHNICIAN": {technician.email, intern.email, student.email},
            "STUDENT": {student.email},
            "ASSISTANT": {intern.email, technician.email, assistant.email, student.email},
        }
        for role_needed, expected in cases.items():
            with self.subTest(role_needed=role_needed):
                response, sent = self.post_shift(
                    visibility="PLATFORM",
                    role_needed=role_needed,
                    employment_type="CASUAL",
                )
                self.assertEqual(response.status_code, 201, response.data)
                recipients = {
                    e["to"][0]
                    for e in sent
                    if e["template"] == "emails/shift_availability_match.html"
                }
                self.assertEqual(recipients, expected)


class PostingDefaultsTests(ShiftPostingFixture):
    def dedicated_favourite(self, verified=True):
        worker = self.member('LOCUM')
        PharmacistOnboarding.objects.create(user=worker, verified=verified)
        return worker

    def test_dedicated_offer_refuses_unverified_favourite_without_posting(self):
        worker = self.dedicated_favourite(verified=False)

        response, sent = self.post_shift(dedicated_user=worker.id)

        self.assertEqual((response.status_code, response.data.get('code')), (403, 'candidate_ahpra_ineligible'))
        self.assertFalse(Shift.objects.filter(dedicated_user=worker).exists())
        self.assertFalse(ShiftOffer.objects.filter(user=worker).exists())
        self.assertFalse(Notification.objects.filter(user=worker).exists())
        self.assertEqual(sent, [])

    def test_dedicated_offer_allows_own_unverified_employee(self):
        worker = self.member('FULL_TIME')
        PharmacistOnboarding.objects.create(user=worker, verified=False)
        response, _ = self.post_shift(dedicated_user=worker.id)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(ShiftOffer.objects.filter(shift_id=response.data['id'], user=worker).exists())

    def test_dedicated_booking_partial_edits_keep_privacy_without_visibility_input(self):
        worker = self.dedicated_favourite()
        response, _ = self.post_shift(dedicated_user=worker.id, visibility='LOCUM_CASUAL')
        self.assertEqual(response.status_code, 201, response.data)
        shift_id = response.data['id']
        replacement = self.member('LOCUM')
        for payload in (
            {'description': 'Updated private booking'},
            {'slots': [{'date': DAY.isoformat(), 'start_time':'09:00', 'end_time':'17:00', 'rate':'80.00'}]},
            {'dedicated_user': replacement.id},
        ):
            with self.subTest(payload=list(payload)), queued_emails():
                updated = client_for(self.owner).patch(f'{API}shifts/{shift_id}/', payload, format='json')
                self.assertEqual(updated.status_code, 200, updated.data)
                shift = Shift.objects.get(pk=shift_id)
                self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
                self.assertIsNone(shift.escalate_to_platform)
        unauthorized = client_for(worker).patch(f'{API}shifts/{shift_id}/', {'description':'Unauthorized'}, format='json')
        self.assertIn(unauthorized.status_code, (403,404))

    def test_direct_booking_ignores_widening_and_broadcast_controls(self):
        worker = self.dedicated_favourite()
        colleague = self.member('FULL_TIME')
        response, sent = self.post_shift(
            dedicated_user=worker.id, visibility='PLATFORM', notify_pharmacy_staff=True,
            notify_favorite_staff=True, notify_chain_members=True,
            escalate_to_platform=f'{DAY.isoformat()}T09:00:00+10:00',
        )
        self.assertEqual(response.status_code, 201, response.data)
        shift = Shift.objects.get(pk=response.data['id'])
        self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
        self.assertIsNone(shift.escalate_to_platform)
        self.assertEqual([e['to'] for e in sent if e['template'] == 'emails/shift_offer.html'], [(worker.email,)])
        self.assertEqual([e for e in sent if e['template'] in ('emails/shift_posted.html', 'emails/shift_availability_match.html')], [])
        self.assertFalse(Notification.objects.filter(user=colleague, title='New shift available').exists())
        community = client_for(colleague).get(f'{API}community-shifts/{shift.id}/')
        self.assertEqual(community.status_code, 404)

    def test_dedicated_shift_offers_each_slot_to_its_worker(self):
        worker = self.dedicated_favourite()
        response, sent = self.post_shift(dedicated_user=worker.id)
        self.assertEqual(response.status_code, 201, response.data)
        shift = Shift.objects.get(pk=response.data["id"])
        offers = list(ShiftOffer.objects.filter(shift=shift, user=worker).order_by("offered_slot_date"))
        self.assertEqual([(o.slot.date, o.offered_rate, o.status) for o in offers], [
            (DAY, Decimal("70.00"), ShiftOffer.Status.PENDING),
            (DAY + timedelta(days=1), None, ShiftOffer.Status.PENDING),
        ])
        self.assertEqual([e["to"] for e in sent if e["template"] == "emails/shift_offer.html"], [(worker.email,)])
        self.assertEqual(Notification.objects.filter(user=worker, title="Shift offer received").count(), 1)

    def test_dedicated_offer_notification_delivery_outage_does_not_fail_post_or_email_queue(self):
        worker = self.dedicated_favourite()
        with queued_emails() as sent, mock.patch(
            "notifications.services._deliver_notification",
            side_effect=RuntimeError("notification transport offline"),
        ), self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.owner).post(
                f"{API}shifts/",
                self.payload(dedicated_user=worker.id),
                format="json",
            )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            [item["to"] for item in sent if item["template"] == "emails/shift_offer.html"],
            [(worker.email,)],
        )
        self.assertEqual(Notification.objects.filter(user=worker, title="Shift offer received").count(), 1)

    def test_dedicated_offer_email_queue_outage_does_not_fail_post_or_notification(self):
        worker = self.dedicated_favourite()
        with mock.patch(
            "shifts.assignment.async_task",
            side_effect=RuntimeError("email queue offline"),
        ), self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.owner).post(
                f"{API}shifts/",
                self.payload(dedicated_user=worker.id),
                format="json",
            )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(Notification.objects.filter(user=worker, title="Shift offer received").count(), 1)
        self.assertTrue(ShiftOffer.objects.filter(shift_id=response.data["id"], user=worker).exists())

    def test_single_user_dedicated_shift_gets_one_shift_level_offer(self):
        worker = self.dedicated_favourite()
        response, _ = self.post_shift(dedicated_user=worker.id, single_user_only=True, rate_type="FIXED",
                                      fixed_rate="80.00")
        offer = ShiftOffer.objects.get(shift_id=response.data["id"])
        self.assertEqual((offer.slot_id, offer.offered_rate), (None, Decimal("80.00")))

    def test_fixed_rate_defaults_and_rate_copy_to_pharmacy(self):
        self.pharmacy.default_fixed_rate = Decimal("65.00")
        self.pharmacy.save(update_fields=["default_fixed_rate"])
        response, _ = self.post_shift(rate_type="FIXED")
        self.assertEqual(Shift.objects.get(pk=response.data["id"]).fixed_rate, Decimal("65.00"))

        response, _ = self.post_shift(rate_type="FIXED", fixed_rate="90.00", apply_rates_to_pharmacy=True,
                                      rate_weekday="71.50", rate_sunday="99")
        self.assertEqual(response.status_code, 201, response.data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(
            (self.pharmacy.default_rate_type, self.pharmacy.default_fixed_rate, self.pharmacy.rate_weekday,
             self.pharmacy.rate_saturday, self.pharmacy.rate_sunday),
            ("FIXED", Decimal("90.00"), Decimal("71.50"), None, Decimal("99.00")),
        )

    def test_full_time_shift_defaults(self):
        response, _ = self.post_shift(employment_type="FULL_TIME", visibility="FULL_PART_TIME",
                                      min_hourly_rate="40", max_hourly_rate="50", slots=[])
        self.assertEqual(response.status_code, 201, response.data)
        shift = Shift.objects.get(pk=response.data["id"])
        self.assertEqual((shift.payment_preference, shift.flexible_timing, shift.escalation_level), ("TFN", True, 0))

    def test_refusals(self):
        response, _ = self.post_shift(visibility="ORG_CHAIN")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(str(response.data["visibility"]),
                         "Invalid choice; must be one of ['FULL_PART_TIME', 'LOCUM_CASUAL', 'PLATFORM']")
        data = self.payload()
        del data["slots"]
        with queued_emails():
            missing = client_for(self.owner).post(f"{API}shifts/", data, format="json")
        self.assertEqual((missing.status_code, str(missing.data["slots"])), (400, "This field is required."))
        bad_rate, _ = self.post_shift(slots=[{"date": str(DAY), "start_time": "09:00", "end_time": "17:00",
                                              "rate": "abc"}])
        self.assertEqual((bad_rate.status_code, str(bad_rate.data["slots"][0])), (400, "Slot #1 has an invalid rate."))
        self.assertEqual(Shift.objects.count(), 0)


class ShiftEditTests(ShiftPostingFixture):
    def test_copy_partial_rates_preserves_omitted_defaults_and_allows_explicit_clear(self):
        self.pharmacy.rate_saturday = Decimal('88.00')
        self.pharmacy.rate_sunday = Decimal('99.00')
        self.pharmacy.save(update_fields=['rate_saturday', 'rate_sunday'])
        response, _ = self.post_shift(apply_rates_to_pharmacy=True, rate_weekday='71.50')
        self.assertEqual(response.status_code, 201, response.data)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.rate_saturday, Decimal('88.00'))
        self.assertEqual(self.pharmacy.rate_weekday, Decimal('71.50'))
        with queued_emails():
            edited = client_for(self.owner).patch(f'{API}shifts/{response.data["id"]}/',
                {'description': 'Edited', 'apply_rates_to_pharmacy': True, 'rate_saturday': None}, format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        self.pharmacy.refresh_from_db()
        self.assertIsNone(self.pharmacy.rate_saturday)
        self.assertEqual(self.pharmacy.rate_sunday, Decimal('99.00'))
        self.assertEqual(self.pharmacy.rate_weekday, Decimal('71.50'))

    def test_payment_status_only_patch_cannot_mark_shift_paid(self):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST",
            employment_type="LOCUM", payment_status="PENDING",
        )
        response = client_for(self.owner).patch(
            f"{API}shifts/{shift.pk}/", {"payment_status": "PAID"}, format="json")
        self.assertIn(response.status_code, (200, 400), response.data)
        shift.refresh_from_db()
        self.assertEqual(shift.payment_status, "PENDING")

    def test_owner_can_edit_description_while_payment_status_is_ignored(self):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST",
            employment_type="LOCUM", payment_status="PENDING",
        )
        with queued_emails():
            response = client_for(self.owner).patch(f"{API}shifts/{shift.pk}/", {
                "description": "Updated cover", "payment_status": "PAID",
            }, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        shift.refresh_from_db()
        self.assertEqual((shift.description, shift.payment_status), ("Updated cover", "PENDING"))

    def test_move_to_managed_pharmacy_only_updates_destination_rates(self):
        _, destination = make_owner_with_pharmacy("Managed destination")
        destination.owner = self.pharmacy.owner
        destination.save(update_fields=["owner"])
        _, unrelated = make_owner_with_pharmacy("Unrelated")
        response, _ = self.post_shift()
        shift = Shift.objects.get(pk=response.data["id"])
        originals = {p.pk: (p.default_rate_type, p.default_fixed_rate, p.rate_weekday)
                     for p in (self.pharmacy, unrelated)}
        with queued_emails():
            edited = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {
                "pharmacy": destination.pk, "role_needed": "PHARMACIST", "rate_type": "FIXED",
                "fixed_rate": "90.00", "rate_weekday": "71.50", "apply_rates_to_pharmacy": True,
            }, format="json")
        self.assertEqual(edited.status_code, 200, edited.data)
        shift.refresh_from_db()
        destination.refresh_from_db()
        self.assertEqual(shift.pharmacy_id, destination.pk)
        self.assertEqual((destination.default_rate_type, destination.default_fixed_rate, destination.rate_weekday),
                         ("FIXED", Decimal("90.00"), Decimal("71.50")))
        for pharmacy in (self.pharmacy, unrelated):
            pharmacy.refresh_from_db()
            self.assertEqual((pharmacy.default_rate_type, pharmacy.default_fixed_rate, pharmacy.rate_weekday),
                             originals[pharmacy.pk])

    def test_move_to_unrelated_pharmacy_cannot_update_its_rates(self):
        _, destination = make_owner_with_pharmacy("Unrelated destination")
        original = (destination.default_rate_type, destination.default_fixed_rate, destination.rate_weekday)
        response, _ = self.post_shift()
        shift = Shift.objects.get(pk=response.data["id"])
        with queued_emails():
            refused = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {
                "pharmacy": destination.pk, "role_needed": "PHARMACIST", "rate_type": "FIXED",
                "fixed_rate": "90.00", "rate_weekday": "71.50", "apply_rates_to_pharmacy": True,
            }, format="json")
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn("pharmacy", refused.data)
        shift.refresh_from_db()
        destination.refresh_from_db()
        self.assertEqual(shift.pharmacy_id, self.pharmacy.pk)
        self.assertEqual((destination.default_rate_type, destination.default_fixed_rate, destination.rate_weekday), original)

    def test_edit_recalculates_escalation_replaces_slots_and_announces(self):
        response, _ = self.post_shift(visibility="FULL_PART_TIME", employment_type="LOCUM")
        shift = Shift.objects.get(pk=response.data["id"])
        interested = self.member("LOCUM")
        ShiftInterest.objects.create(shift=shift, slot=None, user=interested)
        follower = self.member("LOCUM")
        shift.saved_by.create(user=follower)

        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            edited = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {
                "visibility": "PLATFORM",
                "slots": [{"date": str(DAY + timedelta(days=3)), "start_time": "07:00", "end_time": "15:00"}],
                "notify_pharmacy_staff": True,
            }, format="json")
        self.assertEqual(edited.status_code, 200, edited.data)
        shift.refresh_from_db()
        self.assertEqual((shift.visibility, shift.escalation_level), ("PLATFORM", 2))
        self.assertIsNotNone(shift.escalate_to_platform)
        self.assertIsNotNone(shift.escalate_to_locum_casual)
        self.assertEqual([(s.date, s.start_time) for s in shift.slots.all()], [(DAY + timedelta(days=3), time(7, 0))])
        # the update is announced to workers with interest, counter offers or live offers (not as a new posting)
        self.assertEqual([(e["template"], e["to"]) for e in sent], [("emails/shift_updated.html", (interested.email,))])
        self.assertEqual(Notification.objects.filter(user=interested, title="Shift updated: Posting Pharmacy").count(), 1)
        self.assertEqual(Notification.objects.filter(user=follower, title="Shift updated").count(), 1)

    def test_an_invalid_slot_in_an_edit_changes_nothing(self):
        # Regression: the edit used to save the shift's fields before validating the new slots, so a 400 for a bad
        # slot still left the other fields changed.
        response, _ = self.post_shift()
        shift = Shift.objects.get(pk=response.data["id"])
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            refused = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {
                "description": "Changed",
                "slots": [{"date": str(DAY), "start_time": "09:00", "end_time": "17:00", "rate": "abc"}],
            }, format="json")
        self.assertEqual((refused.status_code, str(refused.data["slots"][0])), (400, "Slot #1 has an invalid rate."))
        shift.refresh_from_db()
        self.assertEqual(shift.description, "Cover")
        self.assertEqual(ShiftSlot.objects.filter(shift=shift).count(), 2)
        self.assertEqual(sent, [])

    def test_edit_without_slots_keeps_them_and_rejects_bad_visibility(self):
        response, _ = self.post_shift()
        shift = Shift.objects.get(pk=response.data["id"])
        with queued_emails(), self.captureOnCommitCallbacks(execute=True):
            edited = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {"description": "New"}, format="json")
            refused = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {"visibility": "ORG_CHAIN"},
                                                   format="json")
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(ShiftSlot.objects.filter(shift=shift).count(), 2)
        self.assertEqual(refused.status_code, 400)
        shift.refresh_from_db()
        self.assertEqual((shift.description, shift.visibility), ("New", "LOCUM_CASUAL"))

    def test_edit_shift_with_confirmed_booking_refuses_slot_replacement_but_allows_text_edit(self):
        from shifts.models import ShiftSlotAssignment
        response, _ = self.post_shift()
        shift = Shift.objects.get(pk=response.data["id"])
        worker = self.member("LOCUM")
        slot = shift.slots.first()
        ShiftSlotAssignment.objects.create(
            shift=shift,
            slot=slot,
            user=worker,
            slot_date=slot.date,
        )
        # Negative test: editing slots must be refused to protect confirmed bookings
        with queued_emails():
            refused = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {
                "slots": [{"date": str(DAY + timedelta(days=5)), "start_time": "09:00", "end_time": "17:00"}],
            }, format="json")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("Use the roster editor to update existing roster slots in place.", str(refused.data))

        # Positive control: editing text without slots succeeds and retains existing slots and bookings
        with queued_emails():
            allowed = client_for(self.owner).patch(f"{API}shifts/{shift.id}/", {
                "description": "Updated instructions",
            }, format="json")
        self.assertEqual(allowed.status_code, 200)
        shift.refresh_from_db()
        self.assertEqual(shift.description, "Updated instructions")
        self.assertEqual(shift.slot_assignments.count(), 1)
        self.assertEqual(shift.slots.count(), 2)


class AbnPublicPostingTests(ShiftPostingFixture):
    def setUp(self):
        super().setUp()
        self.pharmacy.abn_verified = False
        self.pharmacy.save(update_fields=["abn_verified"])

    def test_public_requires_verified_abn(self):
        response, _ = self.post_shift(visibility="PLATFORM")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "ABN_NOT_VERIFIED")
        self.assertEqual(response.data["detail"], "Confirm your pharmacy's ABN to post public shifts.")
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=["abn_verified"])
        response, _ = self.post_shift(visibility="PLATFORM")
        self.assertEqual(response.status_code, 201, response.data)

    def test_unverified_chain_and_organization_are_allowed(self):
        from organizations.models import Organization
        chain = Chain.objects.create(owner=self.pharmacy.owner, name="ABN chain")
        chain.pharmacies.add(self.pharmacy)
        self.pharmacy.organization = Organization.objects.create(name="ABN org", slug="abn-org")
        self.pharmacy.save(update_fields=["organization"])
        for tier in ("OWNER_CHAIN", "ORG_CHAIN"):
            response, _ = self.post_shift(visibility=tier)
            self.assertEqual(response.status_code, 201, response.data)

    def test_manual_public_refusal_and_auto_stops(self):
        from django.utils import timezone
        from shifts.escalation import auto_escalate_due_shifts
        response, _ = self.post_shift(visibility="LOCUM_CASUAL")
        shift = Shift.objects.get(pk=response.data["id"])
        response = client_for(self.owner).post(f"{API}shifts/{shift.pk}/escalate/", {"target_visibility": "PLATFORM"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "ABN_NOT_VERIFIED")
        shift.escalate_to_platform = timezone.now() - timedelta(minutes=1)
        shift.save(update_fields=["escalate_to_platform"])
        auto_escalate_due_shifts(timezone.now())
        auto_escalate_due_shifts(timezone.now())
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, "LOCUM_CASUAL")
