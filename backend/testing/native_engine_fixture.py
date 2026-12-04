"""Disposable installed-client acceptance; no production policy or provider IO.

Seed only after the original Package C money verifier. The installed application
must create its own purchase and approve its own signed leave estimate. Invoice
issuer reads below reproduce platform_invoice_test_support's synthetic facts;
they do not verify a provider account, collect money, or publish a posting.
"""
from copy import deepcopy
from datetime import datetime, time, timedelta
import hashlib
import json
import os
from pathlib import Path
import re
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

MANAGER_EMAIL = 'native-smoke@example.test'
WORKER_EMAIL = 'native-engine-worker@acceptance.example.test'
DRAFT_ID = 'd2b9b0e0-7d41-4af4-a305-01b0c2010001'
DESCRIPTION = 'Native engine retained full-time posting'
ANNUAL = 'NATIVE_FIXTURE_ANNUAL'
UNKNOWN = 'NATIVE_FIXTURE_SICK'
UNIT = 'fixture-hours'
BASELINE = '/tmp/native-engine-baseline.json'
FLOW = '/tmp/native-engine-acceptance.yaml'
NETWORK = '/tmp/native-engine-network-attempts.jsonl'
PREFLIGHT = '/tmp/native-engine-invoice-preflight.jsonl'
HTTP = '/tmp/native-engine-http.jsonl'
MARKERS = '/tmp/native-engine-reminder-markers.jsonl'
INVOICE_CONFIG = {
    'verified': True, 'issuer_name': 'Synthetic Invoice Issuer', 'issuer_abn': '00000000000',
    'stripe_account_id': 'acct_invoicecontract', 'stripe_account_tax_id': 'txi_invoicecontract',
    'stripe_gst_tax_rate_id': 'txr_invoicecontract', 'fee_tax_behavior': 'inclusive',
    'automatic_invoice_emails_verified': True,
}
_patchers = []
_reminder_store = None


def guard():
    database = connection.settings_dict
    name = str(database.get('NAME', ''))
    local_database = (
        connection.vendor == 'sqlite' and (name in {':memory:', '/tmp/chemisttasker-native-smoke.sqlite3'}
            or name.startswith('file:memorydb_') and 'mode=memory' in name)
        or connection.vendor == 'postgresql' and name.startswith('test_')
        and database.get('HOST') in {'127.0.0.1', 'localhost', '::1'}
    )
    if (os.environ.get('APP_ENV') != 'test'
            or os.environ.get('DJANGO_SETTINGS_MODULE') != 'core.native_smoke_settings'
            or getattr(settings, 'NATIVE_ENGINE_ACCEPTANCE', False) is not True
            or settings.EMAIL_BACKEND != 'django.core.mail.backends.locmem.EmailBackend'
            or not local_database):
        raise RuntimeError('Native engine fixtures require explicit native test mode and a local disposable database.')


def _path(name, fallback):
    return Path(getattr(settings, name, fallback))


def _append(path, record):
    # One bounded append; no credentials, tokens, request bodies or provider URLs.
    encoded = (json.dumps(record, sort_keys=True) + '\n').encode()
    descriptor = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    try:
        assert os.write(descriptor, encoded) == len(encoded)
    finally:
        os.close(descriptor)


def _deny(kind):
    def denied(*_args, **_kwargs):
        _append(_path('NATIVE_ENGINE_NETWORK_PATH', NETWORK), {'kind': kind})
        raise RuntimeError('Native engine acceptance forbids provider/session creation and external network IO.')
    return denied


def _local_address(address):
    if not isinstance(address, tuple) or len(address) < 2 or address[0] not in {'127.0.0.1', 'localhost', '::1'}:
        return False
    ports = {8000}  # Existing local disposable native backend only.
    if connection.vendor == 'postgresql':
        ports.add(int(connection.settings_dict.get('PORT') or 5432))
    return address[1] in ports


def _invoice_read(kind, expected_key, result):
    def read(*args, **kwargs):
        guard()
        if kwargs or args != (() if expected_key is None else (expected_key,)):
            return _deny('unexpected_synthetic_invoice_read')()
        _append(_path('NATIVE_ENGINE_PREFLIGHT_PATH', PREFLIGHT), {'kind': kind, 'synthetic': True})
        return deepcopy(result)
    return read


