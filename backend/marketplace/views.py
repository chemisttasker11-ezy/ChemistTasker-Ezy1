import io
import uuid
from functools import wraps
from contextlib import contextmanager

from infrastructure.request_fingerprint import request_fingerprint

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from azure.core.exceptions import ResourceNotFoundError
from PIL import Image, UnidentifiedImageError
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.models import Pharmacy
from .models import (ListingEscalationStep, MarketplaceAuditEvent, MarketplaceCategory, MarketplaceExchange,
                     MarketplaceCatalogueProduct, MarketplaceExchangeParticipant, MarketplaceImage, MarketplaceInternalTransfer, MarketplaceListing, MarketplaceMessage,
                     MarketplaceReport, MarketplaceRequestReceipt, MarketplaceSavedListing, MarketplaceTermsAcceptance)
from .policy import (pharmacy_trade_blocker, CURRENT_TERMS_VERSION, evaluate_marketplace_access,
                     owns_pharmacy, require_current_pharmacy_trade)
from .listing_policy import can_list_category
from .serializers import ExchangeSerializer, ListingWriteSerializer, MessageSerializer, PublicCategorySerializer, PublicListingSerializer, repair_blank_listing_slug
from .services import (accept_exchange, allowed_exchange_actions, assert_listing_manager, buyer_can_contact,
                       can_read_exchange, can_read_listing, image_upload_observed, listing_has_commitment, relistable_state,
                       request_receipt, public_listing_queryset)
from .transfers import scoped_transfers, transfer_payload, transition_transfer
from .notification_port import record_marketplace_update
from .agreement_terms import confirm_agreed_delivery, listing_terms, validate_terms


@contextmanager
def cleanup_written_files():
    files = []
    try:
        yield files
    except Exception:
        for storage, name in files:
            storage.delete(name)
        raise


def replayable(action):
    def decorate(method):
        @wraps(method)
        def wrapped(self, request, pk, *args, **kwargs):
            if not request.user.is_authenticated:
                return Response({"detail": "Authentication credentials were not provided."}, status=401)
            listing = MarketplaceListing.objects.select_related("pharmacy").filter(pk=pk).first()
            if listing:
                assert_listing_manager(request.user, listing)
            key = request.headers.get("Idempotency-Key")
            if key:
                try:
                    key = uuid.UUID(key)
                except ValueError:
                    raise ValidationError({"Idempotency-Key": "Enter a valid UUID."})
            receipt_action = action if action != 'LISTING_ACTION' else {
                'submit': 'LISTING_SUBMIT', 'withdraw': 'LISTING_WITHDRAW', 'relist': 'LISTING_RELIST',
            }.get(args[0] if args else kwargs.get('action'))
            with cleanup_written_files() as written, transaction.atomic():
                request._marketplace_written_files = written
                existing, payload_hash = None, None
                if key and receipt_action:
                    fingerprint = request_fingerprint(request.data)
                    try:
                        existing, payload_hash = request_receipt(request.user, receipt_action, key, {"listing": str(pk), "fingerprint": fingerprint})
                    except ValidationError:
                        return Response({"code": "IDEMPOTENCY_PAYLOAD_MISMATCH"}, status=409)
                else:
                    request.user.__class__.objects.select_for_update(no_key=True).get(pk=request.user.pk)
                    request.user.refresh_from_db()
                listing = MarketplaceListing.objects.select_for_update(of=("self",)).select_related("pharmacy").filter(pk=pk).first()
                if not listing:
                    if existing:
                        return Response({"code": "LISTING_DELETED"}, status=410)
                    raise Http404
                assert_listing_manager(request.user, listing)
                if existing:
                    if receipt_action == "IMAGE_UPLOAD" and not MarketplaceImage.objects.filter(pk=existing.outcome["body"]["id"], listing=listing).exists():
                        return Response({"code": "IMAGE_DELETED"}, status=410)
                    return Response(existing.outcome["body"], status=existing.outcome["status"])
                response = method(self, request, pk, *args, **kwargs)
                if key and receipt_action and 200 <= response.status_code < 300:
                    MarketplaceRequestReceipt.objects.create(actor=request.user, action=receipt_action, client_request_id=key,
                        payload_hash=payload_hash, outcome={"body": dict(response.data), "status": response.status_code})
                return response
        return wrapped
    return decorate


def public_listings():
    return public_listing_queryset().select_related("category", "creator", "audience", "delivery").prefetch_related("images")


class Categories(APIView):
    permission_classes = (AllowAny,)
    def get(self, request):
        rows = MarketplaceCategory.objects.filter(is_active=True, is_medicine=False).order_by("name") if settings.MARKETPLACE_READ_ENABLED else MarketplaceCategory.objects.none()
        return Response(PublicCategorySerializer(rows, many=True).data)


