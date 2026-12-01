"""Strict authenticated administration of the existing standalone leave ledger."""
import csv
import re

from django.core.exceptions import PermissionDenied, ValidationError
from django.http import StreamingHttpResponse
from django.db.models import OuterRef, Q, Subquery
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from memberships.models import Membership
from organizations.models import Pharmacy, PharmacyAdmin
from users.presentation import user_display_name
from .leave_administration_models import LeaveAdministratorGrant
from .leave_authority import current_leave_actor, is_leave_owner, record_leave_administrator
from .leave_balance_imports import import_openings, preview_openings
from .leave_balance_ledger import balance, uninitialized_balance
from .leave_balance_models import LeaveBalanceAccount, LeaveBalanceScope
from .leave_balance_authorization import leave_capabilities, require_write_authority
from .leave_balance_policy import LeaveBalanceConflict, decimal_text, fingerprint
from .leave_balance_posting import post_adjustment, reverse_entry
from .leave_balance_views import covered_now
from .leave_entitlement_models import LeaveEmploymentCertification, LeaveSourceRevision
from .leave_accrual_run_models import LeaveAccrualRun
from .models import EmploymentEngagement, WorkforceLeaveRequest
from organizations.timezone import get_pharmacy_timezone


class ExactInteger(serializers.IntegerField):
    def to_internal_value(self, value):
        if type(value) is not int:
            raise serializers.ValidationError('Supply an exact JSON integer.')
        return super().to_internal_value(value)


class ExactDecimalText(serializers.CharField):
    def to_internal_value(self, value):
        if not isinstance(value, str):
            raise serializers.ValidationError('Supply an exact decimal string.')
        return super().to_internal_value(value)


class ExactBoolean(serializers.BooleanField):
    def to_internal_value(self, value):
        if type(value) is not bool:
            raise serializers.ValidationError('Supply an explicit JSON boolean.')
        return value


class LeaveCommand(serializers.Serializer):
    pharmacy_id = ExactInteger(min_value=1)

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError({'non_field_errors': ['A JSON object is required.']})
        if set(data) - set(self.fields):
            raise serializers.ValidationError({'non_field_errors': ['Unsupported leave-administration fields.']})
        return super().to_internal_value(data)


class GrantCommand(LeaveCommand):
    user_id = ExactInteger(min_value=1)
    expected_version = ExactInteger(min_value=0)
    enabled = ExactBoolean()
    operations = serializers.ListField(child=serializers.CharField(max_length=64), max_length=20)
    request_key = serializers.CharField(max_length=255)
    reason = serializers.CharField(max_length=1000)


class OpeningPreviewCommand(LeaveCommand):
    rows = serializers.ListField(child=serializers.DictField(), min_length=1, max_length=1000)
    source_reference = serializers.CharField(max_length=500)
    cutover_policy = serializers.CharField(max_length=500)


class OpeningImportCommand(OpeningPreviewCommand):
    batch_key = serializers.CharField(max_length=255)
    preview_hash = serializers.RegexField(r'^[a-f0-9]{64}$')


class AdjustmentCommand(LeaveCommand):
    account_id = ExactInteger(min_value=1)
    source_key = serializers.CharField(max_length=255)
    source_version = serializers.CharField(max_length=64)
    expected_revision = ExactInteger(min_value=0)
    amount = ExactDecimalText(max_length=32)
    effective_at = serializers.CharField(max_length=64)
    reason = serializers.CharField(max_length=1000)
    source_reference = serializers.CharField(max_length=500)


class ReversalCommand(LeaveCommand):
    entry_id = ExactInteger(min_value=1)
    source_key = serializers.CharField(max_length=255)
    source_version = serializers.CharField(max_length=64)
    reason = serializers.CharField(max_length=1000)
    source_reference = serializers.CharField(max_length=500)


def pharmacy_scope(value):
    if isinstance(value, str) and value.isdecimal():
        value = int(value)
    if type(value) is not int or value < 1:
        raise ValidationError('Select a valid pharmacy.')
    pharmacy = Pharmacy.objects.select_related('owner').filter(pk=value).first()
    if pharmacy is None:
        raise PermissionDenied('This pharmacy scope is unavailable.')
    return pharmacy


