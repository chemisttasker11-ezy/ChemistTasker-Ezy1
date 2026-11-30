"""Ownership claims: owner onboarding claims and pharmacy claim review."""
from rest_framework import mixins, permissions, status, viewsets
from organizations.membership_port import membership_operations
from organizations.models import Pharmacy, PharmacyAdmin, PharmacyClaim
from access_control.admin_roles import can_use_admin_authority, validate_admin_user_for_api
from onboarding.models import OwnerOnboarding
from notifications.models import Notification
from notifications.services import notify_users
from organizations.claim_history import record_claim_foundation_change
from organizations.foundation_facts import foundation_snapshot
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from django.core.exceptions import ValidationError as ModelValidationError
from django.db.models import Q
from django.utils import timezone
from users.normalization import sanitize_email_text as clean_email
from users.navigation import get_frontend_dashboard_url
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_encode
from django.utils.encoding import force_bytes
from django.conf import settings
from users.task_dispatch import async_task
from organizations.access import _collect_org_access_scope
from django.db import transaction
from users.models import OrganizationMembership, User
from users.authority_lock import current_authority_actor, lock_authority_users
from organizations.identity_reads import lock_admin_foundations
from users.org_roles import ORG_WIDE_ADMIN_ROLES, OrgCapability, membership_capabilities
from users.utils import build_pharmacy_manager_invite_context
import re
from organizations.serializers import (
    PharmacyClaimCreateSerializer,
    PharmacyClaimSerializer,
    PharmacySerializer,
)


class ClaimScopeChanged(APIException):
    status_code = 409
    default_detail = 'The pharmacy or claim scope changed. Reload before responding.'


def _lock_claim_response(captured, actor):
    """Organization -> Shift -> Pharmacy -> sorted Users -> claim rows.

    Read every affected organization before locking parents. A changed parent
    set is refused instead of acquiring a new parent below an account lock.
    """
    captured_parents = dict(PharmacyClaim.objects.filter(pharmacy_id=captured.pharmacy_id)
                            .values_list('pk', 'organization_id'))
    try:
        lock_admin_foundations([captured.organization_id, *captured_parents.values()],
                               [captured.pharmacy_id], strong_pharmacies=True)
    except ModelValidationError as failure:
        raise ClaimScopeChanged() from failure
    pharmacy = Pharmacy.objects.select_related('owner__user').get(pk=captured.pharmacy_id)
    if pharmacy.organization_id != captured.pharmacy.organization_id:
        raise ClaimScopeChanged()
    owner_user_id = pharmacy.owner.user_id if pharmacy.owner_id else None
    locked = lock_authority_users([actor.pk, owner_user_id])
    current_actor = current_authority_actor(locked, actor)
    owner_profile = OwnerOnboarding.objects.filter(pk=pharmacy.owner_id).first()
    if (not can_use_admin_authority(current_actor) or owner_profile is None
            or owner_profile.user_id != current_actor.pk or owner_profile.user_id != owner_user_id):
        raise PermissionDenied('Only the current pharmacy owner can respond to this claim.')
    owner_profile.user = current_actor
    pharmacy.owner = owner_profile
    claims = list(PharmacyClaim.objects.select_for_update().filter(
        pharmacy_id=pharmacy.pk).order_by('pk'))
    if {row.pk: row.organization_id for row in claims} != captured_parents:
        raise ClaimScopeChanged()
    current = next((row for row in claims if row.pk == captured.pk), None)
    if current is None or current.organization_id != captured.organization_id:
        raise ClaimScopeChanged()
    if current.status != PharmacyClaim.Status.PENDING:
        raise ValidationError({'detail': 'Only pending claims can be updated.'})
    current.pharmacy = pharmacy
    return current, current_actor


