"""Private agreement versions for current pharmacy managers and the booked worker."""
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.access import user_can_manage_pharmacy
from shifts.agreement_documents import agreement_filename, render_agreement_pdf
from shifts.agreements import agreement_access
from shifts.models import BookingAgreement, Shift


class PrivateAgreementView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response


class BookingAgreementListView(PrivateAgreementView):
    def get(self, request, shift_id):
        shift = get_object_or_404(Shift.objects.select_related('pharmacy'), pk=shift_id)
        rows = BookingAgreement.objects.filter(offer__shift=shift).select_related('offer').prefetch_related('deliveries').order_by('-created_at', '-pk')
        if not request.user.is_active:
            raise NotFound()
        if not user_can_manage_pharmacy(request.user, shift.pharmacy):
            if not shift.offers.filter(user=request.user, engagement_terms_accepted_at__isnull=False).exists():
                raise NotFound()
            rows = rows.filter(offer__user=request.user)
            from shifts.pharmacy_visibility import should_mask_shift_pharmacy
            if should_mask_shift_pharmacy(shift, request.user):
                return Response([])
        result, seen = [], set()
        for row in rows:
            delivery = next((d for d in row.deliveries.all() if d.user_id == request.user.pk), None)
            result.append({'id': str(row.pk), 'offer_id': row.offer_id, 'version': row.version,
                           'worker_name': row.snapshot['terms'].get('worker_name', ''),
                           'created_at': row.created_at.isoformat(), 'current': row.offer_id not in seen,
                           'email_status': delivery.status if delivery else 'not_scheduled'})
            seen.add(row.offer_id)
        return Response(result)


class BookingAgreementPdfView(PrivateAgreementView):
    def get(self, request, pk):
        row = get_object_or_404(BookingAgreement.objects.select_related('offer__shift__pharmacy'), pk=pk)
        if not agreement_access(request.user, row.offer):
            raise NotFound()
        response = HttpResponse(render_agreement_pdf(row), content_type='application/pdf')
        response['Content-Disposition'] = f'attachment; filename="{agreement_filename(row)}"'
        response['X-Agreement-Version'] = row.version
        response['X-Content-Type-Options'] = 'nosniff'
        return response
