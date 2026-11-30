"""Domain-owned case projections exposed through the support privacy boundary."""
from support.case_history import register_case_history
from users.support_history import legal_agreement_history, account_transition_history
from shifts.support_history import cancellation_case_history


def configure_support_history():
    register_case_history("users.LegalAgreement", "users.view_legalagreement", legal_agreement_history)
    register_case_history("users.User", "users.view_user", account_transition_history)
    register_case_history("shifts.BookingCancellation", "shifts.view_bookingcancellation", cancellation_case_history)
