"""Organization membership API: inviting organization users, listing and changing their roles
(with delegation limits) and the role definitions."""
from users.membership_port import membership_services
from access_control.admin_roles import validate_admin_user_for_api
from rest_framework import viewsets, permissions, generics, status, mixins
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_encode
from django.utils.encoding import force_bytes
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from users.models import OrganizationMembership
from users.serializers import InviteOrgUserSerializer, OrganizationMembershipDetailSerializer
from users.permissions import OrganizationRolePermission
from users.org_roles import (
    ADMIN_LEVEL_DEFINITIONS,
    ROLE_DEFINITIONS,
    OrgCapability,
    membership_capabilities,
    membership_visible_pharmacy_ids,
    role_requires_field,
)
from django.conf import settings
from users.task_dispatch import async_task
from users.delivery import deliver_email_best_effort
from rest_framework.views import APIView
from users.utils import build_org_invite_context
from django.db.models import Q
from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from django.db import IntegrityError, transaction
from users.authority_lock import lock_authority_users, current_authority_actor
from users.organization_admin_policy import ensure_org_admin_retained
from users.organization_authority import (
    OrganizationAuthorityChanged, existing_requested_pharmacies,
    lock_organization_membership_scope,
)
from users.organization_port import organization_reads
from django.core.exceptions import ValidationError as DomainValidationError

User = get_user_model()


def _enforce_org_delegation(actor_membership, *, role, admin_level, region, pharmacy_ids, existing=None):
    """Scoped admins cannot delegate a higher role, level, or pharmacy scope."""
    actor_role = actor_membership.role
    if actor_role not in {'CHIEF_ADMIN', 'REGION_ADMIN'}:
        return
    # Chief admins reach every pharmacy of their organisation; region admins only their assigned ones.
    actor_ids = set(membership_visible_pharmacy_ids(actor_membership))
    requested_ids = set(pharmacy_ids)
    actor_level = ADMIN_LEVEL_DEFINITIONS.get(actor_membership.admin_level)
    requested_level = ADMIN_LEVEL_DEFINITIONS.get(admin_level)
    allowed_roles = {'CHIEF_ADMIN', 'REGION_ADMIN'} if actor_role == 'CHIEF_ADMIN' else {'REGION_ADMIN'}
    if role not in allowed_roles or (existing and existing.role not in allowed_roles):
        raise PermissionDenied('Cannot delegate an organization role above your own.')
    if not actor_level or not requested_level or not set(requested_level.pharmacy_capabilities).issubset(actor_level.pharmacy_capabilities):
        raise PermissionDenied('Cannot grant an admin level above your own.')
    if actor_role == 'REGION_ADMIN' and (region or '').strip().casefold() != (actor_membership.region or '').strip().casefold():
        raise PermissionDenied('Region admins may assign members only within their region.')
    if role_requires_field(role, 'pharmacy_ids') and (not requested_ids or not requested_ids.issubset(actor_ids)):
        raise PermissionDenied('Region admins may assign only their scoped pharmacies.')
    if existing:
        existing_ids = set(existing.pharmacies.values_list('id', flat=True))
        existing_level = ADMIN_LEVEL_DEFINITIONS.get(existing.admin_level)
        if not existing_level or not set(existing_level.pharmacy_capabilities).issubset(actor_level.pharmacy_capabilities):
            raise PermissionDenied('Cannot manage an admin above your own level.')
        if (actor_role == 'REGION_ADMIN' and
                (existing.region or '').strip().casefold() != (actor_membership.region or '').strip().casefold()):
            raise PermissionDenied('Cannot manage a membership outside your region scope.')
        if (role_requires_field(existing.role, 'pharmacy_ids') and
                (not existing_ids or not existing_ids.issubset(actor_ids))):
            raise PermissionDenied('Cannot manage a membership outside your region scope.')


