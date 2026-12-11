"""URL ownership for team calendar and work-note APIs."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter
from team_calendar.views import CalendarEventViewSet, CalendarFeedView, WorkNoteViewSet
from team_calendar.starters import StarterDetailView, StarterListView
from team_calendar.draft_copy import DraftCopyView
from team_calendar.drafts import DraftDetailView, DraftListView, DraftPublishView, DraftReadinessView, DraftRosterView, SignOffView, WeekSummaryView
from team_calendar.occurrence_overrides import OccurrenceReassignView
from team_calendar.target_management import TargetManage, TargetPortfolio
from team_calendar.targets import TargetContributions, TargetList, TargetVoid
from team_calendar.history import CalendarHistoryView
from team_calendar.overview import CalendarScopeView, CalendarDailyView


router = DefaultRouter()
router.include_root_view = False
router.register(r'calendar-events', CalendarEventViewSet, basename='calendar-event')
router.register(r'work-notes', WorkNoteViewSet, basename='work-note')
router.register(r'calendar-feed', CalendarFeedView, basename='calendar-feed')

urlpatterns = [path('calendar-scope/', CalendarScopeView.as_view()),
               path('calendar-daily/', CalendarDailyView.as_view()),
               path('calendar-targets/portfolio/', TargetPortfolio.as_view()),
               path('calendar-targets/<int:pharmacy_id>/', TargetList.as_view()),
               path('calendar-targets/<int:pharmacy_id>/<int:target_id>/manage/', TargetManage.as_view()),
               path('calendar-targets/<int:pharmacy_id>/<int:target_id>/contributions/', TargetContributions.as_view()),
               path('calendar-targets/<int:pharmacy_id>/<int:target_id>/contributions/<int:entry_id>/void/', TargetVoid.as_view()),
               path('calendar-history/', CalendarHistoryView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/', DraftListView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/starters/', StarterListView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/starters/<int:starter_id>/', StarterDetailView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/summary/', WeekSummaryView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/sign-off/', SignOffView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/roster/', DraftRosterView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/readiness/', DraftReadinessView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/copy-last-week/', DraftCopyView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/publish/', DraftPublishView.as_view()),
               path('calendar-drafts/<int:pharmacy_id>/<int:draft_id>/', DraftDetailView.as_view()),
               path('work-notes/<int:note_id>/reassign-occurrence/', OccurrenceReassignView.as_view()),
               path('', include(router.urls))]
