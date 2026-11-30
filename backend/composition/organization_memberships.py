"""Bind membership operations for workers, commands and HTTP without I/O."""
from memberships import organization_management
from organizations.membership_port import MembershipOperations, configure_membership_operations


def configure_organization_memberships():
    configure_membership_operations(MembershipOperations(
        link_owner=organization_management.link_owner,
        bootstrap_contact=organization_management.bootstrap_contact,
        pending_admin_invitations=organization_management.pending_admin_invitations,
        accept_admin_invitation=organization_management.accept_admin_invitation,
        reject_admin_invitation=organization_management.reject_admin_invitation,
        admin_queryset=organization_management.admin_queryset,
        create_admin=organization_management.create_admin,
        revoke_admin=organization_management.revoke_admin,
        deactivate_admin_assignment=organization_management.deactivate_admin_assignment,
        validate_admin_membership=organization_management.validate_admin_membership,
        validate_foundation_owner_change=organization_management.validate_foundation_owner_change,
        chain_add_user=organization_management.chain_add_user,
        chain_remove_user=organization_management.chain_remove_user,
    ))
