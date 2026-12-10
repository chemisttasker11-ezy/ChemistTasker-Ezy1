"""
Calendar and Work Notes API views.
Uses current pharmacy, organization and confirmed working-day authority.
"""
from datetime import date, timedelta

from django.db.models import F, Q
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date

from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from memberships.models import Membership
from organizations.access import org_wide_admin_organization_ids
from organizations.models import Pharmacy
from team_calendar.models import (CalendarEvent, WorkNote, WorkNoteAssignee, WorkNoteChecklistCompletion,
                                 WorkNoteChecklistItem, WorkNoteCompletion)
from team_calendar.serializers import CalendarEventSerializer, CalendarFeedSerializer, WorkNoteSerializer
from team_calendar.recurrence import expand_recurrence_dates
from team_calendar.scope import CalendarScopeMixin, request_calendar_scope, refresh_mutation_scope
from team_calendar.audit import snapshot, record_change
from team_calendar.completion import invalidate_signoff, reset_edited_completion


def _query_id(request, name):
    """Query parameter `name` as an integer id; None when absent or empty. A malformed value is a 400."""
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return int(value)
    except ValueError:
        raise ValidationError({name: "A valid integer is required."})


def _query_date(request, name):
    """Query parameter `name` as a date; None when absent or empty. A malformed value is a 400.

    Accepts what the views accepted before: ISO 8601 dates (date.fromisoformat) and the forms the ORM parses for a
    DateField (django.utils.dateparse.parse_date, e.g. 2026-3-1)."""
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        pass
    try:
        parsed = parse_date(value)
    except ValueError:   # well formed but impossible, e.g. 2026-02-30
        parsed = None
    if parsed is None:
        raise ValidationError({name: "Invalid date format. Use YYYY-MM-DD."})
    return parsed


