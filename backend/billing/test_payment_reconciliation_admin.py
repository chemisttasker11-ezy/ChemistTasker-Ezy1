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

    def test_view_only_staff_cannot_post_a_decision(self):
        view_permission = Permission.objects.get(content_type__app_label="billing", codename="view_shiftpayment")
        self.support.user_permissions.set([view_permission])
        client = self.as_user(self.support)
        self.assertIsNone(client.get(self.detail).context["form"])
        self.assertEqual(client.post(self.detail, {"decision": "REFUND", "version": "fake"}).status_code, 403)
        self.assertFalse(DomainAction.objects.filter(category="payment").exists())
