"""Stage an installed named-pattern control in the existing disposable native runner."""

import hashlib
import json
from pathlib import Path

from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction

from testing import native_engine_fixture as native
from testing.package_c_native_fixture import financial_snapshot


BASELINE = '/tmp/native-named-pattern-baseline.json'
FLOW = '/tmp/native-named-pattern-acceptance.yaml'
PATTERN = 'Native named pattern weekday control'
PRIVATE_DRAFT_ID = '7f2190cb-f934-4881-9c60-5c0efca52001'
PRIVATE_DESCRIPTION = 'Native named acceptance pre-existing private draft'
FENCE = 'testing.native_engine_fixture.NativeEngineAcceptanceMiddleware'


def _guard():
    native.guard()
    if FENCE not in settings.MIDDLEWARE or not settings.CELERY_TASK_ALWAYS_EAGER:
        raise RuntimeError('Named-pattern native acceptance needs the existing provider fence and eager test tasks.')


def _sha(content):
    return hashlib.sha256(content).hexdigest()


def _snapshot():
    from notifications.models import AlertEvent, Notification
    from shifts.models import Shift, ShiftPostingDraft, ShiftPostingTemplate, ShiftSlot, ShiftSlotAssignment, ShiftSubmissionReceipt

    result = financial_snapshot()
    for model in (Shift, ShiftSlot, ShiftSlotAssignment, ShiftPostingDraft, ShiftPostingTemplate, ShiftSubmissionReceipt,
                  Notification, AlertEvent):
        rows = list(model.objects.order_by('pk').values())
        data = json.dumps(rows, cls=DjangoJSONEncoder, sort_keys=True, separators=(',', ':')).encode()
        result[model._meta.label_lower] = {'rows': len(rows), 'sha256': _sha(data)}
    network = Path(getattr(settings, 'NATIVE_ENGINE_NETWORK_PATH', native.NETWORK))
    result['native_provider_denial_log'] = _sha(network.read_bytes()) if network.exists() else None
    return result


def _write_exclusive(path, content):
    with Path(path).open('x', encoding='utf-8') as stream:
        stream.write(content)


@transaction.atomic
def seed_native_named_pattern(*, baseline_path=BASELINE, flow_path=FLOW):
    _guard()
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient
    from organizations.access import user_can_manage_pharmacy
    from organizations.models import Pharmacy
    from shifts.models import ShiftPostingDraft, ShiftPostingTemplate
    from shifts.posting_drafts import validate_payload

    if Path(baseline_path).exists() or Path(flow_path).exists():
        raise RuntimeError('Named-pattern acceptance must be seeded once in a disposable run.')
    actor = get_user_model().objects.get(email=native.MANAGER_EMAIL, role='PHARMACIST', is_active=True)
    pharmacy = Pharmacy.objects.get(name='Native Pharmacy A', verified=True, timezone='Australia/Brisbane')
    if not user_can_manage_pharmacy(actor, pharmacy) or ShiftPostingTemplate.objects.filter(user=actor, pharmacy=pharmacy).exists():
        raise RuntimeError('Expected the original synthetic manager with no existing same-site named patterns.')
    before_seed = _snapshot()
    api = APIClient()
    api.force_authenticate(user=actor)
    endpoint = '/api/v1/shift-posting-templates/'
    created = api.post(endpoint, {
        'pharmacy_id': pharmacy.pk, 'name': PATTERN,
        'draft': {'roleNeeded': 'PHARMACIST', 'employmentType': 'LOCUM', 'description': 'Synthetic named native review only'},
        'clock_windows': [{'start_time': '07:05', 'end_time': '15:25'}],
        'settings': {
            'pay': {'rateType': 'FIXED', 'rateWeekday': '87.65', 'rateSaturday': '91.25', 'rateSunday': '94.50'},
            'audience': {'visibility': 'FULL_PART_TIME', 'notifyPharmacyStaff': True},
            'automaticEscalation': {'everyHours': 12},
        },
    }, format='json')
    if created.status_code != 201 or created.data.get('eligible_audience') != ['FULL_PART_TIME', 'LOCUM_CASUAL']:
        raise RuntimeError('Named-pattern fixture requires current team/favourites authority and no public advertising.')
    ShiftPostingDraft.objects.create(id=PRIVATE_DRAFT_ID, user=actor, pharmacy=pharmacy, payload=validate_payload({
        'roleNeeded': 'PHARMACIST', 'employmentType': 'LOCUM', 'description': PRIVATE_DESCRIPTION, 'slots': [],
    }))
    template = Path(settings.BASE_DIR).parent / 'frontend_mobile/.maestro/native-named-pattern-acceptance.yaml'
    flow = template.read_text(encoding='utf-8')
    placeholder = '__NATIVE_NAMED_PHARMACY__'
    if type(pharmacy.pk) is not int or pharmacy.pk <= 0 or flow.count(placeholder) != 1:
        raise RuntimeError('Invalid synthetic device route placeholder or fixture pharmacy.')
    flow = flow.replace(placeholder, str(pharmacy.pk))
    if '__NATIVE_NAMED_' in flow:
        raise RuntimeError('Unresolved synthetic named-pattern placeholder.')
    _write_exclusive(flow_path, flow)
    _write_exclusive(baseline_path, json.dumps({'actor': actor.pk, 'site': pharmacy.pk, 'pattern': created.data['id'],
        'flow_sha256': _sha(flow.encode()), 'before_seed': before_seed, 'unchanged': _snapshot()}, sort_keys=True, indent=2) + '\n')
    print('NATIVE_NAMED_PATTERN_FIXTURE=READY')


def verify_native_named_pattern(*, baseline_path=BASELINE, flow_path=FLOW):
    _guard()
    baseline = json.loads(Path(baseline_path).read_text(encoding='utf-8'))
    if baseline['flow_sha256'] != _sha(Path(flow_path).read_bytes()):
        raise AssertionError('The materialized named-pattern journey changed after preparation.')
    actual = _snapshot()
    expected = baseline['unchanged']
    if actual != expected:
        changed = sorted(key for key in actual.keys() | expected.keys() if actual.get(key) != expected.get(key))
        raise AssertionError(f'The named-pattern review changed persisted rows or attempted provider IO: {changed}')
    print('NATIVE_NAMED_PATTERN_UNCHANGED_DATA_AND_PROVIDER_LOG=PASS')


@transaction.atomic
def cleanup_native_named_pattern(*, baseline_path=BASELINE, flow_path=FLOW):
    """Remove only the two verified seed rows, leaving the following journey neutral."""
    verify_native_named_pattern(baseline_path=baseline_path, flow_path=flow_path)
    from shifts.models import ShiftPostingDraft, ShiftPostingTemplate
    baseline = json.loads(Path(baseline_path).read_text(encoding='utf-8'))
    scope = {'user_id': baseline['actor'], 'pharmacy_id': baseline['site']}
    pattern = ShiftPostingTemplate.objects.get(pk=baseline['pattern'], name=PATTERN, **scope)
    draft = ShiftPostingDraft.objects.get(pk=PRIVATE_DRAFT_ID, **scope)
    if draft.payload.get('description') != PRIVATE_DESCRIPTION:
        raise AssertionError('The named-pattern control draft is not the exact synthetic seed.')
    pattern.delete()
    draft.delete()
    if _snapshot() != baseline['before_seed']:
        raise AssertionError('The native database did not return to its exact pre-control state.')
    print('NATIVE_NAMED_PATTERN_SEED_CLEANUP=PASS')
