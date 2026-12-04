"""Minimal legal-agreement sharing; the original acceptance remains canonical."""
from users.models import LegalAgreement


def legal_agreement_history(reference, subject, limit):
    if not str(reference).isdecimal() or not str(subject).isdecimal():
        return []
    rows = LegalAgreement.objects.filter(pk=reference, user_id=subject).order_by("accepted_at", "pk")[:limit]
    return [{"reference": str(row.pk), "occurred_at": row.accepted_at.isoformat(), "actor": "account_holder",
             "operation": "legal_document_accepted", "reason_code": "SELF_REQUEST",
             "before": {"accepted": False}, "after": {"accepted": True, "document": row.document,
                 "version": row.version, "content_sha256": row.content_sha256}, "changed_fields": ["accepted"]}
            for row in rows]


def account_transition_history(reference, subject, limit):
    from users.lifecycle_models import AccountLifecycleAction
    if str(reference) != str(subject) or not str(subject).isdecimal():
        return []
    rows = AccountLifecycleAction.objects.filter(subject_reference=subject).order_by('created_at', 'pk')[:limit]
    return [{'reference': str(row.pk), 'occurred_at': row.created_at.isoformat(),
             'actor': 'account_holder' if row.actor_reference else 'system',
             'operation': row.action.lower(), 'reason_code': row.reason_code,
             'before': {'state': row.previous_state}, 'after': {'state': row.next_state},
             'changed_fields': ['state']} for row in rows]
