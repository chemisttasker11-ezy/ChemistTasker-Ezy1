"""Reasoned M8 support actions: the admin never edits a case's raw state."""
import json
from uuid import uuid4

from django import forms
from django.contrib import admin
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.http import Http404, HttpResponse, HttpResponseRedirect
from django.template.response import TemplateResponse
from django.urls import path, reverse
from django.utils import timezone
from django.utils.html import format_html
from rest_framework.exceptions import APIException

from shifts.booking_cancellation import (
    audit_state, record_first_support_review, require_independent_support_reviewer,
    closed_evidence_review_scope, record_reliability_review, redact_case_evidence,
    resolve_cancellation_case, respond_to_pending_worker_request,
)
from shifts.cancellation_models import BookingCancellation, CancellationAction
from support.audit import record_admin_request
from support.admin_history import require_admin_permission
from support.domain_history import REASONS, record_domain_action
from shifts.support_history import cancellation_action_reference, cancellation_history_facts, cancellation_history_subjects


def permitted_reviewer(request, permission, case=None):
    try:
        actor = require_admin_permission(request, permission)
        require_independent_support_reviewer(actor, case, permission=permission)
        return actor
    except (PermissionDenied, APIException):
        return None


class ResolutionForm(forms.Form):
    outcome = forms.ChoiceField(choices=(('uphold', 'Uphold after review'), ('waive', 'Waive after reviewing evidence'),
                                        ('reject_no_show', 'Reject the no-show report'),
                                        ('reply_pending', 'Respond to an unanswered worker request'),
                                        ('first_review', 'Record first support review without deciding the case'),
                                        ('reliability_close', 'Close reliability review without a restriction'),
                                        ('reliability_recommend', 'Recommend a restriction for separate decision'),
                                        ('evidence_remove', 'Remove private evidence after retention review')))
    summary = forms.CharField(required=False, max_length=4000, widget=forms.Textarea(attrs={'rows': 5}),
        help_text='First review: internal rationale, visible only to authorized support. For a decision or worker-request reply, '
                  'the explanation is shared with both booking parties. Keep private evidence out of it.')
    request_key = forms.UUIDField(widget=forms.HiddenInput)
    reason_code = forms.ChoiceField(choices=(("", "Choose a reason"), *REASONS), label='Administration reason')

    retention_cleared = forms.BooleanField(required=False,
        label='Retention and legal hold checks are complete and permit removal')

    def __init__(self, *args, pending_request=False, pending_review=False,
                 reliability_review=False, evidence_review=False, **kwargs):
        super().__init__(*args, **kwargs)
        if not self.is_bound:
            # Bound retries still reach the canonical idempotency check if a
            # manager decided the booking after a support response committed.
            allowed = {'reply_pending'} if pending_request else {'uphold', 'waive', 'reject_no_show'}
            if pending_review:
                allowed.add('first_review')
            if reliability_review:
                allowed.update({'reliability_close', 'reliability_recommend'})
            if evidence_review:
                allowed.add('evidence_remove')
            self.fields['outcome'].choices = [choice for choice in self.fields['outcome'].choices
                                              if choice[0] in allowed]
        if not evidence_review:
            self.fields['retention_cleared'].widget = forms.HiddenInput()

    def clean(self):
        data = super().clean()
        if data.get('outcome') in {'uphold', 'waive', 'reject_no_show', 'first_review', 'reply_pending'} and not data.get('summary'):
            self.add_error('summary', 'Enter the explanation for this support action.')
        return data


class SupportDueFilter(admin.SimpleListFilter):
    title = 'operational support response'
    parameter_name = 'support_due'

    def lookups(self, request, model_admin):
        return [('overdue', 'Response overdue'), ('waiting', 'Response scheduled')]

    def queryset(self, request, queryset):
        if self.value() == 'overdue':
            return queryset.filter(support_due_at__lte=timezone.now())
        if self.value() == 'waiting':
            return queryset.filter(support_due_at__gt=timezone.now())
        return queryset


class FirstReviewDueFilter(admin.SimpleListFilter):
    title = 'first support review'
    parameter_name = 'first_review_status'

    def lookups(self, request, model_admin):
        return [('overdue', 'Review overdue'), ('waiting', 'Review scheduled'),
                ('unconfigured', 'Calendar unconfigured')]

    def queryset(self, request, queryset):
        lookup = {'overdue': {'support_first_review_due_at__lte': timezone.now()},
                  'waiting': {'support_first_review_due_at__gt': timezone.now()},
                  'unconfigured': {'support_first_review_due_at__isnull': True,
                                   'support_first_review_opened_at__isnull': False}}
        if self.value() in lookup:
            return queryset.exclude(state__in=('declined', 'withdrawn', 'resolved')).filter(
                support_first_reviewed_at__isnull=True, **lookup[self.value()])
        return queryset


