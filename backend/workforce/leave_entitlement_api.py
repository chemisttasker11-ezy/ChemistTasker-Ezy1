"""Concrete standalone setup/accrual controls using the canonical ledger services."""
from django.core.exceptions import PermissionDenied, ValidationError
from rest_framework import serializers
from rest_framework.response import Response

from .leave_administration_api import (ExactBoolean, ExactDecimalText, ExactInteger, LeaveAdministrationView,
    LeaveCommand, entry_receipt, pharmacy_scope)
from .leave_balance_authorization import require_write_authority
from .leave_authority import current_leave_actor
from .leave_balance_ledger import balance
from .leave_balance_models import LeaveBalanceAccount
from .leave_balance_policy import decimal_text
from .leave_accrual import post_certified_accrual
from .leave_certification import certify_employment, certify_service_exception, configure_national_accounts
from .leave_entitlement_catalog import ACT_SOURCE, AWARD_SOURCE, PERSONAL_SOURCE, CATALOG_VERSION
from .leave_settlement import certify_advance, settle_completed_leave
from .leave_corrections import correct_approved_leave
from .leave_dated_hours import certify_dated_hours
from .leave_source_service import configure_source
from .permissions import can_manage_pharmacy


class PolicyCommand(LeaveCommand):
    effective_from = serializers.DateField()
    expected_versions = serializers.DictField(child=ExactInteger(min_value=0))


class CertificationCommand(LeaveCommand):
    membership_id = ExactInteger(min_value=1)
    engagement_id = ExactInteger(min_value=1)
    expected_version = ExactInteger(min_value=0)
    effective_from = serializers.DateField()
    effective_to = serializers.DateField(allow_null=True)
    coverage = serializers.DictField()
    ordinary_schedule = serializers.DictField(allow_null=True)
    use_engagement_pattern = ExactBoolean()
    source_reference = serializers.CharField(max_length=1000)
    request_key = serializers.CharField(max_length=255)


class AccountCommand(LeaveCommand):
    account_id = ExactInteger(min_value=1)


class AccrualCommand(AccountCommand):
    through = serializers.CharField(max_length=64)
    request_key = serializers.CharField(max_length=255)


class SourceCommand(AccountCommand):
    expected_revision = ExactInteger(min_value=0)
    expected_source_version = ExactInteger(min_value=0)
    mode = serializers.ChoiceField(choices=['STANDALONE', 'EXTERNAL'])
    cutover_at = serializers.CharField(max_length=64)
    target_posted = ExactDecimalText(allow_null=True, max_length=32)
    source_reference = serializers.CharField(max_length=1000)
    request_key = serializers.CharField(max_length=255)


class ServiceCommand(LeaveCommand):
    membership_id = ExactInteger(min_value=1)
    source_key = serializers.CharField(max_length=255)
    expected_version = ExactInteger(min_value=0)
    start_at = serializers.CharField(max_length=64)
    end_at = serializers.CharField(max_length=64)
    treatment = serializers.ChoiceField(choices=['UNPAID_ABSENCE', 'UNAUTHORIZED_ABSENCE', 'PAID_LEAVE', 'COMMUNITY_SERVICE', 'STATUTORY_STAND_DOWN', 'VOID'])
    source_reference = serializers.CharField(max_length=1000)


class AdvanceCommand(AccountCommand):
    leave_id = ExactInteger(min_value=1)
    amount = ExactDecimalText(max_length=32)
    employee_signed_at = serializers.CharField(max_length=64)
    employer_signed_at = serializers.CharField(max_length=64)
    employee_under_18 = ExactBoolean()
    guardian_signed_at = serializers.CharField(allow_null=True, max_length=64)
    document_reference = serializers.CharField(max_length=1000)
    request_key = serializers.CharField(max_length=255)


class TakenCommand(AccountCommand):
    leave_id = ExactInteger(min_value=1)
    request_key = serializers.CharField(max_length=255)
    source_reference = serializers.CharField(max_length=1000)


class CorrectionCommand(LeaveCommand):
    leave_id = ExactInteger(min_value=1)
    request_key = serializers.CharField(max_length=255)
    review_hash = serializers.RegexField(r'^[a-f0-9]{64}$')
    reason = serializers.CharField(max_length=1000)
    source_reference = serializers.CharField(max_length=1000)
    replacement = serializers.DictField(allow_null=True)


class DatedHoursCommand(LeaveCommand):
    membership_id = ExactInteger(min_value=1)
    expected_version = ExactInteger(min_value=0)
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    days = serializers.ListField(child=serializers.DictField(), min_length=7, max_length=28)
    source_reference = serializers.CharField(max_length=1000)
    agreement_reference = serializers.CharField(max_length=1000)
    request_key = serializers.CharField(max_length=255)


def command_values(serializer, request, *, operation):
    command = serializer(data=request.data)
    command.is_valid(raise_exception=True)
    values = dict(command.validated_data)
    pharmacy = pharmacy_scope(values.pop('pharmacy_id'))
    require_write_authority(request.user, pharmacy, operation)
    if 'account_id' in values and not LeaveBalanceAccount.objects.filter(pk=values['account_id'], scope__pharmacy=pharmacy).exists():
        raise PermissionDenied('The selected account is outside this authorized pharmacy.')
    return pharmacy, values


def certification_receipt(row):
    return {'id': row.pk, 'membership_id': row.membership_id, 'engagement_id': row.engagement_id,
            'pharmacy_id': row.membership.pharmacy_id, 'request_key': row.request_key,
            'version': row.version, 'effective_from': str(row.effective_from),
            'effective_to': str(row.effective_to) if row.effective_to else None,
            'coverage': row.coverage, 'ordinary_schedule': row.ordinary_schedule,
            'source_reference': row.source_reference, 'recorded_at': row.created_at.isoformat()}


