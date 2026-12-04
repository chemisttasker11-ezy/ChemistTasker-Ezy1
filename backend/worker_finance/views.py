"""Authenticated, owner-scoped API. No public receipts or client-supplied totals."""
import hashlib
import logging
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from uuid import UUID
from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction, IntegrityError
from django.db.models import Sum
from django.db import models
from django.http import HttpResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.cache import patch_vary_headers
from django.utils.http import content_disposition_header
from django.views.decorators.cache import never_cache
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from worker_finance.permissions import CanAccessFinance
from worker_finance.payment_access import lock_payment_actor
from worker_finance.cancellation_access import (scope_cancellation_invoices, require_cancellation_invoice_access,
    scope_cancellation_customers, require_cancellation_invoice_publishable, lock_cancellation_issuer,
    received_cancellation_invoice_ids)
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from django.apps import apps
Invoice = apps.get_model('invoicing', 'Invoice')
from .calculations import CalculationError, expense_gst_credit, shift_hours, ZERO
from .models import Customer, CatalogueItem, InvoiceReviewRequest, Expense, Receipt, Delivery, Payment
from .delivery import reserve_delivery, preparation_failed, begin_delivery, delivery_uncertain, finish_delivery
from .delivery_states import PUBLISHED_DELIVERY_STATUSES
from .preview import preview_draft
from .serializers import CustomerSerializer, ItemSerializer, InvoiceInput, ExpenseSerializer, MoneyField
from .services import (
    save_draft, snapshot_lines, calculate, serialize_record, duplicate,
    make_super_document, record_payment, check_version, json_safe,
    invoice_defaults, internal_invoice_sources, internal_invoice_prefill,
    record_revision_state, serialize_revision, serialize_owner_revision, owner_visible_document, legacy_current_visible,
)

logger = logging.getLogger(__name__)


class LookupThrottle(UserRateThrottle):
    rate = '10/min'


class PrivateFinanceMixin:
    """Do not leave bank details, receipts or accounting records in shared caches."""
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response


class OwnedViewSet(PrivateFinanceMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, CanAccessFinance]
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        return self.queryset.filter(owner=self.request.user)

    def perform_create(self, serializer):
        try:
            with transaction.atomic():
                self.request.user = lock_payment_actor(self.request.user)
                serializer.save(owner=self.request.user)
        except IntegrityError as exc:
            raise ValidationError('A record with this identifier already exists.') from exc


    def perform_update(self, serializer):
        try:
            with transaction.atomic():
                self.request.user = lock_payment_actor(self.request.user)
                serializer.instance = get_object_or_404(self.get_queryset().select_for_update(),
                                                        pk=serializer.instance.pk)
                serializer.save()
        except IntegrityError as exc:
            raise ValidationError('A record with this identifier already exists.') from exc


