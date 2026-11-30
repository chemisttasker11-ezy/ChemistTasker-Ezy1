"""Allow a pharmacy manager to approach a visible listing without revealing its author."""
from django.db import transaction
from rest_framework.exceptions import NotFound
from rest_framework.serializers import CharField, DateField, IntegerField

from talent.booking_port import talent_booking_services
from talent.models import ExplorerPost


@transaction.atomic
def offer_to_talent_reference(*, actor, reference, shift_id, slot_id=None, slot_date=None):
    reference = CharField(max_length=20).run_validation(reference)
    shift_id = IntegerField(min_value=1).run_validation(shift_id)
    slot_id = IntegerField(min_value=1, allow_null=True).run_validation(slot_id)
    slot_date = DateField(allow_null=True).run_validation(slot_date)
    services = talent_booking_services()
    # Keep the existing shift-before-listing lock order.
    shift = services.lock_public_shift_for_manager(actor=actor, shift_id=shift_id)
    post = ExplorerPost.objects.select_for_update(of=('self',)).select_related(
        'author_user', 'explorer_profile__user',
    ).filter(reference_code=reference, hidden_at__isnull=True).first()
    if not post or not post.is_talent_board_visible():
        raise NotFound('This talent listing is unavailable.')
    candidate = post.author_user or (post.explorer_profile and post.explorer_profile.user)
    if not candidate or not candidate.is_active or candidate.pk == actor.pk:
        raise NotFound('This talent listing is unavailable.')
    result = services.offer_shift(shift=shift, candidate=candidate, slot_id=slot_id, slot_date=slot_date, actor=actor)
    return {'offer_id': result['offer_id'], 'detail': 'Offer sent to the candidate.'}