def entry_receipt(entry):
    return {'entry_id': entry.pk, 'account_id': entry.account_id, 'kind': entry.kind,
            'pharmacy_id': entry.account.scope.pharmacy_id, 'leave_id': entry.leave_id,
            'quantity': decimal_text(entry.quantity), 'source_type': entry.source_type,
            'source_key': entry.source_key, 'source_version': entry.source_version,
            'effective_at': entry.effective_at.isoformat(), 'reverses_id': entry.reverses_id}


def grant_receipt(grant):
    return {'id': grant.pk, 'user_id': grant.user_id, 'version': grant.version,
            'pharmacy_id': grant.pharmacy_id, 'request_key': grant.request_key,
            'enabled': grant.enabled, 'operations': grant.operations, 'reason': grant.reason,
            'recorded_by': grant.recorded_by_id, 'recorded_at': grant.created_at.isoformat(),
            'supersedes_id': grant.supersedes_id}


class LeaveAdministrationView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store, private'
        return response

    def handle_exception(self, exc):
        if isinstance(exc, LeaveBalanceConflict):
            return Response({'error': '; '.join(exc.messages), 'code': exc.code}, status=409)
        if isinstance(exc, PermissionDenied):
            return Response({'error': str(exc), 'code': 'LEAVE_ADMIN_FORBIDDEN'}, status=403)
        if isinstance(exc, ValidationError):
            return Response({'error': '; '.join(exc.messages), 'code': 'LEAVE_ADMIN_INVALID'}, status=400)
        return super().handle_exception(exc)


class LeaveAdministrationScopesView(LeaveAdministrationView):
    def get(self, request):
        actor = current_leave_actor(request.user)
        cursor = request.query_params.get('after', '0')
        if not cursor.isdecimal():
            raise ValidationError('The pharmacy cursor must be a nonnegative integer.')
        grants = LeaveAdministratorGrant.objects.filter(user=actor).values('pharmacy_id')
        rows = list(Pharmacy.objects.filter(Q(owner__user=actor) | Q(pk__in=grants), pk__gt=int(cursor)).order_by('pk')[:101])
        items = []
        for pharmacy in rows[:100]:
            capabilities = leave_capabilities(actor, pharmacy)
            if capabilities:
                items.append({'id': pharmacy.pk, 'name': pharmacy.name, 'timezone': get_pharmacy_timezone(pharmacy).key,
                              'capabilities': capabilities})
        return Response({'pharmacies': items, 'next_cursor': rows[99].pk if len(rows) > 100 else None})