class CustomerViewSet(OwnedViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer

    def get_queryset(self):
        return scope_cancellation_customers(super().get_queryset(), self.request.user)

    @action(detail=True, methods=['post'], throttle_classes=[LookupThrottle])
    def lookup_abn(self, request, pk=None):
        with transaction.atomic():
            request.user = lock_payment_actor(request.user)
            customer = self.get_object()
        if not customer.abn:
            raise ValidationError('Save a valid ABN first.')
        # Reuse the existing ABR checker; do not build a second lookup service.
        from infrastructure.integrations.abr import abn_lookup, _parse_abn_html_fields
        try:
            legal_name, html = abn_lookup(customer.abn)
            parsed = _parse_abn_html_fields(html or '')
        except Exception:
            logger.exception('Finance ABN lookup unavailable')
            return Response({'detail': 'ABR is unavailable. No verification was recorded.'}, status=503)
        if not (legal_name or parsed.get('entity_name')):
            return Response({'detail': 'No matching ABR entity was returned.'}, status=422)
        allowed = ('entity_name', 'entity_type', 'abn_status', 'abn_gst_registered', 'abn_gst_from', 'abn_gst_to')
        result = json_safe({key: parsed.get(key) for key in allowed})
        result['entity_name'] = result.get('entity_name') or legal_name
        # Provider work is outside identity locks. Recheck account and ABN after
        # the wait before persisting a result into a retained financial contact.
        with transaction.atomic():
            request.user = lock_payment_actor(request.user)
            changed = self.get_queryset().filter(pk=customer.pk, abn=customer.abn).update(
                abn_result=result, abn_checked_at=timezone.now())
            if not changed:
                raise ValidationError('The ABN changed during lookup. Run the check again.')
            customer.refresh_from_db()
        return Response(self.get_serializer(customer).data)


class ItemViewSet(OwnedViewSet):
    queryset = CatalogueItem.objects.all()
    serializer_class = ItemSerializer

    @action(detail=False, methods=['post'])
    @transaction.atomic
    def seed(self, request):
        request.user = lock_payment_actor(request.user)
        defaults = [('LABOUR', 'Professional services', 'ProfessionalServices', 'Hours', True),
                    ('TRAVEL', 'Transportation', 'Transportation', 'Kilometres', False),
                    ('STAY', 'Accommodation', 'Accommodation', 'Nights', False),
                    ('SUPER', 'Superannuation contribution', 'Superannuation', 'Lump Sum', False),
                    ('OTHER', 'Other agreed charge', 'Miscellaneous', 'Item', False)]
        with transaction.atomic():
            request.user.__class__.objects.select_for_update().get(pk=request.user.pk)
            for code, name, category, unit, eligible in defaults:
                CatalogueItem.objects.get_or_create(owner=request.user, code=code, defaults={
                    'name': name, 'category': category, 'unit': unit, 'super_eligible': eligible,
                    'unit_price': '0.00', 'tax_code': 'OUT_OF_SCOPE'})
        return Response({'detail': 'Saved starter items. Review prices, GST and super eligibility before use.'})


class PaymentInput(serializers.Serializer):
    request_key = serializers.UUIDField()
    date = serializers.DateField()
    amount = MoneyField(min_value=Decimal('0.01'))
    reference = serializers.CharField(max_length=120, allow_blank=True, default='')
    fund_payment_confirmed = serializers.BooleanField(default=False)


def pdf_response(record, document=None):
    from .documents import render_pdf, render_document_pdf
    serialized = document or serialize_record(record)
    pdf = render_document_pdf(serialized) if document is not None else render_pdf(record)
    response = HttpResponse(pdf, content_type='application/pdf')
    suffix = f'-v{serialized["version"]}' if not serialized.get("is_current", True) else ''
    response['Content-Disposition'] = f'attachment; filename="{serialized["number"]}{suffix}.pdf"'
    response['Cache-Control'] = 'no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    return response


class InvoiceViewSet(PrivateFinanceMixin, viewsets.ViewSet):
    permission_classes = [IsAuthenticated, CanAccessFinance]

    def owned(self, request, pk, lock=False):
        qs = Invoice.objects.select_related('customer', 'user').filter(user=request.user, request_key__isnull=False)
        if lock:
            lock_cancellation_issuer(pk, actor=request.user)
            actor = lock_payment_actor(request.user)
            qs = qs.select_for_update(of=('self',))
        else:
            actor = request.user
        record = get_object_or_404(qs, pk=pk)
        require_cancellation_invoice_access(record, actor)
        return record

    def list(self, request):
        from rest_framework.pagination import PageNumberPagination
        pager = PageNumberPagination()
        records = (Invoice.objects.filter(user=request.user, request_key__isnull=False)
                   .select_related('user', 'customer')
                   .prefetch_related('payments', 'deliveries', 'super_document', 'revisions', 'review_requests__requested_by'))
        records = scope_cancellation_invoices(records, request.user)
        page = pager.paginate_queryset(records, request)
        return pager.get_paginated_response([serialize_record(record) for record in page])

    def retrieve(self, request, pk=None):
        return Response(serialize_record(self.owned(request, pk)))

    @action(detail=True, methods=['get'], url_path=r'revisions/(?P<version>\d+)')
    def revision(self, request, pk=None, version=None):
        record = self.owned(request, pk)
        revision = get_object_or_404(record.revisions.all(), version=int(version))
        return Response(serialize_revision(record, revision))

    @action(detail=True, methods=['get'], url_path=r'revisions/(?P<version>\d+)/pdf')
    def revision_pdf(self, request, pk=None, version=None):
        record = self.owned(request, pk)
        revision = get_object_or_404(record.revisions.all(), version=int(version))
        return pdf_response(record, serialize_revision(record, revision))

    @action(detail=False, methods=['get'], url_path='defaults')
    def defaults(self, request):
        return Response(invoice_defaults(request.user))

    @action(detail=False, methods=['get'], url_path='internal-sources')
    def internal_sources(self, request):
        return Response(internal_invoice_sources(request.user))

    @action(detail=False, methods=['post'], url_path='internal-prefill')
    def internal_prefill(self, request):
        assignment_ids = request.data.get('assignment_ids')
        if not isinstance(assignment_ids, list) or not assignment_ids:
            raise ValidationError({'assignment_ids': 'Choose at least one accepted ABN shift assignment.'})
        return Response(internal_invoice_prefill(request.user, assignment_ids))

    def create(self, request):
        schema = InvoiceInput(data=request.data)
        schema.is_valid(raise_exception=True)
        record = save_draft(request.user, schema.validated_data)
        return Response(serialize_record(record), status=status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        # Full draft input intentionally required: partial nested line replacement
        # is ambiguous and risks accidentally retaining old tax or recipient fields.
        schema = InvoiceInput(data=request.data)
        schema.is_valid(raise_exception=True)
        return Response(serialize_record(save_draft(request.user, schema.validated_data, int(pk))))

    @action(detail=False, methods=['post'])
    def preview(self, request):
        schema = InvoiceInput(data=request.data)
        schema.is_valid(raise_exception=True)
        data = schema.validated_data
        return Response(preview_draft(request.user, data))

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        try:
            key = UUID(str(request.data.get('request_key')))
        except (ValueError, TypeError, AttributeError) as exc:
            raise ValidationError('A UUID request_key is required.') from exc
        return Response(serialize_record(duplicate(request.user, pk, key)), status=201)

    @action(detail=True, methods=['post'], url_path='super-document')
    def super_document(self, request, pk=None):
        return Response(serialize_record(make_super_document(request.user, pk, request.data.get('version'))), status=201)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def issue(self, request, pk=None):
        # Backward-compatible review action. Issuing no longer makes an invoice
        # immutable; Save creates the next audited revision instead.
        record = self.owned(request, pk, lock=True)
        check_version(record, request.data.get('version'))
        require_cancellation_invoice_publishable(record)
        if request.data.get('confirmed') is not True or record.voided_at:
            raise ValidationError('Confirm the reviewed document.')
        if date.fromisoformat(record.payload['invoice_date']) > timezone.localdate():
            raise ValidationError('A future-dated invoice cannot be issued yet.')
        return Response(serialize_record(record))

    @action(detail=True, methods=['post'], url_path='mark-paid')
    def mark_paid(self, request, pk=None):
        with transaction.atomic():
            record = self.owned(request, pk, lock=True)
            version = request.data.get('version')
            if version is not None:
                check_version(record, version)
            if record.voided_at:
                raise ValidationError('A void invoice cannot be marked paid.')
            record = record_payment(record.user, record.pk, {
                'date': timezone.localdate(),
                'fund_payment_confirmed': request.data.get('fund_payment_confirmed') is True,
            }, actor=request.user)
            record.refresh_from_db()
            record_revision_state(record)
        return Response(serialize_record(record))

    @action(detail=True, methods=['post'])
    def payments(self, request, pk=None):
        schema = PaymentInput(data=request.data)
        schema.is_valid(raise_exception=True)
        return Response(serialize_record(record_payment(request.user, pk, schema.validated_data)))

    @action(detail=True, methods=['get'])
    def pdf(self, request, pk=None):
        return pdf_response(self.owned(request, pk))

    @action(detail=True, methods=['post'])
    def send(self, request, pk=None):
        with transaction.atomic():
            record = self.owned(request, pk, lock=True)
            check_version(record, request.data.get('version'))
            require_cancellation_invoice_publishable(record)
            if request.data.get('confirmed') is not True or record.voided_at:
                raise ValidationError('Confirm sending this saved invoice.')
            recipient = record.payload['customer']['email']
            serializers.EmailField().run_validation(recipient)
            delivery, created = reserve_delivery(record, recipient)
            if not created:
                return Response({'detail': 'This send has already been attempted. Check delivery status before retrying.',
                                 'document': serialize_record(record)}, status=200)
        # Persist the attempt before external IO. Never automatically resend after
        # SMTP timeout: acceptance may have occurred even when the response was lost.
        from .documents import render_pdf
        try:
            attachment = render_pdf(record, for_delivery=True)
            number = serialize_record(record)['number']
            message = EmailMessage(subject=f'{number} from {record.payload["issuer_name"]}',
                                   body=f'Please find attached {number}.\nPayment instructions are in the document.',
                                   to=[recipient], reply_to=[request.user.email],
                                   connection=get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 30) or 30))
            message.attach(f'{number}.pdf', attachment, 'application/pdf')
            message.message()
        except Exception:
            preparation_failed(delivery.pk)
            logger.exception('Finance email preparation failed')
            return Response({'detail': 'Email preparation failed. No email was attempted.'}, status=503)
        try:
            claimed, _published_now = begin_delivery(delivery.pk)
        except RuntimeError:
            # The durable claim refuses an enclosing transaction before SMTP.
            preparation_failed(delivery.pk)
            logger.exception('Finance send requires a committed delivery reservation')
            return Response({'detail': 'Email preparation could not commit. No email was attempted; you can retry.'}, status=503)
        if not claimed:
            record.refresh_from_db()
            require_cancellation_invoice_access(record, request.user)
            return Response({'detail': 'This send is no longer available. Reload the document.',
                             'document': serialize_record(record)}, status=409)
        try:
            accepted = message.send(fail_silently=False)
            if accepted != 1:
                raise RuntimeError('Mail backend did not confirm acceptance')
            if not finish_delivery(delivery.pk):
                raise RuntimeError('Invoice delivery completion was not recorded')
        except Exception:
            logger.exception('Finance email acceptance is uncertain')
            try:
                delivery_uncertain(delivery.pk)
            except Exception:
                logger.exception('Could not record finance email outcome; committed send claim remains blocked')
            return Response({'detail': 'Email acceptance is uncertain. Do not resend until checked with your mail provider.'}, status=503)
        record.refresh_from_db()
        require_cancellation_invoice_access(record, request.user)
        return Response({'detail': 'Accepted by the email provider; inbox delivery is not guaranteed.',
                         'document': serialize_record(record)})


