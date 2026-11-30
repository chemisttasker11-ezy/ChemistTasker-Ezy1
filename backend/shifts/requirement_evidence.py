"""Current profile evidence for explicitly requested offer conditions.

These conditions do not promote a badge to a universal booking requirement.
Skill identities and verification states remain owned by onboarding's registry.
"""
from datetime import date, time, timedelta

from django.contrib.auth import get_user_model
from rest_framework.exceptions import ValidationError

from shifts.models import ShiftOfferRequirementRevision
from shifts.occurrences import accepted_occurrences
from shifts.pricing import expand_shift_slots


def current_revision(offer):
    return ShiftOfferRequirementRevision.objects.filter(offer=offer).order_by('-version').first()


def worker_profile(user):
    from onboarding.models import ExplorerOnboarding, OwnerOnboarding
    from onboarding.services.work_profile import current_worker_profile

    profile = current_worker_profile(user)
    if profile is None and user.role in ('EXPLORER', 'OWNER'):
        model = ExplorerOnboarding if user.role == 'EXPLORER' else OwnerOnboarding
        profile = model.objects.filter(user=user).first()
    return profile


def requirement_options(user):
    from onboarding.models import OtherStaffOnboarding
    from onboarding.services.skill_identity import registry

    profile = worker_profile(user)
    if profile is None:
        return []
    options = [{'code': 'ID', 'label': 'Verified identity', 'modes': ['VERIFIED'], 'profile_section': 'identity'}]
    if hasattr(profile, 'indemnity_certificate') and not (
        isinstance(profile, OtherStaffOnboarding) and profile.role_type != 'INTERN'
    ):
        options.append({'code': 'INDEMNITY', 'label': 'Current professional indemnity shown',
                        'modes': ['SHOWN'], 'profile_section': 'regulatory'})
    role = user.role if user.role == 'PHARMACIST' else str(getattr(profile, 'role_type', '')).upper()
    for skill in registry()['skills']:
        eligibility = skill.get('eligibility', {}).get(role, 'none')
        if eligibility == 'none' or skill.get('matchable') is False:
            continue
        modes = ['PROFILE']
        if skill.get('certificate') and eligibility != 'familiarity':
            modes.append('VERIFIED')
        options.append({'code': f'SKILL:{skill["code"]}', 'label': skill['label'],
                        'modes': modes, 'profile_section': 'skills'})
    return options


def normalize_requirements(values, user):
    if not isinstance(values, list) or len(values) > 30:
        raise ValidationError({'requirements': 'Choose at most 30 supported profile requirements.'})
    options = {row['code']: row for row in requirement_options(user)}
    result, seen = [], set()
    for item in values:
        if not isinstance(item, dict) or set(item) != {'code', 'mode'}:
            raise ValidationError({'requirements': 'Each requirement needs its exact code and evidence mode.'})
        code, mode = item.get('code'), item.get('mode')
        if not isinstance(code, str) or code not in options or mode not in options[code]['modes'] or code in seen:
            raise ValidationError({'requirements': 'Choose each supported requirement once, using its available evidence mode.'})
        result.append({'code': code, 'mode': mode})
        seen.add(code)
    return sorted(result, key=lambda item: item['code'])


def requirement_terms(offer):
    row = current_revision(offer) if offer is not None and offer.pk else None
    if row is None:
        return {}
    # The worker's reviewed terms bind the conditions displayed at acceptance.
    # Later condition revisions never rewrite this accepted pay/site snapshot.
    labels = {item['code']: item['label'] for item in requirement_options(offer.user)}
    return {'requirements_version': row.version, 'requirements': [
        {**item, 'label': labels.get(item['code'], item['code'])} for item in row.requirements
    ]}


def booked_work_dates(offer, occurrences=None):
    rows = list(accepted_occurrences(offer, expand_shift_slots(offer.shift))) if occurrences is None else list(occurrences)
    dates = set()
    frozen = (offer.engagement_terms_snapshot or {}).get('occurrences') or []
    for row in rows:
        day = date.fromisoformat(str(row['date']))
        start, end = offer.offered_start_time or row['start_time'], offer.offered_end_time or row['end_time']
        for saved in frozen:
            if str(saved.get('slot_id')) == str(row['slot'].pk) and str(saved.get('date')) == str(day):
                start, end = saved.get('start_time') or start, saved.get('end_time') or end
                break
        start, end = time.fromisoformat(str(start)), time.fromisoformat(str(end))
        dates.add(day)
        if end <= start and end != time.min:
            dates.add(day + timedelta(days=1))
    return sorted(dates)


def evidence_status(offer, row=None, occurrences=None):
    from onboarding.services.indemnity import indemnity_status
    from onboarding.services.skill_identity import normalize_skills
    from onboarding.verification.policy import skill_evidence

    row = row or current_revision(offer)
    if row is None:
        return []
    user = get_user_model().objects.get(pk=offer.user_id)
    profile = worker_profile(user)
    options = {item['code']: item for item in requirement_options(user)}
    claimed = set(normalize_skills(getattr(profile, 'skills', None) or [], matchable_only=True)) if profile else set()
    verified = skill_evidence(profile) if profile else {}
    dates = booked_work_dates(offer, occurrences)
    statuses = []
    for item in row.requirements:
        code, mode = item['code'], item['mode']
        option = options.get(code)
        met = bool(profile and option and mode in option['modes'] and row.worker_id == user.pk)
        state = 'unavailable'
        if met and code == 'ID':
            met = bool(profile.gov_id_verified)
            state = 'verified' if met else 'verification_needed'
        elif met and code == 'INDEMNITY':
            states = [indemnity_status(profile, day) for day in dates]
            met = bool(states) and all(value == 'shown' for value in states)
            state = 'shown' if met else 'current_cover_needed'
        elif met and code.startswith('SKILL:'):
            skill = code.removeprefix('SKILL:')
            met = skill in claimed and (mode == 'PROFILE' or verified.get(skill) == 'verified')
            state = ('verified' if mode == 'VERIFIED' else 'shown') if met else (
                'verification_needed' if mode == 'VERIFIED' else 'profile_update_needed')
        statuses.append({**item, 'label': option['label'] if option else code,
                         'profile_section': option['profile_section'] if option else None,
                         'met': met, 'state': state})
    return statuses


def validate_offer_requirements(offer, occurrences=None):
    row = current_revision(offer)
    if row is None:
        return
    if row.worker_id != offer.user_id or (row.requirements and not row.reviewed_at):
        raise ValidationError({'code': 'worker_requirements_review_needed',
            'detail': 'The worker must review the current requested profile requirements before confirmation.'})
    if any(not item['met'] for item in evidence_status(offer, row, occurrences)):
        raise ValidationError({'code': 'worker_requirements_unmet',
            'detail': 'The worker must complete the requested profile requirements before confirmation.'})

