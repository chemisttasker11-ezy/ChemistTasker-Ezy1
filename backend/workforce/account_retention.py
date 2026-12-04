"""Pay agreements and timesheets retain their existing owner identity."""
from workforce.models import EmploymentEngagement, Timesheet


def financial_identity_requirements(user):
    records = []
    if EmploymentEngagement.objects.filter(membership__user_id=user.pk).exists():
        records.append('workforce.EmploymentEngagement')
    if Timesheet.objects.filter(user_id=user.pk).exists():
        records.append('workforce.Timesheet')
    return records
