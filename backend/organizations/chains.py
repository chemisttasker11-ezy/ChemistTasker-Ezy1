"""Organization-owned chain membership used by pharmacy metadata and shift outreach."""
from django.db import transaction
from django.db.models import Subquery
from rest_framework.exceptions import ValidationError
from organizations.models import Chain, Pharmacy


def active_owner_chains_for_pharmacy(pharmacy):
    if not pharmacy or not pharmacy.owner_id:
        return Chain.objects.none()
    return Chain.objects.filter(owner_id=pharmacy.owner_id, pharmacies=pharmacy, is_active=True)


def active_owner_chain_peer_pharmacy_ids(pharmacy):
    """Current co-owned pharmacies in the same active owner chain."""
    if not pharmacy or not pharmacy.pk:
        return Pharmacy.objects.none().values_list("pk", flat=True)
    # A support owner correction preserves historical links. Match both sites
    # to the chain's current owner, using the persisted posting-site owner.
    owner = Subquery(Pharmacy.objects.filter(pk=pharmacy.pk).values("owner_id")[:1])
    chains = Chain.objects.filter(owner_id=owner, pharmacies=pharmacy.pk, is_active=True)
    return Pharmacy.objects.filter(owner_id=owner, chains__in=chains).values_list("pk", flat=True).distinct()


def lock_chain_pharmacies(pharmacy_ids):
    """Serialize link mutations for the same pharmacy before taking a chain lock."""
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError("Chain pharmacy writes require a transaction.")
    ids = set(pharmacy_ids)
    rows = list(Pharmacy.objects.select_for_update(no_key=True).filter(pk__in=ids).order_by("pk"))
    if len(rows) != len(ids):
        raise ValidationError("The selected pharmacies changed. Reload and try again.")
    return {row.pk: row for row in rows}


OWNER_CHAIN_LIMIT = ("A pharmacy can belong to only one active owner chain. "
                     "Remove its existing chain link before adding it here.")


def _active_owner_links(owner_id, pharmacy_ids):
    return Chain.objects.filter(
        is_active=True, owner_id=owner_id, pharmacies__pk__in=pharmacy_ids,
    )


def has_other_active_owner_chain(chain, pharmacy_ids):
    """Enforce D17 for new authority, without removing historical memberships."""
    ids = set(pharmacy_ids)
    if not ids or not chain.is_active or not chain.owner_id:
        return False
    return _active_owner_links(chain.owner_id, ids).exclude(pk=chain.pk).exists()


def would_activate_conflicting_owner_chains(pharmacy_id, owner_id):
    """A proprietor correction can activate stale links without editing any chain."""
    return bool(owner_id and _active_owner_links(owner_id, [pharmacy_id])[:2].count() == 2)
