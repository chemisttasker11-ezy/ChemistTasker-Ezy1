"""Payment confirmations retain independent worker, other-candidate and owner delivery attempts."""
from datetime import date, time, timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user, make_verified_pharmacist
from notifications.models import Notification
from shifts.emails import send_shift_payment_finalized_notifications
from shifts.models import Shift, ShiftOffer, ShiftInterest, ShiftSlot


class PaymentNotificationIsolationTests(TestCase):
    def setUp(self):
        # Preserve the original delivery contracts for installations using the
        # legacy notifier. Catalogue delivery is tested with its real receiver below.
        from shifts.events import booking_alert
        from notifications.receivers import receive_booking_alert
        uid = 'notifications.booking_alert'
        self.assertTrue(booking_alert.disconnect(dispatch_uid=uid))
        self.addCleanup(booking_alert.connect, receive_booking_alert, dispatch_uid=uid, weak=False)
        self.owner, pharmacy = make_owner_with_pharmacy("Payment notices")
        self.shift = Shift.objects.create(pharmacy=pharmacy, created_by=self.owner, role_needed="PHARMACIST",
                                          employment_type="LOCUM", single_user_only=False)
        self.offers = []
        for i in range(2):
            slot = ShiftSlot.objects.create(shift=self.shift, date=date.today() + timedelta(days=14+i),
                                            start_time=time(9), end_time=time(17), rate="70.00")
            self.offers.append(ShiftOffer.objects.create(shift=self.shift, slot=slot, user=make_verified_pharmacist(),
                                                        status=ShiftOffer.Status.ACCEPTED))
        self.other = make_user("PHARMACIST")
        ShiftInterest.objects.create(shift=self.shift, slot=self.offers[0].slot, user=self.other)

    def send(self):
        send_shift_payment_finalized_notifications(shift=self.shift, offers=self.offers, paid_by=self.owner,
                                                   payment_method="stripe")

    def test_socket_outage_preserves_all_email_attempts_and_notification_rows(self):
        with mock.patch("notifications.services._broadcast", side_effect=RuntimeError("socket offline")), mock.patch(
            "notifications.services._send_expo_push",
        ), mock.patch("shifts.emails.async_task") as email:
            self.send()
        self.assertEqual(email.call_count, 4)
        self.assertEqual(Notification.objects.count(), 4)

    def test_first_worker_queue_failure_does_not_suppress_other_worker_candidate_or_owner(self):
        def enqueue(*args, **kwargs):
            if kwargs["recipient_list"] == [self.offers[0].user.email]:
                raise RuntimeError("queue offline")
        with mock.patch("notifications.services._broadcast"), mock.patch("notifications.services._send_expo_push"), mock.patch(
            "shifts.emails.async_task", side_effect=enqueue,
        ) as email:
            self.send()
        self.assertEqual(email.call_count, 4)
        self.assertEqual(Notification.objects.count(), 4)
        self.assertEqual({c.kwargs["recipient_list"][0] for c in email.call_args_list},
                         {self.owner.email, self.other.email, *(o.user.email for o in self.offers)})

    def test_other_candidate_queue_failure_does_not_suppress_owner(self):
        def enqueue(*args, **kwargs):
            if kwargs["recipient_list"] == [self.other.email]:
                raise RuntimeError("queue offline")
        with mock.patch("notifications.services._broadcast"), mock.patch("notifications.services._send_expo_push"), mock.patch(
            "shifts.emails.async_task", side_effect=enqueue,
        ) as email:
            self.send()
        self.assertEqual(email.call_count, 4)
        self.assertEqual(email.call_args.kwargs["recipient_list"], [self.owner.email])

    def test_success_preserves_recipients_templates_and_payment_labels(self):
        with mock.patch("notifications.services._broadcast"), mock.patch("notifications.services._send_expo_push"), mock.patch(
            "shifts.emails.async_task",
        ) as email:
            self.send()
        self.assertEqual([c.kwargs["template_name"] for c in email.call_args_list], [
            "emails/shift_payment_finalized_worker.html", "emails/shift_payment_finalized_worker.html",
            "emails/shift_not_selected_after_payment.html", "emails/shift_payment_finalized_owner.html",
        ])
        self.assertEqual(email.call_args.kwargs["context"]["payment_method"], "Stripe")
        self.assertTrue(all(c.kwargs["suppress_auto_notification"] for c in email.call_args_list))

    def test_free_checkout_keeps_real_assignments_and_all_message_attempts_during_outage(self):
        from shifts.models import ShiftSlotAssignment
        ShiftOffer.objects.filter(pk__in=[o.pk for o in self.offers]).update(
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
        )
        def enqueue(*args, **kwargs):
            if kwargs["recipient_list"] == [self.offers[0].user.email]:
                raise RuntimeError("queue offline")
        with mock.patch("billing.views.get_billing_state_for_account", return_value="PRE_LIVE"), mock.patch(
            "shifts.finalize.get_locked_rate_for_slot", return_value=(Decimal("70.00"), {}),
        ), mock.patch("notifications.services._broadcast", side_effect=RuntimeError("socket offline")), mock.patch(
            "notifications.services._send_expo_push",
        ), mock.patch("shifts.emails.async_task", side_effect=enqueue) as email, mock.patch(
            "billing.stripe_support.stripe.checkout.Session.create",
        ) as stripe, self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.owner).post(
                f"/api/v1/billing/charge-fulfillment/{self.shift.pk}/",
                {"offer_ids": [o.pk for o in self.offers]}, format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["finalized_offers"], 2)
        self.assertEqual(ShiftSlotAssignment.objects.filter(source_offer__in=self.offers).count(), 2)
        self.assertEqual(ShiftOffer.objects.filter(pk__in=[o.pk for o in self.offers], status=ShiftOffer.Status.ACCEPTED).count(), 2)
        self.assertEqual(email.call_count, 4)
        self.assertEqual(Notification.objects.count(), 4)
        stripe.assert_not_called()


