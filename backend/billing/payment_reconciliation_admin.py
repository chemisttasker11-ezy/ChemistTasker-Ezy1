"""Platform support's OTP-admin view of flagged payments."""
from urllib.parse import urlencode

from django import forms
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.http import Http404
from django.shortcuts import redirect
from django.template.response import TemplateResponse
from django.urls import path, reverse
from django.utils import timezone
from django.views.decorators.http import require_http_methods, require_safe

from .cancellation_eligibility import own_booking_payments
from .payment_reconciliation import (
    DECISION_CHOICES, decision_details, decision_details_many, reconciliation_queue, record_decision,
    require_payment_queue_access,
)


REVIEW_STATES = {
    "decision_pending": "Needs a decision",
    "decision_recorded": "Decision recorded",
    "refund_submitted": "Refund submitted, not yet confirmed",
    "refund_confirmed": "Refund confirmed",
    "refund_in_review": "Refund needs review",
    "refund_partially_confirmed": "Part of the payment was refunded",
    "not_flagged": "No longer flagged",
}


def review_label(review, now):
    label = REVIEW_STATES.get(review.state, "Review status unavailable")
    if review.can_record and review.deadline and review.deadline <= now:
        return f"{label} (overdue)"
    return label


class ReviewDecisionForm(forms.Form):
    decision = forms.ChoiceField(label="Decision", choices=(("", "Choose a decision"), *DECISION_CHOICES))
    version = forms.CharField(widget=forms.HiddenInput, max_length=256)

    def __init__(self, *args, allowed_decisions=DECISION_CHOICES, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["decision"].choices = (("", "Choose a decision"), *allowed_decisions)


def queue_context(include_history, page):
    """Only retain the queue's two display controls, never an arbitrary return URL."""
    params = {}
    if include_history:
        params["history"] = "1"
    if page > 1:
        params["page"] = page
    return f"?{urlencode(params)}" if params else ""


def reconciliation_urls(admin_site):
    def url(name, *args):
        return reverse(f"{admin_site.name}:{name}", args=args)

    @require_safe
    def queue(request):
        require_payment_queue_access(request)
        request.current_app = admin_site.name
        include_history = request.GET.get("history") == "1"
        rows = reconciliation_queue(include_history=include_history).exclude(own_booking_payments(request.user))
        page = Paginator(rows, 40).get_page(request.GET.get("page"))
        payments = list(page.object_list)
        details = decision_details_many(payments)
        now = timezone.now()
        suffix = queue_context(include_history, page.number)
        return TemplateResponse(request, "admin/billing/reconciliation_queue.html", {
            **admin_site.each_context(request), "title": "Flagged payments", "page": page,
            "include_history": include_history, "queue_url": url("payment_review_queue"),
            "rows": [(payment, details[payment.pk], review_label(details[payment.pk], now),
                      url("payment_review_detail", payment.pk) + suffix) for payment in payments],
        })

    @require_http_methods(["GET", "HEAD", "POST"])
    def detail(request, payment_id):
        actor = require_payment_queue_access(request, write=request.method == "POST")
        request.current_app = admin_site.name
        payment = reconciliation_queue(include_history=True).exclude(
            own_booking_payments(actor)).filter(pk=payment_id).first()
        if payment is None:
            raise Http404("Flagged payment not found.")
        current = decision_details(payment)
        requested_page = request.GET.get("page", "")
        page = (int(requested_page) if requested_page.isascii() and
                requested_page.isdecimal() and len(requested_page) <= 6 else 1)
        suffix = queue_context(request.GET.get("history") == "1", page)
        detail_url = url("payment_review_detail", payment_id) + suffix
        form = None
        conflict = None
        status = 200
        if request.method == "POST":
            form = ReviewDecisionForm(request.POST)
            if form.is_valid():
                try:
                    record_decision(request, payment_id, form.cleaned_data["version"], form.cleaned_data["decision"])
                except ValidationError as error:
                    conflict = error.messages
                    form = None
                    status = 409
                else:
                    return redirect(detail_url)
            else:
                status = 400
        elif actor.has_perm("billing.change_shiftpayment") and current.can_record:
            form = ReviewDecisionForm(initial={"version": current.version}, allowed_decisions=current.allowed_decisions)
        return TemplateResponse(request, "admin/billing/reconciliation_detail.html", {
            **admin_site.each_context(request), "title": f"Flagged payment #{payment.pk}",
            "payment": payment, "review": current, "form": form,
            "review_status": review_label(current, timezone.now()),
            "refund_status": REVIEW_STATES.get(current.refund_state), "conflict": conflict,
            "detail_url": detail_url,
            "queue_url": url("payment_review_queue") + suffix,
            "payment_url": url("billing_shiftpayment_change", payment.pk),
            "history": [(event, dict(DECISION_CHOICES).get(event.decision, "Decision recorded"))
                        for event in current.history],
        }, status=status)

    return [
        path("reports/flagged-payments/", admin_site.admin_view(queue), name="payment_review_queue"),
        path("reports/flagged-payments/<int:payment_id>/", admin_site.admin_view(detail), name="payment_review_detail"),
    ]