class CapturedReminderStore:
    """The existing reminder Redis protocol, captured only in native test mode."""
    def __init__(self):
        guard()
        from django.core.cache.backends.locmem import LocMemCache
        self.cache = LocMemCache(f'native-engine-reminders-{os.getpid()}', {})

    def _key(self, key):
        guard()
        pattern = (r'celery:(?:referee-reminder:(?:pharmacistonboarding|otherstaffonboarding):[1-9]\d*:[12]'
                   r'|final-evaluation-reminder:(?:pharmacistonboarding|otherstaffonboarding):[1-9]\d*)')
        if not isinstance(key, str) or not re.fullmatch(pattern, key):
            return _deny('unsupported_reminder_key')()
        return hashlib.sha256(key.encode()).hexdigest()

    def _record(self, operation, key_hash, **facts):
        _append(_path('NATIVE_ENGINE_MARKERS_PATH', MARKERS),
                {'operation': operation, 'key_sha256': key_hash, 'transport': 'captured_locmem', **facts})

    def get(self, key):
        hashed = self._key(key)
        value = self.cache.get(key)
        self._record('get', hashed, present=value is not None)
        return value

    def set(self, key, value, *, ex, nx=False):
        hashed = self._key(key)
        if value != '1' or type(ex) is not int or ex < 1 or type(nx) is not bool:
            return _deny('unsupported_reminder_write')()
        accepted = self.cache.add(key, value, timeout=ex) if nx else True
        if not nx:
            self.cache.set(key, value, timeout=ex)
        self._record('set', hashed, accepted=accepted, ttl_seconds=ex, nx=nx)
        return accepted

    def delete(self, key):
        hashed = self._key(key)
        removed = int(self.cache.delete(key))
        self._record('delete', hashed, removed=removed)
        return removed

    def __getattr__(self, _name):
        return _deny('unsupported_reminder_operation')


def _captured_reminder_factory():
    guard()
    assert _reminder_store is not None
    return _reminder_store


def install_network_fence():
    """Only installed in the isolated native backend; restored by contract tests."""
    guard()
    if _patchers:
        return
    import socket
    import stripe
    global _reminder_store
    _reminder_store = CapturedReminderStore()

    def connected(original, method=False):
        def call(*args, **kwargs):
            address = args[1 if method else 0] if args else kwargs.get('address')
            if not _local_address(address):
                return _deny('external_socket_connect')()
            return original(*args, **kwargs)
        return call

    original_dns = socket.getaddrinfo
    def dns(host, *args, **kwargs):
        if host not in {None, 'localhost', '127.0.0.1', '::1', '0.0.0.0'}:
            return _deny('external_dns')()
        return original_dns(host, *args, **kwargs)

    original_sendto = socket.socket.sendto
    def sendto(sock, *args, **kwargs):
        if not args or not _local_address(args[-1]):
            return _deny('external_datagram')()
        return original_sendto(sock, *args, **kwargs)

    definitions = [
        patch.object(socket, 'create_connection', new=connected(socket.create_connection)),
        patch.object(socket.socket, 'connect', new=connected(socket.socket.connect, True)),
        patch.object(socket.socket, 'connect_ex', new=connected(socket.socket.connect_ex, True)),
        patch.object(socket.socket, 'sendto', new=sendto),
        patch.object(socket, 'getaddrinfo', new=dns),
        patch('onboarding.verification.reminders._reminder_redis', new=_captured_reminder_factory),
        patch('stripe._api_requestor._APIRequestor.request_raw', side_effect=_deny('stripe_http')),
        *[patch.object(stripe.checkout.Session, method, side_effect=_deny(f'stripe_session_{method}'))
          for method in ('create', 'retrieve', 'expire')],
        patch.object(stripe.Account, 'retrieve', side_effect=_invoice_read('account', None,
            {'id': 'acct_invoicecontract', 'country': 'AU', 'company': {'name': 'Synthetic Invoice Issuer'},
             'settings': {'invoices': {'default_account_tax_ids': ['txi_invoicecontract']}}})),
        patch.object(stripe.TaxId, 'retrieve', side_effect=_invoice_read('tax_id', 'txi_invoicecontract',
            {'id': 'txi_invoicecontract', 'country': 'AU', 'type': 'au_abn', 'value': '00000000000',
             'owner': {'type': 'self'}, 'livemode': False})),
        patch.object(stripe.TaxRate, 'retrieve', side_effect=_invoice_read('tax_rate', 'txr_invoicecontract',
            {'id': 'txr_invoicecontract', 'country': 'AU', 'tax_type': 'gst', 'active': True,
             'inclusive': True, 'percentage': 10, 'livemode': False})),
    ]
    for entry in definitions:
        entry.start()
        _patchers.append(entry)