class ReceivedInvoiceViewSet(PrivateFinanceMixin, viewsets.ViewSet):
    """Owner/admin view of internal invoices sent by workers."""

    permission_classes = [IsAuthenticated, CanAccessFinance]

    def _managed_pharmacies(self, user):
        # Local import avoids a module import cycle while reusing the same
        # pharmacy object-level authorization boundary as roster/shift tools.
        from organizations.access import managed_pharmacies as managed_pharmacies_for

        return managed_pharmacies_for(user)

    def queryset(self, request):
        managed = self._managed_pharmacies(request.user)
        return (
            Invoice.objects.filter(models.Q(source='internal', pharmacy__in=managed)
                                   | models.Q(pk__in=received_cancellation_invoice_ids(request.user)),
                                   request_key__isnull=False)
            .filter(
                models.Q(deliveries__purpose='invoice', deliveries__status__in=PUBLISHED_DELIVERY_STATUSES)
                | models.Q(status='sent')
                | ~models.Q(review_status='NONE')
                | models.Q(legacy_snapshot=True, version=1, status__in=['sent', 'paid'])
            )
            .select_related('customer', 'user')
            .prefetch_related('payments', 'deliveries', 'revisions', 'review_requests__requested_by')
            .distinct()
        )

    def _get(self, request, pk, lock=False):
        if lock:
            lock_cancellation_issuer(pk, actor=request.user)
            request.user = lock_payment_actor(request.user)
        allowed = self.queryset(request).filter(pk=pk).values_list('pk', flat=True).first()
        if allowed is None:
            raise Http404
        qs = Invoice.objects.select_related('customer', 'user')
        if lock:
            qs = qs.select_for_update(of=('self',))
        record = get_object_or_404(qs, pk=allowed)
        require_cancellation_invoice_access(record, request.user)
        return record

    @staticmethod
    def _require_current_delivered(record):
        delivered = record.deliveries.filter(
            purpose='invoice',
            version=record.version,
            status__in=PUBLISHED_DELIVERY_STATUSES,
        ).exists()
        current_visible = (
            delivered
            or record.status == 'sent'
            or record.review_status != 'NONE'
            or legacy_current_visible(record)
        )
        if not current_visible:
            raise ValidationError({
                'version': (
                    'The contractor has a newer saved revision that has not been sent yet. '
                    'Review actions remain attached to the last delivered revision until the new version is sent.'
                )
            })

    def list(self, request):
        from rest_framework.pagination import PageNumberPagination
        pager = PageNumberPagination()
        page = pager.paginate_queryset(self.queryset(request), request)
        documents = [owner_visible_document(record) for record in page]
        return pager.get_paginated_response([document for document in documents if document is not None])

    def retrieve(self, request, pk=None):
        record = self._get(request, pk)
        document = owner_visible_document(record)
        if document is None:
            raise Http404
        return Response(document)

    @action(detail=True, methods=['get'])
    def pdf(self, request, pk=None):
        record = self._get(request, pk)
        document = owner_visible_document(record)
        if document is None:
            raise Http404
        return pdf_response(record, document if document.get('version') != record.version else None)

    @action(detail=True, methods=['get'], url_path=r'revisions/(?P<version>\d+)')
    def revision(self, request, pk=None, version=None):
        record = self._get(request, pk)
        revision = get_object_or_404(record.revisions.all(), version=int(version))
        delivered = record.deliveries.filter(
            purpose='invoice',
            version=revision.version,
            status__in=PUBLISHED_DELIVERY_STATUSES,
        ).exists()
        if not delivered:
            visible = owner_visible_document(record)
            if visible is None or visible.get('version') != revision.version:
                raise Http404
        return Response(serialize_owner_revision(record, revision))

    @action(detail=True, methods=['get'], url_path=r'revisions/(?P<version>\d+)/pdf')
    def revision_pdf(self, request, pk=None, version=None):
        record = self._get(request, pk)
        revision = get_object_or_404(record.revisions.all(), version=int(version))
        delivered = record.deliveries.filter(
            purpose='invoice',
            version=revision.version,
            status__in=PUBLISHED_DELIVERY_STATUSES,
        ).exists()
        if not delivered and not (legacy_current_visible(record) and revision.version == record.version):
            raise Http404
        return pdf_response(record, serialize_owner_revision(record, revision))

    @action(detail=True, methods=['post'], url_path='request-revision')
    def request_revision(self, request, pk=None):
        from notifications.services import notify_users

        note = str(request.data.get('note') or '').strip()
        if not note:
            raise ValidationError({'note': 'Add a note explaining what needs to be revised.'})
        if len(note) > 3000:
            raise ValidationError({'note': 'Revision notes are limited to 3000 characters.'})
        with transaction.atomic():
            record = self._get(request, pk, lock=True)
            self._require_current_delivered(record)
            check_version(record, request.data.get('version'))
            InvoiceReviewRequest.objects.create(
                invoice=record,
                requested_by=request.user,
                requested_version=record.version,
                note=note,
            )
            record.review_status = 'REVISION_REQUESTED'
            record.last_review_note = note
            record.last_reviewed_at = timezone.now()
            record.save(update_fields=['review_status', 'last_review_note', 'last_reviewed_at', 'updated_at'])
            record_revision_state(record)
            notify_users(
                [record.user_id], notification_type='alert', deliver=False,
                title=f'Revision requested for INV-{record.pk:06d}',
                body=note,
                action_url='/dashboard/invoices',
                payload={
                    'kind': 'invoice_revision_requested',
                    'finance_invoice_id': record.id,
                    'invoice_id': record.pk,
                    'requested_version': record.version,
                },
            )
        return Response(owner_visible_document(record))

    @action(detail=True, methods=['post'], url_path='approve-payment')
    def approve_payment(self, request, pk=None):
        from notifications.services import notify_users

        note = str(request.data.get('note') or '').strip()
        if len(note) > 3000:
            raise ValidationError({'note': 'Notes are limited to 3000 characters.'})
        with transaction.atomic():
            record = self._get(request, pk, lock=True)
            require_cancellation_invoice_publishable(record)
            self._require_current_delivered(record)
            check_version(record, request.data.get('version'))
            record.review_status = 'APPROVED_FOR_PAYMENT'
            record.last_review_note = note
            record.last_reviewed_at = timezone.now()
            record.save(update_fields=['review_status', 'last_review_note', 'last_reviewed_at', 'updated_at'])
            InvoiceReviewRequest.objects.filter(invoice=record, resolved_at__isnull=True).update(
                resolved_at=timezone.now(),
                resolved_by_version=record.version,
            )
            record_revision_state(record)
            notify_users(
                [record.user_id], notification_type='alert', deliver=False,
                title=f'Invoice INV-{record.pk:06d} approved for payment',
                body=note or 'The pharmacy approved this invoice for payment.',
                action_url='/dashboard/invoices',
                payload={
                    'kind': 'invoice_approved_for_payment',
                    'finance_invoice_id': record.id,
                    'invoice_id': record.pk,
                    'version': record.version,
                },
            )
        return Response(owner_visible_document(record))

    @action(detail=True, methods=['post'], url_path='mark-paid')
    def mark_paid(self, request, pk=None):
        note = str(request.data.get('note') or '').strip()
        if len(note) > 3000:
            raise ValidationError({'note': 'Notes are limited to 3000 characters.'})
        with transaction.atomic():
            record = self._get(request, pk, lock=True)
            self._require_current_delivered(record)
            check_version(record, request.data.get('version'))
            record.review_status = 'APPROVED_FOR_PAYMENT'
            record.last_review_note = note
            record.last_reviewed_at = timezone.now()
            record.save(update_fields=['review_status', 'last_review_note', 'last_reviewed_at', 'updated_at'])
            InvoiceReviewRequest.objects.filter(invoice=record, resolved_at__isnull=True).update(
                resolved_at=timezone.now(),
                resolved_by_version=record.version,
            )
            record = record_payment(record.user, record.pk, {
                'date': timezone.localdate(),
                'fund_payment_confirmed': request.data.get('fund_payment_confirmed') is True,
            }, actor=request.user)
            record_revision_state(record)
        return Response(owner_visible_document(record))


