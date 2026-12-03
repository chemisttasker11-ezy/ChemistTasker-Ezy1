"""Queued opportunity emails must retain current recipient authority at delivery."""
from copy import deepcopy
from datetime import time, timedelta
from unittest import mock

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.proprietor_test_support import verified_publication_proprietor
from memberships.models import Membership
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent
from onboarding.models import PharmacistOnboarding
from ratings.private_blocks import set_private_worker_block
from shifts.announcements import announce_availability_matches, announce_posted_shift, find_availability_matched_shifts
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from talent.models import UserAvailability
from users.tasks import send_email_now, send_email_task


@override_settings(CELERY_TASK_ALWAYS_EAGER=False,
                   EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class QueuedOpportunityDeliveryTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private opportunity pharmacy')
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.state = 'NSW'
        self.pharmacy.save(update_fields=['state'])
        self.worker = make_user('PHARMACIST')
        self.day = timezone.localdate() + timedelta(days=14)

    def queued(self, kind, *, staff=False, permanent=False, extra_day=False):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='FULL_TIME' if permanent else 'LOCUM',
            min_hourly_rate='50.00' if permanent else None,
            max_hourly_rate='60.00' if permanent else None,
            visibility='PLATFORM' if kind == 'availability' else 'FULL_PART_TIME' if staff else 'LOCUM_CASUAL')
        slots_data = []
        if not permanent:
            for day in ([self.day, self.day + timedelta(days=1)] if extra_day else [self.day]):
                slot = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(9), end_time=time(17))
                slots_data.append({'date': slot.date, 'start_time': slot.start_time, 'end_time': slot.end_time})
        if kind == 'availability':
            PharmacistOnboarding.objects.create(user=self.worker, open_to_travel=True, travel_states=['NSW'])
            for slot in slots_data:
                UserAvailability.objects.create(user=self.worker, date=slot['date'], start_time=time(8), end_time=time(18),
                                                notify_new_shifts=True)
        else:
            Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
                employment_type='FULL_TIME' if staff else 'LOCUM', status=Membership.Status.ACCEPTED, is_active=True)
        with mock.patch('celery.app.base.Celery.send_task') as queue:
            if kind == 'availability':
                announce_availability_matches(shift)
            else:
                announce_posted_shift(shift, slots_data, notify_pharmacy_staff=staff, notify_favorite_staff=not staff)
        self.assertEqual(queue.call_count, 1)
        self.assertEqual(queue.call_args.args[0], 'users.tasks.send_email_task')
        return shift, deepcopy(queue.call_args.kwargs['kwargs'])

    def block(self, blocked=True):
        set_private_worker_block(actor=self.owner, pharmacy_id=self.pharmacy.pk,
                                 worker_id=self.worker.pk, blocked=blocked)

    def deliver(self, job):
        # The registered worker runs the exact captured queue payload; only the
        # provider transport is local. No policy or rendering function is mocked.
        send_email_task.run(**job)

    def fill(self, shift):
        slot = shift.slots.get()
        worker = make_user('PHARMACIST')
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=worker, status=ShiftOffer.Status.ACCEPTED)
        return ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
            user=worker, source_offer=offer, is_rostered=True)

    def book_worker_elsewhere(self):
        owner, pharmacy = make_owner_with_pharmacy('Existing commitment')
        pharmacy.state = 'NSW'
        pharmacy.save(update_fields=['state'])
        shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner,
                                    role_needed='PHARMACIST', employment_type='LOCUM')
        slot = ShiftSlot.objects.create(shift=shift, date=self.day, start_time=time(9), end_time=time(17))
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.worker, status=ShiftOffer.Status.ACCEPTED)
        return ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=self.day,
            user=self.worker, source_offer=offer, is_rostered=True, engagement_terms_snapshot={
                'booking_site': {'timezone': 'Australia/Sydney'},
                'occurrences': [{'slot_id': slot.pk, 'date': str(self.day),
                                 'start_time': '09:00:00', 'end_time': '17:00:00'}],
            })

    def test_availability_recommendations_exclude_confirmed_worker_conflicts(self):
        shift, _job = self.queued('availability')
        self.book_worker_elsewhere()
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [])

    def save_date_off(self):
        from talent.test_availability_dates_off import date_off
        response = client_for(self.worker).post('/api/v1/user-availability/', date_off(self.day), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data['id']

    def test_date_off_overrides_dashboard_matches_and_actual_email_producer_until_removed(self):
        shift, _job = self.queued('availability')
        saved = self.save_date_off()
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [])
        with mock.patch('celery.app.base.Celery.send_task') as queue:
            announce_availability_matches(shift)
        queue.assert_not_called()
        self.assertEqual(client_for(self.worker).delete(f'/api/v1/user-availability/{saved}/').status_code, 204)
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [shift])
        with mock.patch('celery.app.base.Celery.send_task') as queue:
            announce_availability_matches(shift)
        self.assertEqual(queue.call_count, 1)

    def test_date_off_saved_after_queue_prevents_stale_availability_email(self):
        _shift, job = self.queued('availability')
        self.save_date_off()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_one_date_off_preserves_a_separate_matching_occurrence(self):
        shift, job = self.queued('availability', extra_day=True)
        self.save_date_off()
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [shift])
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_availability_announcements_exclude_confirmed_worker_conflicts(self):
        shift, _job = self.queued('availability')
        self.book_worker_elsewhere()
        with mock.patch('celery.app.base.Celery.send_task') as queue:
            announce_availability_matches(shift)
        queue.assert_not_called()

    def test_queued_availability_match_rechecks_confirmed_worker_conflicts(self):
        _shift, job = self.queued('availability')
        self.book_worker_elsewhere()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_pending_or_unpaid_offer_does_not_reserve_an_availability_match(self):
        shift, job = self.queued('availability')
        assignment = self.book_worker_elsewhere()
        offer = assignment.source_offer
        assignment.delete()
        for status in (ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT):
            ShiftOffer.objects.filter(pk=offer.pk).update(status=status)
            self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [shift])
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_released_cover_history_does_not_reserve_an_availability_match(self):
        shift, job = self.queued('availability')
        assignment = self.book_worker_elsewhere()
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(cover_released_at=timezone.now())
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [shift])
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())

    def test_one_unbooked_matching_date_preserves_partial_opportunity(self):
        shift, job = self.queued('availability', extra_day=True)
        self.book_worker_elsewhere()
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=shift.pk)), [shift])
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_frozen_booking_times_survive_template_and_pharmacy_edits(self):
        _shift, job = self.queued('availability')
        assignment = self.book_worker_elsewhere()
        ShiftSlot.objects.filter(pk=assignment.slot_id).update(start_time=time(18), end_time=time(20))
        type(assignment.shift.pharmacy).objects.filter(pk=assignment.shift.pharmacy_id).update(timezone='Australia/Perth')
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_adjacent_frozen_booking_is_not_a_conflict(self):
        _shift, job = self.queued('availability')
        assignment = self.book_worker_elsewhere()
        snapshot = deepcopy(assignment.engagement_terms_snapshot)
        snapshot['occurrences'][0].update(start_time='08:00:00', end_time='09:00:00')
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(engagement_terms_snapshot=snapshot)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_previous_day_overnight_booking_blocks_the_matching_morning(self):
        _shift, job = self.queued('availability')
        assignment = self.book_worker_elsewhere()
        previous_day = self.day - timedelta(days=1)
        snapshot = deepcopy(assignment.engagement_terms_snapshot)
        snapshot['occurrences'][0].update(date=str(previous_day), start_time='22:00:00', end_time='10:00:00')
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(slot_date=previous_day, engagement_terms_snapshot=snapshot)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_posting_pharmacy_explicit_timezone_controls_overlap(self):
        _shift, job = self.queued('availability')
        assignment = self.book_worker_elsewhere()
        snapshot = deepcopy(assignment.engagement_terms_snapshot)
        snapshot['occurrences'][0].update(start_time='17:00:00', end_time='18:00:00')
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(engagement_terms_snapshot=snapshot)
        # 17:00 Sydney overlaps 09:00–17:00 Perth, despite adjacent wall times.
        type(self.pharmacy).objects.filter(pk=self.pharmacy.pk).update(timezone='Australia/Perth')
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_posted_email_queued_before_private_block_is_not_sent(self):
        _shift, job = self.queued('posted')
        self.block()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_availability_email_queued_before_private_block_is_not_sent(self):
        _shift, job = self.queued('availability')
        self.block()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_still_eligible_and_explicitly_unblocked_recipient_keeps_original_email(self):
        _shift, job = self.queued('posted')
        self.block()
        self.block(False)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.worker.email])
        self.assertEqual(mail.outbox[0].subject, job['subject'])
        self.assertIn('Private opportunity pharmacy', mail.outbox[0].body)

    def test_still_eligible_availability_match_keeps_original_email(self):
        _shift, job = self.queued('availability')
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.worker.email])
        self.assertEqual(mail.outbox[0].subject, job['subject'])

    def test_own_team_employment_alert_is_not_reclassified_as_outside_work(self):
        _shift, job = self.queued('posted', staff=True)
        self.block()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_undated_own_team_permanent_advertisement_remains_eligible(self):
        _shift, job = self.queued('posted', staff=True, permanent=True)
        self.block()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_fully_booked_post_is_not_a_new_opportunity_at_delivery(self):
        shift, job = self.queued('posted')
        self.fill(shift)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_withdrawn_post_is_not_a_new_opportunity_at_delivery(self):
        shift, job = self.queued('posted')
        shift.slots.update(unpublished_at=timezone.now())
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_past_post_is_not_a_new_opportunity_at_delivery(self):
        shift, job = self.queued('posted')
        shift.slots.update(date=timezone.localdate() - timedelta(days=2))
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_partly_booked_post_with_future_open_work_remains_eligible(self):
        shift, job = self.queued('posted')
        self.fill(shift)
        ShiftSlot.objects.create(shift=shift, date=self.day + timedelta(days=1),
                                 start_time=time(9), end_time=time(17))
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_availability_match_must_match_an_open_occurrence(self):
        shift, job = self.queued('availability')
        self.fill(shift)
        # Another open date keeps the post active but does not match this worker.
        ShiftSlot.objects.create(shift=shift, date=self.day + timedelta(days=1),
                                 start_time=time(9), end_time=time(17))
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_withdrawn_availability_match_is_not_delivered(self):
        shift, job = self.queued('availability')
        shift.slots.update(unpublished_at=timezone.now())
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_publicly_hidden_availability_match_is_not_delivered(self):
        shift, job = self.queued('availability')
        Shift.objects.filter(pk=shift.pk).update(public_hidden_at=timezone.now())
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_current_account_email_and_membership_are_rechecked(self):
        _shift, job = self.queued('posted')
        for field, value in (('is_active', False), ('email', 'changed@example.test'), ('role', 'OTHER_STAFF')):
            with self.subTest(field=field):
                original = getattr(self.worker, field)
                type(self.worker).objects.filter(pk=self.worker.pk).update(**{field: value})
                self.deliver(job)
                self.assertEqual(len(mail.outbox), 0)
                type(self.worker).objects.filter(pk=self.worker.pk).update(**{field: original})
        Membership.objects.filter(user=self.worker).update(is_active=False)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_availability_opt_out_is_current_at_delivery(self):
        _shift, job = self.queued('availability')
        UserAvailability.objects.filter(user=self.worker).update(notify_new_shifts=False)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_widening_email_rechecks_current_choices_membership_and_private_blocks(self):
        from shifts.announcements import announce_shift_widening

        shift, _ = self.queued('posted')
        shift.widening_notice_choices = {'notify_favorite_staff': True}
        shift.save(update_fields=['widening_notice_choices'])
        with mock.patch('celery.app.base.Celery.send_task') as queue:
            announce_shift_widening(shift.pk, 'FULL_PART_TIME', 'LOCUM_CASUAL', shift.pharmacy_id)
        queue.assert_called_once()
        job = deepcopy(queue.call_args.kwargs['kwargs'])
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)
        mail.outbox.clear()
        Shift.objects.filter(pk=shift.pk).update(visibility='ORG_CHAIN')
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)
        mail.outbox.clear()
        Shift.objects.filter(pk=shift.pk).update(visibility='LOCUM_CASUAL')

        api = client_for(self.owner)
        uri = f'/api/v1/shifts/{shift.pk}/'
        for enabled in (False, True):
            edited = api.patch(uri, {'notify_favorite_staff': enabled}, format='json')
            self.assertEqual(edited.status_code, 200, edited.data)
            if not enabled:
                self.deliver(job)
                self.assertEqual(len(mail.outbox), 0)

        membership = Membership.objects.get(user=self.worker, pharmacy=self.pharmacy)
        Membership.objects.filter(pk=membership.pk).update(is_active=False)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)
        Membership.objects.filter(pk=membership.pk).update(is_active=True)
        self.block()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_current_travel_and_availability_are_rechecked(self):
        _shift, job = self.queued('availability')
        PharmacistOnboarding.objects.filter(user=self.worker).update(travel_states=['VIC'])
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)
        PharmacistOnboarding.objects.filter(user=self.worker).update(travel_states=['NSW'])
        UserAvailability.objects.filter(user=self.worker).delete()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_deleted_or_retargeted_opportunity_is_not_delivered(self):
        shift, job = self.queued('posted')
        _, other = make_owner_with_pharmacy('Different pharmacy')
        Shift.objects.filter(pk=shift.pk).update(pharmacy=other)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)
        shift.delete()
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_legacy_unbound_queue_payload_cannot_guess_a_recipient_from_email(self):
        _shift, job = self.queued('posted')
        job['context'].pop('opportunity_scope', None)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_queued_payload_cannot_expand_or_rebind_its_recipient(self):
        _shift, original = self.queued('posted')
        for change in ('recipient', 'extra_recipient', 'cc', 'scope'):
            with self.subTest(change=change):
                job = deepcopy(original)
                if change == 'recipient':
                    job['recipient_list'] = ['other@example.test']
                elif change == 'extra_recipient':
                    job['recipient_list'].append('other@example.test')
                elif change == 'cc':
                    job['cc'] = ['other@example.test']
                else:
                    job['context']['opportunity_scope']['recipient_id'] = self.owner.pk
                self.deliver(job)
                self.assertEqual(len(mail.outbox), 0)

    def test_current_private_projection_must_still_authorize_queued_content(self):
        shift, job = self.queued('availability')
        Shift.objects.filter(pk=shift.pk).update(post_anonymously=True)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)
        Shift.objects.filter(pk=shift.pk).update(post_anonymously=False)
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status=Membership.Status.ACCEPTED, is_active=True)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_missing_delivery_policy_fails_closed_before_smtp(self):
        _shift, job = self.queued('posted')
        with mock.patch.dict('notifications.delivery_port._email_policies', {}, clear=True):
            self.deliver(job)
        self.assertEqual(len(mail.outbox), 0)

    def test_authority_failure_happens_before_smtp_and_remains_retryable(self):
        _shift, job = self.queued('posted')
        with mock.patch('shifts.opportunity_delivery.authorize_opportunity_email', side_effect=RuntimeError('database unavailable')):
            with self.assertRaisesMessage(RuntimeError, 'database unavailable'):
                send_email_now(**job)
        self.assertEqual(len(mail.outbox), 0)
        self.deliver(job)
        self.assertEqual(len(mail.outbox), 1)

    def test_mandatory_existing_booking_alerts_survive_private_block(self):
        self.block()
        for kind in ('booking_confirmed', 'amendment_confirmed', 'acceptance_awaiting_payment'):
            emit_alert(event_key=f'private-block-control:{kind}', kind=kind,
                       recipient_ids=[self.worker.pk], action_url='/dashboard/pharmacist/shifts')
            event = AlertEvent.objects.get(event_key=f'private-block-control:{kind}')
            deliver_alert_email(event.pk)
            event.refresh_from_db()
            self.assertEqual(event.email_status, 'sent')
        self.assertEqual(len(mail.outbox), 3)
