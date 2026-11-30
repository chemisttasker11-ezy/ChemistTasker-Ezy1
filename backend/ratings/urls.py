"""URL ownership for the ratings API."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter
from ratings.views import RatingViewSet
from ratings.completion_views import CompletionReviewsView
from ratings.private_block_views import PharmacyWorkerBlockView


router = DefaultRouter()
router.include_root_view = False
router.register(r'ratings', RatingViewSet, basename='rating')

urlpatterns = [
    path('ratings/completed-shifts/', CompletionReviewsView.as_view()),
    path('ratings/pharmacy-worker-blocks/<int:pharmacy_id>/<int:worker_id>/', PharmacyWorkerBlockView.as_view()),
    path('', include(router.urls)),
]