def _restore_network_fence_for_contract_tests():
    global _reminder_store
    while _patchers:
        _patchers.pop().stop()
    if _reminder_store is not None:
        _reminder_store.cache.clear()
        _reminder_store = None


class NativeEngineAcceptanceMiddleware:
    def __init__(self, get_response):
        install_network_fence()
        self.get_response = get_response

    def __call__(self, request):
        relevant = (request.path.startswith('/api/v1/billing/posting-purchases/')
                    or request.path.startswith('/api/v1/workforce/leave'))
        body = {}
        if relevant and request.method == 'POST':
            try:
                body = json.loads(request.body)
            except (ValueError, TypeError):
                body = {}
        response = self.get_response(request)
        if relevant:
            from billing.posting_purchase_policy import policy_fingerprint
            receipt = {'method': request.method, 'path': request.path, 'status': response.status_code}
            if request.path == '/api/v1/billing/posting-purchases/' and request.method == 'POST':
                receipt['request_fingerprint'] = policy_fingerprint(body)
            if request.path.endswith('/decision/'):
                receipt['balance_token_present'] = isinstance(body.get('balance_token'), str) and bool(body['balance_token'])
            _append(_path('NATIVE_ENGINE_HTTP_PATH', HTTP), receipt)
        return response


def synthetic_policy(**_kwargs):
    guard()
    return {'version': 'native-synthetic-v1', 'amount_cents': 12345, 'currency': 'aud',
        'charging_unit': 'Synthetic native test only; not a commercial offer.',
        'entitlement': {'fixture_only': True, 'publication_count': 1},
        'later_fee_terms': 'Synthetic native later fees require a separate owner decision.',
        'publication_terms': 'Synthetic native preparation does not publish a posting.',
        'refund_resolution_terms': 'Synthetic native fixture grants no refund authority.',
        'lifecycle_terms': 'Synthetic native fixture grants no reopening entitlement.',
        'subscriber_trial_terms': 'Synthetic native fixture consumes no trial or subscriber benefit.'}


def synthetic_operation(*, policy, operation, **_kwargs):
    guard()
    from billing.posting_purchase_policy import policy_fingerprint
    return {'operation': operation, 'policy_hash': policy_fingerprint(policy),
            'allowed': policy == synthetic_policy() and operation == 'prepare'}


def synthetic_authority(*, actor, pharmacy, operation):
    guard()
    from workforce.permissions import can_manage_pharmacy
    return {'allowed': actor.email == MANAGER_EMAIL and pharmacy.name in {'Native Pharmacy A', 'Native Pharmacy B'}
            and can_manage_pharmacy(actor, pharmacy) and operation in {'CONFIGURE_POLICY', 'IMPORT_OPENINGS'},
            'authority_reference': 'SYNTHETIC_NATIVE_FIXTURE_ONLY'}


def synthetic_work(*, leave, policy):
    guard()
    from workforce.models import EmploymentEngagement
    if leave.user.email != WORKER_EMAIL or policy.inputs['source'] != 'synthetic://native-engine/v1':
        raise RuntimeError('Native work evidence is limited to the synthetic worker and policy.')
    engagement = EmploymentEngagement.objects.get(membership_id=leave.membership_id)
    return {'source': 'SYNTHETIC_NATIVE_ORDINARY_WORK', 'revision': 'native-work-v1',
            'work_unit': 'fixture-work-hours', 'segments': [{'start_at': leave.start_at.isoformat(),
                'end_at': leave.end_at.isoformat(), 'basis_quantity': '7.5', 'engagement_id': engagement.pk}]}


