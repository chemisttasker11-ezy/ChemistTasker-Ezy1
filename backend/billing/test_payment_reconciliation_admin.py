from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.test import Client, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from support.models import AdminAction, DomainAction

from .models import ShiftPayment


class PaymentReconciliationAdminTests(TestCase):
    def setUp(self):
        accounts = get_user_model().objects
        self.support = accounts.create_user(email="payment-reviews@example.test", role="OWNER", is_staff=True)
        self.support.user_permissions.add(*Permission.objects.filter(
            content_type__app_label="billing", codename__in=("view_shiftpayment", "change_shiftpayment")))
        self.payer = accounts.create_user(email="payer-private@example.test", role="OWNER")
        values = dict(owner=self.payer, payment_type="fulfillment", payment_method="card",
                      amount_aud=Decimal("50.00"), status="paid")
        opened = datetime(2026, 12, 4, 6, tzinfo=timezone.utc)
        self.flagged = ShiftPayment.objects.create(
            **values, paid_at=opened, reconciliation_required=True, reconciliation_opened_at=opened,
            reconciliation_reason="locked_payroll_period", stripe_payment_intent_id="pi_private_fixture")
        self.ordinary = ShiftPayment.objects.create(**values)
        self.queue = reverse("otpadmin:payment_review_queue")
        self.detail = reverse("otpadmin:payment_review_detail", args=[self.flagged.pk])

    def as_user(self, user, *, otp=True, csrf=False):
        client = Client(enforce_csrf_checks=csrf)
        client.force_login(user, backend="django.contrib.auth.backends.ModelBackend")
        if otp:
            device = TOTPDevice.objects.create(user=user, name="Administration", confirmed=True)
            session = client.session
            session[DEVICE_ID_SESSION_KEY] = device.persistent_id
            session.save()
        return client

    def test_queue_navigation_permissions_and_privacy(self):
        self.assertEqual(self.as_user(self.support, otp=False).get(self.queue).status_code, 302)
        self.assertEqual(self.as_user(self.payer).get(self.queue).status_code, 302)
        client = self.as_user(self.support)
        self.assertContains(client.get(reverse("otpadmin:index")), self.queue)
        response = client.get(self.queue)
        self.assertContains(response, "Reports and reviews")
        self.assertContains(response, f"Payment #{self.flagged.pk}")
        self.assertContains(response, "8 Dec 2026 16:00 AEST")
        self.assertNotContains(response, f"Payment #{self.ordinary.pk}")
        self.assertNotContains(response, self.payer.email)
        self.assertNotContains(client.get(self.detail), "pi_private_fixture")
        self.assertEqual(client.get(reverse("otpadmin:payment_review_detail", args=[self.ordinary.pk])).status_code, 404)
        self.support.user_permissions.clear()
        self.assertEqual(client.get(self.queue).status_code, 403)
        self.assertNotContains(client.get(reverse("otpadmin:index")), self.queue)

    def test_responsive_review_content_preserves_read_only_scope(self):
        self.support.user_permissions.set(Permission.objects.filter(
            content_type__app_label="billing", codename="view_shiftpayment"))
        client = self.as_user(self.support)
        queue = client.get(self.queue, {"history": "1"})
        self.assertContains(queue, 'aria-labelledby="payment-review-caption"')
        self.assertContains(queue, 'payment-review-row-1 payment-review-deadline')
        self.assertContains(queue, "8 Dec 2026 16:00 AEST")
        self.assertContains(queue, self.detail + "?history=1")
        detail = client.get(self.detail, {"history": "1"})
        self.assertContains(detail, "You can review these details but do not have permission to record a decision.")
        self.assertContains(detail, self.queue + "?history=1")
        self.assertNotContains(detail, '<form method="post">')
        self.assertEqual(DomainAction.objects.count(), 0)
        self.assertEqual(AdminAction.objects.count(), 0)

    def test_decision_requires_csrf_and_is_not_a_payment_action(self):
        client = self.as_user(self.support, csrf=True)
        response = client.get(self.detail)
        self.assertContains(response, "It does not issue a refund")
        form = response.context["form"]
        data = {"decision": "REFUND", "version": form.initial["version"]}
        self.assertEqual(client.post(self.detail, data).status_code, 403)
        data["csrfmiddlewaretoken"] = client.cookies["csrftoken"].value
        with patch("billing.payment_events.stripe.Refund.create") as refund:
            self.assertEqual(client.post(self.detail, data).status_code, 302)
            refund.assert_not_called()
        self.assertEqual(client.post(self.detail, data).status_code, 409)
        self.flagged.refresh_from_db()
        self.assertEqual(self.flagged.status, "paid")
        self.assertEqual(self.flagged.stripe_refund_id, "")
        self.assertEqual(self.flagged.refunded_amount_aud, Decimal("0.00"))
        self.assertTrue(self.flagged.reconciliation_required)
        self.assertEqual(DomainAction.objects.filter(category="payment", target_reference=str(self.flagged.pk)).count(), 1)
        self.assertTrue(AdminAction.objects.filter(actor_reference=str(self.support.pk), response_status=302).exists())
        self.assertContains(client.get(self.detail), "Decision recorded")
        self.flagged.reconciliation_required = False
        self.flagged.save(update_fields=["reconciliation_required"])
        self.assertNotContains(client.get(self.queue), f"Payment #{self.flagged.pk}")
        self.assertContains(client.get(self.queue, {"history": "1"}), f"Payment #{self.flagged.pk}")
        self.assertContains(client.get(self.detail), "Recorded decisions")

    def test_review_round_trip_preserves_history_page_without_repeating_a_decision(self):
        ShiftPayment.objects.bulk_create([
            ShiftPayment(owner=self.payer, payment_type="fulfillment", payment_method="card",
                         amount_aud=Decimal("50.00"), status="paid", reconciliation_required=True,
                         reconciliation_reason=self.flagged.reconciliation_reason)
            for _ in range(41)
        ])
        client = self.as_user(self.support, csrf=True)
        current = client.get(self.queue, {"history": "1", "page": "2"})
        self.assertContains(current, "Page 2 of 2")
        payment = current.context["rows"][0][0]
        detail = reverse("otpadmin:payment_review_detail", args=[payment.pk])
        detail_from_queue, return_queue = detail + "?history=1&page=2", self.queue + "?history=1&page=2"
        self.assertEqual(current.context["rows"][0][3], detail_from_queue)

        page = client.get(detail_from_queue)
        self.assertEqual(page.context["queue_url"], return_queue)
        self.assertContains(page, "It does not issue a refund")
        version = page.context["form"].initial["version"]
        payload = {"decision": "REFUND", "version": version,
                   "csrfmiddlewaretoken": client.cookies["csrftoken"].value}
        result = client.post(detail_from_queue, payload)
        self.assertRedirects(result, detail_from_queue)
        conflict = client.post(detail_from_queue, payload)
        self.assertContains(conflict, "Reload current payment details", status_code=409)
        self.assertEqual(conflict.context["detail_url"], detail_from_queue)
        self.assertEqual(conflict.context["queue_url"], return_queue)
        self.assertIsNone(conflict.context["form"])
        self.assertContains(client.get(return_queue), "Page 2 of 2")
        self.assertEqual(DomainAction.objects.filter(category="payment", target_reference=str(payment.pk)).count(), 1)

    def test_view_only_staff_cannot_post_a_decision(self):
        view_permission = Permission.objects.get(content_type__app_label="billing", codename="view_shiftpayment")
        self.support.user_permissions.set([view_permission])
        client = self.as_user(self.support)
        self.assertIsNone(client.get(self.detail).context["form"])
        self.assertEqual(client.post(self.detail, {"decision": "REFUND", "version": "fake"}).status_code, 403)
        self.assertFalse(DomainAction.objects.filter(category="payment").exists())
