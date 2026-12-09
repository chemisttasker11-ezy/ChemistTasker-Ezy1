"""Private M8 transport. Permission, deadlines and transitions live in services."""
from django.db.models import Q
from django.contrib.auth import get_user_model
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.access import user_can_manage_pharmacy
from organizations.models import Pharmacy
from shifts.cancellation_models import BookingCancellation, is_payer_remedy_action
from shifts.models import ShiftSlotAssignment
from shifts import booking_cancellation as service
from shifts.cancellation_policy import cancellable_posted_assignment, occurrence_financial_facts
from shifts.cancellation_port import cancellation_services


def _refund_payment_id(facts):
    refund = facts.get('platform_refund')
    return refund.get('payment_id') if isinstance(refund, dict) else None


def case_projection(case, actor):
    from shifts.cancellation_replacements import remaining_work_context, replacement_projection
    from shifts.cancellation_referrals import referral_link, _replacement_fills_all_occurrences
    from shifts.escalation import allowed_tiers, COMMUNITY_LEVELS, PUBLIC_LEVEL
    from shifts.emails import active_shift_url_for_user
    from shifts.events import local_path
    now = timezone.now()
    pharmacy_actor = bool(actor.pk != case.worker_id and case.pharmacy_id and service.pharmacy_party_can_act(actor, case.pharmacy))
    beneficiary = actor.pk == case.worker_id if case.snapshot['fee_recipient'] == 'worker' else pharmacy_actor
    remedy_eligible = pharmacy_actor and case.kind != 'mutual' and (case.initiator == 'worker' or case.kind == 'no_show')
    levels = [*COMMUNITY_LEVELS, PUBLIC_LEVEL]
    audiences = [tier for tier in allowed_tiers(case.pharmacy)
                 if tier in levels and levels.index(tier) >= levels.index(case.shift.visibility)
                 and not (tier == PUBLIC_LEVEL and case.shift.public_hidden_at is not None)] \
        if pharmacy_actor and case.pharmacy_id and case.shift_id else []
    remedies = (['refund'] if case.platform_remedy == 'choice_required' else []) \
        + (['repost'] if audiences and case.platform_remedy in ('choice_required', 'pills_returned', 'no_show_pending') else []) \
        if remedy_eligible else []
    bundle_refund = cancellation_services().pharmacy_bundle_refund_preview(case, actor=actor) \
        if pharmacy_actor and case.initiator == 'pharmacy' and case.kind == 'cancel' else None
    if bundle_refund is not None:
        remedies.append('refund')
    workspace = cancellation_services().invoice_workspace(case.invoice_id, actor) if case.invoice_id else None
    pending_worker_request = case.kind == 'cancel' and case.initiator == 'worker' and case.state == 'awaiting_approval'
    remaining = remaining_work_context(case, now=now)
    booked_worker = actor.pk == case.worker_id
    actions = list(case.actions.participant_history())
    visible_ids = set()
    if not booked_worker:
        facts = [case.snapshot] + [entry for action in actions for entry in (action.before, action.after)]
        payment_ids = {pk for entry in facts if type(pk := _refund_payment_id(entry)) is int}
        if payment_ids:
            visible_ids = cancellation_services().visible_refund_payment_ids(actor, payment_ids)

    def remedy(value):
        return '' if booked_worker else value

    def participant_facts(entry):
        if 'platform_refund' in entry and (type(pk := _refund_payment_id(entry)) is not int or pk not in visible_ids):
            entry = {key: value for key, value in entry.items() if key != 'platform_refund'}
        if booked_worker and 'platform_remedy' in entry:
            entry = {**entry, 'platform_remedy': ''}
        return entry

    history = []
    for action in actions:
        kind, summary = action.kind, action.summary
        if booked_worker and is_payer_remedy_action(kind):
            if kind != 'repost_settled' or action.after.get('platform_remedy') != 'repost_review':
                continue
            kind, summary = 'replacement_review', 'Replacement completion needs support review.'
        elif kind == 'support_first_review':
            summary = 'Support recorded an initial review.'
        history.append({'id': action.pk, 'kind': kind, 'summary': summary,
                        'before': participant_facts(action.before), 'after': participant_facts(action.after),
                        'created_at': action.created_at})

    projected_state = case.state
    # A refund can settle without closing the review that opened the dispute.
    # Only the latest event counts: a resolved dispute must not label a later payer review.
    payer_review_last = False
    for action in actions:
        if action.kind in ('response', 'dispute', 'appeal'):
            payer_review_last = False
        elif (is_payer_remedy_action(action.kind)
                and action.before.get('state') != 'disputed' and action.after.get('state') == 'disputed'):
            payer_review_last = True
    if booked_worker and case.state == 'disputed' and payer_review_last:
        projected_state = 'under_support_review'

    return {'id': str(case.pk), 'shift_id': case.shift_id, 'pharmacy_id': case.pharmacy_id,
            'worker_id': case.worker_id, 'pharmacy_name': case.pharmacy.name if case.pharmacy_id else 'Former pharmacy',
            'worker_name': (case.worker.get_full_name().strip() or 'Booked worker') if case.worker_id else 'Former worker',
            'kind': case.kind, 'state': projected_state, 'reason': case.reason,
            'initiator': case.initiator, 'snapshot': participant_facts(case.snapshot),
            'fee_amount': str(case.fee_amount), 'fee_state': 'review'
                if case.fee_amount > 0 and not service.approved_pharmacy_cancellation_pay(case) else case.fee_state,
            'incident_state': case.incident_state, 'platform_remedy': remedy(case.platform_remedy),
            'cancelled_at': case.cancelled_at, 'created_at': case.created_at,
            'response_due_at': case.response_due_at, 'appeal_until': case.appeal_until,
            'support_due_at': case.support_due_at, 'resolution_summary': case.resolution_summary,
            'referral_url': referral_link(case, actor),
            'replacement_worker_id': case.replacement_worker_id if pharmacy_actor else None,
            'replacement_review_url': local_path(active_shift_url_for_user(actor, case.shift))
                if pharmacy_actor and case.shift_id and case.replacement_worker_id else None,
            'can_waive_replacement': pharmacy_actor and actor.pk != case.worker_id and case.kind == 'cancel'
                and case.initiator == 'worker' and case.incident_state != 'waived' and _replacement_fills_all_occurrences(case),
            'can_decline_replacement': pharmacy_actor and actor.pk != case.worker_id and case.replacement_worker_id is not None
                and case.kind == 'cancel' and case.initiator == 'worker' and case.incident_state != 'waived',
            'repost_audiences': audiences,
            'remaining_work': remaining,
            'can_prepare_remaining': pharmacy_actor and remaining is not None and remaining['reason'] is None,
            'replacement_occurrences': replacement_projection(case),
            'can_respond': service.can_submit_no_show_response(case, actor, now=now),
            'can_dispute': case.state in ('cancelled', 'disputed', 'response_due'),
            'can_appeal': case.state != 'awaiting_agreement' and case.appeal_until is not None and now <= case.appeal_until,
            'can_release_no_show': pharmacy_actor and case.kind == 'no_show' and case.cancelled_at is None
                                   and case.state in ('response_due', 'disputed'),
            'can_review_worker_request': pending_worker_request and pharmacy_actor and actor.pk != case.worker_id,
            'can_withdraw_worker_request': pending_worker_request and actor.pk == case.worker_id,
            'approval_requires_attestation': pending_worker_request and service.worker_request_requires_attestation(case, now=now),
            'can_request_remedy': bool(remedies), 'available_remedies': remedies,
            **({'platform_booking_fee_refund_amount_cents': bundle_refund} if bundle_refund is not None else {}),
            'can_invoice': beneficiary and service.approved_pharmacy_cancellation_pay(case)
                           and case.cancelled_at is not None and case.fee_amount > 0
                           and case.fee_state == 'assessed' and case.state != 'disputed' and case.invoice_id is None,
            'invoice_id': case.invoice_id if workspace else None, 'invoice_workspace': workspace,
            'can_agree': case.kind == 'mutual' and case.state == 'awaiting_agreement'
                         and actor.pk != case.original_actor_id and
                         ((case.initiator == 'worker' and actor.pk != case.worker_id) or
                          (case.initiator == 'pharmacy' and actor.pk == case.worker_id)),
            'actions': history}


