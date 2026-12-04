"""Invoice API: list, detail, generation from shifts, preview, PDF, email and issue reports."""
from rest_framework import generics, permissions, status
from organizations.models import Pharmacy
from shifts.models import Shift, ShiftSlotAssignment
from memberships.models import Membership
from invoicing.models import Invoice
from notifications.models import Notification
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from worker_finance.permissions import CanAccessFinance
from rest_framework.exceptions import PermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.decorators import api_view, permission_classes
from organizations.access import user_can_manage_pharmacy
from django.shortcuts import get_object_or_404
import json
import logging
from invoicing.services import (
    generate_invoice_from_shifts,
    generate_preview_invoice_lines,
    render_invoice_to_pdf,
)
from notifications.services import notify_users
from django.db import transaction
from django.http import HttpResponse
from invoicing.serializers import InvoiceSerializer
from invoicing.navigation import invoice_action_url
from invoicing.generation_preview import preview_invoice_generation
from invoicing.access import invoice_queryset_for_user
from invoicing.payment_status import record_payment_status_change
from worker_finance.payment_access import lock_payment_actor


logger = logging.getLogger(__name__)


# Invoices
def _can_link_invoice_to_pharmacy(user, pharmacy):
    if user_can_manage_pharmacy(user, pharmacy):
        return True
    if Membership.objects.filter(
        user=user, pharmacy=pharmacy,
        status=Membership.Status.ACCEPTED, is_active=True,
    ).exists():
        return True
    return ShiftSlotAssignment.objects.filter(
        user=user, shift__pharmacy=pharmacy,
    ).exists()


def _invoice_queryset_for_user(user):
    return invoice_queryset_for_user(user)


class InvoiceListView(generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated, CanAccessFinance]
    serializer_class = InvoiceSerializer

    def get_queryset(self):
        return _invoice_queryset_for_user(self.request.user)

    def perform_create(self, serializer):
        pharmacy = serializer.validated_data.get('pharmacy')
        if pharmacy and not _can_link_invoice_to_pharmacy(self.request.user, pharmacy):
            raise PermissionDenied("You cannot link an invoice to this pharmacy.")
        serializer.save(user=self.request.user)


class InvoiceDetailView(generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticated, CanAccessFinance]
    serializer_class = InvoiceSerializer
    lookup_field = 'pk'

    def get_queryset(self):
        return _invoice_queryset_for_user(self.request.user)

    @transaction.atomic
    def perform_update(self, serializer):
        # Authorization has used the visibility queryset. Lock the bare row;
        # SELECT FOR UPDATE cannot safely be added to that DISTINCT queryset.
        from worker_finance.invoice_bridge import lock_cancellation_issuer
        lock_cancellation_issuer(serializer.instance.pk, actor=self.request.user)
        user = lock_payment_actor(self.request.user)
        invoice = get_object_or_404(Invoice.objects.select_for_update(), pk=serializer.instance.pk)
        serializer.instance = invoice
        if not invoice_queryset_for_user(user).filter(pk=invoice.pk).exists():
            raise PermissionDenied('You can no longer update this invoice.')
        previous_status = invoice.status
        requested_fields = set(self.request.data.keys())

        if invoice.user_id == user.id:
            destination = serializer.validated_data.get('pharmacy', invoice.pharmacy)
            if getattr(destination, 'pk', None) != invoice.pharmacy_id:
                raise PermissionDenied("Invoice pharmacy cannot be changed in the legacy editor.")
            if invoice.request_key is not None:
                raise PermissionDenied(
                    "This invoice is managed by the new Invoices & finances workspace. "
                    "Use its Save, Send/Resend and Mark paid actions so revision and delivery history are preserved."
                )
            content_fields = set(serializer.validated_data) - {"status"}
            if content_fields and invoice.deliveries.filter(version=invoice.version).exists():
                # Preserve legacy editing while fencing old queued callbacks.
                # The submitted status keeps its established meaning.
                invoice.version += 1
            invoice = serializer.save()
            record_payment_status_change(invoice=invoice, previous_status=previous_status, actor=user)
            return

        if invoice.request_key is not None:
            raise PermissionDenied(
                "This invoice is managed by the Received invoices workspace. "
                "Use Approve, Request revision or Mark paid there so the decision is bound to the correct revision."
            )

        if requested_fields != {"status"}:
            raise PermissionDenied("Received invoices can only have their payment status updated.")

        next_status = self.request.data.get("status")
        if next_status not in {"sent", "paid"}:
            raise PermissionDenied("Received invoices can only be marked as paid or unpaid.")

        invoice = serializer.save(status=next_status)
        record_payment_status_change(invoice=invoice, previous_status=previous_status, actor=user)

    @transaction.atomic
    def perform_destroy(self, instance):
        instance = get_object_or_404(Invoice.objects.select_for_update(), pk=instance.pk)
        if instance.user_id != self.request.user.id:
            raise PermissionDenied("Only the invoice issuer can delete this invoice.")
        if instance.request_key is not None:
            raise PermissionDenied("Finance-workspace invoices keep their revision history and cannot be deleted through the legacy editor.")
        if instance.deliveries.exclude(status="failed").exists():
            raise PermissionDenied("This invoice has pending or published delivery history and cannot be deleted.")
        instance.delete()


