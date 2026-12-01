from django.contrib import admin

from .models import (
    CoverageRequirement,
    MembershipWorkSettings,
    RosterOperation,
    RosterRevisionState,
    Timesheet,
    TimesheetApproval,
    TimesheetCheck,
    TimesheetCheckDecision,
    TimesheetComment,
    TimesheetManifest,
    TimesheetPeriod,
    TimesheetRevision,
    TimesheetSegment,
    WorkforceLeaveRequest,
)

for model in [
    CoverageRequirement, MembershipWorkSettings, RosterOperation, RosterRevisionState,
    Timesheet, TimesheetApproval, TimesheetCheck, TimesheetCheckDecision,
    TimesheetComment, TimesheetManifest, TimesheetPeriod, TimesheetRevision,
    TimesheetSegment,
]:
    admin.site.register(model)


@admin.register(WorkforceLeaveRequest)
class WorkforceLeaveRequestAdmin(admin.ModelAdmin):
    """Inspect existing leave/history; decisions belong to the canonical workflow."""

    actions = None
    readonly_fields = tuple(field.name for field in WorkforceLeaveRequest._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
