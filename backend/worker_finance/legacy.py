"""Preserve legacy invoices; prevent legacy editors from changing managed snapshots.

These routes precede the old client-profile include. Authentication and object
permissions are performed by the selected DRF view, not by the routing lookup.
The delegates preserve DRF's CSRF exemption at the outer URL callback; session
CSRF enforcement remains the responsibility of the selected DRF authenticator.
"""
from worker_finance.permissions import CanAccessFinance
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.cache import never_cache
from django.apps import apps
from .views import pdf_response
from .cancellation_access import require_cancellation_invoice_access, require_cancellation_invoice_publishable

Invoice = apps.get_model('invoicing', 'Invoice')


@never_cache
@api_view(['GET', 'PATCH', 'PUT', 'DELETE', 'POST'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def managed_legacy(request, invoice_id, operation='detail'):
    record = get_object_or_404(Invoice, pk=invoice_id, user=request.user, request_key__isnull=False)
    require_cancellation_invoice_access(record, request.user)
    if operation == 'send':
        require_cancellation_invoice_publishable(record)
    if operation == 'pdf' and request.method == 'GET':
        return pdf_response(record)
    return Response({'detail': 'This invoice belongs to the finance workspace. Open it there to preserve its tax and payment history.',
                     'finance_record_id': record.pk}, status=409)


@csrf_exempt
def detail(request, pk):
    if Invoice.objects.filter(pk=pk, request_key__isnull=False).exists():
        return managed_legacy(request, invoice_id=pk)
    from invoicing.views import InvoiceDetailView
    return InvoiceDetailView.as_view()(request, pk=pk)


@csrf_exempt
def pdf(request, invoice_id):
    if Invoice.objects.filter(pk=invoice_id, request_key__isnull=False).exists():
        return managed_legacy(request, invoice_id=invoice_id, operation='pdf')
    from invoicing.views import invoice_pdf_view
    return invoice_pdf_view(request, invoice_id=invoice_id)


@csrf_exempt
def send(request, invoice_id):
    if Invoice.objects.filter(pk=invoice_id, request_key__isnull=False).exists():
        return managed_legacy(request, invoice_id=invoice_id, operation='send')
    from invoicing.views import send_invoice_email
    return send_invoice_email(request, invoice_id=invoice_id)