class ExpenseViewSet(OwnedViewSet):
    queryset = Expense.objects.filter(archived_at__isnull=True)
    serializer_class = ExpenseSerializer

    def create(self, request, *args, **kwargs):
        schema = self.get_serializer(data=request.data)
        schema.is_valid(raise_exception=True)
        with transaction.atomic():
            request.user = lock_payment_actor(request.user)
            previous = Expense.objects.filter(owner=request.user, request_key=schema.validated_data['request_key']).first()
            if previous:
                return Response(self.get_serializer(previous).data)
            expense = schema.save(owner=request.user, version=1)
        return Response(self.get_serializer(expense).data, status=201)

    def partial_update(self, request, *args, **kwargs):
        with transaction.atomic():
            request.user = lock_payment_actor(request.user)
            expense = get_object_or_404(Expense.objects.select_for_update(), pk=kwargs['pk'], owner=request.user)
            check_version(expense, request.data.get('version'))
            if str(request.data.get('request_key', expense.request_key)) != str(expense.request_key):
                raise ValidationError('The expense request key cannot change.')
            schema = self.get_serializer(expense, data=request.data, partial=True)
            schema.is_valid(raise_exception=True)
            schema.save(version=expense.version + 1)
        return Response(schema.data)

    @action(detail=True, methods=['post'])
    def receipts(self, request, pk=None):
        expense = self.get_object()
        upload = request.FILES.get('file')
        if not upload or not 0 < upload.size <= 5 * 1024 * 1024:
            raise ValidationError('Choose a PDF, PNG or JPEG receipt of at most 5 MB.')
        content = upload.read(5 * 1024 * 1024 + 1)
        if len(content) > 5 * 1024 * 1024:
            raise ValidationError('Receipt is too large.')
        types = [(b'%PDF-', 'application/pdf', '.pdf'), (b'\x89PNG\r\n\x1a\n', 'image/png', '.png'),
                 (b'\xff\xd8\xff', 'image/jpeg', '.jpg')]
        match = next((entry for entry in types if content.startswith(entry[0])), None)
        if not match:
            raise ValidationError('The file signature is not a supported receipt type.')
        digest = hashlib.sha256(content).hexdigest()
        with transaction.atomic():
            request.user = lock_payment_actor(request.user)
            previous = Receipt.objects.filter(expense__owner=request.user, sha256=digest).first()
            if previous:
                raise ValidationError(f'This receipt is already attached to expense #{previous.expense_id}.')
            total = Receipt.objects.filter(expense__owner=request.user).aggregate(value=Sum('size'))['value'] or 0
            if total + len(content) > 50 * 1024 * 1024:
                raise ValidationError('The 50 MB receipt allowance is full. Contact support for private-storage expansion.')
            filename = Path(upload.name.replace('\\', '/')).stem[:100]
            filename = ''.join(ch for ch in filename if ch.isalnum() or ch in ' -_') or 'receipt'
            Receipt.objects.create(expense=expense, filename=filename + match[2], media_type=match[1],
                                   size=len(content), sha256=digest, content=content)
        return Response(self.get_serializer(expense).data, status=201)