def _lock_claim_request(membership, actor, pharmacy=None, *, email=None):
    """Recheck the requesting organization after waiting for its foundation."""
    try:
        lock_admin_foundations([membership.organization_id], [pharmacy.pk] if pharmacy else [],
                               strong_pharmacies=pharmacy is not None)
    except ModelValidationError as failure:
        raise ClaimScopeChanged() from failure
    current = None
    target_ids = []
    if pharmacy is not None:
        current = Pharmacy.objects.select_related('owner__user').get(pk=pharmacy.pk)
        if (current.organization_id, current.owner_id) != (pharmacy.organization_id, pharmacy.owner_id):
            raise ClaimScopeChanged()
        if current.owner_id:
            target_ids.append(current.owner.user_id)
    elif email:
        target_ids.extend(User.objects.filter(email__iexact=email).values_list('pk', flat=True))
    locked = lock_authority_users([actor.pk, *target_ids])
    actor = current_authority_actor(locked, actor)
    grant = OrganizationMembership.objects.filter(pk=membership.pk, user_id=actor.pk,
                                                   organization_id=membership.organization_id).first()
    if grant is None:
        raise PermissionDenied('Current organization claim authority is required.')
    grant.user = actor
    if OrgCapability.CLAIM_PHARMACY not in membership_capabilities(grant):
        raise PermissionDenied('Current organization claim authority is required.')
    if current is not None and current.owner_id:
        owner = OwnerOnboarding.objects.filter(pk=current.owner_id).first()
        if owner is None or owner.user_id not in locked:
            raise ClaimScopeChanged()
        owner.user = locked[owner.user_id]
        if not can_use_admin_authority(owner.user):
            raise ValidationError({'detail': 'The pharmacy owner is no longer available to review this claim.'})
        current.owner = owner
    return current, actor


def _build_owner_claims_url(owner_user):
    base_url = get_frontend_dashboard_url(owner_user)
    if not base_url.endswith('/'):
        base_url = f"{base_url}/"
    return f"{base_url}claim-requests"


def _build_org_claims_url():
    return f"{settings.FRONTEND_BASE_URL}/dashboard/organization/claim"


def _create_owner_claim_notification(claim):
    owner_profile = getattr(claim.pharmacy, "owner", None)
    owner_user = getattr(owner_profile, "user", None)
    if not owner_user:
        return

    action_url = _build_owner_claims_url(owner_user)
    title = f"{claim.organization.name} wants to manage {claim.pharmacy.name}"
    body = claim.message or "Please review this organization claim request."
    notify_users(
        [owner_user.pk],
        notification_type=Notification.Type.ALERT,
        deliver=False,
        title=title,
        body=body,
        action_url=action_url,
        payload={
            "claim_id": claim.id,
            "pharmacy_id": claim.pharmacy_id,
            "organization_id": claim.organization_id,
        },
    )


def _send_owner_claim_email(claim):
    owner_profile = getattr(claim.pharmacy, "owner", None)
    owner_user = getattr(owner_profile, "user", None)
    if not owner_user or not owner_user.email:
        return

    action_url = _build_owner_claims_url(owner_user)
    subject = f"{claim.organization.name} wants to claim {claim.pharmacy.name}"
    context = {
        "owner_name": owner_user.get_full_name() or owner_user.email,
        "pharmacy_name": claim.pharmacy.name,
        "organization_name": claim.organization.name,
        "message": claim.message or "",
        "action_url": action_url,
    }
    email_kwargs = {
        "subject": subject,
        "recipient_list": [owner_user.email],
        "template_name": "emails/pharmacy_claim_request.html",
        "text_template": "emails/pharmacy_claim_request.txt",
        "context": context,
    }
    async_task("users.tasks.send_async_email", **email_kwargs)


def _send_pharmacy_created_email(pharmacy, created_by_user, organization=None):
    pharmacy_email = clean_email(getattr(pharmacy, "email", "") or "")
    if not pharmacy_email:
        return

    if organization and getattr(organization, "name", None):
        creator_name = organization.name
    else:
        creator_name = created_by_user.get_full_name() or created_by_user.email or created_by_user.username or "A ChemistTasker user"

    context = {
        "pharmacy_name": pharmacy.name,
        "creator_name": creator_name,
        "contact_email": "info@chemisttasker.com.au",
    }
    async_task(
        "users.tasks.send_async_email",
        subject=f"{pharmacy.name} was added to ChemistTasker",
        recipient_list=[pharmacy_email],
        template_name="emails/pharmacy_created_notification.html",
        text_template="emails/pharmacy_created_notification.txt",
        context=context,
    )