def controlled_pharmacy_ids(actor):
    candidates = Pharmacy.objects.filter(Q(owner__user=actor)
        | Q(admin_assignments__user=actor, admin_assignments__is_active=True)
        | Q(organization__memberships__user=actor)).distinct()
    return [row.pk for row in candidates if service.pharmacy_party_can_act(actor, row)]


class PrivateCancellationView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response


class BookingCancellationsView(PrivateCancellationView):
    def get(self, request):
        actor, now = get_user_model().objects.filter(pk=request.user.pk, is_active=True,
            deleted_at__isnull=True).first(), timezone.now()
        if actor is None:
            raise NotFound()
        pharmacies = controlled_pharmacy_ids(actor)
        cases = BookingCancellation.objects.filter(Q(worker=actor) | Q(pharmacy_id__in=pharmacies)).select_related(
            'pharmacy', 'worker', 'shift', 'invoice').prefetch_related('actions')
        bookings = ShiftSlotAssignment.objects.filter(Q(user=actor) | Q(shift__pharmacy_id__in=pharmacies),
            cover_released_at__isnull=True, shift__is_roster_container=False,
        ).select_related('slot', 'shift__pharmacy', 'user', 'source_offer').order_by('slot_date', 'pk')
        for key, case_field, booking_field in [('pharmacy_id', 'pharmacy_id', 'shift__pharmacy_id'),
                                              ('worker_id', 'worker_id', 'user_id'), ('shift_id', 'shift_id', 'shift_id')]:
            if key in request.query_params:
                values = request.query_params.getlist(key)
                if len(values) != 1:
                    raise ValidationError({key: 'Choose one booking scope.'})
                field = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
                value = field.run_validation(values[0])
                cases, bookings = cases.filter(**{case_field: value}), bookings.filter(**{booking_field: value})
        intents = request.query_params.getlist('intent')
        reporting = intents == ['report_no_show'] and 'shift_id' in request.query_params
        if intents and not reporting:
            raise ValidationError({'intent': 'Choose a posting to report a no-show.'})
        if reporting:
            # An explicit shift-card report is pharmacy-side only. Keep the
            # same persisted pharmacy authority, never infer from a clock.
            cases = cases.filter(pharmacy_id__in=pharmacies).exclude(worker=actor)
            bookings = bookings.filter(shift__pharmacy_id__in=pharmacies).exclude(user=actor)
        available = []
        occupied = set(cases.filter(occurrences__active=True).values_list('occurrences__original_assignment_id', flat=True))
        for row in bookings:
            if row.pk in occupied or not cancellable_posted_assignment(row):
                continue
            try:
                facts = occurrence_financial_facts(row, now, fee_applies=not reporting and row.user_id != actor.pk)
                from datetime import datetime
                ended = datetime.fromisoformat(facts['end_at']) <= now
                pharmacy_actor = row.user_id != actor.pk and row.shift.pharmacy_id in pharmacies
                if ended and not pharmacy_actor:
                    continue
            except (ValueError, TypeError, serializers.ValidationError):
                continue
            can_report = pharmacy_actor and datetime.fromisoformat(facts['start_at']) <= now
            if reporting and not can_report:
                continue
            available.append({**facts, 'worker_id': row.user_id, 'pharmacy_id': row.shift.pharmacy_id,
                              'worker_name': row.user.get_full_name().strip() or 'Booked worker',
                              'pharmacy_name': row.shift.pharmacy.name,
                              'can_cancel': not reporting and not ended,
                              'can_report_no_show': can_report,
                              'parties': (['worker'] if row.user_id == actor.pk else []) + (['pharmacy'] if pharmacy_actor else []),
                              'party': 'worker' if row.user_id == actor.pk else 'pharmacy'})
        return Response({'cases': [case_projection(case, actor) for case in (cases.filter(kind='no_show') if reporting else cases)], 'bookings': available,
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


class RemainingStartField(serializers.DateTimeField):
    def to_internal_value(self, data):
        # DRF normally interprets a naive timestamp in the server timezone.
        # The pharmacy-local picker must explicitly identify its instant.
        try:
            parsed = parse_datetime(data) if isinstance(data, str) else None
        except ValueError:
            parsed = None
        if parsed is None or parsed.tzinfo is None:
            raise serializers.ValidationError('Specify the pharmacy-local start with its timezone offset.')
        return super().to_internal_value(data)


class CaseActionInput(serializers.Serializer):
    action = serializers.ChoiceField(choices=['agree', 'decline', 'response', 'dispute', 'appeal', 'refund', 'repost', 'invoice', 'release_no_show',
                                             'waive_replacement', 'decline_replacement',
                                             'approve_worker', 'decline_worker', 'withdraw_worker', 'prepare_remaining'])
    request_key = serializers.UUIDField()
    message = serializers.CharField(max_length=4000, required=False, default='', allow_blank=True)
    evidence = serializers.CharField(max_length=12000, required=False, default='', allow_blank=True)
    target_visibility = serializers.ChoiceField(choices=['LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'], required=False)
    notify_matches = serializers.BooleanField(default=False)
    attested = serializers.BooleanField(default=False)
    remaining_start_at = RemainingStartField(required=False)
    remaining_unpaid_break_minutes = serializers.IntegerField(min_value=0, max_value=1439, required=False)

    def validate(self, values):
        remaining_fields = {'remaining_start_at', 'remaining_unpaid_break_minutes'}
        present = remaining_fields.intersection(values)
        if values['action'] == 'prepare_remaining':
            if present != remaining_fields:
                raise serializers.ValidationError('Choose the remaining start and unpaid break explicitly.')
            if values['message'] or values['evidence'] or values.get('target_visibility') or values['notify_matches']:
                raise serializers.ValidationError('Prepare remaining work before choosing its repost audience.')
        elif present:
            raise serializers.ValidationError('Remaining-work fields apply only to preparation.')
        return values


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
        if action == 'prepare_remaining':
            from shifts.cancellation_replacements import prepare_remaining_work
            case = prepare_remaining_work(request.user, case_id=case_id,
                remaining_start_at=values['remaining_start_at'],
                remaining_unpaid_break_minutes=values['remaining_unpaid_break_minutes'],
                attested=values['attested'], request_key=values['request_key'])
        elif action in ('agree', 'decline'):
            case = service.respond_to_mutual(request.user, case_id=case_id, agree=action == 'agree',
                                             request_key=values['request_key'])
        elif action in ('approve_worker', 'decline_worker', 'withdraw_worker'):
            if values['evidence']:
                raise serializers.ValidationError({'evidence': 'Private proof is submitted only with a dispute or appeal.'})
            case = service.review_worker_cancellation(request.user, case_id=case_id, decision=action.removesuffix('_worker'),
                message=values['message'], request_key=values['request_key'], attested=values['attested'])
        elif action == 'release_no_show':
            case = service.release_no_show_for_cover(request.user, case_id=case_id,
                request_key=values['request_key'], attested=values['attested'])
        elif action in ('waive_replacement', 'decline_replacement'):
            from shifts.cancellation_referrals import decide_replacement
            case = decide_replacement(request.user, case_id=case_id, waive=action == 'waive_replacement',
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


class ReferralConsentInput(serializers.Serializer):
    token = serializers.CharField(max_length=2048)
    request_key = serializers.UUIDField()
    consent = serializers.BooleanField()


class CancellationReferralView(PrivateCancellationView):
    def get(self, request):
        from shifts.cancellation_referrals import referral_preview
        token = serializers.CharField(max_length=2048).run_validation(request.query_params.get('token'))
        return Response(referral_preview(request.user, token))

    def post(self, request):
        from shifts.cancellation_referrals import consent_to_referral
        values = ReferralConsentInput(data=request.data)
        values.is_valid(raise_exception=True)
        return Response(consent_to_referral(request.user, **values.validated_data))
