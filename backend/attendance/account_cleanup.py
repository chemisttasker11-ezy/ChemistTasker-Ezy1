"""Private phone evidence is not the payroll ledger and is removed on account erasure."""
from attendance.models import WorkerShiftEvidence


def delete_private_shift_evidence(user):
    return WorkerShiftEvidence.objects.filter(user=user).delete()
