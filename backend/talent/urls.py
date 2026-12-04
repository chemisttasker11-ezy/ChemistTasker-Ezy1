"""URL ownership for talent availability and explorer APIs."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter
from talent.views.availability import UserAvailabilityViewSet
from talent.views.pharmacy_unavailability import PharmacyUnavailabilityViewSet
from talent.views.explorer import ExplorerPostViewSet
from talent.views.saved_contacts import SavedProfessionalContactsView, SavedProfessionalContactDetailView


availability_router = DefaultRouter()
availability_router.include_root_view = False
availability_router.register(r'user-availability', UserAvailabilityViewSet, basename='user-availability')
availability_router.register(r'pharmacy-unavailability', PharmacyUnavailabilityViewSet, basename='pharmacy-unavailability')

explorer_router = DefaultRouter()
explorer_router.include_root_view = False
explorer_router.register(r'explorer-posts', ExplorerPostViewSet, basename='explorer-post')

# Combined router remains available for app-local consumers; client_profile mounts the
# two registries separately to preserve the legacy API-root ordering exactly.
router = DefaultRouter()
router.include_root_view = False
router.registry.extend(availability_router.registry)
router.registry.extend(explorer_router.registry)

from talent.views.personal_calendar import (PersonalCalendarConnectionView, PersonalCalendarSyncView,
                                           PersonalWorkCalendarView, PersonalCalendarBusyView)

urlpatterns = [
    path('personal-calendar/work/', PersonalWorkCalendarView.as_view(), name='personal-calendar-work'),
    path('personal-calendar/busy/', PersonalCalendarBusyView.as_view(), name='personal-calendar-busy'),
    path('personal-calendar/<uuid:device_id>/', PersonalCalendarConnectionView.as_view(), name='personal-calendar-connection'),
    path('personal-calendar/<uuid:device_id>/sync/', PersonalCalendarSyncView.as_view(), name='personal-calendar-sync'),
    path('saved-professional-contacts/', SavedProfessionalContactsView.as_view(), name='saved-professional-contacts'),
    path('saved-professional-contacts/<int:contact_id>/', SavedProfessionalContactDetailView.as_view(), name='saved-professional-contact-detail'),
    path('', include(router.urls)),
]
