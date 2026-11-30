"""Private pharmacy decisions; public ratings and existing bookings are untouched."""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import NotFound

from organizations.access import user_can_manage_pharmacy
from organizations.models import Pharmacy
from ratings.models import PharmacyWorkerBlock


def blocked_pharmacy_ids(user):
    return PharmacyWorkerBlock.objects.filter(worker_id=user.pk, blocked=True).values_list("pharmacy_id", flat=True)


def blocked_worker_ids(pharmacy_id):
    return PharmacyWorkerBlock.objects.filter(pharmacy_id=pharmacy_id, blocked=True).values_list("worker_id", flat=True)


def is_worker_blocked(pharmacy_id, worker_id):
    return PharmacyWorkerBlock.objects.filter(pharmacy_id=pharmacy_id, worker_id=worker_id, blocked=True).exists()


def _authorized_scope(actor, pharmacy_id, worker_id):
    pharmacy = get_object_or_404(Pharmacy.objects.select_related("owner"), pk=pharmacy_id)
    if not user_can_manage_pharmacy(actor, pharmacy):
        raise NotFound()
    # An owner pharmacist can also work a posted booking. A later role change
    # must not strand an existing private preference or prevent its removal.
    existing_workers = PharmacyWorkerBlock.objects.filter(pharmacy_id=pharmacy_id).values('worker_id')
    eligible = (Q(role__in=['PHARMACIST', 'OTHER_STAFF', 'EXPLORER'])
                | Q(role='OWNER', owneronboarding__role='PHARMACIST')
                | Q(pk__in=existing_workers))
    worker = get_object_or_404(get_user_model().objects.filter(eligible), pk=worker_id)
    return pharmacy, worker


def get_private_worker_block(*, actor, pharmacy_id, worker_id):
    pharmacy, worker = _authorized_scope(actor, pharmacy_id, worker_id)
    return {"pharmacy_id": pharmacy.pk, "worker_id": worker.pk,
            "blocked": is_worker_blocked(pharmacy.pk, worker.pk)}


@transaction.atomic
def set_private_worker_block(*, actor, pharmacy_id, worker_id, blocked):
    pharmacy, worker = _authorized_scope(actor, pharmacy_id, worker_id)
    # Same worker lock as acceptance. Never take a Shift/profile/offer lock
    # after this lock: blocking must not reverse the booking lock order.
    get_user_model().objects.select_for_update(no_key=True).get(pk=worker.pk)
    # A blocked lock wait may outlive revocation or a change of pharmacy owner.
    # Re-read actor and scope rather than relying on request/profile caches.
    actor = get_object_or_404(get_user_model(), pk=actor.pk, is_active=True)
    pharmacy, worker = _authorized_scope(actor, pharmacy_id, worker_id)
    row, _ = PharmacyWorkerBlock.objects.update_or_create(
        pharmacy=pharmacy, worker=worker,
        defaults={"blocked": blocked, "updated_by": actor},
    )
    return {"pharmacy_id": pharmacy.pk, "worker_id": worker.pk, "blocked": row.blocked}