class CalendarEventViewSet(
    CalendarScopeMixin,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """
    ViewSet for calendar events.
    Supports pharmacy-scoped and organization-scoped events.
    """
    serializer_class = CalendarEventSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        user = self.request.user
        pharmacy_id = _query_id(self.request, 'pharmacy_id')
        organization_id = _query_id(self.request, 'organization_id')
        date_from = _query_date(self.request, 'date_from')
        date_to = _query_date(self.request, 'date_to')
        source = self.request.query_params.get('source')
        
        queryset = CalendarEvent.objects.select_related(
            'pharmacy', 'organization', 'created_by', 'source_membership'
        )
        
        # Scope by pharmacy or organization
        if pharmacy_id is not None:
            accessible = self.get_accessible_pharmacy_ids(user)
            if pharmacy_id not in accessible:
                return CalendarEvent.objects.none()
            queryset = queryset.filter(pharmacy_id=pharmacy_id)
            
            # Filter out birthdays if user can't view them
            if not self.can_view_birthdays(user, pharmacy_id):
                queryset = queryset.exclude(source=CalendarEvent.Source.BIRTHDAY)
        elif organization_id is not None:
            accessible = self.get_accessible_organization_ids(user)
            if organization_id not in accessible:
                return CalendarEvent.objects.none()
            queryset = queryset.filter(organization_id=organization_id)
        else:
            # Return events for all accessible pharmacies/orgs
            pharmacy_ids = self.get_accessible_pharmacy_ids(user)
            org_ids = self.get_accessible_organization_ids(user)
            queryset = queryset.filter(
                Q(pharmacy_id__in=pharmacy_ids) | Q(organization_id__in=org_ids)
            )
        
        # Outside workers see occurrences, even when the series began before
        # the requested range. Their actual dates are restricted below.
        scope = self.calendar_scope(user)
        if date_from:
            queryset = queryset.filter(Q(date__gte=date_from) | Q(pharmacy_id__in=scope.booked))
        if date_to:
            queryset = queryset.filter(date__lte=date_to)
        
        # Source filter
        if source:
            queryset = queryset.filter(source=source)
        
        queryset = self.calendar_scope(user).restrict(queryset, events=True, occurrence=_query_date(self.request, 'occurrence_date'), lower=date_from, upper=date_to)
        return queryset.order_by('date', 'start_time')
    
    @transaction.atomic
    def perform_create(self, serializer):
        refresh_mutation_scope(self.request)
        pharmacy_id = self.request.data.get('pharmacy')
        organization_id = self.request.data.get('organization')
        
        if pharmacy_id:
            if not self.can_manage_calendar(self.request.user, int(pharmacy_id)):
                raise PermissionDenied("You don't have permission to create events for this pharmacy.")
            if organization_id and serializer.validated_data['pharmacy'].organization_id != int(organization_id):
                raise PermissionDenied("Organization must match the pharmacy's organization.")
        elif organization_id:
            # Check org admin permissions
            accessible = self.get_accessible_organization_ids(self.request.user)
            if int(organization_id) not in accessible:
                raise PermissionDenied("You don't have access to this organization.")
            # Only org admins can create org-level events
            if int(organization_id) not in org_wide_admin_organization_ids(self.request.user):
                raise PermissionDenied("Only organization admins can create organization-level events.")
        else:
            raise ValidationError({"pharmacy": "Either pharmacy or organization is required."})

        for name in ('date_from', 'date_to', 'occurrence_date'):
            _query_date(self.request, name)
        row = serializer.save()
        record_change(row, actor=self.request.user, action='create', after=snapshot(row))
    
    @transaction.atomic
    def perform_update(self, serializer):
        event = CalendarEvent.objects.select_for_update().get(pk=serializer.instance.pk)
        refresh_mutation_scope(self.request)
        serializer.instance = event
        before = snapshot(event)
        
        # Can't edit auto-generated events
        if event.source != CalendarEvent.Source.MANUAL:
            raise PermissionDenied("Cannot edit auto-generated events.")
        
        if event.pharmacy_id:
            if not self.can_manage_calendar(self.request.user, event.pharmacy_id):
                raise PermissionDenied("You don't have permission to edit this event.")
        elif event.organization_id:
            if event.organization_id not in org_wide_admin_organization_ids(self.request.user):
                raise PermissionDenied("Only organization admins can edit organization-level events.")
        
        dest_pharmacy = serializer.validated_data.get('pharmacy', event.pharmacy)
        dest_organization = serializer.validated_data.get('organization', event.organization)
        if (getattr(dest_pharmacy, 'pk', None) != event.pharmacy_id
                or getattr(dest_organization, 'pk', None) != event.organization_id):
            raise PermissionDenied("Cannot reassign a calendar event to another pharmacy or organization.")
        row = serializer.save()
        record_change(row, actor=self.request.user, action='update', before=before, after=snapshot(row))
    
    @transaction.atomic
    def perform_destroy(self, instance):
        instance = CalendarEvent.objects.select_for_update().get(pk=instance.pk)
        refresh_mutation_scope(self.request)
        if instance.source != CalendarEvent.Source.MANUAL:
            raise PermissionDenied("Cannot delete auto-generated events.")
        
        if instance.pharmacy_id:
            if not self.can_manage_calendar(self.request.user, instance.pharmacy_id):
                raise PermissionDenied("You don't have permission to delete this event.")
        elif instance.organization_id:
            if instance.organization_id not in org_wide_admin_organization_ids(self.request.user):
                raise PermissionDenied("Only organization admins can delete organization-level events.")
        
        record_change(instance, actor=self.request.user, action='delete', before=snapshot(instance))
        instance.delete()


class WorkNoteViewSet(
    CalendarScopeMixin,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """
    ViewSet for work notes.
    Scoped to pharmacy level.
    """
    serializer_class = WorkNoteSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        user = self.request.user
        pharmacy_id = _query_id(self.request, 'pharmacy_id')
        date_from = _query_date(self.request, 'date_from')
        date_to = _query_date(self.request, 'date_to')
        status_filter = self.request.query_params.get('status')
        assigned_to_me = self.request.query_params.get('assigned_to_me')
        
        queryset = WorkNote.objects.select_related(
            'pharmacy', 'created_by'
        ).prefetch_related('assignees__membership__user')
        
        # Scope by pharmacy or user's accessible pharmacies
        if pharmacy_id is not None:
            accessible = self.get_accessible_pharmacy_ids(user)
            if pharmacy_id not in accessible:
                return WorkNote.objects.none()
            queryset = queryset.filter(pharmacy_id=pharmacy_id)
        else:
            pharmacy_ids = self.get_accessible_pharmacy_ids(user)
            queryset = queryset.filter(pharmacy_id__in=pharmacy_ids)
        
        # Outside workers see occurrences, even when the series began before
        # the requested range. Their actual dates are restricted below.
        scope = self.calendar_scope(user)
        if date_from:
            queryset = queryset.filter(Q(date__gte=date_from) | Q(pharmacy_id__in=scope.booked))
        if date_to:
            queryset = queryset.filter(date__lte=date_to)
        
        # Status filter
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        
        # Filter to notes assigned to current user or general notes
        if assigned_to_me == 'true':
            my_membership_ids = list(
                Membership.objects.filter(user=user, is_active=True)
                .values_list('id', flat=True)
            )
            queryset = queryset.filter(
                Q(assignees__membership_id__in=my_membership_ids) | Q(is_general=True)
            ).distinct()
        
        queryset = self.calendar_scope(user).restrict(queryset, occurrence=_query_date(self.request, 'occurrence_date'), lower=date_from, upper=date_to)
        return queryset.order_by('-date', '-created_at')
    
    @transaction.atomic
    def perform_create(self, serializer):
        refresh_mutation_scope(self.request)
        pharmacy_id = self.request.data.get('pharmacy')
        
        if not pharmacy_id:
            raise ValidationError({"pharmacy": "This field is required."})
        
        if not self.can_create_work_notes(self.request.user, int(pharmacy_id)):
            raise PermissionDenied("You don't have permission to create work notes for this pharmacy.")
        
        row = serializer.save()
        record_change(row, actor=self.request.user, action='create', after=snapshot(row))
    
    @transaction.atomic
    def perform_update(self, serializer):
        note = WorkNote.objects.select_for_update().get(pk=serializer.instance.pk)
        refresh_mutation_scope(self.request)
        serializer.instance = note
        before = snapshot(note)
        
        if not self.can_create_work_notes(self.request.user, note.pharmacy_id) or (
            note.planner_managed and not self.can_manage_calendar(self.request.user, note.pharmacy_id)
        ):
            raise PermissionDenied("You don't have permission to edit this work note.")
        
        target = serializer.validated_data.get('pharmacy', note.pharmacy)
        if getattr(target, 'pk', None) != note.pharmacy_id:
            raise PermissionDenied("Cannot reassign a work note to another pharmacy.")
        if note.recurrence and note.recurrence.get('excluded_dates') and 'recurrence' in serializer.validated_data:
            rule = serializer.validated_data['recurrence']
            current = {key: value for key, value in note.recurrence.items() if key != 'excluded_dates'}
            if rule != current:
                raise ValidationError({'recurrence': 'This series has individual changes. Keep its repeat schedule or create a new series.'})
            serializer.validated_data['recurrence'] = note.recurrence
        row = serializer.save()
        after = snapshot(row)
        strict_fields = {'date', 'due_time', 'recurrence', 'assignee_membership_ids', 'is_general'}
        if row.requires_on_duty_pharmacist and any(before.get(key) != after.get(key) for key in strict_fields):
            from team_calendar.drafts import build_roster, planner_staff
            ids = after['assignee_membership_ids']
            roster = build_roster(row.pharmacy_id, {row.date}, lock=True)
            members = planner_staff(row.pharmacy_id, ids, lock=True)
            if (row.recurrence or row.is_general or not row.due_time or not ids
                or not all(pk in members and roster.available(members[pk], row.date, row.due_time)
                           and roster.has_current_pharmacist_registration(members[pk], row.date) for pk in ids)):
                raise ValidationError({'assignees': 'Keep this as one-off work with a due time and assign only on-duty pharmacists with current verified general registration.'})
        certification_fields = {'title', 'body', 'date', 'due_time', 'recurrence', 'assignee_membership_ids', 'is_general', 'status'}
        if row.signed_off_at and any(before.get(key) != after.get(key) for key in certification_fields):
            invalidate_signoff(row, self.request.user, 'signed_work_edited')
            reset_edited_completion(row, self.request.user)
            after = snapshot(row)
        record_change(row, actor=self.request.user, action='update', before=before, after=after)
    
    @transaction.atomic
    def perform_destroy(self, instance):
        instance = WorkNote.objects.select_for_update().get(pk=instance.pk)
        refresh_mutation_scope(self.request)
        if not self.can_create_work_notes(self.request.user, instance.pharmacy_id) or (
            instance.planner_managed and not self.can_manage_calendar(self.request.user, instance.pharmacy_id)
        ):
            raise PermissionDenied("You don't have permission to delete this work note.")
        
        record_change(instance, actor=self.request.user, action='delete', before=snapshot(instance))
        instance.delete()

    def _get_occurrence_date(self, request, note):
        raw = request.data.get('occurrence_date', request.query_params.get('occurrence_date'))
        try:
            day = note.date if raw is None else date.fromisoformat(raw)
        except (TypeError, ValueError):
            raise ValidationError({'occurrence_date': 'Invalid date format. Use YYYY-MM-DD.'})
        valid = (bool(expand_recurrence_dates(note.date, note.recurrence, day, day))
                 if note.recurrence else day == note.date)
        if not valid:
            raise ValidationError({'occurrence_date': 'There is no occurrence on this date.'})
        return day

    def _get_user_membership(self, user, pharmacy_id):
        return Membership.objects.filter(
            user=user,
            pharmacy_id=pharmacy_id,
            is_active=True, status=Membership.Status.ACCEPTED,
        ).first()
    
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def mark_done(self, request, pk=None):
        """Mark a work note as done."""
        note = WorkNote.objects.select_for_update().get(pk=self.get_object().pk)
        refresh_mutation_scope(self.request)
        if not self.can_create_work_notes(request.user, note.pharmacy_id):
            raise PermissionDenied('Working-day calendar access is read-only.')
        membership = self._get_user_membership(request.user, note.pharmacy_id)
        if not membership:
            raise PermissionDenied("You don't have an active membership for this pharmacy.")

        if not note.is_general and not WorkNoteAssignee.objects.filter(
            work_note=note,
            membership=membership,
        ).exists() and not self.can_manage_calendar(request.user, note.pharmacy_id):
            raise PermissionDenied("You can only mark notes assigned to you as done.")

        occurrence_date = self._get_occurrence_date(request, note)
        completion, created = WorkNoteCompletion.objects.get_or_create(
            work_note=note,
            membership=membership,
            occurrence_date=occurrence_date,
            defaults={
                "completed_at": timezone.now(),
                "completed_by": request.user,
            },
        )
        if created:
            record_change(note, actor=request.user, action='complete', entity_type='completion',
                          before={'membership_id': membership.pk, 'occurrence_date': occurrence_date.isoformat(), 'completed': False},
                          after={'membership_id': membership.pk, 'occurrence_date': occurrence_date.isoformat(), 'completed': True, 'completed_at': completion.completed_at.isoformat()})
        return Response(self.get_serializer(note).data)
    
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def mark_open(self, request, pk=None):
        """Mark a work note as open."""
        note = WorkNote.objects.select_for_update().get(pk=self.get_object().pk)
        refresh_mutation_scope(self.request)
        if not self.can_create_work_notes(request.user, note.pharmacy_id):
            raise PermissionDenied('Working-day calendar access is read-only.')
        membership = self._get_user_membership(request.user, note.pharmacy_id)
        if not membership:
            raise PermissionDenied("You don't have an active membership for this pharmacy.")

        occurrence_date = self._get_occurrence_date(request, note)
        deleted, _ = WorkNoteCompletion.objects.filter(
            work_note=note,
            membership=membership,
            occurrence_date=occurrence_date,
        ).delete()
        if deleted:
            invalidate_signoff(note, request.user, 'work_reopened')
            record_change(note, actor=request.user, action='reopen', entity_type='completion',
                          before={'membership_id': membership.pk, 'occurrence_date': occurrence_date.isoformat(), 'completed': True},
                          after={'membership_id': membership.pk, 'occurrence_date': occurrence_date.isoformat(), 'completed': False})
        return Response(self.get_serializer(note).data)

    @action(detail=True, methods=['post'], url_path='checklist/(?P<item_id>[0-9]+)/toggle')
    @transaction.atomic
    def checklist_toggle(self, request, pk=None, item_id=None):
        """Set one checklist line to the requested state; retrying does not flip it."""
        note = WorkNote.objects.select_for_update().get(pk=self.get_object().pk)
        refresh_mutation_scope(request)
        if not self.can_create_work_notes(request.user, note.pharmacy_id):
            raise PermissionDenied('Working-day calendar access is read-only.')
        membership = self._get_user_membership(request.user, note.pharmacy_id)
        if not membership:
            raise PermissionDenied("You don't have an active membership for this pharmacy.")
        item = WorkNoteChecklistItem.objects.select_for_update().filter(pk=item_id, work_note=note).first()
        if item is None:
            return Response({'detail': 'This checklist item is no longer available.'}, status=404)
        if not note.is_general and not WorkNoteAssignee.objects.filter(
            work_note=note, membership=membership,
        ).exists() and not self.can_manage_calendar(request.user, note.pharmacy_id):
            raise PermissionDenied("You can only tick items on notes assigned to you.")
        occurrence_date = self._get_occurrence_date(request, note)
        checked = request.data.get('checked')
        if type(checked) is not bool:
            raise ValidationError({'checked': 'Choose checked or unchecked.'})
        rows = WorkNoteChecklistCompletion.objects.filter(
            item=item, membership=membership, occurrence_date=occurrence_date,
        )
        facts = {'item_id': item.pk, 'membership_id': membership.pk, 'occurrence_date': occurrence_date.isoformat()}
        if checked:
            completion, created = rows.get_or_create(defaults={
                'item': item, 'membership': membership, 'occurrence_date': occurrence_date, 'completed_by': request.user,
            })
            if created:
                record_change(note, actor=request.user, action='complete', entity_type='checklist',
                              before={**facts, 'completed': False},
                              after={**facts, 'completed': True, 'completed_at': completion.completed_at.isoformat()})
        elif rows.delete()[0]:
            invalidate_signoff(note, request.user, 'checklist_item_reopened')
            record_change(note, actor=request.user, action='reopen', entity_type='checklist',
                          before={**facts, 'completed': True}, after={**facts, 'completed': False})
        return Response(self.get_serializer(
            note, context={**self.get_serializer_context(), 'occurrence_date': occurrence_date},
        ).data)


class CalendarFeedView(CalendarScopeMixin, viewsets.ViewSet):
    """
    Aggregated calendar feed combining events and work notes.
    Provides a single endpoint for the calendar UI.
    """
    permission_classes = [permissions.IsAuthenticated]
    
    def list(self, request):
        user = request.user
        pharmacy_id = _query_id(request, 'pharmacy_id')
        organization_id = _query_id(request, 'organization_id')
        
        # Default to current month
        today = timezone.now().date()
        date_from = _query_date(request, 'date_from') or today.replace(day=1)
        date_to = _query_date(request, 'date_to')
        if date_to is None:
            # End of month
            next_month = date_from.replace(day=28) + timedelta(days=4)
            date_to = next_month - timedelta(days=next_month.day)
        
        if date_to < date_from or (date_to - date_from).days > 366:
            raise ValidationError({'date_to': 'Choose a date range of at most one year.'})

        # Get accessible IDs
        accessible_pharmacy_ids = self.get_accessible_pharmacy_ids(user)
        accessible_org_ids = self.get_accessible_organization_ids(user)
        
        # Build event query
        event_query = CalendarEvent.objects.select_related(
            'pharmacy', 'organization', 'created_by'
        )
        
        # Build work note query
        work_note_query = WorkNote.objects.select_related(
            'pharmacy', 'created_by'
        ).prefetch_related('assignees__membership__user')
        
        if pharmacy_id is not None:
            if pharmacy_id not in accessible_pharmacy_ids:
                return Response({"error": "Access denied"}, status=status.HTTP_403_FORBIDDEN)
            event_query = event_query.filter(pharmacy_id=pharmacy_id)
            work_note_query = work_note_query.filter(pharmacy_id=pharmacy_id)
            
            # Filter birthdays based on permissions
            if not self.can_view_birthdays(user, pharmacy_id):
                event_query = event_query.exclude(source=CalendarEvent.Source.BIRTHDAY)
        elif organization_id is not None:
            if organization_id not in accessible_org_ids:
                return Response({"error": "Access denied"}, status=status.HTTP_403_FORBIDDEN)
            event_query = event_query.filter(organization_id=organization_id)
            # Work notes are pharmacy-scoped, so get org's pharmacies
            org_pharmacy_ids = list(
                Pharmacy.objects.filter(organization_id=organization_id)
                .values_list('id', flat=True)
            )
            work_note_query = work_note_query.filter(
                pharmacy_id__in=set(org_pharmacy_ids) & set(accessible_pharmacy_ids)
            )
        else:
            event_query = event_query.filter(
                Q(pharmacy_id__in=accessible_pharmacy_ids) | 
                Q(organization_id__in=accessible_org_ids)
            )
            work_note_query = work_note_query.filter(pharmacy_id__in=accessible_pharmacy_ids)
        
        date_from_iso = date_from.isoformat()
        recurring_event_q = (
            Q(recurrence__isnull=False)
            & ~Q(recurrence={})
            & Q(date__lte=date_to)
            & (
                Q(recurrence__until_date__isnull=True)
                | Q(recurrence__until_date="")
                | Q(recurrence__until_date__gte=date_from_iso)
            )
        )
        event_query = event_query.filter(
            ((Q(recurrence__isnull=True) | Q(recurrence={})) & Q(date__gte=date_from, date__lte=date_to))
            | recurring_event_q
        )

        recurring_note_q = (
            Q(recurrence__isnull=False)
            & ~Q(recurrence={})
            & Q(date__lte=date_to)
            & (
                Q(recurrence__until_date__isnull=True)
                | Q(recurrence__until_date="")
                | Q(recurrence__until_date__gte=date_from_iso)
            )
        )
        work_note_query = work_note_query.filter(
            ((Q(recurrence__isnull=True) | Q(recurrence={})) & Q(date__gte=date_from, date__lte=date_to))
            | recurring_note_q
        )

        scope = self.calendar_scope(user)
        events = list(scope.restrict(event_query, events=True).order_by('date', 'start_time'))
        work_notes = list(scope.restrict(work_note_query).order_by('date'))

        note_pharmacy_ids = {note.pharmacy_id for note in work_notes}
        membership_map = {}
        if note_pharmacy_ids:
            membership_map = {
                m.pharmacy_id: m.id
                for m in Membership.objects.filter(
                    user=user,
                    is_active=True, status=Membership.Status.ACCEPTED,
                    pharmacy_id__in=note_pharmacy_ids,
                )
            }

        admin_pharmacy_ids = {
            pharmacy_id
            for pharmacy_id in note_pharmacy_ids
            if self.can_manage_calendar(user, pharmacy_id)
        }

        completion_set = set()
        if work_notes and membership_map:
            completion_set = set(
                WorkNoteCompletion.objects.filter(
                    work_note_id__in=[note.id for note in work_notes],
                    membership_id__in=membership_map.values(),
                    occurrence_date__gte=date_from,
                    occurrence_date__lte=date_to,
                ).values_list("work_note_id", "membership_id", "occurrence_date")
            )

        completion_by_map = {}
        completions_for_manager = {}
        if work_notes and admin_pharmacy_ids:
            completion_rows = (
                WorkNoteCompletion.objects.filter(
                    work_note_id__in=[note.id for note in work_notes],
                    work_note__pharmacy_id__in=admin_pharmacy_ids,
                    membership__pharmacy_id=F("work_note__pharmacy_id"),
                    occurrence_date__gte=date_from,
                    occurrence_date__lte=date_to,
                )
                .select_related("membership__user")
            )
            for completion in completion_rows:
                key = (completion.work_note_id, completion.occurrence_date)
                completions_for_manager.setdefault(key, set()).add(completion.membership_id)
                user_obj = completion.membership.user
                if user_obj is None:
                    continue
                name = (
                    user_obj.get_full_name()
                    or user_obj.email
                    or f"User {user_obj.id}"
                )
                completion_by_map.setdefault(key, []).append(name)

        serialized_events = []
        for evt in events:
            base_data = CalendarEventSerializer(evt, many=False, context={'request': request}).data
            rec_dates = expand_recurrence_dates(evt.date, evt.recurrence, date_from, date_to)
            if not rec_dates and not evt.recurrence:
                if evt.pharmacy_id in scope.booked and evt.date not in scope.days_for(evt):
                    continue
                base_data['is_occurrence'] = False
                serialized_events.append(base_data)
            else:
                for occurrence in rec_dates:
                    if evt.pharmacy_id in scope.booked and occurrence not in scope.days_for(evt):
                        continue
                    occurrence_data = dict(base_data)
                    occurrence_data['occurrence_date'] = occurrence.isoformat()
                    occurrence_data['series_id'] = base_data['id']
                    occurrence_data['is_occurrence'] = True
                    occurrence_data['id'] = f"{base_data['id']}-{occurrence.isoformat()}"
                    occurrence_data['date'] = occurrence.isoformat()
                    serialized_events.append(occurrence_data)

        checklist_by_note = {}
        note_items = list(WorkNoteChecklistItem.objects.filter(work_note__in=work_notes))
        item_note = {}
        for item in note_items:
            checklist_by_note.setdefault(item.work_note_id, []).append(item)
            item_note[item.pk] = item.work_note_id
        checklist_done_set = set()
        checklist_name_map = {}
        manager_checklist_completion = {}
        if note_items:
            checklist_rows = (WorkNoteChecklistCompletion.objects
                .filter(item__in=[item.pk for item in note_items], occurrence_date__gte=date_from, occurrence_date__lte=date_to)
                .select_related('membership__user'))
            note_pharmacy = {note.id: note.pharmacy_id for note in work_notes}
            for completion in checklist_rows:
                key = (completion.item_id, completion.membership_id, completion.occurrence_date)
                checklist_done_set.add(key)
                pharmacy_id = note_pharmacy.get(item_note.get(completion.item_id))
                if pharmacy_id in admin_pharmacy_ids:
                    manager_checklist_completion.setdefault(
                        (completion.item_id, completion.occurrence_date), set(),
                    ).add(completion.membership_id)
                    user_obj = completion.membership.user
                    if user_obj is None:
                        continue
                    name = user_obj.get_full_name() or user_obj.email or f"User {user_obj.id}"
                    checklist_name_map.setdefault((completion.item_id, completion.occurrence_date), []).append(name)

        def checklist_payload(note, day, membership_id):
            rows = []
            for item in checklist_by_note.get(note.id, []):
                entry = {'id': item.pk, 'label': item.label, 'ordering': item.ordering,
                         'done': bool(membership_id) and (item.pk, membership_id, day) in checklist_done_set}
                if note.pharmacy_id in admin_pharmacy_ids:
                    entry['completed_by'] = checklist_name_map.get((item.pk, day), [])
                rows.append(entry)
            return rows

        serialized_notes = []
        for note in work_notes:
            base_data = WorkNoteSerializer(note, many=False, context={'request': request}).data
            membership_id = membership_map.get(note.pharmacy_id)
            rec_dates = expand_recurrence_dates(note.date, note.recurrence, date_from, date_to)
            if not rec_dates and not note.recurrence:
                if note.pharmacy_id in scope.booked and note.date not in scope.days_for(note):
                    continue
                if membership_id:
                    base_data['status'] = (
                        WorkNote.Status.DONE
                        if (note.id, membership_id, note.date) in completion_set
                        else WorkNote.Status.OPEN
                    )
                if note.pharmacy_id in admin_pharmacy_ids:
                    key = (note.id, note.date)
                    base_data['completed_by'] = completion_by_map.get(key, [])
                    qualified = set(completions_for_manager.get(key, ()))
                    for line in checklist_by_note.get(note.pk, ()):
                        qualified &= manager_checklist_completion.get((line.pk, note.date), set())
                    assignees = {entry.membership_id for entry in note.assignees.all()}
                    base_data['can_sign_off'] = bool(qualified and assignees.issubset(qualified) and not note.signed_off_at)
                base_data['checklist_items'] = checklist_payload(note, note.date, membership_id)
                base_data['is_occurrence'] = False
                serialized_notes.append(base_data)
            else:
                for occurrence in rec_dates:
                    if note.pharmacy_id in scope.booked and occurrence not in scope.days_for(note):
                        continue
                    occurrence_data = dict(base_data)
                    if membership_id:
                        occurrence_data['status'] = (
                            WorkNote.Status.DONE
                            if (note.id, membership_id, occurrence) in completion_set
                            else WorkNote.Status.OPEN
                        )
                    if note.pharmacy_id in admin_pharmacy_ids:
                        occurrence_data['completed_by'] = completion_by_map.get(
                            (note.id, occurrence),
                            [],
                        )
                    occurrence_data['checklist_items'] = checklist_payload(note, occurrence, membership_id)
                    occurrence_data['occurrence_date'] = occurrence.isoformat()
                    occurrence_data['series_id'] = base_data['id']
                    occurrence_data['is_occurrence'] = True
                    occurrence_data['id'] = f"{base_data['id']}-{occurrence.isoformat()}"
                    occurrence_data['date'] = occurrence.isoformat()
                    serialized_notes.append(occurrence_data)

        data = {
            'events': serialized_events,
            'work_notes': serialized_notes,
            'date_from': date_from.isoformat(),
            'date_to': date_to.isoformat(),
            'pharmacy_id': pharmacy_id,
            'organization_id': organization_id,
        }
        
        return Response(data)
