"""Transaction-owned payment hooks, bound to their owners at composition."""
from django.dispatch import Signal


# A delegated payer must receive an explicit current-scope decision. The invoice
# and the acting user have been locked before this question is asked.
received_payment_authorized = Signal()

# Receivers persist the notice inside the payment transaction. Transport starts
# only after commit; receiver failure must roll back the payment and its notice.
payment_recorded = Signal()
