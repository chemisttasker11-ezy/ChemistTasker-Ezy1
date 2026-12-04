"""Recipient, transaction and privacy acceptance for rating lifecycle notices."""
from datetime import timedelta
from unittest.mock import patch

from django.db import transaction
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification
from organizations.models import Organization, Pharmacy, PharmacyAdmin
from ratings.events import publish_rating_alert
from ratings.models import Rating, RatingWorkAgain
from ratings.test_api import O2W, W2P, URL, RatingsBase
from shifts.models import ShiftOffer
from users.models import OrganizationMembership


class RatingNotificationTests(RatingsBase):
    def rate_worker(self, *, actor=None, **values):
        return client_for(actor or self.owner).post(URL, {
            'direction': O2W, 'ratee_user': self.worker.pk, 'stars': 4,
            'comment': 'Feedback visible only after opening the review', **values,
        }, format='json')

    def rate_pharmacy(self, **values):
        return client_for(self.worker).post(URL, {
            'direction': W2P, 'ratee_pharmacy': self.pharmacy.pk,
            'stars': 4, 'comment': 'Pharmacy review', **values,
        }, format='json')

    def make_manager(self, *, level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, active=True):
        user = make_user('PHARMACIST')
        assignment = PharmacyAdmin.objects.create(
            user=user, pharmacy=self.pharmacy, admin_level=level, is_active=active,
        )
        return user, assignment

    def test_initial_and_changed_ratings_create_generic_app_only_receipts_once(self):
        AlertPreference.objects.create(user=self.worker, category='ratings', app_enabled=False, email_enabled=True)
        with patch('notifications.alerts.deliver_created_notification') as deliver, \
                patch('notifications.alerts.queue_alert_email') as email:
            with self.captureOnCommitCallbacks(execute=True):
                self.assertEqual(self.rate_worker().status_code, 201)
                event = AlertEvent.objects.get(kind='rating_received')
                self.assertEqual(event.user_id, self.worker.pk)
                self.assertIsNotNone(event.notification_id)
                self.assertEqual(event.email_status, 'skipped')
                deliver.assert_not_called()
            deliver.assert_called_once()
            email.assert_not_called()
        notice = event.notification
        self.assertEqual(notice.action_url, '/dashboard/ratings')
        self.assertEqual(notice.payload, {'kind': 'rating_received', 'category': 'ratings', 'important': False})
        self.assertEqual(notice.body, 'Open ChemistTasker for details.')
        self.assertNotIn('Feedback', notice.body)
        self.assertEqual(self.rate_worker().status_code, 200)
        rating = Rating.objects.get()
        publish_rating_alert(rating, created=True)
        self.assertEqual(AlertEvent.objects.count(), 1)
        self.assertEqual(self.rate_worker(stars=3, comment='Changed private detail').status_code, 200)
        self.assertEqual(self.rate_worker(stars=3, comment='Changed private detail').status_code, 200)
        self.assertEqual(list(AlertEvent.objects.order_by('pk').values_list('kind', flat=True)),
                         ['rating_received', 'rating_updated'])
        self.assertEqual(Notification.objects.filter(type=Notification.Type.ALERT).count(), 2)

    def test_failure_to_persist_notice_rolls_back_rating_and_retry_succeeds(self):
        with patch('notifications.receivers.emit_alert', side_effect=RuntimeError('synthetic durable write failure')):
            with self.assertRaises(RuntimeError):
                self.rate_worker()
        self.assertFalse(Rating.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())
        self.assertEqual(self.rate_worker().status_code, 201)
        self.assertEqual(AlertEvent.objects.filter(kind='rating_received').count(), 1)

    def test_outer_rollback_discards_both_rating_and_receipt_without_transport(self):
        with patch('notifications.alerts.deliver_created_notification') as deliver:
            with self.captureOnCommitCallbacks(execute=True):
                with self.assertRaisesMessage(RuntimeError, 'cancel surrounding work'):
                    with transaction.atomic():
                        self.assertEqual(self.rate_worker().status_code, 201)
                        self.assertTrue(AlertEvent.objects.exists())
                        raise RuntimeError('cancel surrounding work')
            deliver.assert_not_called()
        self.assertFalse(Rating.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_pharmacy_recipients_use_current_capability_and_organization_scope(self):
        manager, _ = self.make_manager()
        comms, _ = self.make_manager(level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        revoked, _ = self.make_manager(active=False)
        inactive, _ = self.make_manager()
        type(inactive).objects.filter(pk=inactive.pk).update(is_active=False)
        organization = Organization.objects.create(name='Scoped rating organization')
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(organization=organization)
        organization_admin, scoped, outside_scope = (make_user('ORG_STAFF') for _ in range(3))
        OrganizationMembership.objects.create(user=organization_admin, organization=organization, role='ORG_ADMIN')
        membership = OrganizationMembership.objects.create(user=scoped, organization=organization, role='REGION_ADMIN')
        membership.pharmacies.add(self.pharmacy)
        OrganizationMembership.objects.create(user=outside_scope, organization=organization, role='REGION_ADMIN')
        self.assertEqual(self.rate_pharmacy().status_code, 201)
        events = AlertEvent.objects.filter(kind='rating_received')
        self.assertEqual(set(events.values_list('user_id', flat=True)),
                         {self.owner.pk, manager.pk, organization_admin.pk, scoped.pk})
        self.assertFalse(events.filter(user__in=[comms, revoked, inactive, outside_scope, self.worker]).exists())
        self.assertEqual(set(events.values_list('action_url', flat=True)),
                         {f'/dashboard/ratings?pharmacy_id={self.pharmacy.pk}'})
        self.assertEqual(set(events.values_list('email_status', flat=True)), {'skipped'})

    def test_worker_receipts_are_account_owned_and_do_not_expose_raw_repeat_answers(self):
        self.assertEqual(self.rate_worker().status_code, 201)
        self.make_posted_assignment(day=timezone.localdate() - timedelta(days=1))
        target = {'target_type': 'worker', 'target_id': self.worker.pk}
        manager = client_for(self.owner)
        prompt = manager.get(URL + 'work-again/', target).json()
        answer = {**target, 'assignment_id': prompt['assignment_id'], 'would_work_again': False}
        self.assertEqual(manager.post(URL + 'work-again/', answer, format='json').status_code, 201)
        response = client_for(self.worker).get(URL + 'received/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Cache-Control'], 'no-store')
        self.assertEqual((response.data['target_type'], response.data['target_id']), ('worker', self.worker.pk))
        self.assertEqual(response.data['summary'],
                         {'average': 4.0, 'count': 1, 'would_work_again_yes': 0, 'would_work_again_no': 1,
                          'reliability': {'qualifying_incidents': 0, 'warning_active': False, 'completed_bookings': 2}})
        self.assertEqual(len(response.data['results']), 1)
        self.assertNotIn('assignment_id', response.data['results'][0])
        self.assertNotIn('would_work_again', response.data['results'][0])
        self.assertNotIn('work_again_responses', response.data['results'][0])
        self.assertEqual(client_for(self.stranger).get(URL + 'received/').data['count'], 0)
        self.assertEqual(client_for(self.stranger).get(URL + 'received/', target).status_code, 400)
        self.assertEqual(client_for().get(URL + 'received/').status_code, 401)

    def test_pharmacy_inbox_reauthorizes_demotion_and_revocation(self):
        self.assertEqual(self.rate_pharmacy().status_code, 201)
        manager, assignment = self.make_manager()
        url = URL + f'received/?pharmacy_id={self.pharmacy.pk}'
        self.assertEqual(client_for(manager).get(url).data['count'], 1)
        self.assertEqual(client_for(self.worker).get(url).status_code, 403)
        for changes in ({'admin_level': PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER},
                        {'admin_level': PharmacyAdmin.AdminLevel.ROSTER_MANAGER, 'is_active': False}):
            with self.subTest(changes=changes):
                PharmacyAdmin.objects.filter(pk=assignment.pk).update(**changes)
                denied = client_for(manager).get(url)
                self.assertEqual(denied.status_code, 403)
                self.assertEqual(denied['Cache-Control'], 'no-store')
                self.assertNotIn('results', denied.data)
        self.assertEqual(client_for(self.owner).get(URL + 'received/?pharmacy_id=0').status_code, 400)
        self.assertEqual(client_for(self.owner).get(URL + 'received/?pharmacy_id=999999').status_code, 403)

    def test_revoked_scoped_manager_receives_no_updates_and_cannot_follow_old_notice(self):
        organization = Organization.objects.create(name='Revoked organization scope')
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(organization=organization)
        manager = make_user('ORG_STAFF')
        membership = OrganizationMembership.objects.create(user=manager, organization=organization, role='REGION_ADMIN')
        membership.pharmacies.add(self.pharmacy)
        self.assertEqual(self.rate_pharmacy().status_code, 201)
        self.assertTrue(AlertEvent.objects.filter(user=manager, kind='rating_received').exists())
        membership.pharmacies.remove(self.pharmacy)
        self.assertEqual(self.rate_pharmacy(stars=2).status_code, 200)
        self.assertFalse(AlertEvent.objects.filter(user=manager, kind='rating_updated').exists())
        response = client_for(manager).get(URL + f'received/?pharmacy_id={self.pharmacy.pk}')
        self.assertEqual(response.status_code, 403)

    def test_repeat_notice_is_generic_idempotent_and_never_new_stars(self):
        self.assertEqual(self.rate_pharmacy().status_code, 201)
        self.make_posted_assignment(day=timezone.localdate() - timedelta(days=1))
        target = {'target_type': 'pharmacy', 'target_id': self.pharmacy.pk}
        worker = client_for(self.worker)
        prompt = worker.get(URL + 'work-again/', target).json()
        answer = {**target, 'assignment_id': prompt['assignment_id'], 'would_work_again': True}
        self.assertEqual(worker.post(URL + 'work-again/', answer, format='json').status_code, 201)
        self.assertEqual(worker.post(URL + 'work-again/', answer, format='json').status_code, 200)
        self.assertEqual(worker.post(URL + 'work-again/', {**answer, 'would_work_again': False}, format='json').status_code, 409)
        event = AlertEvent.objects.get(kind='repeat_feedback_received')
        self.assertEqual(event.user_id, self.owner.pk)
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(event.notification.body, 'Open ChemistTasker for details.')
        self.assertEqual(event.notification.payload,
                         {'kind': 'repeat_feedback_received', 'category': 'ratings', 'important': False})
        self.assertEqual(RatingWorkAgain.objects.count(), 1)
        self.assertEqual(Rating.objects.get().stars, 4)
        self.assertEqual(AlertEvent.objects.count(), 2)

    def test_stale_confirmed_booking_refuses_initial_or_repeat_without_new_notice(self):
        ShiftOffer.objects.filter(pk=self.assignment.source_offer_id).update(status=ShiftOffer.Status.DECLINED)
        self.assertEqual(self.rate_worker().status_code, 403)
        self.assertEqual(self.rate_pharmacy().status_code, 403)
        self.assertFalse(AlertEvent.objects.exists())
        ShiftOffer.objects.filter(pk=self.assignment.source_offer_id).update(status=ShiftOffer.Status.ACCEPTED)
        self.assertEqual(self.rate_worker().status_code, 201)
        repeat = self.make_posted_assignment(day=timezone.localdate() - timedelta(days=1))
        target = {'target_type': 'worker', 'target_id': self.worker.pk}
        manager = client_for(self.owner)
        prompt = manager.get(URL + 'work-again/', target).json()
        ShiftOffer.objects.filter(pk=repeat.source_offer_id).update(status=ShiftOffer.Status.DECLINED)
        result = manager.post(URL + 'work-again/', {
            **target, 'assignment_id': prompt['assignment_id'], 'would_work_again': True,
        }, format='json')
        self.assertEqual(result.status_code, 403)
        self.assertFalse(RatingWorkAgain.objects.exists())
        self.assertEqual(AlertEvent.objects.count(), 1)

    def test_current_manager_capability_controls_rating_edits_prompts_and_reports(self):
        manager, assignment = self.make_manager()
        self.assertEqual(self.rate_worker(actor=manager).status_code, 201)
        PharmacyAdmin.objects.filter(pk=assignment.pk).update(admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        self.assertEqual(self.rate_worker(actor=manager, stars=1).status_code, 403)
        self.assertEqual(client_for(manager).get(URL + 'pending/').data['workers_to_rate'], [])
        self.assertEqual(client_for(manager).get(URL + 'work-again/',
                         {'target_type': 'worker', 'target_id': self.worker.pk}).status_code, 403)
        self.assertEqual(Rating.objects.get().stars, 4)
        self.assertEqual(AlertEvent.objects.count(), 1)
        self.assertEqual(self.rate_pharmacy().status_code, 201)
        pharmacy_rating = Rating.objects.get(direction=W2P)
        self.assertEqual(client_for(manager).post(URL + f'{pharmacy_rating.pk}/report/',
                         {'reason': 'A sufficiently long moderation report'}, format='json').status_code, 403)

    def test_private_worker_block_does_not_create_or_disclose_a_rating_notice(self):
        response = client_for(self.owner).put(
            URL + f'pharmacy-worker-blocks/{self.pharmacy.pk}/{self.worker.pk}/',
            {'blocked': True}, format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(AlertEvent.objects.exists())
        self.assertFalse(Notification.objects.filter(user=self.worker).exists())
        self.assertEqual(client_for(self.worker).get(URL + 'received/').data['count'], 0)

    def test_old_pending_rating_email_is_suppressed(self):
        self.assertEqual(self.rate_worker().status_code, 201)
        event = AlertEvent.objects.get()
        AlertEvent.objects.filter(pk=event.pk).update(email_status='pending')
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
