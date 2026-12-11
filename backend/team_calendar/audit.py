"""Before/after snapshots written in the same transaction as each calendar action."""
import json
from django.core.serializers.json import DjangoJSONEncoder
from team_calendar.models import CalendarChange, CalendarEvent


def snapshot(row):
    fields = ['id', 'pharmacy_id', 'date', 'title', 'recurrence', 'created_by_id', 'created_at', 'updated_at']
    if isinstance(row, CalendarEvent):
        fields += ['organization_id', 'description', 'start_time', 'end_time', 'all_day', 'source', 'source_membership_id']
    else:
        fields += ['body', 'due_time', 'requires_on_duty_pharmacist', 'status', 'notify_on_shift_start', 'is_general']
    data = {field: getattr(row, field) for field in fields}
    if not isinstance(row, CalendarEvent):
        data['signed_off_at'] = row.signed_off_at
        data['signed_off_by_id'] = row.signed_off_by_id
        data['assignee_membership_ids'] = sorted(row.assignees.values_list('membership_id', flat=True))
    return json.loads(json.dumps(data, cls=DjangoJSONEncoder))


def record_change(row, *, actor, action, before=None, after=None, entity_type=None):
    return CalendarChange.objects.create(
        pharmacy_id=row.pharmacy_id, organization_id=getattr(row, 'organization_id', None),
        actor=actor, actor_reference=getattr(actor, 'pk', None),
        entity_type=entity_type or ('event' if isinstance(row, CalendarEvent) else 'note'),
        entity_id=row.pk, action=action, before=before or {}, after=after or {},
    )