def _notify_org_of_claim_response(claim):
    admins = OrganizationMembership.objects.filter(
        organization_id=claim.organization_id,
        role__in=ORG_WIDE_ADMIN_ROLES,
    ).select_related("user")
    recipients = []
    action_url = _build_org_claims_url()
    title = f"{claim.pharmacy.name} claim {claim.get_status_display()}"
    body = (
        claim.response_message
        or f"{claim.pharmacy.owner.user.get_full_name() if getattr(claim.pharmacy.owner, 'user', None) else 'The owner'} responded to your claim."
    )
    for membership in admins:
        user = membership.user
        if not user:
            continue
        if user.email:
            recipients.append(user.email)
        notify_users(
            [user.pk],
            notification_type=Notification.Type.ALERT,
            deliver=False,
            title=title,
            body=body,
            action_url=action_url,
            payload={
                "claim_id": claim.id,
                "pharmacy_id": claim.pharmacy_id,
                "status": claim.status,
            },
        )
    if not recipients:
        return
    owner_user = getattr(getattr(claim.pharmacy, "owner", None), "user", None)
    owner_display = owner_user.get_full_name() or owner_user.email if owner_user else "The owner"
    context = {
        "organization_name": claim.organization.name,
        "pharmacy_name": claim.pharmacy.name,
        "status_display": claim.get_status_display(),
        "response_message": claim.response_message or "",
        "owner_name": owner_display,
        "action_url": action_url,
    }
    email_kwargs = {
        "subject": f"{claim.pharmacy.name} claim {claim.get_status_display()}",
        "recipient_list": sorted(set(recipients)),
        "template_name": "emails/pharmacy_claim_response.html",
        "text_template": "emails/pharmacy_claim_response.txt",
        "context": context,
    }
    async_task("users.tasks.send_async_email", **email_kwargs)