def _unchanged_snapshot():
    from testing.package_c_native_fixture import financial_snapshot
    from shifts.models import Shift, ShiftSlotAssignment
    from django.core.serializers.json import DjangoJSONEncoder
    result = financial_snapshot()
    for label in ('billing.postingpurchase', 'billing.postingpurchaseattempt', 'billing.postingpurchaserequest'):
        result.pop(label)
    for model in (Shift, ShiftSlotAssignment):
        data = json.dumps(list(model.objects.order_by('pk').values()), cls=DjangoJSONEncoder, sort_keys=True).encode()
        result[model._meta.label_lower] = {'rows': model.objects.count(), 'sha256': hashlib.sha256(data).hexdigest()}
    return result


def _materialize_flow(baseline, path):
    template = Path(settings.BASE_DIR).parent / 'frontend_mobile/.maestro/native-engine-acceptance.yaml'
    text = template.read_text()
    replacements = {'PHARMACY_A': baseline['pharmacy_a'], 'PHARMACY_B': baseline['pharmacy_b'],
                    'READY_LEAVE': baseline['ready_leave'], 'ZERO_LEAVE': baseline['zero_leave']}
    for key, value in replacements.items():
        token = f'__NATIVE_ENGINE_{key}__'
        assert type(value) is int and value > 0 and token in text, 'Native flow fixture IDs are missing or invalid.'
        text = text.replace(token, str(value))
    assert '__NATIVE_ENGINE_' not in text, 'An unresolved native fixture placeholder remains.'
    Path(path).write_text(text)
    return hashlib.sha256(text.encode()).hexdigest()


@transaction.atomic
def seed_native_engine(*, baseline_path=BASELINE, flow_path=FLOW):
    guard()
    from django.contrib.auth import get_user_model
    from memberships.models import Membership
    from organizations.models import Pharmacy
    from shifts.models import ShiftPostingDraft
    from shifts.posting_drafts import validate_payload
    from billing.models import PostingPurchase
    from workforce.models import EmploymentEngagement
    from workforce.leave_balance_ledger import configure_policy
    from workforce.leave_balance_imports import import_openings, preview_openings
    from workforce.leave_service import create_leave

    assert not Path(baseline_path).exists(), 'Native engine fixture must be seeded once in a fresh database.'
    assert not PostingPurchase.objects.exists(), 'Native acceptance must begin without a posting purchase.'
    assert settings.BILLING_PLATFORM_INVOICE_CONFIG == INVOICE_CONFIG
    manager = get_user_model().objects.get(email=MANAGER_EMAIL, role='PHARMACIST')
    pharmacy_a, pharmacy_b = [Pharmacy.objects.get(name=name) for name in ('Native Pharmacy A', 'Native Pharmacy B')]
    for pharmacy in (pharmacy_a, pharmacy_b):
        assert synthetic_authority(actor=manager, pharmacy=pharmacy, operation='CONFIGURE_POLICY')['allowed']
    assert pharmacy_a.owner_id is not None, 'Retain the existing invoice fixture billing owner.'
    draft = {'roleNeeded': 'PHARMACIST', 'employmentType': 'FULL_TIME', 'description': DESCRIPTION,
             'visibility': 'LOCUM_CASUAL', 'rateType': 'FLEXIBLE', 'ftptPayMode': 'HOURLY',
             'minHourly': '50', 'maxHourly': '60', 'slots': [], 'slotRateRows': [],
             'escalationDates': {}, 'notifyPharmacyStaff': False, 'notifyFavoriteStaff': False,
             'notifyChainMembers': False}
    ShiftPostingDraft.objects.create(id=DRAFT_ID, user=manager, pharmacy=pharmacy_a, payload=validate_payload(draft))
    worker = get_user_model().objects.create_user(email=WORKER_EMAIL, password=None, role='PHARMACIST',
        first_name='Native Engine', last_name='Worker', is_otp_verified=True, is_mobile_verified=True, accepted_terms=True)
    opening = timezone.now() - timedelta(days=30)
    day = timezone.localdate() + timedelta(days=30)
    leaves, members = [], []
    for index, pharmacy in enumerate((pharmacy_a, pharmacy_b)):
        member = Membership.objects.create(user=worker, pharmacy=pharmacy, role='PHARMACIST',
            employment_type='PART_TIME', status='ACCEPTED', is_active=True)
        members.append(member)
        EmploymentEngagement.objects.create(membership=member, employment_type='PART_TIME',
            effective_from=(opening - timedelta(days=1)).date(), role='PHARMACIST', pay_basis='ABOVE_AWARD',
            rate_weekday='50', rate_saturday='60', rate_sunday='70', rate_public_holiday='100',
            created_by=manager, updated_by=manager)
        inputs = {'source': 'synthetic://native-engine/v1', 'unit': UNIT, 'leave_types': ['ANNUAL'],
            'employment_types': ['PART_TIME'], 'membership_statuses': ['ACCEPTED'], 'require_active_membership': True,
            'approval_basis': 'POSTED_AS_OF_APPROVAL', 'work_unit': 'fixture-work-hours',
            'charge_factor': '1', 'accrual_numerator': '1', 'accrual_denominator': '10', 'rounding': 'HALF_EVEN'}
        configure_policy(manager, pharmacy, ANNUAL, expected_version=0, effective_from=opening.date(), effective_to=None, inputs=inputs)
        rows = [{'membership_id': member.pk, 'account_code': ANNUAL, 'policy_version': 1,
                 'expected_revision': 0, 'quantity': '10' if index == 0 else '0', 'unit': UNIT, 'as_of': opening.isoformat()}]
        arguments = {'source_reference': 'SYNTHETIC_NATIVE_CERTIFIED_OPENING', 'cutover_policy': 'SYNTHETIC_NATIVE_CUTOVER'}
        preview = preview_openings(manager, pharmacy, rows, **arguments)
        import_openings(manager, pharmacy, 'native-engine:opening-v1', rows, preview_hash=preview['preview_hash'], **arguments)
        start = datetime.combine(day + timedelta(days=index), time(9), ZoneInfo(pharmacy.timezone))
        leaves.append(create_leave(worker, {'membership_id': member.pk, 'leave_type': 'ANNUAL',
            'start_at': start.isoformat(), 'end_at': (start + timedelta(hours=8)).isoformat()}))
        if index == 0:
            configure_policy(manager, pharmacy, UNKNOWN, expected_version=0, effective_from=opening.date(), effective_to=None,
                inputs={**inputs, 'leave_types': ['SICK']})
    baseline = {'manager': manager.pk, 'worker': worker.pk, 'pharmacy_a': pharmacy_a.pk, 'pharmacy_b': pharmacy_b.pk,
        'member_a': members[0].pk, 'member_b': members[1].pk, 'ready_leave': leaves[0].pk, 'zero_leave': leaves[1].pk,
        'draft_id': DRAFT_ID, 'unchanged': _unchanged_snapshot()}
    baseline['flow_sha256'] = _materialize_flow(baseline, flow_path)
    Path(baseline_path).write_text(json.dumps(baseline, sort_keys=True, indent=2) + '\n')
    print('NATIVE_ENGINE_SYNTHETIC_FIXTURE=READY')


