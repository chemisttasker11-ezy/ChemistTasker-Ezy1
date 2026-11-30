"""M8 cancellation pay is a canonical M6 invoice, never a platform charge."""
from datetime import timedelta
from uuid import NAMESPACE_URL, uuid5

from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy
from worker_finance.models import Customer
from worker_finance.services import (invoice_defaults, _customer_for_pharmacy, _pharmacy_address,
                                     save_draft, record_revision_state)


def prepare_cancellation_invoice(case, *, actor):
    """Caller holds the booking and case locks. Draft delivery remains explicit."""
    if (not case.cancelled_at or case.fee_amount <= 0 or case.fee_state != 'assessed'
            or case.state == 'disputed' or case.kind == 'mutual'):
        raise ValidationError({'invoice': 'Only an undisputed assessed cancellation fee can be invoiced.'})
    recipient = case.snapshot['fee_recipient']
    worker_receives = recipient == 'worker'
    if (worker_receives and actor.pk != case.worker_id) or (not worker_receives and
            (not case.pharmacy_id or not user_can_manage_pharmacy(actor, case.pharmacy))):
        raise PermissionDenied('Only the cancellation fee beneficiary may prepare this invoice.')
    if case.invoice_id:
        if case.invoice.user_id != actor.pk:
            raise PermissionDenied('The existing invoice belongs to its issuer. Contact that issuer or support.')
        return case.invoice
    if not case.worker_id or not case.pharmacy_id:
        raise ValidationError({'invoice': 'The retained booking requires support review before invoicing.'})
    defaults = invoice_defaults(actor)
    if worker_receives:
        customer = _customer_for_pharmacy(actor, case.pharmacy)
    else:
        name = case.worker.get_full_name() or case.worker.email
        customer, _ = Customer.objects.get_or_create(owner=actor, name=name, email=case.worker.email,
            defaults={'legal_name': name, 'contact_name': name, 'payment_terms_days': 14})
        # The business issues its own invoice. Never use a manager's personal
        # bank account as the pharmacy's remittance destination.
        defaults.update(issuer_name=case.pharmacy.abn_entity_name or case.pharmacy.name,
                        issuer_abn=case.pharmacy.abn or '', issuer_address=_pharmacy_address(case.pharmacy),
                        gst_registered=bool(case.pharmacy.abn_gst_registered),
                        bank_account_name='', bsb='', account_number='')
    today = timezone.localdate()
    data = {**defaults, 'request_key': str(uuid5(NAMESPACE_URL, f'chemisttasker:cancellation-invoice:{case.pk}')),
            'customer_id': customer.pk, 'invoice_date': str(today), 'due_date': str(today + timedelta(days=14)),
            'issuer_entity_type': 'sole_trader' if worker_receives else 'company',
            'price_mode': 'exclusive', 'super_mode': 'none', 'super_confirmed': False,
            'reference': f'Cancellation {case.pk}',
            'notes': 'Cancellation pay. Review GST and remittance details before sending. No superannuation applies.',
            'lines': [{'description': f'Cancellation pay — booking {case.snapshot["shift_id"]}',
                       'category_code': 'Miscellaneous', 'unit': 'Item', 'quantity': '1.00',
                       'unit_price': str(case.fee_amount), 'discount': '0.00',
                       'tax_code': 'GST' if defaults['gst_registered'] else 'OUT_OF_SCOPE',
                       'super_eligible': False}]}
    invoice = save_draft(actor, data)
    invoice.source_snapshot = {'source': 'BOOKING_CANCELLATION', 'cancellation_id': str(case.pk),
                               'fee_amount': str(case.fee_amount), 'policy': case.snapshot['policy_version'],
                               'assignment_ids': list(case.occurrences.values_list('original_assignment_id', flat=True))}
    invoice.save(update_fields=['source_snapshot'])
    record_revision_state(invoice)
    invoice.refresh_from_db()
    case.invoice = invoice
    case.save(update_fields=['invoice', 'updated_at'])
    return invoice