class InviteOrgUserView(generics.CreateAPIView):
    """Invite organization admins within the actor's delegation scope."""
    serializer_class   = InviteOrgUserSerializer

    # Allow role-based access; capability checks enforce fine-grained control.
    required_roles     = ['ORG_ADMIN', 'CHIEF_ADMIN', 'REGION_ADMIN']
    permission_classes = [permissions.IsAuthenticated, OrganizationRolePermission]

    def create(self, request, *args, **kwargs):
        # Keep the public refusal a scalar detail before serializer field-error normalization.
        validate_admin_user_for_api(User.objects.filter(email__iexact=request.data.get('email')).first())
        return super().create(request, *args, **kwargs)

    @transaction.atomic
    def perform_create(self, serializer):
        data = serializer.validated_data
        organization = data['organization']

        target = User.objects.filter(email__iexact=data['email']).first()
        target_id = target.pk if target else None
        original_membership = OrganizationMembership.objects.filter(
            user_id=target_id, organization_id=organization.pk,
        ).first() if target_id else None
        requested_pharmacy_ids = [pharmacy.pk for pharmacy in data.get('pharmacies') or []]
        scope = lock_organization_membership_scope(
            organization_id=organization.pk, membership=original_membership,
            pharmacy_ids=requested_pharmacy_ids,
        )
        locked = lock_authority_users([self.request.user.pk, target_id])
        self.request.user = current_authority_actor(locked, self.request.user)
        current_target_id = User.objects.filter(email__iexact=data['email']).values_list('pk', flat=True).first()
        if current_target_id != target_id or (target_id is not None and target_id not in locked):
            raise OrganizationAuthorityChanged()
        validate_admin_user_for_api(locked[target_id] if target_id is not None else None)
        # Serializer FK objects were read before the parent wait. Rebind only
        # the exact reviewed IDs and refuse a pharmacy that changed organization.
        current_pharmacies = list(organization_reads().pharmacies_in_organization(
            requested_pharmacy_ids, organization.pk,
        ))
        if {pharmacy.pk for pharmacy in current_pharmacies} != set(requested_pharmacy_ids):
            raise OrganizationAuthorityChanged()
        data['pharmacies'] = current_pharmacies

        actor_membership = self.request.user.organization_memberships.filter(
            organization=organization
        ).first()
        if not actor_membership or OrgCapability.INVITE_STAFF not in membership_capabilities(actor_membership):
            raise PermissionDenied("You do not have permission to invite staff for this organization.")

        existing_membership = OrganizationMembership.objects.filter(
            user_id=target_id, organization_id=organization.pk,
        ).first() if target_id else None
        scope.require_current(existing_membership)
        _enforce_org_delegation(
            actor_membership,
            role=data['role'],
            admin_level=data['admin_level'],
            region=data.get('region'),
            pharmacy_ids=[pharmacy.id for pharmacy in data.get('pharmacies') or []],
            existing=existing_membership,
        )
        # Re-invitation is also a role writer. Retain the same non-orphan
        # invariant as update/delete before changing an existing grant.
        try:
            ensure_org_admin_retained(existing_membership, replacement_role=data["role"],
                replacement_organization_id=organization.pk)
        except DomainValidationError as exc:
            raise PermissionDenied(exc.messages[0]) from exc

        # 1) Use the exact locked target, or create a new account. A competing
        # registration in another organization must not substitute an unlocked
        # identity between the eligibility check and the grant write.
        temp_password = None
        if target_id is not None:
            user = locked[target_id]
        else:
            try:
                with transaction.atomic():
                    user = User.objects.create_user(
                        email=data['email'], password=None, role='ORG_STAFF',
                    )
                    user.set_unusable_password()
                    user.save(update_fields=["password"])
            except IntegrityError as exc:
                raise OrganizationAuthorityChanged() from exc

        # 2) Find or create the membership; update if it already exists
        invitee_membership, created = OrganizationMembership.objects.get_or_create(
            user         = user,
            organization = organization,
            defaults     = {
                'role':        data['role'],
                'region':      data.get('region', ''),
                'job_title':   data.get('job_title', ''),
                'admin_level': data['admin_level'],
            }
        )
        update_fields = {'role', 'region', 'job_title', 'admin_level'}
        invitee_membership.role = data['role']
        invitee_membership.region = data.get('region', '')
        invitee_membership.job_title = data.get('job_title', '')
        invitee_membership.admin_level = data['admin_level']
        invitee_membership.save(update_fields=sorted(update_fields))

        pharmacies = data.get('pharmacies') or []
        if pharmacies:
            invitee_membership.pharmacies.set(pharmacies)
        else:
            invitee_membership.pharmacies.clear()

        # 3) Build the front-end reset link
        uid   = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        frontend_url = settings.FRONTEND_BASE_URL
        front_end_link = f"{frontend_url}/reset-password/{uid}/{token}/"

        invitee_membership = OrganizationMembership.objects.select_related(
            "organization"
        ).prefetch_related("pharmacies").get(pk=invitee_membership.pk)

        # 4) Prepare async email context and send
        context = build_org_invite_context(
            membership=invitee_membership,
            inviter=self.request.user,
            magic_link=front_end_link,
            dashboard_link=f"{frontend_url}/dashboard/organization/overview",
            temp_password=temp_password,
        )
        recipient_list = [user.email]

        transaction.on_commit(lambda: deliver_email_best_effort(
            async_task,
            'users.tasks.send_async_email',
            subject=f"You've been invited to join {organization.name} on ChemistTasker",
            recipient_list=recipient_list,
            template_name="emails/org_invite_new_user.html",
            context=context,
            text_template="emails/org_invite_new_user.txt",
            event="organization_invite",
            user_id=user.id,
        ))

        # 5) Return success
        return Response({'detail': 'Invitation sent.'}, status=status.HTTP_201_CREATED)


