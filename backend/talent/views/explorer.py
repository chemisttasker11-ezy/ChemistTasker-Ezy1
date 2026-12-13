"""Talent/explorer posts API: feeds, public feed, create/update/delete, views and reactions."""
import json

from rest_framework import permissions, serializers, viewsets
from rest_framework.renderers import JSONRenderer
from infrastructure.request_fingerprint import request_fingerprint
from rest_framework.pagination import PageNumberPagination
from datetime import timedelta

from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding
from talent.models import ExplorerPost, ExplorerPostReaction, PitchCreateRequest
from django.db import models
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from django.db.models import Avg, Count, Q
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.db import transaction
from django.shortcuts import get_object_or_404
from talent.post_visibility import discoverable_talent_posts, visible_profile_posts
from talent.post_views import record_post_view
from talent.ranking import inherited_professional_rank, preserve_deleted_professional_rank, ranked_posts
from talent.serializers.explorer import (
    ExplorerPostReadSerializer,
    ExplorerPostWriteSerializer,
    PublicExplorerPostReadSerializer,
)


# -----------------------------------------------------------------------------
# Explorer 
# -----------------------------------------------------------------------------
class IsPostOwner(permissions.BasePermission):
    """
    Object-level check: user must own the post (author_user or explorer_profile).
    """

    def has_object_permission(self, request, view, obj):
        if not request.user or not request.user.is_authenticated:
            return False
        if getattr(obj, "author_user_id", None) == request.user.id:
            return True
        return getattr(obj.explorer_profile, "user_id", None) == request.user.id


NEWCOMER_REPOST_WINDOW = timedelta(days=7)


class TalentPostPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