def _records(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()] if path.exists() else []


def verify_native_engine(*, baseline_path=BASELINE, flow_path=FLOW):
    guard()
    from billing.models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest
    from billing.posting_purchase_policy import policy_fingerprint
    from shifts.models import ShiftPostingDraft
    from workforce.models import WorkforceLeaveRequest
    from workforce.leave_balance_models import LeaveBalanceAccount, LeaveBalanceEntry
    from workforce.leave_balance_ledger import balance
    baseline = json.loads(Path(baseline_path).read_text())
    assert hashlib.sha256(Path(flow_path).read_bytes()).hexdigest() == baseline['flow_sha256'], 'Installed flow changed after seeding.'
    assert not _records(_path('NATIVE_ENGINE_NETWORK_PATH', NETWORK)), 'A forbidden provider or external network operation was attempted.'
    assert [row['kind'] for row in _records(_path('NATIVE_ENGINE_PREFLIGHT_PATH', PREFLIGHT))] == ['account', 'tax_id', 'tax_rate'], 'Exactly one synthetic invoice preflight is required.'
    assert PostingPurchase.objects.count() == PostingPurchaseAttempt.objects.count() == PostingPurchaseRequest.objects.count() == 1, 'The installed client must prepare exactly one purchase/attempt/request.'
    purchase, attempt, receipt = PostingPurchase.objects.get(), PostingPurchaseAttempt.objects.get(), PostingPurchaseRequest.objects.get()
    draft = ShiftPostingDraft.objects.get(pk=DRAFT_ID)
    assert (purchase.original_actor_id == baseline['manager'] and purchase.original_pharmacy_id == baseline['pharmacy_a']
            and str(purchase.draft_id) == DRAFT_ID and purchase.draft_revision == draft.revision), 'Purchase draft or scope changed.'
    assert (purchase.payment_id is None and purchase.published_shift_id is None and purchase.original_published_shift_id is None
            and purchase.publication_state == 'pending' and not purchase.reconciliation_reason), 'The native preparation must not charge or publish.'
    assert (attempt.purchase_id == purchase.pk and receipt.purchase_id == purchase.pk and receipt.attempt_id == attempt.pk
            and attempt.state == 'prepared' and not attempt.stripe_session_id and not attempt.checkout_url
            and attempt.payment_id is None and attempt.parameters['metadata']['platform'] == 'mobile'
            and attempt.parameters['metadata']['surface'] == 'admin'), 'Provider/session state or the native surface changed.'
    assert purchase.policy == synthetic_policy() and purchase.policy_hash == policy_fingerprint(purchase.policy)
    assert purchase.amount_cents == 12345 and purchase.currency == 'aud' and purchase.payload_hash == policy_fingerprint(purchase.posting_payload)
    expected = {'pharmacy': baseline['pharmacy_a'], 'role_needed': 'PHARMACIST', 'employment_type': 'FULL_TIME',
                'description': DESCRIPTION, 'min_hourly_rate': '50.00', 'max_hourly_rate': '60.00', 'visibility': 'LOCUM_CASUAL', 'slots': []}
    assert all(purchase.posting_payload.get(key) == value for key, value in expected.items()), 'The retained posting no longer matches the reviewed form.'
    assert _unchanged_snapshot() == baseline['unchanged'], 'Money, existing invoice, booking, trial or reward facts changed.'
    ready, zero = [WorkforceLeaveRequest.objects.get(pk=baseline[key]) for key in ('ready_leave', 'zero_leave')]
    assert ready.status == 'APPROVED' and zero.status == 'PENDING', 'The ready leave must be approved and the insufficient request must stay pending.'
    commitment = LeaveBalanceEntry.objects.get(kind='COMMITMENT')
    assert commitment.leave_id == ready.pk and str(commitment.quantity) == '-7.500000' and commitment.recorded_by_id == baseline['manager'], 'The signed native approval commitment is missing or changed.'
    account_a = LeaveBalanceAccount.objects.get(membership_id=baseline['member_a'], scope__account_code=ANNUAL)
    account_b = LeaveBalanceAccount.objects.get(membership_id=baseline['member_b'], scope__account_code=ANNUAL)
    assert balance(account_a)['available'] == '2.500000' and balance(account_b)['available'] == '0.000000'
    assert not LeaveBalanceAccount.objects.filter(scope__account_code=UNKNOWN).exists(), 'An unknown opening must not become an invented account or zero.'
    assert LeaveBalanceEntry.objects.count() == 3, 'Only two certified openings and one approval commitment are permitted.'
    http = _records(_path('NATIVE_ENGINE_HTTP_PATH', HTTP))
    created = [i for i, row in enumerate(http) if row['method'] == 'POST' and row['path'] == '/api/v1/billing/posting-purchases/']
    assert len(created) == 1 and http[created[0]]['status'] == 201 and http[created[0]]['request_fingerprint'] == receipt.fingerprint
    later = http[created[0] + 1:]
    assert any(row['method'] == 'GET' and row['path'] == '/api/v1/billing/posting-purchases/' and row['status'] == 200 for row in later), 'Installed recovery must discover saved purchases.'
    assert any(row['method'] == 'GET' and row['path'] == f'/api/v1/billing/posting-purchases/{purchase.pk}/' and row['status'] == 200 for row in later), 'Installed recovery must reread the retained purchase.'
    decisions = [row for row in http if row['path'].endswith('/decision/')]
    assert decisions == [{'method': 'POST', 'path': f'/api/v1/workforce/leave/{ready.pk}/decision/', 'status': 200, 'balance_token_present': True}], 'Exactly the ready signed approval must be submitted.'
    assert not any(re.search(r'/(resume|expire|attempts)/$', row['path']) for row in http), 'No checkout operation may be requested.'
    print('NATIVE_ENGINE_PREPARED_RECOVERED_SIGNED_LEAVE_NO_PROVIDER=PASS')
