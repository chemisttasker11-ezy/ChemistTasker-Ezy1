"""Identity form fields whose querysets are owned by organization selectors."""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from users.organization_port import organization_reads


@extend_schema_field(OpenApiTypes.INT64)
class OrganizationPrimaryKeyField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return organization_reads().all_organizations()


@extend_schema_field(OpenApiTypes.INT64)
class PharmacyPrimaryKeyField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return organization_reads().all_pharmacies()