@method_decorator(never_cache, name="dispatch")
class ExplorerPostViewSet(viewsets.ModelViewSet):
    """
    Authenticated users can view.
    Only Explorers (who own the profile) can create/update/delete/react.
    """
    queryset = (
        ExplorerPost.objects
        .select_related("explorer_profile__user", "author_user")
        .order_by("-created_at", "-pk")
    )
    parser_classes = (MultiPartParser, FormParser, JSONParser)
    pagination_class = TalentPostPagination

    def get_queryset(self):
        from ratings.models import Rating

        qs = super().get_queryset()
        own_list = self.action == 'list' and self.request.user.is_authenticated and self.request.query_params.get('mine') == 'true'
        if self.action in ('list', 'feed', 'public_feed') and not own_list:
            qs = ranked_posts(qs)
        if self.action not in ('update', 'partial_update', 'destroy') and not own_list:
            # Pausing preserves the author's post for a later resume, but removes
            # it from current discovery. Both modern and legacy ownership apply.
            closed_states = ('PAUSED', 'DELETION_PENDING', 'DELETED')
            qs = qs.exclude(author_user__account_lifecycle__state__in=closed_states).exclude(
                explorer_profile__user__account_lifecycle__state__in=closed_states,
            )
        if self.action == "public_feed":
            # Narrow QR lookup BEFORE the visibility walk; the public rule still applies.
            public_reference = self.request.query_params.get('reference_code')
            if public_reference is not None:
                if not isinstance(public_reference, str) or not public_reference or len(public_reference) > 100:
                    raise ValidationError({'reference_code': 'Invalid public listing reference.'})
                qs = qs.filter(reference_code=public_reference)
        if self.action == "list" and self.request.query_params.get("mine") == "true":
            qs = qs.filter(Q(author_user=self.request.user) | Q(explorer_profile__user=self.request.user))
        elif self.action not in ("update", "partial_update", "destroy", "renew", "confirm_availability"):
            qs = qs.filter(pk__in=[post.pk for post in discoverable_talent_posts(qs)])
        return qs.annotate(
            rating_average=Avg(
                "author_user__ratings_received_as_worker__stars",
                filter=Q(author_user__ratings_received_as_worker__direction=Rating.Direction.OWNER_TO_WORKER),
            ),
            rating_count=Count(
                "author_user__ratings_received_as_worker",
                filter=Q(author_user__ratings_received_as_worker__direction=Rating.Direction.OWNER_TO_WORKER),
                distinct=True,
            ),
        )

    # --------- serializers ---------
    def get_serializer_class(self):
        if self.action in ["create", "update", "partial_update"]:
            return ExplorerPostWriteSerializer
        return ExplorerPostReadSerializer

    # --------- permissions ---------
    def get_permissions(self):
        # Read-only endpoints → any authenticated user
        read_actions = ["list", "retrieve", "feed", "by_profile", "add_view"]
        public_read_actions = ["public_feed"]

        # Owner-required writes → must be Explorer (ownership checked later)
        owner_write_actions = ["create", "update", "partial_update", "destroy"]

        # Reactions → any authenticated user (no Explorer requirement)
        react_actions = ["like", "unlike"]

        if self.action in public_read_actions:
            return [AllowAny()]
        if self.action in read_actions:
            return [permissions.IsAuthenticated()]
        if self.action in owner_write_actions:
            return [permissions.IsAuthenticated()]
        if self.action in react_actions:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated()]


    @transaction.atomic
    def create(self, request, *args, **kwargs):
        self._require_create_access()
        # Lock order: user, receipt, then newcomer profile.
        request.user = type(request.user).objects.select_for_update().get(pk=request.user.pk)
        self._require_create_access()
        try:
            key = serializers.UUIDField().run_validation(request.headers.get('Idempotency-Key'))
        except ValidationError:
            return Response({'code': 'IDEMPOTENCY_KEY_REQUIRED',
                             'detail': 'Please update the app before posting your pitch.'}, status=400)
        fingerprint = request_fingerprint(request.data)
        now = timezone.now()
        receipt, created = PitchCreateRequest.objects.get_or_create(
            author=request.user, operation='talent.pitch.create', key=key,
            defaults={'fingerprint': fingerprint, 'created_at': now,
                      'replay_expires_at': now + timedelta(days=30)},
        )
        if not created:
            # Serialize replay against SET_NULL deletion and receipt cleanup.
            receipt = PitchCreateRequest.objects.select_for_update().get(pk=receipt.pk)
            code, detail, status = None, None, 410
            if receipt.fingerprint != fingerprint:
                code, detail, status = 'IDEMPOTENCY_PAYLOAD_MISMATCH', 'This pitch was saved with different details. Open the original pitch for editing.', 409
            elif receipt.post_id is None:
                code, detail = 'PITCH_DELETED', 'This pitch was deleted. Review your pitches before starting a new one.'
            elif receipt.response_body is None or receipt.replay_expires_at <= timezone.now():
                code, detail = 'IDEMPOTENCY_REPLAY_EXPIRED', 'This save receipt has expired. Review the original pitch before starting a new one.'
            if code:
                return Response({'code': code, 'detail': detail, 'post_id': receipt.original_post_id}, status=status)
            return Response(receipt.response_body, status=receipt.response_status, headers=receipt.response_headers)
        response = super().create(request, *args, **kwargs)
        receipt.post_id = receipt.original_post_id = response.data['id']
        receipt.response_status = response.status_code
        receipt.response_body = json.loads(JSONRenderer().render(response.data))
        receipt.response_headers = {name: value for name, value in response.items() if name.lower() == 'location'}
        receipt.save(update_fields=['post', 'original_post_id', 'response_status', 'response_body', 'response_headers'])
        return response

    def _require_create_access(self):
        if not (self.request.user.is_explorer() or self.request.user.is_pharmacist() or self.request.user.is_otherstaff()):
            raise PermissionDenied("Only pharmacists, the pharmacy team and people new to pharmacy can create posts.")
        self._require_public_staff_access()

    def perform_create(self, serializer):
        """
        Enforce that the creating user owns the explorer_profile (if provided)
        and stamp author_user.
        """
        self._require_create_access()
        explorer_profile = serializer.validated_data.get("explorer_profile")
        if explorer_profile is not None and explorer_profile.user_id != self.request.user.id:
            raise PermissionDenied("You can only post from your own explorer profile.")
        self._require_no_other_live_post()
        if self.request.user.is_explorer():
            self._create_newcomer_post(serializer)
            return
        now = timezone.now()
        serializer.save(author_user=self.request.user, renewed_at=now, availability_confirmed_at=now,
                        feed_rank_at=inherited_professional_rank(self.request.user, now))

    @transaction.atomic
    def _create_newcomer_post(self, serializer):
        """New to pharmacy: one active post; a re-post within 7 days keeps the previous post's place in the feed."""
        profile = ExplorerOnboarding.objects.select_for_update().get(user=self.request.user)
        previous = profile.last_talent_post_at
        now = timezone.now()
        post = serializer.save(author_user=self.request.user, explorer_profile=profile, renewed_at=now, availability_confirmed_at=now)
        if previous and timezone.now() - previous < NEWCOMER_REPOST_WINDOW:
            ExplorerPost.objects.filter(pk=post.pk).update(created_at=previous)
            post.created_at = previous
        else:
            profile.last_talent_post_at = post.created_at
            profile.save(update_fields=["last_talent_post_at"])

    def _require_no_other_live_post(self, exclude_id=None):
        # Caller holds the author row lock for create, update and renew.
        posts = ExplorerPost.objects.filter(
            Q(author_user=self.request.user)
            | Q(author_user__isnull=True, explorer_profile__user=self.request.user)
        ).exclude(pk=exclude_id)
        if any(post.is_talent_board_visible() for post in posts):
            raise ValidationError({"detail": "You already have a live talent post. Edit it or wait until it expires."})

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        # Do not allow concurrent edits/renewals to revive two expired listings.
        request.user = type(request.user).objects.select_for_update().get(pk=request.user.pk)
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        instance = self.get_object()
        self.check_object_permissions_for_write(instance)
        self._require_public_staff_access()
        was_undated = instance.is_undated_availability
        post = serializer.save()
        if post.is_undated_availability and not was_undated:
            post.availability_confirmed_at = timezone.now()
            post.save(update_fields=['availability_confirmed_at', 'updated_at'])
        if post.is_talent_board_visible():
            self._require_no_other_live_post(exclude_id=post.pk)

    @action(detail=True, methods=["post"], url_path="renew")
    @transaction.atomic
    def renew(self, request, pk=None):
        request.user = type(request.user).objects.select_for_update().get(pk=request.user.pk)
        post = get_object_or_404(
            ExplorerPost.objects.select_for_update(of=("self",)).filter(
                Q(author_user=request.user)
                | Q(author_user__isnull=True, explorer_profile__user=request.user)
            ), pk=pk,
        )
        self._require_create_access()
        if post.hidden_at:
            raise PermissionDenied("A moderated listing cannot be renewed.")
        self._require_no_other_live_post(exclude_id=post.pk)
        latest = post.latest_availability_date()
        if post.post_kind != "FULL_TIME_APPLICATION" and latest and latest < timezone.localdate():
            raise ValidationError({"detail": "Update your availability dates before renewing."})
        now = timezone.now()
        if post.availability_expires_at and post.availability_expires_at <= now:
            raise ValidationError({"detail": "Confirm your current availability before renewing this pitch."})
        post.renewed_at = now
        post.is_anonymous = True
        post.save(update_fields=["renewed_at", "is_anonymous", "updated_at"])
        return Response({"id": post.pk, "expires_at": post.expires_at.isoformat(), "is_anonymous": True})

    @action(detail=True, methods=["post"], url_path="confirm-availability")
    @transaction.atomic
    def confirm_availability(self, request, pk=None):
        request.user = type(request.user).objects.select_for_update().get(pk=request.user.pk)
        post = get_object_or_404(
            ExplorerPost.objects.select_for_update(of=("self",)).filter(
                Q(author_user=request.user)
                | Q(author_user__isnull=True, explorer_profile__user=request.user)
            ), pk=pk,
        )
        self._require_create_access()
        if post.hidden_at:
            raise PermissionDenied("A moderated listing cannot be confirmed.")
        if not post.is_undated_availability:
            raise ValidationError({"detail": "Only undated availability needs confirmation."})
        now = timezone.now()
        # Confirmation cannot renew an expired listing or revive a second live one.
        if post.expires_at > now:
            self._require_no_other_live_post(exclude_id=post.pk)
        # Duplicate or early retries are harmless; don't silently extend the clock
        # again when this cycle has already been confirmed.
        if now >= post.availability_confirmation_due_at:
            post.availability_confirmed_at = now
            post.save(update_fields=["availability_confirmed_at", "updated_at"])
        return Response({
            "id": post.pk,
            "expires_at": post.expires_at.isoformat(),
            "availability_confirmation_due_at": post.availability_confirmation_due_at.isoformat(),
            "availability_expires_at": post.availability_expires_at.isoformat(),
        })

    def _require_public_staff_access(self):
        """An owner invitation grants internal membership, not public Talent access."""
        user = self.request.user
        from users.lifecycle_policy import require_current_account_participation
        require_current_account_participation(user)
        if user.role == "EXPLORER":
            profile = ExplorerOnboarding.objects.filter(user=user).first()
            if not user.is_active or not profile or not profile.verified:
                raise PermissionDenied("Verify your profile (your mobile, or photo ID if you are overseas) before posting on the talent hub.")
            return
        if user.role not in ("PHARMACIST", "OTHER_STAFF"):
            return
        profile = (PharmacistOnboarding if user.role == "PHARMACIST" else OtherStaffOnboarding).objects.filter(user=user).first()
        if not user.is_active or not user.is_mobile_verified or not profile or not profile.verified:
            raise PermissionDenied("Verify your public-platform onboarding before publishing availability.")
        if user.role == "PHARMACIST" and not profile.ahpra_verified:
            raise PermissionDenied("A verified pharmacist registration is required to publish availability.")
        # A passed expiry date never blocks publishing: the register is rechecked in the background.
        from onboarding.verification.state import queue_public_recheck
        transaction.on_commit(lambda: queue_public_recheck(user), robust=True)

    @transaction.atomic
    def perform_destroy(self, instance):
        # Use the publication lock before reading the final rank or deleting.
        self.check_object_permissions_for_write(instance)
        author = type(self.request.user).objects.select_for_update().get(pk=self.request.user.pk)
        instance = get_object_or_404(ExplorerPost.objects.select_for_update(of=('self',)), pk=instance.pk)
        self.check_object_permissions_for_write(instance)
        preserve_deleted_professional_rank(author, instance, timezone.now())
        instance.delete()

    def check_object_permissions_for_write(self, obj):
        if not IsPostOwner().has_object_permission(self.request, self, obj):
            raise PermissionDenied("Only the owner can modify this post.")

    # --------- Feeds ---------
    def _discovery_feed(self, request, serializer_class):
        from talent.discovery import TalentDiscoveryQuery, filter_visible_posts
        query = TalentDiscoveryQuery(data=request.query_params, context={'request': request})
        query.is_valid(raise_exception=True)
        posts = list(self.filter_queryset(self.get_queryset()))
        serializer = serializer_class(posts, many=True, context={'request': request})
        matched, facets = filter_visible_posts(posts, serializer, query.validated_data)
        page = self.paginate_queryset(matched)
        rows = serializer_class(page if page is not None else matched, many=True, context={'request': request}).data
        response = self.get_paginated_response(rows) if page is not None else Response(rows)
        if page is not None:
            response.data['facets'] = facets
        return response

    @action(detail=False, methods=["get"], url_path="feed")
    def feed(self, request):
        """Newest-first visible cards, matched and counted before pagination."""
        return self._discovery_feed(request, ExplorerPostReadSerializer)

    @action(detail=False, methods=["get"], url_path="public-feed", permission_classes=[AllowAny])
    def public_feed(self, request):
        """
        Public feed for non-authenticated users.
        A bounded reference-code lookup supports safe QR preview of published posts.
        """
        return self._discovery_feed(request, PublicExplorerPostReadSerializer)

    @action(detail=False, methods=["get"], url_path=r"by-profile/(?P<profile_id>[^/.]+)")
    def by_profile(self, request, profile_id=None):
        qs = visible_profile_posts(self.get_queryset().filter(explorer_profile_id=profile_id), request.user)
        page = self.paginate_queryset(qs)
        ser = ExplorerPostReadSerializer(page or qs, many=True, context={"request": request})
        if page is not None:
            return self.get_paginated_response(ser.data)
        return Response(ser.data)

    @action(detail=False, methods=['post'], url_path='offer-by-reference')
    def offer_by_reference(self, request):
        from talent.booking_offers import offer_to_talent_reference

        return Response(offer_to_talent_reference(
            actor=request.user, reference=request.data.get('reference_code'),
            shift_id=request.data.get('shift_id'), slot_id=request.data.get('slot_id'),
            slot_date=request.data.get('slot_date'),
        ))

    # --------- Lightweight counters ---------
    @action(detail=True, methods=["post"], url_path="view")
    def add_view(self, request, pk=None):
        """Count a currently visible post once per authenticated viewer per day."""
        post = self.get_object()
        return Response({"view_count": record_post_view(post, request.user)})

    # Historical like/unlike routes now represent private per-reader bookmarks.
    @action(detail=True, methods=["post"], url_path="like")
    def like(self, request, pk=None):
        """Save a visible card privately; repeat requests are harmless."""
        post = self.get_object()
        created = False
        with transaction.atomic():
            obj, created = ExplorerPostReaction.objects.get_or_create(post=post, user=request.user)
        return Response({"liked": True, "saved": True, "created": created})

    @action(detail=True, methods=["post"], url_path="unlike")
    def unlike(self, request, pk=None):
        """Remove only this reader's private bookmark."""
        post = self.get_object()
        with transaction.atomic():
            deleted, _ = ExplorerPostReaction.objects.filter(post=post, user=request.user).delete()
        return Response({"liked": False, "saved": False, "deleted": bool(deleted)})