class Listings(APIView):
    permission_classes = (AllowAny,)
    def get(self, request):
        rows = public_listings()
        if category := request.query_params.get("category"):
            rows = rows.filter(category__slug=category)
        if mode := request.query_params.get("mode"):
            rows = rows.filter(mode=mode)
        if search := request.query_params.get("search"):
            rows = rows.filter(title__icontains=search[:100])
        page = self.paginate_queryset(rows.order_by("-published_at", "-id"), request)
        return page

    def paginate_queryset(self, rows, request):
        from rest_framework.pagination import PageNumberPagination
        paginator = PageNumberPagination()
        paginator.page_size = 24
        page = paginator.paginate_queryset(rows, request)
        return paginator.get_paginated_response(PublicListingSerializer(page, many=True, context={"request": request}).data)

    permission_classes_by_method = {"POST": (IsAuthenticated,)}
    def get_permissions(self):
        return [permission() for permission in self.permission_classes_by_method.get(self.request.method, self.permission_classes)]

    @transaction.atomic
    def post(self, request):
        if not settings.MARKETPLACE_ALL_WRITES_ENABLED or not settings.MARKETPLACE_NEW_LISTINGS_ENABLED:
            return Response({"code": "NEW_LISTINGS_DISABLED", "detail": "New listings are not enabled."}, status=503)
        decision = evaluate_marketplace_access(request.user)
        if decision.blockers:
            raise PermissionDenied({"code": decision.blockers[0]["code"], "detail": decision.blockers[0]["message"]})
        data = request.data.copy()
        request_id = data.pop("client_request_id", None)
        if request_id:
            try:
                request_id = uuid.UUID(str(request_id))
            except (TypeError, ValueError, AttributeError):
                raise ValidationError({"client_request_id": "Enter a valid UUID."})
        pharmacy = None
        if data.get("seller_context") == "PHARMACY":
            pharmacy = get_object_or_404(Pharmacy, pk=data.get("pharmacy"))
            if not owns_pharmacy(request.user, pharmacy):
                raise PermissionDenied("Verified current ownership is required.")
            if blocker := pharmacy_trade_blocker(pharmacy):
                raise PermissionDenied(blocker)
        data["slug"] = slugify(data.get("title", "listing"))[:160] or "listing"
        payload = dict(data)
        if request_id:
            existing, payload_hash = request_receipt(request.user, "LISTING_CREATE", request_id, payload)
            decision = evaluate_marketplace_access(request.user)
            if decision.blockers:
                raise PermissionDenied({"code": decision.blockers[0]["code"], "detail": decision.blockers[0]["message"]})
            if pharmacy:
                pharmacy.refresh_from_db()
            if pharmacy and not owns_pharmacy(request.user, pharmacy):
                raise PermissionDenied("Verified current ownership is required.")
            if blocker := pharmacy_trade_blocker(pharmacy):
                raise PermissionDenied(blocker)
            if existing:
                if not MarketplaceListing.objects.filter(pk=existing.outcome["id"]).exists():
                    return Response({"code": "LISTING_DELETED"}, status=410)
                return Response(existing.outcome)
        require_current_pharmacy_trade(pharmacy.pk if pharmacy else None, actor=request.user)
        serializer = ListingWriteSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        listing = serializer.save(creator=request.user, pharmacy=pharmacy, slug=data["slug"])
        MarketplaceAuditEvent.objects.create(actor=request.user, acting_pharmacy=pharmacy, action="LISTING_CREATED", target_type="listing", target_id=str(listing.id))
        record_marketplace_update(event_type='listing_created', target_type='listing', target_id=listing.pk, version=listing.version)
        outcome = dict(ListingWriteSerializer(listing).data)
        if request_id:
            MarketplaceRequestReceipt.objects.create(
                actor=request.user,
                action="LISTING_CREATE",
                client_request_id=request_id,
                payload_hash=payload_hash,
                outcome=outcome,
            )
        return Response(outcome, status=201)