class GenerateInvoiceView(APIView):
    permission_classes = [IsAuthenticated, CanAccessFinance]

    def post(self, request):
        data = request.data

        required = [
            'issuer_abn', 'gst_registered', 'super_rate_snapshot',
            'bank_account_name', 'bsb', 'account_number', 'bill_to_email', 'cc_emails',
        ]
        missing = [f for f in required if f not in data]
        if missing:
            return Response(
                {'error': f"Missing fields: {', '.join(missing)}"},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Parse custom line items
        line_items_raw = data.get('line_items')
        custom_lines = []
        if line_items_raw:
            if isinstance(line_items_raw, str):
                try:
                    custom_lines = json.loads(line_items_raw)
                except ValueError as ex:  # json.JSONDecodeError: the message locates the syntax error in the input
                    return Response({'error': f'Invalid line_items: {ex}'}, status=status.HTTP_400_BAD_REQUEST)
            else:
                custom_lines = line_items_raw

        # Parse shift_ids
        shift_ids_raw = data.get('shift_ids')
        shift_ids = []
        if shift_ids_raw:
            if isinstance(shift_ids_raw, str):
                try:
                    shift_ids = json.loads(shift_ids_raw)
                except ValueError as ex:  # json.JSONDecodeError: the message locates the syntax error in the input
                    return Response({'error': f'Invalid shift_ids: {ex}'}, status=status.HTTP_400_BAD_REQUEST)
            else:
                shift_ids = shift_ids_raw
        else:
            shift_ids = []

        try:
            invoice = generate_invoice_from_shifts(
                user=request.user,
                pharmacy_id=data.get('pharmacy'),
                shift_ids=shift_ids,
                custom_lines=custom_lines,
                external=data.get('external', False),
                billing_data=data,
                due_date=data.get('due_date')
            )
        except DjangoValidationError as exc:
            payload = exc.message_dict if hasattr(exc, "message_dict") else {
                "error": exc.messages[0] if getattr(exc, "messages", None) else str(exc)
            }
            return Response(payload, status=status.HTTP_400_BAD_REQUEST)

        return Response(InvoiceSerializer(invoice).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def preview_generated_invoice(request):
    try:
        return Response(preview_invoice_generation(request.user, request.data))
    except DjangoValidationError as exc:
        payload = exc.message_dict if hasattr(exc, "message_dict") else {"error": exc.messages}
        return Response(payload, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def preview_invoice_lines(request, shift_id):
    try:
        shift = Shift.objects.get(id=shift_id)
    except Shift.DoesNotExist:
        return Response({"error": "Shift not found"}, status=404)

    try:
        line_items = generate_preview_invoice_lines(shift, request.user)
    except DjangoValidationError as exc:
        payload = exc.message_dict if hasattr(exc, "message_dict") else {
            "error": exc.messages[0] if getattr(exc, "messages", None) else str(exc)
        }
        return Response(payload, status=status.HTTP_400_BAD_REQUEST)
    return Response(line_items)


@api_view(['GET'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def invoice_pdf_view(request, invoice_id):
    invoice = get_object_or_404(_invoice_queryset_for_user(request.user), pk=invoice_id)

    pdf_bytes = render_invoice_to_pdf(invoice)
    response = HttpResponse(pdf_bytes, content_type="application/pdf")
    response['Content-Disposition'] = f'inline; filename="invoice_{invoice.id}.pdf"'
    return response


@api_view(['POST'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def send_invoice_email(request, invoice_id):
    from invoicing.tasks import queue_invoice_email, validate_email_payload
    from worker_finance.invoice_bridge import (preparation_failed, reserve_delivery,
        require_cancellation_invoice_access, require_cancellation_invoice_publishable, lock_cancellation_issuer)

    publication = {}
    with transaction.atomic():
        lock_cancellation_issuer(invoice_id, actor=request.user)
        actor = lock_payment_actor(request.user)
        invoice = get_object_or_404(
            Invoice.objects.select_for_update(),
            pk=invoice_id,
            user=request.user,
        )
        require_cancellation_invoice_access(invoice, actor)
        require_cancellation_invoice_publishable(invoice)
        previous = invoice.deliveries.filter(version=invoice.version, purpose='invoice').first()
        retryable_publication = previous is not None and previous.status == "legacy_failed"
        if invoice.status != 'draft' and not retryable_publication:
            return Response(
                {"status": invoice.status, "detail": "This invoice has already been issued."},
                status=status.HTTP_409_CONFLICT,
            )

        to_email = (invoice.bill_to_email or "").strip()
        if not to_email:
            return Response({"detail": "Missing bill_to_email on invoice."}, status=400)

        delivery, created = reserve_delivery(invoice, to_email)
        if not created:
            return Response({
                "status": invoice.status,
                "detail": "This send has already been attempted. Check delivery status before retrying.",
            }, status=status.HTTP_409_CONFLICT)

        cc_list = []
        if invoice.cc_emails:
            cc_list = [e.strip() for e in invoice.cc_emails.split(",") if e.strip()]

        filename = f"invoice_{invoice.id}.pdf"
        full_bill_to_name = f"{(invoice.bill_to_first_name or '').strip()} {(invoice.bill_to_last_name or '').strip()}".strip()
        context = {
            "invoice": {"id": invoice.pk},
            "client_name": (
                (invoice.custom_bill_to_name or "").strip()
                or full_bill_to_name
                or (invoice.pharmacy_name_snapshot or "").strip()
            ),
            "issuer_name": f"{invoice.issuer_first_name} {invoice.issuer_last_name}".strip(),
            "subtotal": str(invoice.subtotal),
            "gst_amount": str(invoice.gst_amount),
            "super_amount": str(invoice.super_amount),
            "total": str(invoice.total),
            "invoice_date": str(invoice.invoice_date),
            "due_date": str(invoice.due_date or ""),
        }

        try:
            email = {
                "subject": f"Invoice #{invoice.id} from ChemistTasker",
                "recipient_list": [to_email],
                "template_name": "emails/invoice_sent.html", "context": context,
                "text_template": None, "cc": cc_list,
                "attachments": [(filename, render_invoice_to_pdf(invoice), "application/pdf")],
            }
            validate_email_payload(delivery.pk, email)
        except Exception:
            preparation_failed(delivery.pk)
            logger.exception("Invoice %s email preparation failed before publication", invoice.pk)
            return Response({"detail": "Email preparation failed. No email was attempted; you can retry."}, status=503)

        def publish_after_commit():
            publication["accepted"] = queue_invoice_email(delivery.pk, email)

        transaction.on_commit(publish_after_commit)

    if publication.get("accepted") is False:
        return Response({
            "detail": "Email queue acceptance is uncertain. Do not resend until delivery status has been checked.",
        }, status=503)
    invoice.refresh_from_db()
    return Response({
        "status": invoice.status,
        "detail": (
            "Invoice email queued for delivery." if publication.get("accepted")
            else "Invoice email will be queued after the transaction commits."
        ),
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def report_invoice_issue(request, invoice_id):
    invoice = get_object_or_404(_invoice_queryset_for_user(request.user), pk=invoice_id)
    if invoice.user_id == request.user.id:
        return Response({"detail": "You cannot report an issue on your own invoice."}, status=400)
    if invoice.request_key is not None:
        raise PermissionDenied(
            "This invoice is managed by the Received invoices workspace. "
            "Use Request revision with a note so the request is attached to the exact invoice revision."
        )

    reporter_name = (
        f"{getattr(request.user, 'first_name', '')} {getattr(request.user, 'last_name', '')}".strip()
        or getattr(request.user, "email", "")
        or "The invoice recipient"
    )
    note = str(request.data.get("message") or "").strip()
    body = f"{reporter_name} reported an issue with invoice #{invoice.id}."
    if note:
        body = f"{body} {note}"

    notify_users(
        [invoice.user_id],
        title=f"Issue reported on invoice #{invoice.id}",
        body=body,
        notification_type=Notification.Type.ALERT,
        action_url=invoice_action_url(invoice, None),
        payload={
            "kind": "invoice_issue",
            "invoice_id": invoice.id,
            "reported_by_user_id": request.user.id,
        },
    )

    return Response({"status": "reported"})
