"""Decision 59: exercise the assembled identity/booking/M14 contracts.

Only delivery transports are isolated. The domain service ports, notification
policies, booking authority and API routes are the real application bindings.
"""
from unittest.mock import patch

from django.test import TestCase

from client_profile.characterization_support import client_for
from notifications.models import AlertEvent, Notification
from shifts.models import ShiftAccountIntentClosure, ShiftInterest, ShiftSlotAssignment
from shifts.test_agreements import AgreementFixture
from shifts.test_shift_actions_contract import confirm_free_booking
from users.models import AccountLifecycle


class AccountBookingCompositionTests(AgreementFixture, TestCase):
    def setUp(self):
        super().setUp()
        for target in ('celery.app.base.Celery.send_task', 'users.device_sessions.notify_auth_changed',
                       'notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            transport = patch(target)
            transport.start()
            self.addCleanup(transport.stop)

    def request_deletion(self):
        return client_for(self.worker).delete('/api/v1/account/', {
            'reason': 'Private account closure reason', 'pause_offered': True,
        }, format='json')

    def test_real_api_closes_pending_work_and_delivers_current_authorized_receipts(self):
        ShiftInterest.objects.create(shift=self.shift, user=self.worker)
        response = self.request_deletion()
        self.assertEqual(response.status_code, 202, response.data)
        self.assertFalse(response.data['cleanup_pending'])
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, 'DECLINED')
        self.assertFalse(ShiftInterest.objects.filter(shift=self.shift, user=self.worker).exists())
        request = AccountLifecycle.objects.get(user=self.worker)
        self.assertIsNotNone(request.intents_closed_at)
        self.assertEqual(ShiftAccountIntentClosure.objects.filter(request_id=request.request_id).count(), 2)
        events = AlertEvent.objects.filter(kind='account_intent_closed')
        self.assertEqual(events.count(), 4)
        notices = Notification.objects.filter(payload__kind='account_intent_closed')
        self.assertEqual(notices.count(), 4)
        from notifications.delivery_port import authorize_alert_delivery
        for event in events:
            self.assertTrue(authorize_alert_delivery(event))
        for notice in notices:
            self.assertNotIn('Private account closure reason', notice.body)
            self.assertNotIn(self.worker.email, notice.body)
        # Replaying the actual request uses the same durable generation.
        self.assertEqual(self.request_deletion().status_code, 202)
        self.assertEqual(events.count(), 4)
        self.assertEqual(ShiftAccountIntentClosure.objects.count(), 2)

    def test_confirmed_booking_uses_canonical_m8_obligation_and_preserves_assignment(self):
        from shifts.engagement import outside_booking_source
        # The agreement fixture also serves historical internal-roster tests.
        # This journey explicitly accepts a modern posted booking, with the
        # same frozen occurrence and origin fields the canonical builder emits.
        self.terms.update(booking_source=outside_booking_source(self.worker, self.pharmacy),
                          source_visibility=self.shift.visibility,
                          booking_timezone=self.pharmacy.timezone,
                          booking_occurrence_ids=[f'{self.slot.pk}:{self.slot.date}'])
        self.accept()
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        assignment = ShiftSlotAssignment.objects.get(source_offer=self.offer)
        response = self.request_deletion()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'account_bookings_outstanding')
        self.assertEqual(response.data['cancellation_path'], '/dashboard/booking-cancellations')
        self.assertFalse(AccountLifecycle.objects.filter(user=self.worker).exists())
        self.assertFalse(ShiftAccountIntentClosure.objects.exists())
        assignment.refresh_from_db()
        self.assertIsNone(assignment.cover_released_at)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, self.offer.Status.ACCEPTED)
