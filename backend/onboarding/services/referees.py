"""The referees tab of the pharmacist, other-staff and explorer onboarding: two referees, locked once confirmed,
reset when edited, required on submit, e-mailed on submit."""
from rest_framework import serializers

from users.normalization import normalize_email as clean_email


def apply_referees_tab(instance, vdata: dict, submit: bool):
    """
    Two referees are required on submit.
    Required per referee: name, relation, workplace, email.
    If referee is already confirmed -> ignore edits (lock).
    On change for a pending referee -> reset confirmed/rejected + last_sent.
    On submit -> send referee emails (no final-eval). Scheduling happens in utils.
    """
    from onboarding.emails import send_referee_emails
    update_fields = []
    changed_indices = []

    def apply_ref(idx: int):
        prefix = f"referee{idx}_"
        locked = bool(getattr(instance, f"{prefix}confirmed", False))

        incoming = {
            'name': vdata.get(f"{prefix}name", getattr(instance, f"{prefix}name")),
            'relation': vdata.get(f"{prefix}relation", getattr(instance, f"{prefix}relation")),
            'email': clean_email(vdata.get(f"{prefix}email", getattr(instance, f"{prefix}email"))),
            'workplace': vdata.get(f"{prefix}workplace", getattr(instance, f"{prefix}workplace")),
        }

        if locked:
            return

        changed = False
        for key in ['name', 'relation', 'email', 'workplace']:
            field = f"{prefix}{key}"
            if field in vdata and getattr(instance, field) != incoming[key]:
                setattr(instance, field, incoming[key])
                update_fields.append(field)
                changed = True

        if changed:
            changed_indices.append(idx)
            if getattr(instance, f"{prefix}confirmed", False):
                setattr(instance, f"{prefix}confirmed", False)
                update_fields.append(f"{prefix}confirmed")
            if getattr(instance, f"{prefix}rejected", False):
                setattr(instance, f"{prefix}rejected", False)
                update_fields.append(f"{prefix}rejected")
            if getattr(instance, f"{prefix}last_sent", None) is not None:
                setattr(instance, f"{prefix}last_sent", None)
                update_fields.append(f"{prefix}last_sent")

    apply_ref(1)
    apply_ref(2)

    # The candidate receives no signed link of their own, and two references come from two people; the final pair is
    # checked, confirmed referees included, so a locked referee cannot be duplicated from the other side.
    if submit or "referee1_email" in vdata or "referee2_email" in vdata:
        own_email = clean_email(getattr(instance.user, "email", ""))
        emails = {idx: clean_email(getattr(instance, f"referee{idx}_email")) for idx in (1, 2)}
        errors = {}
        for idx, email in emails.items():
            if email and email == own_email:
                errors[f"referee{idx}_email"] = ["You cannot be your own referee."]
        if emails[1] and emails[1] == emails[2]:
            field = "referee1_email" if instance.referee2_confirmed else "referee2_email"   # blame the editable side
            errors.setdefault(field, ["Each referee needs a different email address."])
        if errors:
            raise serializers.ValidationError(errors)

    if submit:
        errors = {}
        for idx in [1, 2]:
            prefix = f"referee{idx}_"
            name = getattr(instance, f"{prefix}name")
            relation = getattr(instance, f"{prefix}relation")
            email = getattr(instance, f"{prefix}email")
            workplace = getattr(instance, f"{prefix}workplace")
            if not name:
                errors[prefix + 'name'] = ['Required.']
            if not relation:
                errors[prefix + 'relation'] = ['Required.']
            if not email:
                errors[prefix + 'email'] = ['Required.']
            if not workplace:
                errors[prefix + 'workplace'] = ['Required.']
        if errors:
            raise serializers.ValidationError(errors)

        if not instance.verified:
            instance.verified = False
            update_fields.append('verified')

    if changed_indices:
        from django.contrib.contenttypes.models import ContentType
        from onboarding.models import RefereeResponse
        from onboarding.referee_models import RefereeRequest
        RefereeRequest.objects.filter(candidate_id=instance.user_id, referee_index__in=changed_indices).update(state='REVOKED')
        # A different nominee must not inherit another person's private answer.
        RefereeResponse.objects.filter(content_type=ContentType.objects.get_for_model(instance),
            object_id=instance.pk, referee_index__in=changed_indices).delete()
    if update_fields:
        instance.save(update_fields=list(set(update_fields)))

    if submit:
        send_referee_emails(instance, is_reminder=False)  # schedules per-ref inside
    return instance


def erase_account_reference_requests(user):
    """Remove private reference contents under the caller's locked identity cleanup."""
    from django.contrib.contenttypes.models import ContentType
    from django.db.models import Q
    from django.utils import timezone
    from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding, RefereeResponse
    from onboarding.referee_models import RefereeRequest

    # Reciprocal invitations must share one request-lock order across two
    # concurrent erasures, before either transaction deletes its issued rows.
    locked = list(RefereeRequest.objects.select_for_update().filter(
        Q(candidate_id=user.pk) | Q(referee_id=user.pk)
        | Q(recipient_email__iexact=clean_email(user.email))).order_by('pk'))
    received = [row for row in locked if row.candidate_id != user.pk]
    for model in (ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding):
        profile_ids = list(model.objects.filter(user_id=user.pk).values_list('pk', flat=True))
        RefereeResponse.objects.filter(content_type=ContentType.objects.get_for_model(model), object_id__in=profile_ids).delete()
    RefereeRequest.objects.filter(candidate_id=user.pk).delete()
    # Preserve only the candidate's minimal completed verification flags; private submitted text is erased.
    for invitation in received:
        for model in (ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding):
            profile_ids = list(model.objects.filter(user_id=invitation.candidate_id).values_list('pk', flat=True))
            RefereeResponse.objects.filter(content_type=ContentType.objects.get_for_model(model),
                object_id__in=profile_ids, referee_index=invitation.referee_index).delete()
    RefereeRequest.objects.filter(pk__in=[r.pk for r in received]).update(
        state='REVOKED', recipient_email='', contact_fingerprint='', referee=None, completed_at=timezone.now())