def source_receipt(row):
    return {'id': row.pk, 'account_id': row.account_id, 'version': row.version, 'mode': row.mode,
            'pharmacy_id': row.account.scope.pharmacy_id, 'request_key': row.request_key,
            'cutover_at': row.cutover_at.isoformat(), 'source_reference': row.source_reference,
            'adjustment_entry_id': row.evidence.get('adjustment_entry_id'), 'recorded_at': row.created_at.isoformat()}


class LeavePolicySetupView(LeaveAdministrationView):
    def post(self, request):
        pharmacy, values = command_values(PolicyCommand, request, operation='CONFIGURE_POLICY')
        policies = configure_national_accounts(request.user, pharmacy, **values)
        return Response({'pharmacy_id': pharmacy.pk, 'catalog': CATALOG_VERSION, 'sources': [ACT_SOURCE, AWARD_SOURCE, PERSONAL_SOURCE],
            'policies': [{'scope_id': row.scope_id, 'account_code': row.scope.account_code, 'version': row.version,
                          'effective_from': str(row.effective_from)} for row in policies]})


class LeaveEmploymentCertificationView(LeaveAdministrationView):
    def post(self, request):
        pharmacy, values = command_values(CertificationCommand, request, operation='MANAGE_WORK_EVIDENCE')
        return Response(certification_receipt(certify_employment(request.user, pharmacy, **values)))


class LeaveAccrualPostView(LeaveAdministrationView):
    def post(self, request):
        _pharmacy, values = command_values(AccrualCommand, request, operation='POST_ACCRUAL')
        return Response(entry_receipt(post_certified_accrual(request.user, **values)))


class LeaveSourceConfigurationView(LeaveAdministrationView):
    def post(self, request):
        _pharmacy, values = command_values(SourceCommand, request, operation='RECONCILE_EXTERNAL_SOURCE')
        return Response(source_receipt(configure_source(request.user, **values)))


class LeaveServiceEvidenceView(LeaveAdministrationView):
    def post(self, request):
        pharmacy, values = command_values(ServiceCommand, request, operation='MANAGE_WORK_EVIDENCE')
        row = certify_service_exception(request.user, pharmacy, **values)
        return Response({'id': row.pk, 'membership_id': row.membership_id, 'source_key': row.source_key,
                         'pharmacy_id': row.membership.pharmacy_id,
                         'version': row.version, 'treatment': row.treatment})


class LeaveAdvanceCertificationView(LeaveAdministrationView):
    def post(self, request):
        _pharmacy, values = command_values(AdvanceCommand, request, operation='CERTIFY_ADVANCE_AGREEMENT')
        row = certify_advance(request.user, **values)
        return Response({'id': row.pk, 'leave_id': row.leave_id, 'account_id': row.account_id,
                         'pharmacy_id': row.account.scope.pharmacy_id, 'request_key': row.request_key,
                         'quantity': decimal_text(row.quantity), 'document_reference': row.document_reference})


class LeaveTakenSettlementView(LeaveAdministrationView):
    def post(self, request):
        _pharmacy, values = command_values(TakenCommand, request, operation='CORRECT_BALANCE')
        return Response(entry_receipt(settle_completed_leave(request.user, **values)))


class LeaveApprovalCorrectionView(LeaveAdministrationView):
    def post(self, request):
        pharmacy, values = command_values(CorrectionCommand, request, operation='REVERSE_APPROVED_COMMITMENT')
        row = correct_approved_leave(request.user, pharmacy, **values)
        return Response({'id': row.pk, 'pharmacy_id': pharmacy.pk, 'leave_id': row.leave_id,
            'request_key': row.request_key, 'status': 'CANCELLED', 'replacement_id': row.replacement_id,
            'replacement_status': 'PENDING' if row.replacement_id else None,
            'replacement_request': values.get('replacement'),
            'review_hash': values['review_hash'], 'reversal_ids': row.reversal_ids,
            'staffing': row.staffing_snapshot, 'source_reference': row.source_reference,
            'reason': row.reason, 'recorded_at': row.created_at.isoformat()})


class LeaveDatedHoursCertificationView(LeaveAdministrationView):
    def post(self, request):
        pharmacy, values = command_values(DatedHoursCommand, request, operation='MANAGE_WORK_EVIDENCE')
        row = certify_dated_hours(request.user, pharmacy, **values)
        return Response({'id': row.pk, 'pharmacy_id': pharmacy.pk, 'membership_id': row.membership_id,
            'version': row.version, 'request_key': row.request_key, 'start_date': str(row.start_date),
            'end_date': str(row.end_date), 'days': row.days, 'source_reference': row.source_reference,
            'agreement_reference': row.agreement_reference, 'recorded_at': row.created_at.isoformat()})


class LeaveBalanceHistoryView(LeaveAdministrationView):
    def get(self, request, account_id):
        current_leave_actor(request.user)
        account = LeaveBalanceAccount.objects.select_related('scope__pharmacy', 'membership').filter(pk=account_id).first()
        if account is None:
            raise PermissionDenied('This account is unavailable.')
        if account.membership.user_id != request.user.pk and not can_manage_pharmacy(request.user, account.scope.pharmacy):
            require_write_authority(request.user, account.scope.pharmacy, 'READ_BALANCES')
        before = request.query_params.get('before')
        if before is not None and (not before.isdecimal() or int(before) < 1):
            raise ValidationError('The history cursor must be a positive integer.')
        return Response(balance(account, history=True, history_before=int(before) if before else None))