class ListingDetail(APIView):
    permission_classes = (AllowAny,)
    def get(self, request, pk):
        listing = get_object_or_404(public_listings(), pk=pk)
        return Response(PublicListingSerializer(listing, context={"request": request}).data)

    @replayable("LISTING_UPDATE")
    def patch(self, request, pk):
        if not request.user.is_authenticated:
            return Response({"detail": "Authentication credentials were not provided."}, status=401)
        listing = get_object_or_404(MarketplaceListing.objects.select_related("pharmacy", "category", "audience", "delivery"), pk=pk)
        assert_listing_manager(request.user, listing)
        if not settings.MARKETPLACE_ALL_WRITES_ENABLED:
            return Response({"code": "WRITES_DISABLED"}, status=503)
        if listing.publication_status == "PUBLISHED":
            if set(request.data) - {"amount", "expected_version"} or "amount" not in request.data:
                raise ValidationError({"detail": "Published listings support a price change before a deal is accepted."})
            if listing.availability_status != "AVAILABLE" or listing.reservations.filter(active=True).exists():
                return Response({"code": "PRICE_LOCKED_BY_ACCEPTED_DEAL"}, status=409)
        elif listing.publication_status not in ("DRAFT", "REJECTED"):
            raise ValidationError({"publication_status": "This listing cannot be edited in its current state."})
        if request.data.get("expected_version") != listing.version:
            return Response({"code": "STALE_VERSION"}, status=409)
        require_current_pharmacy_trade(listing.pharmacy_id, actor=request.user)
        serializer = ListingWriteSerializer(listing, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        MarketplaceAuditEvent.objects.create(actor=request.user, acting_pharmacy=listing.pharmacy,
            action="LISTING_PRICE_CHANGED" if listing.publication_status == "PUBLISHED" else "LISTING_UPDATED",
            target_type="listing", target_id=str(listing.pk), safe_changes={"version": listing.version})
        record_marketplace_update(event_type='listing_price_changed' if listing.publication_status == 'PUBLISHED' else 'listing_updated',
                                  target_type='listing', target_id=listing.pk, version=listing.version)
        return Response(serializer.data)


class MyAccess(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request):
        response = Response(evaluate_marketplace_access(request.user).payload())
        response["Cache-Control"] = "private, no-store"
        return response


class MyTerms(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        acceptance = MarketplaceTermsAcceptance.objects.filter(user=request.user, version=CURRENT_TERMS_VERSION).first()
        response = Response({"version": CURRENT_TERMS_VERSION, "accepted": acceptance is not None,
                             "accepted_at": acceptance.accepted_at if acceptance else None,
                             "terms_url": "/terms-of-service"})
        response["Cache-Control"] = "private, no-store"
        return response

    def post(self, request):
        if request.data.get("accepted") is not True or request.data.get("version") != CURRENT_TERMS_VERSION:
            raise ValidationError({"detail": "Read the current terms and explicitly confirm this version."})
        acceptance, created = MarketplaceTermsAcceptance.objects.get_or_create(
            user=request.user, version=CURRENT_TERMS_VERSION
        )
        response = Response({"version": CURRENT_TERMS_VERSION, "accepted": True,
                             "accepted_at": acceptance.accepted_at}, status=201 if created else 200)
        response["Cache-Control"] = "private, no-store"
        return response


class ListingEligibility(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request, pk):
        listing = get_object_or_404(MarketplaceListing.objects.select_related("audience", "pharmacy", "pharmacy__owner"), pk=pk)
        pharmacy = Pharmacy.objects.filter(pk=request.query_params.get("pharmacy")).first()
        allowed, blocker = buyer_can_contact(request.user, listing, pharmacy)
        return Response({"can_enquire": allowed, "can_manage": listing.creator_id == request.user.id, "blocker": blocker})


class MyListings(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request):
        rows = MarketplaceListing.objects.filter(creator=request.user).select_related("category", "audience", "delivery")
        return Response(ListingWriteSerializer([row for row in rows if can_read_listing(request.user, row)], many=True).data)


class ListingAction(APIView):
    permission_classes = (IsAuthenticated,)
    @replayable("LISTING_ACTION")
    def post(self, request, pk, action):
        listing = get_object_or_404(MarketplaceListing.objects.select_related("pharmacy", "category", "audience", "delivery"), pk=pk)
        assert_listing_manager(request.user, listing)
        expected = request.data.get("expected_version")
        if expected != listing.version:
            return Response({"code": "STALE_VERSION"}, status=409)
        if action in ('submit', 'withdraw', 'relist') and listing_has_commitment(listing):
            return Response({'code': 'LISTING_COMMITTED', 'detail': 'This item is held by an accepted exchange or internal transfer.'}, status=409)
        if action == "submit" and listing.publication_status in ("DRAFT", "REJECTED", "PENDING_REVIEW"):
            if not settings.MARKETPLACE_ALL_WRITES_ENABLED or not settings.MARKETPLACE_NEW_LISTINGS_ENABLED:
                return Response({"code": "NEW_LISTINGS_DISABLED"}, status=503)
            require_current_pharmacy_trade(listing.pharmacy_id, actor=request.user)
            decision = can_list_category(request.user, listing.category, listing.seller_context, listing.pharmacy)
            if not decision.allowed:
                raise PermissionDenied({"code": decision.code, "detail": decision.message})
            repair_blank_listing_slug(listing)
            try:
                listing.full_clean()
            except DjangoValidationError as exc:
                raise ValidationError(getattr(exc, 'message_dict', {'detail': exc.messages})) from exc
            # Owner answers GM21-Q07/Q17 replace the former pre-publication
            # moderation queue. Reports and explicit hide/reject controls remain.
            listing.publication_status = "PUBLISHED"
            listing.published_at = timezone.now()
        elif action == 'relist' and relistable_state(listing):
            if not settings.MARKETPLACE_ALL_WRITES_ENABLED or not settings.MARKETPLACE_NEW_LISTINGS_ENABLED:
                return Response({'code': 'NEW_LISTINGS_DISABLED'}, status=503)
            require_current_pharmacy_trade(listing.pharmacy_id, actor=request.user)
            decision = can_list_category(request.user, listing.category, listing.seller_context, listing.pharmacy)
            if not decision.allowed:
                raise PermissionDenied({'code': decision.code, 'detail': decision.message})
            repair_blank_listing_slug(listing)
            try:
                listing.full_clean()
            except DjangoValidationError as exc:
                raise ValidationError(getattr(exc, 'message_dict', {'detail': exc.messages})) from exc
            listing.publication_status, listing.availability_status = 'PUBLISHED', 'AVAILABLE'
            listing.published_at = timezone.now()
            listing.escalation_steps.filter(status='PENDING').update(
                status='CANCELLED', cancellation_reason='Listing relisted; confirm a new widening schedule.')
        elif action == "withdraw" and listing.publication_status in ("PUBLISHED", "PENDING_REVIEW"):
            listing.publication_status = "WITHDRAWN"
            listing.availability_status = "WITHDRAWN"
        else:
            return Response({"code": "INVALID_TRANSITION"}, status=409)
        listing.version += 1
        listing.save()
        MarketplaceAuditEvent.objects.create(actor=request.user, acting_pharmacy=listing.pharmacy, action=f"LISTING_{action.upper()}", target_type="listing", target_id=str(listing.id))
        record_marketplace_update(event_type={'submit': 'listing_published', 'withdraw': 'listing_withdrawn', 'relist': 'listing_relisted'}[action],
                                  target_type='listing', target_id=listing.pk, version=listing.version)
        return Response({"publication_status": listing.publication_status, "availability_status": listing.availability_status, "version": listing.version})


class ListingAudience(APIView):
    permission_classes = (IsAuthenticated,)
    @replayable("LISTING_AUDIENCE")
    def post(self, request, pk):
        listing = get_object_or_404(MarketplaceListing.objects.select_related("pharmacy", "audience"), pk=pk)
        assert_listing_manager(request.user, listing)
        if request.data.get("expected_version") != listing.version:
            return Response({"code": "STALE_VERSION"}, status=409)
        require_current_pharmacy_trade(listing.pharmacy_id, actor=request.user)
        circle = request.data.get("current_circle")
        valid = dict(listing.audience.Circle.choices)
        if circle not in valid:
            raise ValidationError({"current_circle": "Invalid circle."})
        order = {"OWNED_CHAIN": 1, "ORGANISATION": 2, "PLATFORM": 3}
        maximum = request.data.get("maximum_circle", circle)
        if maximum not in valid or order[circle] > order[maximum]:
            raise ValidationError({"maximum_circle": "The current circle cannot exceed the confirmed maximum."})
        if listing.seller_context != "PHARMACY":
            raise ValidationError({"current_circle": "Pharmacy circles apply only to pharmacy-owned listings."})
        previous_circle = listing.audience.current_circle
        listing.audience.current_circle = circle
        listing.audience.maximum_circle = maximum
        if listing.pharmacy:
            listing.audience.source_owner_id = listing.pharmacy.owner_id
            listing.audience.source_organization_id = listing.pharmacy.organization_id
        listing.audience.save()
        listing.version += 1
        listing.save(update_fields=("version", "updated_at"))
        for step in request.data.get("schedule", []):
            if step.get("target_circle") not in valid or order[step["target_circle"]] > order[maximum]:
                raise ValidationError({"schedule": "A scheduled circle exceeds the confirmed maximum."})
            ListingEscalationStep.objects.create(listing=listing, target_circle=step["target_circle"], due_at=step["due_at"], schedule_version=listing.version)
        record_marketplace_update(event_type='audience_expanded' if order.get(previous_circle, 0) < order[circle] else 'audience_changed',
                                  target_type='listing', target_id=listing.pk, version=listing.version,
                                  previous_circle=previous_circle)
        return Response({"current_circle": circle, "maximum_circle": listing.audience.maximum_circle, "version": listing.version})


class ListingImages(APIView):
    permission_classes = (IsAuthenticated,)
    parser_classes = (MultiPartParser, FormParser)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method in ('GET', 'HEAD'):
            response['Cache-Control'] = 'private, no-store'
        return response

    def get(self, request, pk):
        actor = get_object_or_404(get_user_model().objects.filter(is_active=True, deleted_at__isnull=True),
                                  pk=request.user.pk)
        listing = get_object_or_404(MarketplaceListing.objects.select_related('pharmacy__owner'),
                                   pk=pk, creator=actor, publication_status__in=('DRAFT', 'REJECTED', 'PUBLISHED'))
        assert_listing_manager(actor, listing)
        supplied = request.headers.get('Idempotency-Key', '')
        try:
            key = uuid.UUID(supplied)
        except ValueError:
            raise ValidationError({'Idempotency-Key': 'Enter a valid UUID.'})
        # Missing, still in flight, or deleted legacy image are deliberately
        # indistinguishable. A request can still commit after this read.
        observed = image_upload_observed(actor, listing, key)
        return Response({'status': 'applied' if observed else 'not_observed'})

    @replayable("IMAGE_UPLOAD")
    def post(self, request, pk):
        listing = get_object_or_404(MarketplaceListing.objects.select_related("pharmacy"), pk=pk)
        assert_listing_manager(request.user, listing)
        require_current_pharmacy_trade(listing.pharmacy_id, actor=request.user)
        positions = set(listing.images.values_list("position", flat=True))
        if len(positions) >= 6:
            raise ValidationError({"image": "A listing can have at most six images."})
        upload = request.FILES.get("image")
        if not upload or upload.size > 4 * 1024 * 1024:
            return Response({"code": "IMAGE_TOO_LARGE_OR_MISSING"}, status=413)
        try:
            source = Image.open(upload)
            source.verify()
            upload.seek(0)
            source = Image.open(upload)
            if source.width * source.height > 20_000_000:
                raise ValueError
            source.thumbnail((2400, 2400))
            safe = source.convert("RGB")
            buffer = io.BytesIO()
            safe.save(buffer, "JPEG", quality=88, optimize=True)
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
            raise ValidationError({"image": "Upload a valid, safe raster image."})
        from django.core.files.base import ContentFile
        row = MarketplaceImage(listing=listing, uploader=request.user, original=upload,
            position=next(i for i in range(6) if i not in positions), width=safe.width, height=safe.height,
            moderation_status="APPROVED")
        try:
            row.save()
            row.derivative.save(f"{uuid.uuid4().hex}.jpg", ContentFile(buffer.getvalue()), save=True)
            request._marketplace_written_files.extend([(row.original.storage, row.original.name), (row.derivative.storage, row.derivative.name)])
        except Exception:
            if row.original and row.original._committed:
                row.original.storage.delete(row.original.name)
            if row.derivative and row.derivative._committed:
                row.derivative.storage.delete(row.derivative.name)
            raise
        record_marketplace_update(event_type='image_added', target_type='listing', target_id=listing.pk, version=f'image:{row.pk}')
        return Response({"id": row.pk, "moderation_status": row.moderation_status}, status=201)


class ImageDetail(APIView):
    permission_classes = (AllowAny,)
    def get(self, request, pk):
        image = get_object_or_404(MarketplaceImage.objects.select_related("listing"), pk=pk)
        public = image.moderation_status == "APPROVED" and public_listing_queryset().filter(pk=image.listing_id).exists()
        owner = request.user.is_authenticated and can_read_listing(request.user, image.listing)
        if not public and not owner:
            raise Http404
        if not image.derivative:
            raise Http404
        try:
            response = FileResponse(image.derivative.open("rb"), content_type="image/jpeg")
        except (FileNotFoundError, ResourceNotFoundError) as exc:
            raise Http404("Listing image is unavailable.") from exc
        response["Cache-Control"] = "public, max-age=300" if public else "private, no-store"
        return response
    @transaction.atomic
    def delete(self, request, pk):
        image = get_object_or_404(MarketplaceImage.objects.select_related("listing", "listing__pharmacy"), pk=pk)
        assert_listing_manager(request.user, image.listing)
        user = request.user.__class__.objects.select_for_update(no_key=True).get(pk=request.user.pk)
        listing = get_object_or_404(MarketplaceListing.objects.select_for_update(of=("self",)).select_related("pharmacy"), pk=image.listing_id)
        assert_listing_manager(user, listing)
        image = get_object_or_404(MarketplaceImage, pk=pk, listing=listing)
        image.delete()
        record_marketplace_update(event_type='image_removed', target_type='listing', target_id=listing.pk, version=f'image:{pk}')
        return Response(status=204)


class Enquiries(APIView):
    permission_classes = (IsAuthenticated,)
    throttle_scope = "marketplace_enquiry"
    @transaction.atomic
    def post(self, request, pk):
        if not settings.MARKETPLACE_CONTACT_ENABLED:
            return Response({"code": "CONTACT_DISABLED"}, status=503)
        # Re-read under the listing lock after acquiring the existing request-receipt actor lock.
        # Do not contact a private/non-discoverable listing by guessing its UUID.
        request.user.__class__.objects.select_for_update(no_key=True).get(pk=request.user.pk)
        request.user.refresh_from_db()
        request_id = request.data.get("client_request_id")
        if not request_id:
            raise ValidationError({"client_request_id": "Required."})
        existing, payload_hash = request_receipt(request.user, "ENQUIRY_CREATE", request_id, request.data)
        if existing:
            # A receipt is a read of an existing enquiry, never authority to start another one.
            listing = get_object_or_404(MarketplaceListing.objects.select_for_update(of=("self",)), pk=pk)
            exchange = listing.exchanges.filter(pk=existing.outcome.get("id"), buyer=request.user).first()
            if exchange is None:
                raise ValidationError({"client_request_id": "REQUEST_ID_REUSED_WITH_DIFFERENT_LISTING"})
            if not can_read_exchange(request.user, exchange):
                raise Http404
            return Response(existing.outcome)
        listing = get_object_or_404(public_listing_queryset().select_for_update(of=("self",)).select_related("audience", "pharmacy", "pharmacy__owner"), pk=pk, availability_status="AVAILABLE")
        buying = Pharmacy.objects.filter(pk=request.data.get("buying_pharmacy")).first()
        allowed, blocker = buyer_can_contact(request.user, listing, buying)
        if not allowed:
            raise PermissionDenied(blocker)
        require_current_pharmacy_trade(listing.pharmacy_id, buying.pk if buying else None, actor=request.user)
        terms = (validate_terms(request.data["terms"], listing) if "terms" in request.data
                 else listing_terms(listing) or {})
        exchange = MarketplaceExchange.objects.create(listing=listing, buyer=request.user, buying_pharmacy=buying, proposed_terms=terms)
        MarketplaceExchangeParticipant.objects.bulk_create([
            MarketplaceExchangeParticipant(exchange=exchange, user=request.user, party_context="BUYER", permissions=["READ", "MESSAGE", "PROPOSE"]),
            MarketplaceExchangeParticipant(exchange=exchange, user=listing.creator, party_context="SELLER", permissions=["READ", "MESSAGE", "ACCEPT"]),
        ])
        if message := str(request.data.get("message", "")).strip():
            MarketplaceMessage.objects.create(exchange=exchange, author=request.user, body=message[:4000])
        from .models import MarketplaceRequestReceipt
        outcome = {"id": str(exchange.id), "state": exchange.state, "version": exchange.version}
        MarketplaceRequestReceipt.objects.create(actor=request.user, action="ENQUIRY_CREATE", client_request_id=request_id, payload_hash=payload_hash, outcome=outcome)
        record_marketplace_update(event_type='exchange_created', target_type='exchange', target_id=exchange.pk, version=exchange.version)
        return Response(outcome, status=201)


def participant_exchange(user, pk, *, for_update=False):
    rows = MarketplaceExchange.objects.select_related('listing__creator', 'listing__pharmacy__owner', 'buying_pharmacy__owner')
    if for_update:
        # Same actor -> listing -> exchange order as enquiry/accept/price changes.
        user.__class__.objects.select_for_update(no_key=True).get(pk=user.pk)
        user.refresh_from_db()
        reference = get_object_or_404(MarketplaceExchange.objects.only('listing_id'), pk=pk)
        get_object_or_404(MarketplaceListing.objects.select_for_update(), pk=reference.listing_id)
        rows = rows.select_for_update(of=('self',))
    exchange = get_object_or_404(rows.prefetch_related('messages'), pk=pk)
    if not can_read_exchange(user, exchange):
        raise Http404
    return exchange


class Exchanges(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request):
        from django.db.models import Q
        rows = MarketplaceExchange.objects.filter(Q(buyer=request.user) | Q(listing__creator=request.user)).select_related("listing")
        return Response(ExchangeSerializer([row for row in rows if can_read_exchange(request.user, row)], many=True, context={"request": request}).data)


class ExchangeDetail(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request, pk):
        return Response(ExchangeSerializer(participant_exchange(request.user, pk), context={"request": request}).data)


class ExchangeMessages(APIView):
    permission_classes = (IsAuthenticated,)
    throttle_scope = "marketplace_message"
    def get(self, request, pk):
        return Response(MessageSerializer(participant_exchange(request.user, pk).messages.all(), many=True).data)
    @transaction.atomic
    def post(self, request, pk):
        exchange = participant_exchange(request.user, pk, for_update=True)
        serializer = MessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.save(exchange=exchange, author=request.user)
        record_marketplace_update(event_type='exchange_message', target_type='exchange', target_id=exchange.pk, version=f'message:{message.pk}')
        return Response(MessageSerializer(message).data, status=201)


class ExchangeAction(APIView):
    permission_classes = (IsAuthenticated,)
    @transaction.atomic
    def post(self, request, pk, action):
        exchange = participant_exchange(request.user, pk, for_update=True)
        expected = request.data.get("expected_version")
        if action == "accept":
            if not settings.MARKETPLACE_NEW_COMMITMENTS_ENABLED or not settings.MARKETPLACE_ALL_WRITES_ENABLED:
                return Response({"code": "NEW_COMMITMENTS_DISABLED"}, status=503)
            if not request.data.get("client_request_id"):
                raise ValidationError({"client_request_id": "Required."})
            try:
                result = accept_exchange(pk, request.user, expected, request.data.get("client_request_id"), request.data)
            except ValidationError as exc:
                return Response(exc.detail, status=409)
            return Response(result)
        if action not in ('decline', 'cancel', 'propose-terms', 'confirm-completion'):
            raise Http404
        existing, payload_hash, request_id = None, None, request.data.get('client_request_id')
        receipt_action = 'EXCHANGE_' + action.upper().replace('-', '_')
        if request_id:
            try:
                request_id = uuid.UUID(str(request_id))
            except (TypeError, ValueError, AttributeError):
                raise ValidationError({'client_request_id': 'Enter a valid UUID.'})
            try:
                existing, payload_hash = request_receipt(request.user, receipt_action, request_id,
                    {'exchange': str(exchange.pk), 'payload': request.data})
            except ValidationError as exc:
                return Response(exc.detail, status=409)
            if existing:
                return Response(existing.outcome)
        if expected != exchange.version:
            return Response({"code": "STALE_VERSION"}, status=409)
        if action not in allowed_exchange_actions(request.user, exchange):
            return Response({'code': 'INVALID_TRANSITION', 'detail': 'This action is unavailable for your current exchange state.'}, status=409)
        transitions = {"decline": "DECLINED", "cancel": "CANCELLED", "propose-terms": "TERMS_PROPOSED"}
        if action in transitions:
            exchange.state = transitions[action]
            if action == "propose-terms":
                require_current_pharmacy_trade(exchange.listing.pharmacy_id, exchange.buying_pharmacy_id, actor=request.user)
                exchange.proposed_terms = validate_terms(request.data.get("terms"), exchange.listing, quantity=exchange.quantity)
                exchange.proposed_by = request.user
        elif action == "confirm-completion":
            if exchange.state not in (
                MarketplaceExchange.State.ACCEPTED,
                MarketplaceExchange.State.AWAITING_COMPLETION,
            ):
                return Response({"code": "INVALID_TRANSITION"}, status=409)
            if request.user.id == exchange.buyer_id:
                exchange.buyer_confirmed = True
            else:
                exchange.seller_confirmed = True
            confirm_agreed_delivery(exchange, buyer=request.user.pk == exchange.buyer_id)
            if exchange.buyer_confirmed and exchange.seller_confirmed:
                exchange.state = "COMPLETED"
                exchange.listing.availability_status = "COMPLETED"
                # Existing accepted custody can finish after a later trading
                # restriction; do not re-run the new-listing pre-save policy.
                MarketplaceListing.objects.filter(pk=exchange.listing_id).update(
                    availability_status='COMPLETED', updated_at=timezone.now())
        else:
            raise Http404
        exchange.version += 1
        exchange.save()
        event_type = {'decline': 'exchange_declined', 'cancel': 'exchange_cancelled',
                      'propose-terms': 'exchange_terms_proposed',
                      'confirm-completion': 'exchange_completed' if exchange.state == 'COMPLETED' else 'exchange_confirmation'}[action]
        record_marketplace_update(event_type=event_type, target_type='exchange', target_id=exchange.pk, version=exchange.version)
        outcome = {'id': str(exchange.pk), 'state': exchange.state, 'version': exchange.version}
        if request_id:
            MarketplaceRequestReceipt.objects.create(actor=request.user, action=receipt_action, client_request_id=request_id,
                payload_hash=payload_hash, outcome=outcome)
        return Response(outcome)


class Saved(APIView):
    permission_classes = (IsAuthenticated,)
    def post(self, request, pk):
        MarketplaceSavedListing.objects.get_or_create(user=request.user, listing=get_object_or_404(public_listings(), pk=pk))
        return Response(status=204)
    def delete(self, request, pk):
        MarketplaceSavedListing.objects.filter(user=request.user, listing_id=pk).delete()
        return Response(status=204)


class Reports(APIView):
    permission_classes = (AllowAny,)
    throttle_scope = "marketplace_report"
    @transaction.atomic
    def post(self, request):
        row = MarketplaceReport.objects.create(reporter=request.user if request.user.is_authenticated else None, listing=get_object_or_404(public_listings(), pk=request.data.get("listing")), reason=str(request.data.get("reason", ""))[:2000])
        record_marketplace_update(event_type='report_created', target_type='report', target_id=row.pk, version='created')
        return Response({"reference": row.public_reference}, status=201)


class InternalTransfers(APIView):
    permission_classes = (IsAuthenticated,)
    @replayable("TRANSFER_CREATE")
    def post(self, request, pk):
        if not settings.MARKETPLACE_NEW_COMMITMENTS_ENABLED or not settings.MARKETPLACE_ALL_WRITES_ENABLED:
            return Response({"code": "NEW_COMMITMENTS_DISABLED"}, status=503)
        listing = get_object_or_404(MarketplaceListing.objects.select_related("pharmacy", "pharmacy__owner"), pk=pk)
        assert_listing_manager(request.user, listing)
        destination = get_object_or_404(Pharmacy, pk=request.data.get("destination_pharmacy"))
        if not listing.pharmacy or destination.id == listing.pharmacy_id or not owns_pharmacy(request.user, destination):
            raise PermissionDenied("A distinct eligible pharmacy owned by the same owner is required.")
        if blocker := pharmacy_trade_blocker(destination):
            raise PermissionDenied(blocker)
        if listing.publication_status != 'PUBLISHED' or listing.availability_status != 'AVAILABLE':
            return Response({'code': 'LISTING_UNAVAILABLE'}, status=409)
        terms = request.data.get('transport_terms', {})
        if not isinstance(terms, dict):
            raise ValidationError({'transport_terms': 'Provide an object of transport details.'})
        existing = MarketplaceInternalTransfer.objects.filter(listing=listing, destination_pharmacy=destination,
            state__in=('PROPOSED', 'AUTHORISED', 'IN_TRANSIT')).first()
        if existing:
            if existing.transport_terms != terms:
                return Response({'code': 'TRANSFER_ALREADY_PROPOSED'}, status=409)
            return Response({'id': existing.pk, 'state': existing.state, 'version': existing.version})
        require_current_pharmacy_trade(listing.pharmacy_id, destination.pk, actor=request.user)
        row = MarketplaceInternalTransfer.objects.create(listing=listing, source_pharmacy=listing.pharmacy, destination_pharmacy=destination, accountable_owner=request.user, transport_terms=request.data.get("transport_terms", {}))
        MarketplaceAuditEvent.objects.create(actor=request.user, acting_pharmacy=listing.pharmacy,
            action='TRANSFER_PROPOSED', target_type='internal_transfer', target_id=str(row.pk),
            safe_changes={'state': row.state, 'version': row.version})
        record_marketplace_update(event_type='transfer_proposed', target_type='transfer', target_id=row.pk, version=row.version)
        return Response({"id": row.id, "state": row.state, "version": row.version}, status=201)


class MyInternalTransfers(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request):
        from rest_framework.pagination import PageNumberPagination
        paginator = PageNumberPagination()
        paginator.page_size = 30
        page = paginator.paginate_queryset(scoped_transfers(request.user), request)
        response = paginator.get_paginated_response([transfer_payload(request.user, row) for row in page])
        response['Cache-Control'] = 'private, no-store'
        return response


class InternalTransferDetail(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request, pk):
        row = get_object_or_404(MarketplaceInternalTransfer.objects.select_related(
            'listing__pharmacy__owner', 'source_pharmacy__owner', 'destination_pharmacy__owner'), pk=pk)
        return Response(transfer_payload(request.user, row), headers={'Cache-Control': 'private, no-store'})


class InternalTransferAction(APIView):
    permission_classes = (IsAuthenticated,)
    def post(self, request, pk, action):
        return Response(transition_transfer(actor=request.user, transfer_id=pk, action=action,
            expected_version=request.data.get('expected_version'),
            idempotency_key=request.headers.get('Idempotency-Key')),
            headers={'Cache-Control': 'private, no-store'})


class CatalogueLookup(APIView):
    permission_classes = (IsAuthenticated,)
    def get(self, request):
        if not settings.MARKETPLACE_CATALOGUE_LOOKUP_ENABLED:
            return Response({"results": []})
        decision = evaluate_marketplace_access(request.user)
        if decision.blockers:
            raise PermissionDenied(decision.blockers[0])
        barcode = ''.join(request.query_params.get("barcode", "")[:100].split()).upper()
        product = MarketplaceCatalogueProduct.objects.filter(status="APPROVED", is_medicine=False,
            category__is_active=True, category__is_medicine=False,
            identifiers__kind='BARCODE', identifiers__value=barcode).select_related("category").first() if barcode else None
        if not product:
            return Response({"results": []})
        return Response({"results": [{"id": product.id, "name": product.name, "brand": product.brand, "description": product.description, "category": {"slug": product.category.slug, "name": product.category.name}}]})
