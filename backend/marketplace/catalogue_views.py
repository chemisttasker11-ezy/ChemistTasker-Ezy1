"""Account-scoped ordinary catalogue suggestions and permissioned review API."""
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .catalogue import proposal_payload, propose_product, review_product
from .models import MarketplaceCatalogueProduct, MarketplaceCategory


class ProposalInput(serializers.Serializer):
    client_request_id = serializers.UUIDField()
    name = serializers.CharField(max_length=240)
    brand = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    description = serializers.CharField(max_length=4000, required=False, allow_blank=True, default='')
    category = serializers.PrimaryKeyRelatedField(queryset=MarketplaceCategory.objects.filter(is_active=True, is_medicine=False))
    seller_context = serializers.ChoiceField(choices=('PERSONAL', 'PHARMACY'))
    pharmacy = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    barcode = serializers.RegexField(r'^[A-Za-z0-9\s-]{1,100}$', required=False, allow_blank=True, default='')
    provenance = serializers.CharField(max_length=255)
    rights_attested = serializers.BooleanField()

    def validate_rights_attested(self, value):
        if not value:
            raise serializers.ValidationError('Confirm that you may share this product information.')
        return value

    def validate(self, attrs):
        if attrs['seller_context'] == 'PERSONAL' and attrs.get('pharmacy'):
            raise serializers.ValidationError({'pharmacy': 'Personal proposals cannot use a pharmacy identity.'})
        return attrs


class ProposalReviewInput(serializers.Serializer):
    client_request_id = serializers.UUIDField()
    decision = serializers.ChoiceField(choices=('APPROVED', 'REJECTED'))
    reason = serializers.CharField(max_length=1000)
    expected_version = serializers.IntegerField(min_value=1)


class CatalogueProposals(APIView):
    permission_classes = (IsAuthenticated,)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store, private'
        return response

    def get(self, request):
        if not request.user.is_active or request.user.deleted_at:
            raise PermissionDenied('This account cannot access catalogue proposals.')
        rows = MarketplaceCatalogueProduct.objects.filter(proposed_by=request.user).prefetch_related('identifiers').order_by('-created_at', '-pk')
        paginator = PageNumberPagination()
        paginator.page_size = 25
        page = paginator.paginate_queryset(rows, request)
        return paginator.get_paginated_response([proposal_payload(row) for row in page])

    def post(self, request):
        data = ProposalInput(data=request.data)
        data.is_valid(raise_exception=True)
        payload = {**data.validated_data, 'category': data.validated_data['category'].pk}
        outcome, created = propose_product(request.user, payload)
        return Response(outcome, status=201 if created else 200)


class CatalogueReview(CatalogueProposals):
    http_method_names = ('post', 'options')

    def post(self, request, pk):
        data = ProposalReviewInput(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(review_product(request.user, pk, **data.validated_data))