@never_cache
@api_view(['GET'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def receipt_download(request, pk):
    receipt = get_object_or_404(Receipt, pk=pk, expense__owner=request.user)
    # media_type was set from the file's sniffed signature at upload, never from the client.
    response = HttpResponse(bytes(receipt.content), content_type=receipt.media_type)
    response['Content-Disposition'] = content_disposition_header(True, receipt.filename)
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    return response


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def calculate_hours(request):
    try:
        start = datetime.fromisoformat(str(request.data.get('start')))
        end = datetime.fromisoformat(str(request.data.get('end')))
        hours = shift_hours(start, end, request.data.get('break_minutes', 0))
    except CalculationError as exc:
        raise ValidationError(exc.public_detail) from None
    except (ValueError, TypeError):
        raise ValidationError('Supply valid ISO start and end times and an unpaid break in minutes.') from None
    return Response({'hours': str(hours)})


@never_cache
@api_view(['GET'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def bas_worksheet(request):
    try:
        start, end = (date.fromisoformat(request.query_params[key]) for key in ('start', 'end'))
    except (ValueError, KeyError) as exc:
        raise ValidationError('Supply ISO start and end dates.') from exc
    basis = request.query_params.get('basis', 'cash')
    if end < start or (end - start).days > 366 or basis not in ('cash', 'accrual'):
        raise ValidationError('Choose cash/accrual and a period of at most 366 days.')
    records = Invoice.objects.filter(
        user=request.user,
        request_key__isnull=False,
        kind='invoice',
        voided_at__isnull=True,
    )
    records = scope_cancellation_invoices(records, request.user)
    sales = gst = credit = ZERO
    if basis == 'cash':
        totals = Payment.objects.filter(invoice__in=records, date__range=(start, end)).aggregate(sales=Sum('sales'), gst=Sum('gst'))
        sales, gst = totals['sales'] or ZERO, totals['gst'] or ZERO
    else:
        for record in records.filter(status__in=['sent', 'paid'], invoice_date__range=(start, end)):
            sales += Decimal(record.calculation['sales_gross'])
            gst += Decimal(record.calculation['gst'])
    expenses = Expense.objects.filter(owner=request.user, archived_at__isnull=True)
    expenses = expenses.filter(**{f'{"paid_on" if basis == "cash" else "incurred_on"}__range': (start, end)})
    review = []
    for expense in expenses:
        credit += expense_gst_credit(amount=expense.amount, gst_amount=expense.gst_amount,
                                     business_use_percent=expense.business_use_percent, tax_code=expense.tax_code,
                                     evidence_confirmed=expense.evidence_confirmed, gst_registered=expense.gst_registered)
        if expense.tax_code == 'GST' and expense.amount > Decimal('82.50') and not expense.evidence_confirmed:
            review.append(expense.pk)
    legacy = Invoice.objects.filter(user=request.user, request_key__isnull=True).count()
    response = Response({'start': start, 'end': end, 'basis': basis, 'G1': str(sales), '1A': str(gst), '1B': str(credit),
                     'estimated_gst_net': str(gst - credit), 'expenses_needing_evidence': review,
                     'excluded_legacy_invoice_count': legacy, 'lodgement_ready': False,
                     'warnings': ['GST worksheet only, not a complete BAS or tax advice.',
                                  'Only issued workspace invoices and recorded expenses/payments are included.',
                                  'Legacy invoices, bank feeds, credit notes, prepayments, PAYG, WET, LCT and adjustments are not included.',
                                  'Review GST registration dates, tax coding, evidence and business-use allocation with your adviser.',
                                  'Cash-basis expenses currently require one full-payment date; partial supplier payments need manual review.']})
    patch_vary_headers(response, ('Authorization', 'Cookie'))
    return response
