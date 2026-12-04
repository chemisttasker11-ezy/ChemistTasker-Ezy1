"""URL ownership for the shift domain.

The three routers are composed separately by core.api_v1_urls so
the API-v1 registration order remains stable.
"""
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from shifts.browse import (
    CommunityShiftViewSet,
    PublicJobBoardView,
    PublicShiftViewSet,
    SharedShiftDetailView,
)
from shifts.description_templates import ShiftDescriptionTemplateViewSet
from shifts.lifecycle import ActiveShiftViewSet, ConfirmedShiftViewSet, HistoryShiftViewSet, ShiftDetailViewSet
from shifts.my_shifts import MyConfirmedShiftsViewSet, MyHistoryShiftsViewSet
from shifts.leave import LeaveRequestViewSet
from shifts.offers import (
    ShiftInterestViewSet,
    ShiftOfferViewSet,
    ShiftRejectionViewSet,
    ShiftSavedViewSet,
)
from shifts.holiday_views import PublicHolidayRegionsView
from shifts.worker_requests import WorkerShiftRequestViewSet
from shifts.posting_copy import PostingCopySeedView
from shifts.posting_drafts import PostingDraftDetailView, PostingDraftListView
from shifts.posting_templates import PostingTemplateDetailView, PostingTemplateListView
from shifts.agreement_views import BookingAgreementListView, BookingAgreementPdfView
from shifts.withdrawal_views import WithdrawableOffersView
from shifts.booking_note_views import BookingNotesView
from shifts.reminder_views import BookingReminderOccurrenceView
from shifts.requirement_views import (
    OfferRequirementsView, OfferRequirementsReviewView, ShiftOfferRequirementsView, OwnOfferRequirementsView,
)
from shifts.post_lifecycle_views import ShiftPostingStateView
from shifts.cancellation_views import (BookingCancellationsView, CancellationPreviewView,
                                       CancellationCreateView, CancellationCaseView, CancellationReferralView)
from shifts.history_outcomes import BookingHistoryOutcomesView
from shifts.whole_post_cancellation_preview import WholePostCancellationPreviewView


discovery_router = DefaultRouter()
discovery_router.include_root_view = False
discovery_router.register(r"community-shifts", CommunityShiftViewSet, basename="community-shifts")
discovery_router.register(r"public-shifts", PublicShiftViewSet, basename="public-shifts")
discovery_router.register(
    r"shift-description-templates",
    ShiftDescriptionTemplateViewSet,
    basename="shift-description-template",
)

lifecycle_router = DefaultRouter()
lifecycle_router.include_root_view = False
lifecycle_router.register(r"shifts/active", ActiveShiftViewSet, basename="active-shifts")
lifecycle_router.register(r"shifts/confirmed", ConfirmedShiftViewSet, basename="confirmed-shifts")
lifecycle_router.register(r"shifts/history", HistoryShiftViewSet, basename="history-shifts")
lifecycle_router.register(r"shifts", ShiftDetailViewSet, basename="shift")

engagement_router = DefaultRouter()
engagement_router.include_root_view = False
engagement_router.register(r"shift-interests", ShiftInterestViewSet, basename="shift-interests")
engagement_router.register(r"shift-rejections", ShiftRejectionViewSet, basename="shift-rejections")
engagement_router.register(r"shift-saved", ShiftSavedViewSet, basename="shift-saved")
engagement_router.register(r"shift-offers", ShiftOfferViewSet, basename="shift-offers")
engagement_router.register(r"my-confirmed-shifts", MyConfirmedShiftsViewSet, basename="my-confirmed-shifts")
engagement_router.register(r"my-history-shifts", MyHistoryShiftsViewSet, basename="my-history-shifts")
engagement_router.register(r"leave-requests", LeaveRequestViewSet, basename="leaverequest")
engagement_router.register(r"worker-shift-requests", WorkerShiftRequestViewSet, basename="worker-shift-requests")

router = DefaultRouter()
router.include_root_view = False
router.registry.extend(discovery_router.registry)
router.registry.extend(lifecycle_router.registry)
router.registry.extend(engagement_router.registry)

urlpatterns = [
    path('booking-reminders/<int:assignment_id>/', BookingReminderOccurrenceView.as_view(), name='booking-reminder-occurrence'),
    path('shifts/<int:shift_id>/booking-notes/', BookingNotesView.as_view(), name='booking-notes'),
    path('shift-offer-requirements/', OwnOfferRequirementsView.as_view(), name='own-offer-requirements'),
    path('shifts/<int:shift_id>/offer-requirements/', ShiftOfferRequirementsView.as_view(), name='shift-offer-requirements'),
    path('shift-offers/<int:offer_id>/requirements/', OfferRequirementsView.as_view(), name='offer-requirements'),
    path('shift-offers/<int:offer_id>/review-requirements/', OfferRequirementsReviewView.as_view(), name='review-offer-requirements'),
    path('shifts/<int:shift_id>/posting-state/', ShiftPostingStateView.as_view(), name='shift-posting-state'),
    path('shifts/<int:shift_id>/copy-seed/', PostingCopySeedView.as_view(), name='shift-posting-copy-seed'),
    path('booking-history-outcomes/', BookingHistoryOutcomesView.as_view(), name='booking-history-outcomes'),
    path('booking-cancellations/', BookingCancellationsView.as_view(), name='booking-cancellations'),
    path('booking-cancellation-referral/', CancellationReferralView.as_view(), name='booking-cancellation-referral'),
    path('booking-cancellations/<uuid:case_id>/', CancellationCaseView.as_view(), name='booking-cancellation-case'),
    path('shifts/<int:shift_id>/cancellation-preview/', CancellationPreviewView.as_view(), name='booking-cancellation-preview'),
    path('shifts/<int:shift_id>/whole-post-cancellation-preview/', WholePostCancellationPreviewView.as_view(), name='whole-post-cancellation-preview'),
    path('shifts/<int:shift_id>/cancellations/', CancellationCreateView.as_view(), name='booking-cancellation-create'),
    path('shifts/<int:shift_id>/withdrawable-offers/', WithdrawableOffersView.as_view(), name='withdrawable-offers'),
    path('shifts/<int:shift_id>/agreements/', BookingAgreementListView.as_view(), name='booking-agreements'),
    path('shift-agreements/<uuid:pk>/pdf/', BookingAgreementPdfView.as_view(), name='booking-agreement-pdf'),
    path('shift-posting-drafts/', PostingDraftListView.as_view(), name='shift-posting-draft-list'),
    path('shift-posting-drafts/<uuid:pk>/', PostingDraftDetailView.as_view(), name='shift-posting-draft-detail'),
    path('shift-posting-templates/', PostingTemplateListView.as_view(), name='shift-posting-template-list'),
    path('shift-posting-templates/<uuid:pk>/', PostingTemplateDetailView.as_view(), name='shift-posting-template-detail'),
    path("holidays/regions/", PublicHolidayRegionsView.as_view(), name="holiday-region-choices"),
    path("public-job-board/", PublicJobBoardView.as_view(), name="public-job-board"),
    path("view-shared-shift/", SharedShiftDetailView.as_view(), name="view-shared-shift"),
    path('', include(router.urls)),
]
