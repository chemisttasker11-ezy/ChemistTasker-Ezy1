"""Domain-owned case projections exposed through the support privacy boundary."""
from support.case_history import register_case_history, register_hidden_cases
from users.support_history import legal_agreement_history, account_transition_history
from shifts.support_history import cancellation_case_history, party_case_ids, require_independent_case_reviewer


def _own_booking_payment_ids(actor):
    from billing.cancellation_eligibility import own_booking_payments
    from billing.models import ShiftPayment
    return ShiftPayment.objects.filter(own_booking_payments(actor)).values_list("pk", flat=True)


def configure_support_history():
    register_case_history("users.LegalAgreement", "users.view_legalagreement", legal_agreement_history)
    register_case_history("users.User", "users.view_user", account_transition_history)
    register_case_history("shifts.BookingCancellation", "shifts.view_bookingcancellation", cancellation_case_history,
                          reviewer_check=require_independent_case_reviewer)
    # Payment refund decisions name no subject; the booked worker still never reads their own payment's.
    register_hidden_cases("billing.ShiftPayment", _own_booking_payment_ids)
    # Internal reliability decisions name no subject; a party never reads its own case in Support history.
    register_hidden_cases("shifts.BookingCancellation", party_case_ids)