class AppealAnswerDueFilter(admin.SimpleListFilter):
    title = 'appeal answer'
    parameter_name = 'appeal_answer_status'

    def lookups(self, request, model_admin):
        return [('overdue', 'Answer overdue'), ('waiting', 'Answer scheduled')]

    def queryset(self, request, queryset):
        lookup = {'overdue': {'appeal_response_due_at__lte': timezone.now()},
                  'waiting': {'appeal_response_due_at__gt': timezone.now()}}
        if self.value() in lookup:
            return queryset.filter(appeal_responded_at__isnull=True, **lookup[self.value()])
        return queryset


def pending_reliability_reviews(queryset):
    return queryset.filter(actions__kind='reliability_review_referred').exclude(
        actions__kind__in=('reliability_review_closed', 'reliability_review_recommended'))


class CancellationReviewFilter(admin.SimpleListFilter):
    title = 'follow-up review'
    parameter_name = 'follow_up_review'

    def lookups(self, request, model_admin):
        choices = [('reliability', 'Fourth incident')]
        if permitted_reviewer(request, 'shifts.view_cancellationaction'):
            choices.append(('evidence', 'Private evidence after appeal'))
        return choices

    def queryset(self, request, queryset):
        if self.value() == 'reliability':
            candidates = pending_reliability_reviews(queryset)
            permission = 'shifts.view_bookingcancellation'
        elif self.value() == 'evidence' and permitted_reviewer(request, 'shifts.view_cancellationaction'):
            candidates = queryset.filter(closed_evidence_review_scope(timezone.now())).filter(
                actions__private_evidence__gt='').distinct()
            permission = 'shifts.view_cancellationaction'
        else:
            return queryset
        return queryset.filter(pk__in=[
            case.pk for case in candidates.select_related('pharmacy', 'pharmacy__owner')
            if permitted_reviewer(request, permission, case) or (
                self.value() == 'reliability' and permitted_reviewer(request, 'shifts.change_bookingcancellation', case))
        ])


class CancellationActionInline(admin.TabularInline):
    model = CancellationAction
    extra = 0
    can_delete = False
    fields = ('created_at', 'original_actor_id', 'kind', 'summary', 'before', 'after')
    readonly_fields = fields + ('private_evidence',)

    def get_fields(self, request, obj=None):
        return self.fields + (('private_evidence',) if permitted_reviewer(request, 'shifts.view_cancellationaction', obj) else ())

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_view_permission(self, request, obj=None):
        return bool(permitted_reviewer(request, 'shifts.view_bookingcancellation', obj) or
                    permitted_reviewer(request, 'shifts.change_bookingcancellation', obj))