class LeaveAdministrationStateView(LeaveAdministrationView):
    def get(self, request):
        pharmacy = pharmacy_scope(request.query_params.get('pharmacy_id'))
        actor = current_leave_actor(request.user)
        capabilities = leave_capabilities(actor, pharmacy)
        if not capabilities:
            raise PermissionDenied('This pharmacy has not authorized you to administer leave balances.')
        cursor = request.query_params.get('after_membership_id', '0')
        if not cursor.isdecimal():
            raise ValidationError('The membership cursor must be a nonnegative integer.')
        scopes = list(LeaveBalanceScope.objects.filter(pharmacy=pharmacy).select_related('current_policy').order_by('pk')[:101])
        policies_has_more, scopes = len(scopes) > 100, scopes[:100]
        member_query = Membership.objects.filter(pharmacy=pharmacy, pk__gt=int(cursor))
        member_id = request.query_params.get('membership_id')
        if member_id is not None:
            if not member_id.isdecimal() or int(member_id) < 1:
                raise ValidationError('Select a valid employee membership.')
            member_query = member_query.filter(pk=int(member_id))
        page = list(member_query.select_related('user').order_by('pk')[:101])
        has_more, members = len(page) > 100, page[:100]
        accounts = {(a.membership_id, a.scope_id): a for a in LeaveBalanceAccount.objects.filter(
            scope__pharmacy=pharmacy, scope_id__in=[scope.pk for scope in scopes],
            membership_id__in=[m.pk for m in members]).select_related('scope')}
        result = {'pharmacy_id': pharmacy.pk, 'pharmacy_name': pharmacy.name,
                  'timezone': get_pharmacy_timezone(pharmacy).key, 'observed_at': timezone.now().isoformat(),
                  'capabilities': capabilities, 'can_designate_administrators': is_leave_owner(actor, pharmacy),
                  'next_membership_cursor': members[-1].pk if has_more else None,
                  'policies_truncated': policies_has_more,
                  'memberships': [{'id': m.pk, 'user_id': m.user_id, 'name': user_display_name(m.user),
                                   'employment_type': m.employment_type, 'status': m.status,
                                   'is_active': m.is_active} for m in members],
                  'policies': [{'scope_id': scope.pk, 'account_code': scope.account_code,
                               'version': scope.current_policy.version, 'inputs': scope.current_policy.inputs,
                               'effective_from': str(scope.current_policy.effective_from),
                               'effective_to': str(scope.current_policy.effective_to) if scope.current_policy.effective_to else None}
                              for scope in scopes if scope.current_policy_id],
                  'accounts': []}
        result['account_choices'] = [{'account_id': account.pk, 'membership_id': account.membership_id,
            'account_code': account.scope.account_code, 'unit': account.unit, 'revision': account.revision,
            'status': 'READY' if account.initialized_at else 'UNINITIALIZED'} for account in accounts.values()]
        ids = [member.pk for member in members]
        latest_cert = LeaveEmploymentCertification.objects.filter(membership_id=OuterRef('membership_id')).order_by('-version').values('pk')[:1]
        result['certifications'] = [{'id': row.pk, 'membership_id': row.membership_id, 'engagement_id': row.engagement_id,
            'version': row.version, 'effective_from': str(row.effective_from),
            'effective_to': str(row.effective_to) if row.effective_to else None, 'coverage': row.coverage,
            'ordinary_schedule': row.ordinary_schedule, 'source_reference': row.source_reference}
            for row in LeaveEmploymentCertification.objects.filter(membership_id__in=ids, pk=Subquery(latest_cert))]
        result['engagements'] = [{'id': row.pk, 'public_id': str(row.public_id), 'membership_id': row.membership_id,
            'employment_type': row.employment_type, 'effective_from': str(row.effective_from),
            'effective_to': str(row.effective_to) if row.effective_to else None,
            'ordinary_hours_pattern': row.ordinary_hours_pattern}
            for row in EmploymentEngagement.objects.filter(membership_id__in=ids).order_by('membership_id', '-effective_from')[:500]]
        latest_source = LeaveSourceRevision.objects.filter(account_id=OuterRef('account_id')).order_by('-version').values('pk')[:1]
        result['sources'] = [{'id': row.pk, 'account_id': row.account_id, 'version': row.version, 'mode': row.mode,
            'cutover_at': row.cutover_at.isoformat(), 'source_reference': row.source_reference}
            for row in LeaveSourceRevision.objects.filter(account_id__in=[a.pk for a in accounts.values()], pk=Subquery(latest_source))]
        latest_run = LeaveAccrualRun.objects.filter(account_id=OuterRef('account_id')).order_by('-pk').values('pk')[:1]
        result['accrual_reviews'] = [{'id': row.pk, 'account_id': row.account_id, 'through': row.through.isoformat(),
            'status': row.status, 'entry_id': row.entry_id, 'code': row.code, 'detail': row.detail,
            'recorded_at': row.created_at.isoformat()}
            for row in LeaveAccrualRun.objects.filter(account_id__in=[a.pk for a in accounts.values()], pk=Subquery(latest_run))]
        from .leave_entitlement_models import LeaveDatedHoursCertification
        latest_dated = LeaveDatedHoursCertification.objects.filter(membership_id=OuterRef('membership_id')).order_by('-version').values('pk')[:1]
        result['dated_hours'] = [{'id': row.pk, 'membership_id': row.membership_id, 'version': row.version,
            'start_date': str(row.start_date), 'end_date': str(row.end_date), 'source_reference': row.source_reference}
            for row in LeaveDatedHoursCertification.objects.filter(membership_id__in=ids, pk=Subquery(latest_dated))]
        if {'CERTIFY_ADVANCE_AGREEMENT', 'CORRECT_BALANCE', 'REVERSE_APPROVED_COMMITMENT'} & set(capabilities):
            result['leave_requests'] = list(WorkforceLeaveRequest.objects.filter(pharmacy=pharmacy,
                membership_id__in=ids, status__in=['PENDING', 'APPROVED']).order_by('-start_at', '-pk')
                .values('id', 'membership_id', 'leave_type', 'status', 'start_at', 'end_at')[:200])
            from .permissions import can_manage_pharmacy
            if 'REVERSE_APPROVED_COMMITMENT' in capabilities and can_manage_pharmacy(request.user, pharmacy):
                from .leave_corrections import correction_preview
                approved = {row.pk: row for row in WorkforceLeaveRequest.objects.select_related('pharmacy').filter(
                    pk__in=[row['id'] for row in result['leave_requests'] if row['status'] == 'APPROVED'])}
                for item in result['leave_requests']:
                    if item['id'] in approved:
                        item['correction_review'] = correction_preview(request.user, approved[item['id']])
        if 'READ_BALANCES' in capabilities:
            for member in members:
                for scope in scopes:
                    if not scope.current_policy_id:
                        continue
                    account = accounts.get((member.pk, scope.pk))
                    if account:
                        projection = balance(account)
                    elif covered_now(member, scope):
                        projection = uninitialized_balance(member, scope)
                    else:
                        continue
                    result['accounts'].append({**projection, 'worker_id': member.user_id,
                        'worker_name': user_display_name(member.user), 'pharmacy_name': pharmacy.name})
        if result['can_designate_administrators']:
            admin_cursor = request.query_params.get('after_admin_user_id', '0')
            if not admin_cursor.isdecimal():
                raise ValidationError('The administrator cursor must be a nonnegative integer.')
            administrators = list(PharmacyAdmin.objects.filter(pharmacy=pharmacy, is_active=True,
                user__is_active=True, user__deleted_at__isnull=True, user_id__gt=int(admin_cursor))
                .select_related('user').order_by('user_id')[:101])
            result['next_administrator_cursor'] = administrators[99].user_id if len(administrators) > 100 else None
            result['administrator_candidates'] = [{'user_id': row.user_id, 'name': user_display_name(row.user)}
                for row in administrators[:100]]
            candidate_ids = {row.user_id for row in members} | {row.user_id for row in administrators[:100]}
            latest_grant = LeaveAdministratorGrant.objects.filter(pharmacy=pharmacy, user_id=OuterRef('user_id')).order_by('-version').values('pk')[:1]
            result['administrator_current'] = [grant_receipt(row) for row in LeaveAdministratorGrant.objects.filter(
                pharmacy=pharmacy, user_id__in=candidate_ids, pk=Subquery(latest_grant))]
            before = request.query_params.get('before_grant_id')
            grants = LeaveAdministratorGrant.objects.filter(pharmacy=pharmacy)
            if before is not None:
                if not before.isdecimal() or int(before) < 1:
                    raise ValidationError('The grant history cursor must be a positive integer.')
                grants = grants.filter(pk__lt=int(before))
            grants = list(grants.order_by('-pk')[:101])
            result['next_grant_cursor'] = grants[99].pk if len(grants) > 100 else None
            result['administrator_history'] = [grant_receipt(row) for row in grants[:100]]
        return Response(result)