class OwnerOnboardingClaim(APIView):
    """
    Organization admin endpoint to request a pharmacy claim (per pharmacy, not per owner).
    """
    permission_classes = [permissions.IsAuthenticated]

    def _generate_placeholder_name(self, email: str) -> str:
        local_part = (email.split('@')[0] if email else '').strip()
        cleaned = re.sub(r'[^A-Za-z0-9]+', ' ', local_part).strip()
        if not cleaned:
            cleaned = 'New'
        name = f"{cleaned.title()} Pharmacy"
        return name[:120]

    def _ensure_org_user_account(self, email: str):
        # A new account starts as a PHARMACY_MANAGER: admin dashboard first, no onboarding; the person may later
        # choose Pharmacist or Other Staff once. An existing account keeps its type.
        user, created = User.objects.get_or_create(
            email__iexact=email,
            defaults={'email': email, 'role': 'PHARMACY_MANAGER'}
        )
        validate_admin_user_for_api(user)
        temp_password = None
        if created:
            user.set_unusable_password()
            user.save(update_fields=['password'])
        return user, temp_password

    def _send_org_invite_email(self, user, organization, pharmacy, inviter, temp_password=None):
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        frontend_url = settings.FRONTEND_BASE_URL
        magic_link = f"{frontend_url}/reset-password/{uid}/{token}/"

        invitation_context = build_pharmacy_manager_invite_context(
            organization=organization,
            pharmacy=pharmacy,
            inviter=inviter,
            magic_link=magic_link,
            dashboard_link=f"{frontend_url}/dashboard/admin/{pharmacy.pk}",
            temp_password=temp_password,
        )

        async_task(
            'users.tasks.send_async_email',
            subject=f"You've been invited to manage {pharmacy.name} for {organization.name} on ChemistTasker",
            recipient_list=[user.email],
            template_name="emails/org_invite_new_user.html",
            context=invitation_context,
            text_template="emails/org_invite_new_user.txt",
        )

    def _bootstrap_pharmacy_for_email(self, email, organization, request):
        placeholder_name = self._generate_placeholder_name(email)
        with transaction.atomic():
            pharmacy = Pharmacy.objects.create(
                name=placeholder_name,
                email=email,
                organization=organization,
                verified=False,
            )
            user, temp_password = self._ensure_org_user_account(email)
            # The onboarded contact manages this one pharmacy through a full delegated MANAGER assignment.
            # Existing worker accounts keep a concrete pharmacy membership role immediately; a new
            # PHARMACY_MANAGER stays CONTACT until their personal worker type is known.
            pharmacy_membership, assignment = membership_operations().bootstrap_contact(user, pharmacy, request.user)
        transaction.on_commit(lambda: self._send_org_invite_email(
            user, organization, pharmacy, request.user, temp_password=temp_password))
        serialized = PharmacySerializer(pharmacy, context={'request': request}).data
        return {
            'detail': 'Pharmacy created and invitation sent.',
            'pharmacy': serialized,
            'user_id': user.id,
            # No organisation role is created; the key stays for response compatibility.
            'organization_membership_id': None,
            'pharmacy_membership_id': pharmacy_membership.id,
            'pharmacy_admin_id': assignment.id,
        }

    def post(self, request):
        memberships = request.user.organization_memberships.select_related('organization').order_by('id')
        # An explicit organisation target avoids silently acting for another
        # membership of a multi-organisation account. Legacy web callers may
        # omit this field to retain the established first-authorised fallback.
        requested_org_id = request.data.get('organization_id')
        if requested_org_id is not None:
            if (isinstance(requested_org_id, bool)
                    or not str(requested_org_id).isdigit()
                    or int(requested_org_id) <= 0):
                return Response({'detail': 'A valid organization_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
            memberships = memberships.filter(organization_id=int(requested_org_id))
        membership = next(
            (
                row for row in memberships
                if OrgCapability.CLAIM_PHARMACY in membership_capabilities(row)
            ),
            None,
        )
        if not membership:
            return Response(
                {'detail': 'Not an Org-Admin.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = PharmacyClaimCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        message = validated.get('message') or ''
        pharmacy = None
        org = membership.organization

        if validated.get('pharmacy_id'):
            pharmacy = Pharmacy.objects.select_related('owner__user').filter(pk=validated['pharmacy_id']).first()
            if not pharmacy:
                return Response({'detail': 'Pharmacy not found.'}, status=status.HTTP_404_NOT_FOUND)
        else:
            cleaned = clean_email(validated.get('pharmacy_email', ''))
            if not cleaned:
                return Response({'detail': 'Valid pharmacy_email is required.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                pharmacy = Pharmacy.objects.select_related('owner__user').get(email__iexact=cleaned)
            except Pharmacy.DoesNotExist:
                with transaction.atomic():
                    _, request.user = _lock_claim_request(membership, request.user, email=cleaned)
                    payload = self._bootstrap_pharmacy_for_email(cleaned, org, request)
                return Response(payload, status=status.HTTP_201_CREATED)

        with transaction.atomic():
            pharmacy, request.user = _lock_claim_request(membership, request.user, pharmacy)
            return self._create_existing_claim(pharmacy, org, request, message)

    def _create_existing_claim(self, pharmacy, org, request, message):
        """The canonical parent and current requesting account are held above."""
        if not pharmacy.owner_id:
            return Response({'detail': 'Pharmacy does not have an owner profile yet.'}, status=status.HTTP_400_BAD_REQUEST)

        if pharmacy.organization_id and pharmacy.organization_id != org.id:
            return Response(
                {'detail': 'Pharmacy is already managed by another organization.'},
                status=status.HTTP_409_CONFLICT,
            )

        existing_active = PharmacyClaim.objects.filter(
            pharmacy=pharmacy,
            status__in=[PharmacyClaim.Status.PENDING, PharmacyClaim.Status.ACCEPTED],
        ).exclude(organization=org)
        if existing_active.exists():
            return Response(
                {'detail': 'Pharmacy already has an active claim.'},
                status=status.HTTP_409_CONFLICT,
            )

        active_claim = PharmacyClaim.objects.filter(
            pharmacy=pharmacy,
            organization=org,
            status__in=[PharmacyClaim.Status.PENDING, PharmacyClaim.Status.ACCEPTED],
        ).first()
        if active_claim:
            return Response(
                PharmacyClaimSerializer(active_claim, context={'request': request}).data,
                status=status.HTTP_200_OK,
            )

        claim = PharmacyClaim.objects.create(
            pharmacy=pharmacy,
            organization=org,
            requested_by=request.user,
            message=message,
        )
        transaction.on_commit(lambda: _create_owner_claim_notification(claim))
        transaction.on_commit(lambda: _send_owner_claim_email(claim))

        return Response(
            PharmacyClaimSerializer(claim, context={'request': request}).data,
            status=status.HTTP_201_CREATED,
        )


class PharmacyClaimViewSet(mixins.ListModelMixin,
                           mixins.RetrieveModelMixin,
                           mixins.UpdateModelMixin,
                           viewsets.GenericViewSet):
    serializer_class = PharmacyClaimSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        base_qs = PharmacyClaim.objects.select_related(
            'pharmacy',
            'pharmacy__owner',
            'pharmacy__owner__user',
            'organization',
            'requested_by',
            'responded_by',
        )
        full_org_ids, scoped_org_map = _collect_org_access_scope(user)
        scoped_pharmacy_ids = set()
        for ids in scoped_org_map.values():
            scoped_pharmacy_ids.update(ids)

        accessible_filter = Q()
        if full_org_ids:
            accessible_filter |= Q(organization_id__in=full_org_ids)
        for org_id, pharmacy_ids in scoped_org_map.items():
            if pharmacy_ids:
                accessible_filter |= Q(organization_id=org_id, pharmacy_id__in=pharmacy_ids)
        owner_profile = OwnerOnboarding.objects.filter(user=user).first()

        params = self.request.query_params
        def _is_truthy(value):
            return str(value).lower() in {'1', 'true', 'yes', 'on'}

        filters = Q()
        owned_by_me = params.get('owned_by_me')
        if owned_by_me is not None and _is_truthy(owned_by_me):
            if owner_profile:
                filters |= Q(pharmacy__owner_id=owner_profile.id)
        else:
            if accessible_filter:
                filters |= accessible_filter
            if owner_profile:
                filters |= Q(pharmacy__owner_id=owner_profile.id)

        if not filters:
            return base_qs.none()

        qs = base_qs.filter(filters)

        status_params = params.getlist('status')
        if not status_params:
            single_status = params.get('status')
            if single_status:
                status_params = [single_status]
        if status_params:
            normalized = {status.strip().upper() for status in status_params if status}
            valid_statuses = [s for s in normalized if s in PharmacyClaim.Status.values]
            if valid_statuses:
                qs = qs.filter(status__in=valid_statuses)
            else:
                qs = qs.none()

        org_filter = params.get('organization')
        if org_filter:
            try:
                org_filter_id = int(org_filter)
            except (TypeError, ValueError):
                qs = qs.none()
            else:
                if org_filter_id in full_org_ids:
                    qs = qs.filter(organization_id=org_filter_id)
                elif org_filter_id in scoped_org_map:
                    allowed_ids = scoped_org_map.get(org_filter_id, set())
                    if allowed_ids:
                        qs = qs.filter(organization_id=org_filter_id, pharmacy_id__in=allowed_ids)
                    else:
                        qs = qs.none()
                else:
                    qs = qs.none()

        pharmacy_filter = params.get('pharmacy')
        if pharmacy_filter:
            try:
                pharmacy_id = int(pharmacy_filter)
            except (TypeError, ValueError):
                qs = qs.none()
            else:
                pharmacy = Pharmacy.objects.filter(id=pharmacy_id).only('organization_id').first()
                if not pharmacy:
                    qs = qs.none()
                else:
                    org_id = pharmacy.organization_id
                    allowed = False
                    if org_id in full_org_ids:
                        allowed = True
                    elif org_id in scoped_org_map and pharmacy_id in scoped_org_map[org_id]:
                        allowed = True
                    elif owner_profile and Pharmacy.objects.filter(owner=owner_profile, id=pharmacy_id).exists():
                        allowed = True

                    if allowed:
                        qs = qs.filter(pharmacy_id=pharmacy_id)
                    else:
                        qs = qs.none()

        return qs.order_by('-created_at')

    def update(self, request, *args, **kwargs):
        claim = self.get_object()
        status_value = request.data.get('status')
        if status_value not in [PharmacyClaim.Status.ACCEPTED, PharmacyClaim.Status.REJECTED]:
            raise ValidationError({'status': 'Status must be ACCEPTED or REJECTED.'})

        response_message = request.data.get('response_message', '')

        impacted_ids = []
        with transaction.atomic():
            claim, actor = _lock_claim_response(claim, request.user)
            request.user = actor
            before = foundation_snapshot(claim.pharmacy)
            if status_value == PharmacyClaim.Status.ACCEPTED:
                impacted_ids = self._accept_claim(claim, actor, response_message)
            else:
                impacted_ids = self._reject_claim(claim, actor, response_message)
            record_claim_foundation_change(claim, actor, before)

        impacted_ids = list(dict.fromkeys(impacted_ids or []))

        def trigger_notification():
            for claim_id in impacted_ids:
                refreshed = PharmacyClaim.objects.select_related(
                    'pharmacy',
                    'pharmacy__owner',
                    'pharmacy__owner__user',
                    'organization',
                ).get(pk=claim_id)
                _notify_org_of_claim_response(refreshed)

        transaction.on_commit(trigger_notification)

        serializer = self.get_serializer(claim)
        return Response(serializer.data)

    def _accept_claim(self, claim, user, response_message):
        now = timezone.now()
        impacted_ids = [claim.id]

        # Demote any existing accepted claims to keep uniqueness.
        for other in claim.pharmacy.claims.filter(status=PharmacyClaim.Status.ACCEPTED).exclude(pk=claim.pk):
            other.status = PharmacyClaim.Status.REJECTED
            other.response_message = "Superseded by a new organization acceptance."
            other.responded_by = user
            other.responded_at = now
            other.save(update_fields=['status', 'response_message', 'responded_by', 'responded_at', 'updated_at'])
            impacted_ids.append(other.id)

        for pending in claim.pharmacy.claims.filter(status=PharmacyClaim.Status.PENDING).exclude(pk=claim.pk):
            pending.status = PharmacyClaim.Status.REJECTED
            pending.response_message = "Automatically rejected after another organization was accepted."
            pending.responded_by = user
            pending.responded_at = now
            pending.save(update_fields=['status', 'response_message', 'responded_by', 'responded_at', 'updated_at'])
            impacted_ids.append(pending.id)

        claim.status = PharmacyClaim.Status.ACCEPTED
        claim.response_message = response_message
        claim.responded_by = user
        claim.responded_at = now
        claim.save(update_fields=['status', 'response_message', 'responded_by', 'responded_at', 'updated_at'])

        pharmacy = claim.pharmacy
        if pharmacy.organization_id != claim.organization_id:
            pharmacy.organization = claim.organization
            pharmacy.save(update_fields=['organization'])

        return impacted_ids

    def _reject_claim(self, claim, user, response_message):
        now = timezone.now()

        claim.status = PharmacyClaim.Status.REJECTED
        claim.response_message = response_message
        claim.responded_by = user
        claim.responded_at = now
        claim.save(update_fields=['status', 'response_message', 'responded_by', 'responded_at', 'updated_at'])

        pharmacy = claim.pharmacy
        if pharmacy.organization_id == claim.organization_id:
            pharmacy.organization = None
            pharmacy.save(update_fields=['organization'])
        return [claim.id]
