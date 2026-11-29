"""Current actor authority shared by durable purchase and cancellation receipts."""


def still_authorized(receipt, subscription):
    user = receipt.requested_by
    if not user or not user.is_active:
        return False
    if subscription.owner_id:
        return subscription.owner_id == user.pk
    from users.models import OrganizationMembership
    from organizations.models import Pharmacy

    return (OrganizationMembership.objects.filter(
        organization_id=subscription.organization_id, user=user, role='ORG_ADMIN').exists()
        or Pharmacy.objects.filter(organization_id=subscription.organization_id, owner__user=user).exists())
