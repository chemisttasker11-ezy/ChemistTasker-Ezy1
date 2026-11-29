"""Django admin for the chat app (moved from client_profile/admin.py)."""
from django.contrib import admin
from django.db import transaction
from django.utils import timezone
from chat.models import ChatReport, Message


admin.site.register(Message)


@admin.register(ChatReport)
class ChatReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'room_id', 'message_id', 'reason', 'created_at', 'resolved_at')
    list_filter = ('reason', 'resolved_at')
    readonly_fields = ('reporter', 'reported_user', 'room_id', 'message_id', 'subject_key',
                       'reason', 'details', 'reported_body', 'created_at', 'resolved_at', 'resolved_by')
    actions = ('resolve_reports',)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.action(description='Resolve selected chat reports', permissions=['change'])
    @transaction.atomic
    def resolve_reports(self, request, queryset):
        # Resolve once, retaining original evidence and the first resolving actor.
        for report in queryset.select_for_update().filter(resolved_at__isnull=True):
            report.resolved_at = timezone.now()
            report.resolved_by = request.user
            report.save(update_fields=['resolved_at', 'resolved_by'])
            self.log_change(request, report, 'Resolved chat report')