class LeaveAdministratorGrantView(LeaveAdministrationView):
    def post(self, request):
        command = GrantCommand(data=request.data)
        command.is_valid(raise_exception=True)
        values = dict(command.validated_data)
        pharmacy = pharmacy_scope(values.pop('pharmacy_id'))
        return Response(grant_receipt(record_leave_administrator(request.user, pharmacy, **values)))


class LeaveOpeningPreviewView(LeaveAdministrationView):
    def post(self, request):
        command = OpeningPreviewCommand(data=request.data)
        command.is_valid(raise_exception=True)
        values = dict(command.validated_data)
        pharmacy = pharmacy_scope(values.pop('pharmacy_id'))
        return Response(preview_openings(request.user, pharmacy, **values))


class LeaveOpeningImportView(LeaveAdministrationView):
    def post(self, request):
        command = OpeningImportCommand(data=request.data)
        command.is_valid(raise_exception=True)
        values = dict(command.validated_data)
        pharmacy = pharmacy_scope(values.pop('pharmacy_id'))
        batch = import_openings(request.user, pharmacy, **values)
        return Response({'import_id': batch.pk, 'batch_key': batch.batch_key,
                         'pharmacy_id': batch.pharmacy_id, 'preview_hash': fingerprint(batch.evidence),
                         'receipts': batch.receipts, 'recorded_at': batch.created_at.isoformat()})


