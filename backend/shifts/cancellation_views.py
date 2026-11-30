"""Private M8 transport. Permission, deadlines and transitions live in services."""
from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.access import user_can_manage_pharmacy
from organizations.models import Pharmacy
from shifts.cancellation_models import BookingCancellation
from shifts.models import ShiftSlotAssignment
from shifts import booking_cancellation as service
from shifts.cancellation_policy import confirmed_outside_assignment, occurrence_financial_facts
from shifts.cancellation_port import cancellation_services


def case_projection(case, actor):
    now = timezone.now()
    pharmacy_actor = bool(case.pharmacy_id and user_can_manage_pharmacy(actor, case.pharmacy))
    beneficiary = actor.pk == case.worker_id if case.snapshot['fee_recipient'] == 'worker' else pharmacy_actor
    return {'id': str(case.pk), 'shift_id': case.shift_id, 'pharmacy_id': case.pharmacy_id,
            'worker_id': case.worker_id, 'kind': case.kind, 'state': case.state, 'reason': case.reason,
            'initiator': case.initiator, 'snapshot': case.snapshot,
            'fee_amount': str(case.fee_amount), 'fee_state': case.fee_state,
            'incident_state': case.incident_state, 'platform_remedy': case.platform_remedy,
            'cancelled_at': case.cancelled_at, 'created_at': case.created_at,
            'response_due_at': case.response_due_at, 'appeal_until': case.appeal_until,
            'support_due_at': case.support_due_at, 'resolution_summary': case.resolution_summary,
            'can_respond': case.kind == 'no_show' and case.state == 'response_due' and actor.pk == case.worker_id
                           and case.response_due_at is not None and now <= case.response_due_at,
            'can_dispute': case.state in ('cancelled', 'disputed', 'response_due'),
            'can_appeal': case.state != 'awaiting_agreement' and case.appeal_until is not None and now <= case.appeal_until,
            'can_request_remedy': pharmacy_actor and case.platform_remedy == 'choice_required',
            'can_invoice': beneficiary and case.cancelled_at is not None and case.fee_amount > 0
                           and case.fee_state == 'assessed' and case.state != 'disputed' and case.invoice_id is None,
            'invoice_id': case.invoice_id if case.invoice_id and case.invoice.user_id == actor.pk else None,
            'can_agree': case.kind == 'mutual' and case.state == 'awaiting_agreement'
                         and actor.pk != case.original_actor_id and
                         ((case.initiator == 'worker' and actor.pk != case.worker_id) or
                          (case.initiator == 'pharmacy' and actor.pk == case.worker_id)),
            'actions': [{'id': action.pk, 'kind': action.kind, 'summary': action.summary,
                         'before': action.before, 'after': action.after,
                         'created_at': action.created_at} for action in case.actions.all()]}


def controlled_pharmacy_ids(actor):
    candidates = Pharmacy.objects.filter(Q(owner__user=actor)
        | Q(admin_assignments__user=actor, admin_assignments__is_active=True)
        | Q(organization__memberships__user=actor)).distinct()
    return [row.pk for row in candidates if user_can_manage_pharmacy(actor, row)]


class PrivateCancellationView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response


class BookingCancellationsView(PrivateCancellationView):
    def get(self, request):
        actor, now = request.user, timezone.now()
        if not actor.is_active:
            raise NotFound()
        pharmacies = controlled_pharmacy_ids(actor)
        cases = BookingCancellation.objects.filter(Q(worker=actor) | Q(pharmacy_id__in=pharmacies)).prefetch_related('actions')
        bookings = ShiftSlotAssignment.objects.filter(Q(user=actor) | Q(shift__pharmacy_id__in=pharmacies),
            cover_released_at__isnull=True, shift__is_roster_container=False,
        ).select_related('slot', 'shift__pharmacy', 'source_offer').order_by('slot_date', 'pk')
        available = []
        occupied = set(cases.filter(occurrences__active=True).values_list('occurrences__original_assignment_id', flat=True))
        for row in bookings:
            if row.pk in occupied or not confirmed_outside_assignment(row):
                continue
            try:
                facts = occurrence_financial_facts(row, now)
                from datetime import datetime
                if datetime.fromisoformat(facts['end_at']) <= now:
                    continue
            except (ValueError, TypeError, serializers.ValidationError):
                continue
            available.append({**facts, 'worker_id': row.user_id, 'pharmacy_id': row.shift.pharmacy_id,
                              'party': 'worker' if row.user_id == actor.pk else 'pharmacy'})
        return Response({'cases': [case_projection(case, actor) for case in cases], 'bookings': available,
                         'reliability': cancellation_services().reliability_summary(actor.pk)})


class PreviewInput(serializers.Serializer):
    assignment_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=200)
    party = serializers.ChoiceField(choices=['worker', 'pharmacy'], required=False)
    kind = serializers.ChoiceField(choices=['cancel', 'mutual', 'no_show'], default='cancel')


class CancellationInput(PreviewInput):
    request_key = serializers.UUIDField()
    preview_token = serializers.CharField(max_length=64)
    reason = serializers.CharField(max_length=2000)


class CancellationPreviewView(PrivateCancellationView):
    def post(self, request, shift_id):
        data = PreviewInput(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(service.cancellation_preview(request.user, shift_id=shift_id, **data.validated_data))


class CancellationCreateView(PrivateCancellationView):
    def post(self, request, shift_id):
        data = CancellationInput(data=request.data)
        data.is_valid(raise_exception=True)
        case = service.request_cancellation(request.user, shift_id=shift_id, **data.validated_data)
        return Response(case_projection(case, request.user), status=201)


class CaseActionInput(serializers.Serializer):
    action = serializers.ChoiceField(choices=['agree', 'decline', 'response', 'dispute', 'appeal', 'refund', 'repost', 'invoice'])
    request_key = serializers.UUIDField()
    message = serializers.CharField(max_length=4000, required=False, default='', allow_blank=True)
    evidence = serializers.CharField(max_length=12000, required=False, default='', allow_blank=True)
    target_visibility = serializers.ChoiceField(choices=['LOCUM_CASUAL', 'OWNER_CHAIN', 'ORG_CHAIN', 'PLATFORM'], required=False)
    notify_matches = serializers.BooleanField(default=False)


class CancellationCaseView(PrivateCancellationView):
    def get(self, request, case_id):
        case = BookingCancellation.objects.select_related('pharmacy').prefetch_related('actions').filter(pk=case_id).first()
        if case is None or not service.case_access(request.user, case):
            raise NotFound()
        return Response(case_projection(case, request.user))

    def post(self, request, case_id):
        data = CaseActionInput(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        action = values['action']
        if action in ('agree', 'decline'):
            case = service.respond_to_mutual(request.user, case_id=case_id, agree=action == 'agree',
                                             request_key=values['request_key'])
        elif action == 'invoice':
            case = service.prepare_cancellation_invoice(request.user, case_id=case_id, request_key=values['request_key'])
        elif action in ('refund', 'repost'):
            case = service.choose_platform_remedy(request.user, case_id=case_id, remedy=action,
                request_key=values['request_key'], target_visibility=values.get('target_visibility'),
                notify_matches=values['notify_matches'])
        else:
            case = service.submit_case_response(request.user, case_id=case_id, kind=action,
                message=values['message'], evidence=values['evidence'], request_key=values['request_key'])
        return Response(case_projection(case, request.user))
