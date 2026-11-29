"""Allow a pharmacy manager to approach a visible listing without revealing its author."""
from django.db import transaction
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.serializers import CharField, DateField, IntegerField

from organizations.access import user_can_manage_pharmacy
from shifts.assignment import offer_shift
from shifts.models import Shift
from talent.models import ExplorerPost


@transaction.atomic
def offer_to_talent_reference(*, actor, reference, shift_id, slot_id=None, slot_date=None):
    reference = CharField(max_length=20).run_validation(reference)
    shift_id = IntegerField(min_value=1).run_validation(shift_id)
    slot_id = IntegerField(min_value=1, allow_null=True).run_validation(slot_id)
    slot_date = DateField(allow_null=True).run_validation(slot_date)
    shift = Shift.objects.select_for_update().filter(
        pk=shift_id, is_roster_container=False, visibility='PLATFORM',
        dedicated_user__isnull=True, public_hidden_at__isnull=True,
    ).first()
    if not shift or not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied('Choose a public shift at a pharmacy you manage.')
    post = ExplorerPost.objects.select_for_update(of=('self',)).select_related(
        'author_user', 'explorer_profile__user',
    ).filter(reference_code=reference, hidden_at__isnull=True).first()
    if not post or not post.is_talent_board_visible():
        raise NotFound('This talent listing is unavailable.')
    candidate = post.author_user or (post.explorer_profile and post.explorer_profile.user)
    if not candidate or not candidate.is_active or candidate.pk == actor.pk:
        raise NotFound('This talent listing is unavailable.')
    result = offer_shift(shift=shift, candidate=candidate, slot_id=slot_id, slot_date=slot_date)
    return {'offer_id': result['offer_id'], 'detail': 'Offer sent to the candidate.'}