@admin.register(BookingCancellation)
class BookingCancellationAdmin(admin.ModelAdmin):
    list_display = ('id', 'created_at', 'kind', 'state', 'worker_id', 'pharmacy_id',
                    'fee_amount', 'fee_state', 'incident_state', 'support_first_review_due_at',
                    'appeal_response_due_at', 'support_due_at')
    list_filter = (CancellationReviewFilter, FirstReviewDueFilter, AppealAnswerDueFilter, SupportDueFilter, 'kind', 'state', 'fee_state', 'incident_state', 'public_origin')
    search_fields = ('id', 'worker_id', 'pharmacy_id')
    readonly_fields = tuple(field.name for field in BookingCancellation._meta.fields) + ('review_actions',)
    inlines = (CancellationActionInline,)
    actions = None

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def has_view_permission(self, request, obj=None):
        return bool(permitted_reviewer(request, 'shifts.view_bookingcancellation', obj) or
                    permitted_reviewer(request, 'shifts.change_bookingcancellation', obj))

    @admin.display(description='Support actions')
    def review_actions(self, obj):
        if not obj:
            return ''
        return format_html('<a href="{}">Review a decision</a> · <a href="{}">Internal support export</a> · <a href="{}">Share affected-account history</a>',
            reverse(f'{self.admin_site.name}:shifts_bookingcancellation_resolve', args=[obj.pk]),
            reverse(f'{self.admin_site.name}:shifts_bookingcancellation_export', args=[obj.pk]),
            reverse(f'{self.admin_site.name}:support_domainaction_export_case'))

    def get_urls(self):
        return [
            path('<uuid:object_id>/resolve/', self.admin_site.admin_view(self.resolve_view), name='shifts_bookingcancellation_resolve'),
            path('<uuid:object_id>/export/', self.admin_site.admin_view(self.export_view), name='shifts_bookingcancellation_export'),
        ] + super().get_urls()

    def resolve_view(self, request, object_id):
        actor = permitted_reviewer(request, 'shifts.change_bookingcancellation')
        if actor is None:
            raise PermissionDenied
        case = self.get_object(request, str(object_id))
        if case is None:
            raise Http404
        actor = permitted_reviewer(request, 'shifts.change_bookingcancellation', case)
        if actor is None:
            raise PermissionDenied
        pending_review = (case.support_first_review_opened_at is not None and case.support_first_reviewed_at is None
                          and case.state not in ('declined', 'withdrawn', 'resolved'))
        cases = BookingCancellation.objects.filter(pk=case.pk)
        reliability_review = pending_reliability_reviews(cases).exists()
        evidence_review = (permitted_reviewer(request, 'shifts.view_cancellationaction', case) is not None
                           and cases.filter(closed_evidence_review_scope(timezone.now())).exists()
                           and case.actions.exclude(private_evidence='').exists())
        form = ResolutionForm(request.POST if request.method == 'POST' else None,
                              initial={'request_key': uuid4()}, pending_request=case.state == 'awaiting_approval',
                              pending_review=pending_review, reliability_review=reliability_review,
                              evidence_review=evidence_review)
        if request.method == 'POST' and form.is_valid():
            try:
                with transaction.atomic():
                    data = dict(form.cleaned_data)
                    reason_code = data.pop('reason_code')
                    retention_cleared = data.pop('retention_cleared')
                    internal_review = data['outcome'] in {'reliability_close', 'reliability_recommend'}
                    if internal_review:
                        case = record_reliability_review(actor, case_id=case.pk, request_key=data['request_key'],
                            recommend_restriction=data['outcome'] == 'reliability_recommend')
                    elif data['outcome'] == 'evidence_remove':
                        case = redact_case_evidence(actor, case_id=case.pk, request_key=data['request_key'],
                                                    retention_cleared=retention_cleared)
                    elif data['outcome'] == 'reply_pending':
                        data.pop('outcome')
                        case = respond_to_pending_worker_request(actor, case_id=case.pk, **data)
                    elif data['outcome'] == 'first_review':
                        data.pop('outcome')
                        case = record_first_support_review(actor, case_id=case.pk, **data)
                    else:
                        case = resolve_cancellation_case(actor, case_id=case.pk, **data)
                    action = case.actions.get(original_actor_id=actor.pk, request_key=data['request_key'])
                    record_domain_action(actor=actor, category='sanction', operation=action.kind,
                        reason_code=reason_code, target_type=case._meta.label, target_reference=case.pk,
                        subject_references=() if internal_review else cancellation_history_subjects(case),
                        before=cancellation_history_facts(action.before), after=cancellation_history_facts(action.after),
                        event_key=cancellation_action_reference(action))
            except (APIException, ValidationError) as error:
                form.add_error(None, str(getattr(error, 'detail', error)))
            else:
                return HttpResponseRedirect(reverse(f'{self.admin_site.name}:shifts_bookingcancellation_change', args=[case.pk]))
        response = TemplateResponse(request, 'admin/shifts/bookingcancellation/resolve.html', {
            **self.admin_site.each_context(request), 'opts': self.model._meta, 'original': case,
            'title': 'Respond to worker cancellation request' if case.state == 'awaiting_approval' else 'Review booking cancellation',
            'pending_request': case.state == 'awaiting_approval', 'pending_review': pending_review, 'form': form,
            'case_url': reverse(f'{self.admin_site.name}:shifts_bookingcancellation_change', args=[case.pk]),
        })
        response['Cache-Control'] = 'private, no-store'
        return response

    @transaction.atomic
    def export_view(self, request, object_id):
        actor = permitted_reviewer(request, 'shifts.view_bookingcancellation') or permitted_reviewer(request, 'shifts.change_bookingcancellation')
        if actor is None:
            raise PermissionDenied
        include_evidence = request.GET.get('include_evidence') == '1'
        if include_evidence and not permitted_reviewer(request, 'shifts.view_cancellationaction'):
            raise PermissionDenied
        case = BookingCancellation.objects.select_for_update().filter(pk=object_id).first()
        if case is None:
            raise Http404
        actor = permitted_reviewer(request, 'shifts.view_bookingcancellation', case) or permitted_reviewer(request, 'shifts.change_bookingcancellation', case)
        if actor is None or (include_evidence and not permitted_reviewer(request, 'shifts.view_cancellationaction', case)):
            raise PermissionDenied
        actions = []
        for action in case.actions.all():
            row = {field: getattr(action, field) for field in ('id', 'original_actor_id', 'kind', 'summary', 'before', 'after', 'created_at')}
            if include_evidence:
                row['private_evidence'] = action.private_evidence
            actions.append(row)
        payload = {'case_id': str(case.pk), 'created_at': case.created_at, 'kind': case.kind,
                   'state': audit_state(case), 'reason': case.reason, 'snapshot': case.snapshot,
                   'includes_private_evidence': include_evidence, 'actions': actions}
        # Read-only exports also leave permanent access evidence; no private
        # proof or invoice/contact data is duplicated into the request ledger.
        record_admin_request(metadata={'actor_reference': str(actor.pk), 'actor_was_superuser': actor.is_superuser,
            'operation': 'cancellation_case_export', 'target_type': 'shifts.BookingCancellation',
            'target_reference': str(case.pk)}, status=200)
        response = HttpResponse(json.dumps(payload, cls=DjangoJSONEncoder), content_type='application/json')
        response['Content-Disposition'] = f'attachment; filename="cancellation-{case.pk}.json"'
        response['Cache-Control'] = 'private, no-store'
        return response
