"""Django admin for the chat app (moved from client_profile/admin.py)."""
from django.contrib import admin
from chat.models import ChatReport, ChatReportReview, Message
from chat.moderation import claim_chat_report, resolve_chat_report


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    # Do not let generic admin forms bypass the scanner or mutate evidence.
    exclude = ('attachment',)
    readonly_fields = ('attachment_scan_state', 'attachment_filename')

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class ChatReportReviewInline(admin.TabularInline):
    model = ChatReportReview
    fields = ('actor', 'action', 'created_at')
    readonly_fields = fields
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(ChatReport)
class ChatReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'room_id', 'message_id', 'reason', 'created_at', 'assigned_to', 'resolved_at')
    list_filter = ('reason', 'assigned_to', 'resolved_at')
    readonly_fields = ('reporter', 'reported_user', 'room_id', 'message_id', 'subject_key',
                       'reason', 'details', 'reported_body', 'created_at', 'assigned_to', 'assigned_at', 'resolved_at', 'resolved_by')
    actions = ('claim_reports', 'resolve_reports')
    inlines = (ChatReportReviewInline,)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.action(description='Assign selected unclaimed reports to me', permissions=['change'])
    def claim_reports(self, request, queryset):
        for report in queryset:
            if claim_chat_report(report.pk, request.user):
                self.log_change(request, report, 'Claimed chat report')

    @admin.action(description='Resolve selected chat reports', permissions=['change'])
    def resolve_reports(self, request, queryset):
        for report in queryset:
            if resolve_chat_report(report.pk, request.user):
                self.log_change(request, report, 'Resolved chat report')