class LeaveAdjustmentView(LeaveAdministrationView):
    def post(self, request):
        command = AdjustmentCommand(data=request.data)
        command.is_valid(raise_exception=True)
        values = dict(command.validated_data)
        pharmacy = pharmacy_scope(values.pop('pharmacy_id'))
        require_write_authority(request.user, pharmacy, 'CORRECT_BALANCE')
        if not LeaveBalanceAccount.objects.filter(pk=values['account_id'], scope__pharmacy=pharmacy).exists():
            raise PermissionDenied('This account is outside the authorized pharmacy.')
        return Response(entry_receipt(post_adjustment(request.user, **values)))


class LeaveReversalView(LeaveAdministrationView):
    def post(self, request):
        command = ReversalCommand(data=request.data)
        command.is_valid(raise_exception=True)
        values = dict(command.validated_data)
        pharmacy = pharmacy_scope(values.pop('pharmacy_id'))
        from .leave_balance_models import LeaveBalanceEntry
        entry = LeaveBalanceEntry.objects.filter(pk=values['entry_id'], account__scope__pharmacy=pharmacy).first()
        if entry is None:
            raise PermissionDenied('This entry is outside the authorized pharmacy.')
        return Response(entry_receipt(reverse_entry(request.user, **values)))


def _csv_cell(value):
    value = str(value if value is not None else '')
    probe = value.lstrip(''.join(chr(code) for code in range(33)))
    if probe and probe[:1] in '=+-@' and not re.fullmatch(r'[+-]?\d+(?:\.\d+)?', value):
        return "'" + value
    return value


class _CsvEcho:
    def write(self, value):
        return value


class LeaveBalanceExportView(LeaveAdministrationView):
    def get(self, request):
        pharmacy = pharmacy_scope(request.query_params.get('pharmacy_id'))
        require_write_authority(request.user, pharmacy, 'READ_BALANCES')
        def rows():
            writer = csv.writer(_CsvEcho())
            yield writer.writerow(['pharmacy_id', 'membership_id', 'account_code', 'unit', 'status', 'as_of',
                'posted', 'approved_commitments', 'available', 'entry_id', 'kind', 'quantity',
                'effective_at', 'source_type', 'source_key', 'source_version', 'reverses_id'])
            for account in LeaveBalanceAccount.objects.filter(scope__pharmacy=pharmacy).select_related('scope').order_by('pk').iterator(chunk_size=100):
                require_write_authority(request.user, pharmacy, 'READ_BALANCES')
                projection = balance(account)
                prefix = [projection[key] for key in ('pharmacy_id', 'membership_id', 'account_code', 'unit',
                    'status', 'as_of', 'posted', 'approved_commitments', 'available')]
                found = False
                for entry in account.entries.order_by('pk').iterator(chunk_size=500):
                    found = True
                    values = prefix + [entry.pk, entry.kind, decimal_text(entry.quantity), entry.effective_at.isoformat(),
                        entry.source_type, entry.source_key, entry.source_version, entry.reverses_id]
                    yield writer.writerow([_csv_cell(value) for value in values])
                if not found:
                    yield writer.writerow([_csv_cell(value) for value in prefix] + [''] * 8)
        response = StreamingHttpResponse(rows(), content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="leave-ledger-{pharmacy.pk}.csv"'
        return response