def _scope_change(pharmacy_ids):
    # Only well-formed id lists reach the early guard; anything else is rejected by the serializer (which re-runs the guard).
    if isinstance(pharmacy_ids, list) and all(str(item).isascii() and str(item).isdigit() for item in pharmacy_ids):
        try:
            return {"pharmacy_ids": [int(item) for item in pharmacy_ids]}
        except ValueError:  # digit strings past Python's int-conversion limit
            return {}
    return {}


class OrganizationMembershipViewSet(mixins.ListModelMixin,
                                    mixins.RetrieveModelMixin,
                                    mixins.UpdateModelMixin,
                                    mixins.DestroyModelMixin,
                                    viewsets.GenericViewSet):
    serializer_class = OrganizationMembershipDetailSerializer
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        membership = self.get_object()
        scope = lock_organization_membership_scope(
            organization_id=membership.organization_id, membership=membership,
            pharmacy_ids=existing_requested_pharmacies(membership.organization_id,
                _scope_change(request.data.get('pharmacy_ids')).get('pharmacy_ids', ())),
        )
        request.user = current_authority_actor(lock_authority_users([request.user.pk, scope.user_id]), request.user)
        membership = self.get_object()
        scope.require_current(membership)
        validate_admin_user_for_api(membership.user, assignment=membership, changes={
            field: request.data[field] for field in ("role", "admin_level") if field in request.data
        } | _scope_change(request.data.get("pharmacy_ids")))
        self._locked_membership_scope = scope
        return super().update(request, *args, **kwargs)

    def _management_memberships(self, user):
        memberships = user.organization_memberships.select_related('organization').prefetch_related('pharmacies')
        return [
            membership
            for membership in memberships
            if (
                OrgCapability.MANAGE_ADMINS in membership_capabilities(membership)
                or OrgCapability.MANAGE_STAFF in membership_capabilities(membership)
            )
        ]

    def _user_org_admin_ids(self, user):
        return {membership.organization_id for membership in self._management_memberships(user)}

    def _target_in_actor_scope(self, actor_membership, target_membership):
        caps = membership_capabilities(actor_membership)
        if OrgCapability.VIEW_ALL_PHARMACIES in caps:
            return True
        if actor_membership.pk == target_membership.pk:
            return True

        if actor_membership.role == 'REGION_ADMIN':
            allowed_roles = {'REGION_ADMIN'}
        else:
            return False
        if target_membership.role not in allowed_roles:
            return False

        if (
            actor_membership.role == 'REGION_ADMIN'
            and (target_membership.region or '').strip().casefold()
            != (actor_membership.region or '').strip().casefold()
        ):
            return False

        actor_ids = set(membership_visible_pharmacy_ids(actor_membership))
        target_ids = set(target_membership.pharmacies.values_list('id', flat=True))
        return bool(target_ids) and target_ids.issubset(actor_ids)

    def _visible_org_membership_ids(self, user):
        visible_ids = set()
        for actor_membership in self._management_memberships(user):
            targets = (
                OrganizationMembership.objects.filter(
                    organization_id=actor_membership.organization_id
                )
                .select_related('user', 'organization')
                .prefetch_related('pharmacies')
            )
            for target in targets:
                if self._target_in_actor_scope(actor_membership, target):
                    visible_ids.add(target.pk)
        return visible_ids

    def get_queryset(self):
        visible_ids = self._visible_org_membership_ids(self.request.user)
        if not visible_ids:
            return OrganizationMembership.objects.none()
        queryset = OrganizationMembership.objects.filter(
            pk__in=visible_ids
        ).select_related('user', 'organization').prefetch_related('pharmacies')

        organization_param = (
            self.request.query_params.get('organization')
            or self.request.query_params.get('organization_id')
        )
        if organization_param:
            try:
                organization_id = int(organization_param)
            except (TypeError, ValueError):
                raise PermissionDenied("Invalid organization id.")
            if organization_id not in self._user_org_admin_ids(self.request.user):
                raise PermissionDenied("Not allowed to manage this organization.")
            queryset = queryset.filter(organization_id=organization_id)

        search = self.request.query_params.get('search')
        if search:
            search = search.strip()
            if search:
                queryset = queryset.filter(
                    Q(user__first_name__icontains=search) |
                    Q(user__last_name__icontains=search) |
                    Q(user__email__icontains=search) |
                    Q(job_title__icontains=search)
                )
        return queryset

    def _parse_bool_param(self, name: str) -> bool:
        raw = self.request.query_params.get(name)
        if raw is None:
            return False
        return str(raw).strip().lower() in {"1", "true", "yes", "on"}

    def _get_requested_org_id(self, org_ids):
        org_param = (
            self.request.query_params.get("organization")
            or self.request.query_params.get("organization_id")
        )
        if org_param is not None:
            try:
                org_id = int(org_param)
            except (TypeError, ValueError):
                raise PermissionDenied("Invalid organization id.")
            if org_id not in org_ids:
                raise PermissionDenied("Not allowed to manage this organization.")
            return org_id
        if len(org_ids) == 1:
            return next(iter(org_ids))
        raise PermissionDenied("Specify an organization id to load members.")

    def list(self, request, *args, **kwargs):
        include_pharmacy_members = (
            self._parse_bool_param("include_pharmacy_members")
            or self._parse_bool_param("include_pharmacy_staff")
            or self._parse_bool_param("for_hub")
        )
        org_ids = self._user_org_admin_ids(request.user)
        if not include_pharmacy_members:
            return super().list(request, *args, **kwargs)
        if not org_ids:
            return Response([])

        organization_id = self._get_requested_org_id(org_ids)
        actor_membership = next(
            (
                membership
                for membership in self._management_memberships(request.user)
                if membership.organization_id == organization_id
            ),
            None,
        )
        if actor_membership is None:
            return Response([])

        org_memberships = [
            membership
            for membership in (
                OrganizationMembership.objects.filter(organization_id=organization_id)
                .select_related("user", "organization")
                .prefetch_related("pharmacies")
            )
            if self._target_in_actor_scope(actor_membership, membership)
        ]

        actor_caps = membership_capabilities(actor_membership)
        full_access = OrgCapability.VIEW_ALL_PHARMACIES in actor_caps
        visible_pharmacy_ids = (
            None
            if full_access
            else set(membership_visible_pharmacy_ids(actor_membership))
        )
        memberships = membership_services().directory_memberships(
            organization_id, visible_pharmacy_ids,
        )
        membership_by_user = {}
        for membership in memberships:
            membership_by_user.setdefault(membership.user_id, []).append(membership)

        org_membership_links = {}
        for org_membership in org_memberships:
            target_scope_ids = None
            if visible_pharmacy_ids is not None:
                target_scope_ids = set(
                    org_membership.pharmacies.values_list("id", flat=True)
                ) & visible_pharmacy_ids
                if org_membership.pk == actor_membership.pk and not target_scope_ids:
                    target_scope_ids = set(visible_pharmacy_ids)

            user_memberships = list(membership_by_user.get(org_membership.user_id, []))
            if target_scope_ids is not None:
                user_memberships = [
                    membership
                    for membership in user_memberships
                    if membership.pharmacy_id in target_scope_ids
                ]

            # Directory reads never manufacture pharmacy-employment Membership rows.
            # OrganizationMembership is a distinct control-plane identity; attach
            # organization-role metadata only to real pharmacy memberships that
            # already exist inside the target admin's assigned scope.
            org_membership_links[org_membership.id] = user_memberships

        org_meta_by_membership = {}
        for org_membership in org_memberships:
            for membership in org_membership_links.get(org_membership.id, []):
                org_meta_by_membership[membership.id] = {
                    "org_membership_id": org_membership.id,
                    "org_role": org_membership.role,
                    "org_job_title": org_membership.job_title,
                }

        search_term = (request.query_params.get("search") or "").strip().lower()
        memberships_filtered = memberships

        if search_term:
            def matches_search(membership):
                user = membership.user
                full_name = " ".join(
                    part for part in [user.first_name, user.last_name] if part
                ).lower()
                email = (getattr(user, "email", "") or "").lower()
                job_title = (membership.job_title or "").lower()
                pharmacy_name = ""
                pharmacy = getattr(membership, "pharmacy", None)
                if pharmacy:
                    pharmacy_name = (pharmacy.name or "").lower()
                org_meta = org_meta_by_membership.get(membership.id, {})
                org_job_title = (org_meta.get("org_job_title") or "").lower()
                return (
                    search_term in full_name
                    or search_term in email
                    or search_term in job_title
                    or search_term in pharmacy_name
                    or (org_meta.get("org_role") and search_term in org_meta["org_role"].lower())
                    or (org_job_title and search_term in org_job_title)
                )

            memberships_filtered = [m for m in memberships if matches_search(m)]

        def serialize_membership(membership):
            user = membership.user
            user_payload = {
                "id": user.id,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "email": getattr(user, "email", None),
                "profile_photo_url": getattr(user, "profile_photo_url", None),
            }
            org_meta = org_meta_by_membership.get(membership.id, {})
            pharmacy = getattr(membership, "pharmacy", None)
            return {
                "id": membership.id,
                "membership_id": membership.id,
                "organization_membership_id": org_meta.get("org_membership_id"),
                "organization_role": org_meta.get("org_role"),
                "role": org_meta.get("org_role") or membership.role,
                "employment_type": membership.employment_type,
                "job_title": membership.job_title or org_meta.get("org_job_title"),
                "pharmacy": pharmacy.id if pharmacy else None,
                "pharmacy_name": pharmacy.name if pharmacy else None,
                "user": user_payload,
                "user_details": user_payload,
            }

        def sort_key(membership):
            name = ""
            user = membership.user
            if hasattr(user, "get_full_name"):
                name = (user.get_full_name() or user.email or "").lower()
            else:
                name = (getattr(user, "email", "") or "").lower()
            pharmacy_name = ""
            pharmacy = getattr(membership, "pharmacy", None)
            if pharmacy:
                pharmacy_name = pharmacy.name or ""
            return (name, pharmacy_name, membership.id)

        memberships_sorted = sorted(memberships_filtered, key=sort_key)
        data = [serialize_membership(membership) for membership in memberships_sorted]
        page = self.paginate_queryset(data)
        if page is not None:
            return self.get_paginated_response(page)
        return Response(data)

    def get_object(self):
        managed_org_ids = self._user_org_admin_ids(self.request.user)
        obj = get_object_or_404(
            OrganizationMembership.objects.select_related(
                'user', 'organization'
            ).prefetch_related('pharmacies'),
            pk=self.kwargs.get(self.lookup_field),
            organization_id__in=managed_org_ids,
        )
        if obj.pk not in self._visible_org_membership_ids(self.request.user):
            raise PermissionDenied("Not allowed to access this membership.")
        self.check_object_permissions(self.request, obj)
        return obj

    @transaction.atomic
    def perform_destroy(self, instance):
        scope = lock_organization_membership_scope(
            organization_id=instance.organization_id, membership=instance,
        )
        self.request.user = current_authority_actor(lock_authority_users([self.request.user.pk, scope.user_id]), self.request.user)
        instance = self.get_object()
        scope.require_current(instance)
        request_user = self.request.user
        if instance.user_id == request_user.id:
            raise PermissionDenied("You cannot remove your own organization membership.")
        actor_membership = request_user.organization_memberships.filter(organization=instance.organization).first()
        if actor_membership:
            _enforce_org_delegation(
                actor_membership,
                role=instance.role,
                admin_level=instance.admin_level,
                region=instance.region,
                pharmacy_ids=instance.pharmacies.values_list('id', flat=True),
                existing=instance,
            )
        try:
            ensure_org_admin_retained(instance)
        except DomainValidationError as exc:
            raise PermissionDenied(exc.messages[0]) from exc
        instance.delete()

    def perform_update(self, serializer):
        instance = serializer.instance
        new_role = serializer.validated_data.get('role', instance.role)
        requested_pharmacies = getattr(serializer, '_validated_pharmacy_ids', None)
        scope = getattr(self, "_locked_membership_scope", None)
        if scope is None:
            raise OrganizationAuthorityChanged()
        if requested_pharmacies is not None:
            # A foreign ID omitted from the initial lock selection can become
            # valid during a parent wait. Never add that newly discovered scope.
            scope.require_pharmacy_ids(requested_pharmacies)
        actor_membership = self.request.user.organization_memberships.filter(organization=instance.organization).first()
        if actor_membership:
            _enforce_org_delegation(
                actor_membership,
                role=new_role,
                admin_level=serializer.validated_data.get('admin_level', instance.admin_level),
                region=serializer.validated_data.get('region', instance.region),
                pharmacy_ids=requested_pharmacies if requested_pharmacies is not None else instance.pharmacies.values_list('id', flat=True),
                existing=instance,
            )
        try:
            ensure_org_admin_retained(instance, replacement_role=new_role,
                replacement_organization_id=instance.organization_id)
        except DomainValidationError as exc:
            raise PermissionDenied(exc.messages[0]) from exc
        serializer.save()


class OrganizationRoleDefinitionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        role_payload = []
        for definition in ROLE_DEFINITIONS.values():
            role_payload.append(
                {
                    'key': definition.key,
                    'label': definition.label,
                    'description': definition.description,
                    'default_admin_level': definition.default_admin_level,
                    'allowed_admin_levels': list(definition.allowed_admin_levels),
                    'requires_job_title': definition.requires_job_title,
                    'requires_region': definition.requires_region,
                    'requires_pharmacies': definition.requires_pharmacies,
                    'capabilities': sorted(definition.consolidated_capabilities()),
                }
            )

        admin_payload = []
        for definition in ADMIN_LEVEL_DEFINITIONS.values():
            admin_payload.append(
                {
                    'key': definition.key,
                    'label': definition.label,
                    'description': definition.description,
                    'capabilities': list(definition.pharmacy_capabilities),
                }
            )

        return Response(
            {
                'roles': role_payload,
                'admin_levels': admin_payload,
                # 'documentation': ROLE_DESCRIPTION_SUMMARY.strip(),
            }
        )