class CataloguePaymentNotificationIsolationTests(TestCase):
    def test_free_checkout_survives_socket_and_individual_email_failure_without_duplicate_messages(self):
        from notifications.models import AlertEvent
        from shifts.models import ShiftSlotAssignment

        owner, pharmacy = make_owner_with_pharmacy("Catalogue payment notices")
        shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed="PHARMACIST",
                                     employment_type="LOCUM", visibility="LOCUM_CASUAL", single_user_only=False)
        workers = [make_verified_pharmacist(), make_verified_pharmacist()]
        offers = []
        for i, worker in enumerate(workers):
            slot = ShiftSlot.objects.create(shift=shift, date=date.today() + timedelta(days=14+i),
                                            start_time=time(9), end_time=time(17), rate="70.00")
            offers.append(ShiftOffer.objects.create(shift=shift, slot=slot, user=worker,
                                                   status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT))
        other = make_user("PHARMACIST")
        ShiftInterest.objects.create(shift=shift, slot=offers[0].slot, user=other)

        def enqueue(event_id):
            if AlertEvent.objects.get(pk=event_id).user_id in (workers[0].pk, other.pk):
                raise RuntimeError("queue offline")

        with mock.patch("billing.views.get_billing_state_for_account", return_value="PRE_LIVE"), \
                mock.patch("shifts.finalize.get_locked_rate_for_slot", return_value=(Decimal("70.00"), {})), \
                mock.patch("notifications.alerts.deliver_created_notification", side_effect=RuntimeError("socket offline")), \
                mock.patch("notifications.alerts.queue_alert_email", side_effect=enqueue) as queued, \
                mock.patch("shifts.emails.async_task") as legacy, \
                mock.patch("billing.stripe_support.stripe.checkout.Session.create") as stripe, \
                self.captureOnCommitCallbacks(execute=True):
            response = client_for(owner).post(f"/api/v1/billing/charge-fulfillment/{shift.pk}/",
                                              {"offer_ids": [offer.pk for offer in offers]}, format="json")
            self.assertFalse(AlertEvent.objects.exists())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["finalized_offers"], 2)
        self.assertEqual(ShiftSlotAssignment.objects.filter(source_offer__in=offers).count(), 2)
        events = AlertEvent.objects.filter(kind__in=("booking_confirmed", "application_not_selected"))
        self.assertCountEqual(events.values_list('user_id', 'kind'), [
            (owner.pk, 'booking_confirmed'), (owner.pk, 'booking_confirmed'),
            (workers[0].pk, 'booking_confirmed'), (workers[1].pk, 'booking_confirmed'),
            (other.pk, 'application_not_selected'),
        ])
        self.assertCountEqual([c.args[0] for c in queued.call_args_list], list(events.values_list('pk', flat=True)))
        self.assertEqual(events.filter(notification__isnull=False, email_status='pending').count(), 5)
        legacy.assert_not_called()
        stripe.assert_not_called()
