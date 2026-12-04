"""Withdrawn posts remain editable without advertising work that is no longer open."""
from copy import deepcopy
from datetime import time, timedelta
from unittest import mock

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.models import Notification
from onboarding.models import PharmacistOnboarding
from shifts.access import ShiftActionRefused
from shifts.announcements import announce_availability_matches, announce_posted_shift, find_availability_matched_shifts
from shifts.emails import send_shift_updated_notifications
from shifts.escalation import auto_escalate_due_shifts, issue_share_token
from shifts.models import Shift, ShiftCounterOffer, ShiftSaved
from shifts.test_post_lifecycle import PostFixture
from talent.models import UserAvailability
from users.tasks import send_email_task


@override_settings(CELERY_TASK_ALWAYS_EAGER=False,
                   EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class PostLifecycleProducerTests(PostFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.pharmacy.state = 'NSW'
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['state', 'abn_verified'])
        self.counter = ShiftCounterOffer.objects.create(shift=self.shift, user=self.worker)
        self.follower = make_user('PHARMACIST')
        ShiftSaved.objects.create(shift=self.shift, user=self.follower)
        self.edit_url = f'/api/v1/shifts/{self.shift.pk}/'
        self.share_url = f'/api/v1/shifts/{self.shift.pk}/generate-share-link/'

    def platform(self):
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])

    @staticmethod
    def email_jobs(queue):
        return [deepcopy(call.kwargs['kwargs']) for call in queue.call_args_list
                if call.args and call.args[0] == 'users.tasks.send_email_task']

    def edit(self, body):
        with mock.patch('celery.app.base.Celery.send_task') as queue, self.captureOnCommitCallbacks(execute=True):
            result = client_for(self.owner).patch(self.edit_url, body, format='json')
        return result, self.email_jobs(queue)

    def prepare_availability(self):
        self.platform()
        PharmacistOnboarding.objects.filter(user=self.worker).update(open_to_travel=True, travel_states=['NSW'])
        UserAvailability.objects.create(user=self.worker, date=self.slot.date,
            start_time=time(8), end_time=time(18), notify_new_shifts=True)
        return [{'date': self.slot.date, 'start_time': self.slot.start_time, 'end_time': self.slot.end_time}]

    def test_actual_share_api_and_captured_instance_cannot_rotate_a_withdrawn_link(self):
        self.platform()
        stale = Shift.objects.get(pk=self.shift.pk)
        old_token = stale.share_token
        self.assertEqual(self.change().status_code, 200)
        response = client_for(self.owner).post(self.share_url)
        self.assertEqual(response.status_code, 409, response.data)
        self.assertIn('Reopen this post', response.data['detail'])
        with self.assertRaises(ShiftActionRefused) as caught:
            issue_share_token(stale)
        self.assertEqual(caught.exception.status_code, 409)
        self.shift.refresh_from_db()
        self.assertEqual(self.shift.share_token, old_token)
        self.assertEqual(self.shift.posting_revision, 1)
        self.assertEqual(client_for(self.worker).get('/api/v1/view-shared-shift/', {'token': str(old_token)}).status_code, 404)
        self.assertEqual(self.reopen().status_code, 200)
        allowed = client_for(self.owner).post(self.share_url)
        self.assertEqual(allowed.status_code, 200, allowed.data)
        self.shift.refresh_from_db()
        self.assertNotEqual(self.shift.share_token, old_token)
        self.assertEqual(allowed.data['share_token'], str(self.shift.share_token))

    def test_withdrawn_post_can_change_dates_and_description_without_worker_update_notices(self):
        self.assertEqual(self.change().status_code, 200)
        before = set(Notification.objects.values_list('pk', flat=True))
        next_day = self.slot.date + timedelta(days=3)
        response, jobs = self.edit({'description': 'Updated while withdrawn.', 'slots': [{
            'date': str(next_day), 'start_time': '10:00', 'end_time': '18:00', 'rate': '75.00',
        }]})
        self.assertEqual(response.status_code, 200, response.data)
        self.shift.refresh_from_db(); self.counter.refresh_from_db()
        self.assertEqual(self.shift.description, 'Updated while withdrawn.')
        self.assertEqual(self.shift.slots.get().date, next_day)
        self.assertIsNotNone(self.shift.withdrawn_at)
        self.assertEqual(response.data['posting_state']['state'], 'WITHDRAWN')
        self.assertEqual(self.shift.posting_revision, 1)
        self.assertEqual(self.counter.status, ShiftCounterOffer.Status.REJECTED)
        self.assertTrue(ShiftSaved.objects.filter(shift=self.shift, user=self.follower).exists())
        self.assertEqual(jobs, [])
        self.assertEqual(set(Notification.objects.values_list('pk', flat=True)), before)

    def test_actual_edit_before_withdrawal_still_notifies_current_participants_and_followers(self):
        response, jobs = self.edit({'description': 'New open post details.'})
        self.assertEqual(response.status_code, 200, response.data)
        updates = [job for job in jobs if job['template_name'] == 'emails/shift_updated.html']
        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0]['recipient_list'], [self.worker.email])
        self.assertTrue(Notification.objects.filter(user=self.worker, payload__notification_kind='shift_updated').exists())
        self.assertTrue(Notification.objects.filter(user=self.follower, payload__notification_kind='shift_updated').exists())
        send_email_task.run(**updates[0])
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.worker.email])

    def test_queued_edit_email_rechecks_withdrawal_at_the_real_worker_boundary(self):
        response, jobs = self.edit({'description': 'Still open when queued.'})
        self.assertEqual(response.status_code, 200, response.data)
        job = next(job for job in jobs if job['template_name'] == 'emails/shift_updated.html')
        self.assertEqual(self.change().status_code, 200)
        send_email_task.run(**job)
        self.assertEqual(len(mail.outbox), 0)

    def test_update_email_lifecycle_policy_fails_closed_if_its_binding_is_missing(self):
        response, jobs = self.edit({'description': 'Open current post.'})
        self.assertEqual(response.status_code, 200, response.data)
        job = next(job for job in jobs if job['template_name'] == 'emails/shift_updated.html')
        with mock.patch.dict('notifications.delivery_port._email_policies', {}, clear=True):
            send_email_task.run(**job)
        self.assertEqual(len(mail.outbox), 0)

    def test_captured_opportunity_and_edit_callbacks_do_not_dispatch_after_withdrawal(self):
        slots_data = self.prepare_availability()
        stale = Shift.objects.select_related('pharmacy').get(pk=self.shift.pk)
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=self.shift.pk)), [self.shift])
        self.assertEqual(self.change().status_code, 200)
        before = set(Notification.objects.values_list('pk', flat=True))
        with mock.patch('celery.app.base.Celery.send_task') as queue, self.captureOnCommitCallbacks(execute=True):
            announce_posted_shift(stale, slots_data, notify_favorite_staff=True)
            announce_availability_matches(stale)
            send_shift_updated_notifications(stale)
        queue.assert_not_called()
        self.assertEqual(set(Notification.objects.values_list('pk', flat=True)), before)
        self.assertEqual(find_availability_matched_shifts(self.worker, Shift.objects.filter(pk=self.shift.pk)), [])

    def test_captured_opportunity_callbacks_do_not_retarget_after_pharmacy_move(self):
        from organizations.proprietor_test_support import verified_publication_proprietor

        slots_data = self.prepare_availability()
        stale = Shift.objects.select_related('pharmacy').get(pk=self.shift.pk)
        owner, destination = make_owner_with_pharmacy('Synthetic destination')
        verified_publication_proprietor(destination, owner)
        destination.state = 'NSW'
        destination.abn_verified = True
        destination.save(update_fields=['state', 'abn_verified'])
        Membership.objects.filter(user=self.worker, pharmacy=self.pharmacy).update(pharmacy=destination)
        Shift.objects.filter(pk=self.shift.pk).update(pharmacy=destination)
        before = set(Notification.objects.values_list('pk', flat=True))
        with mock.patch('celery.app.base.Celery.send_task') as queue, self.captureOnCommitCallbacks(execute=True):
            announce_posted_shift(stale, slots_data, notify_favorite_staff=True)
            announce_availability_matches(stale)
        queue.assert_not_called()
        self.assertEqual(set(Notification.objects.values_list('pk', flat=True)), before)

    def test_reopened_post_can_use_the_existing_opportunity_producers(self):
        slots_data = self.prepare_availability()
        self.assertEqual(self.change().status_code, 200)
        self.assertEqual(self.reopen().status_code, 200)
        # Both callbacks receive an old instance and still use current state.
        with mock.patch('celery.app.base.Celery.send_task') as queue, self.captureOnCommitCallbacks(execute=True):
            announce_posted_shift(self.shift, slots_data, notify_favorite_staff=True)
            announce_availability_matches(self.shift)
        jobs = self.email_jobs(queue)
        self.assertCountEqual([job['template_name'] for job in jobs],
                              ['emails/shift_posted.html', 'emails/shift_availability_match.html'])
        self.assertTrue(Notification.objects.filter(user=self.worker, title='New shift available').exists())
        self.assertTrue(Notification.objects.filter(user=self.worker, title='Shift match found').exists())

    def test_queued_new_opportunity_email_already_refuses_a_now_withdrawn_post(self):
        slots_data = self.prepare_availability()
        with mock.patch('celery.app.base.Celery.send_task') as queue, self.captureOnCommitCallbacks(execute=True):
            announce_posted_shift(self.shift, slots_data, notify_favorite_staff=True)
            announce_availability_matches(self.shift)
        jobs = self.email_jobs(queue)
        self.assertEqual(len(jobs), 2)
        self.assertEqual(self.change().status_code, 200)
        for job in jobs:
            send_email_task.run(**job)
        self.assertEqual(len(mail.outbox), 0)

    def test_manual_and_due_escalation_do_not_reopen_a_withdrawn_post(self):
        self.assertEqual(self.change().status_code, 200)
        Shift.objects.filter(pk=self.shift.pk).update(escalate_to_platform=timezone.now() - timedelta(minutes=1))
        with mock.patch('celery.app.base.Celery.send_task') as queue, self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.owner).post(f'/api/v1/shifts/{self.shift.pk}/escalate/',
                                                   {'target_visibility': 'PLATFORM'}, format='json')
            auto_escalate_due_shifts(timezone.now())
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('Only open posted work', response.data['detail'])
        self.shift.refresh_from_db()
        self.assertEqual(self.shift.visibility, 'LOCUM_CASUAL')
        self.assertIsNotNone(self.shift.withdrawn_at)
        queue.assert_not_called()
