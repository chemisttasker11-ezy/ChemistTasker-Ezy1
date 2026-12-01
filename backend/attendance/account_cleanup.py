"""Private phone evidence is not the payroll ledger and is removed on account erasure."""
from attendance.models import LocationClockReceipt, WorkerShiftEvidence


def delete_private_shift_evidence(user):
    LocationClockReceipt.objects.filter(user=user).delete()
    return WorkerShiftEvidence.objects.filter(user=user).delete()
