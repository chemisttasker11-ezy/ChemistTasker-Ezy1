from django.utils.cache import patch_vary_headers
from rest_framework import serializers
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ratings.completion_reviews import completed_review_rows, record_completion


class CompletionInput(serializers.Serializer):
    pharmacy_id = serializers.IntegerField(min_value=1)
    assignment_id = serializers.IntegerField(min_value=1)
    version = serializers.RegexField(r'^[a-f0-9]{64}$')
    confirmed_worked = serializers.BooleanField()
    note = serializers.CharField(max_length=1000, allow_blank=True)

    def validate(self, attrs):
        if set(self.initial_data) != set(self.fields) or type(self.initial_data['confirmed_worked']) is not bool:
            raise serializers.ValidationError('Supply only the selected shift, reviewed version, explicit confirmation and private note.')
        return attrs


class CompletionReviewsView(APIView):
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response

    def get(self, request):
        if set(request.query_params) - {'pharmacy_id', 'page'} or len(request.query_params.getlist('pharmacy_id')) != 1:
            raise serializers.ValidationError('Choose one pharmacy for completed shift reviews.')
        field = serializers.IntegerField(min_value=1)
        pharmacy_id = field.run_validation(request.query_params.get('pharmacy_id'))
        pharmacy, rows = completed_review_rows(request.user, pharmacy_id)
        pager = PageNumberPagination()
        pager.page_size = 20
        page = pager.paginate_queryset(rows, request, view=self)
        result = pager.get_paginated_response(page)
        result.data.update(account_id=request.user.pk, pharmacy_id=pharmacy.pk, pharmacy_name=pharmacy.name)
        return result

    def post(self, request):
        form = CompletionInput(data=request.data)
        form.is_valid(raise_exception=True)
        result, created = record_completion(request.user, **form.validated_data)
        return Response(result, status=201 if created else 200)
