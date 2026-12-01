"""Candidate-only, populated engine recovery facts with explicit synthetic policy.

The existing rehearsal dumps and restores the entire schema and compares every
row/column/constraint/sequence. These independent semantic checks also refuse an
empty engine graph. They neither configure a launch policy nor contact a real
provider. Historical baseline functions never import this candidate module.
"""
from contextlib import contextmanager
from decimal import Decimal
from unittest import TestCase
from unittest.mock import patch

from django.test import override_settings

from core import test_recovery_fixture as recovery


PUBLISHED_REQUEST = '0f81b769-c7e6-42ec-9035-3a2c3b07a101'
RECONCILIATION_REQUEST = '0f81b769-c7e6-42ec-9035-3a2c3b07a102'
OPENING_BATCH = 'recovery:leave-opening-v1'
ACCRUAL_SOURCE = 'recovery:leave-accrual'
REVERSAL_SOURCE = 'recovery:leave-accrual-reversal'
OPENING_SOURCE = 'SYNTHETIC_RECOVERY_CERTIFIED_OPENING'
CUTOVER = 'SYNTHETIC_RECOVERY_CUTOVER'
AUTHORITY = 'SYNTHETIC_TEST_AUTHORITY_NOT_A_PRODUCTION_GRANT'


@contextmanager
def synthetic_case(fixture_type):
    """Reuse reviewed test adapters around real services, outside a test runner.

    This local unittest harness supplies assertions/cleanup only. It does not
    create a Django TestCase transaction, fake a paid row, or bypass authority.
    The outer rehearsal owns the disposable database and real commit behavior.
    """
    class FixtureCase(fixture_type, TestCase):
        pass

    case = FixtureCase()
    network = provider_http = None
    try:
        # manage.py shell does not run Django's test-environment setup, which
        # otherwise admits APIClient's synthetic host. Never alter app settings.
        case.enterContext(override_settings(ALLOWED_HOSTS=['testserver']))
        network = case.enterContext(patch('requests.sessions.Session.request',
            side_effect=AssertionError('Recovery fixtures cannot contact providers.')))
        case.setUp()
        provider_http = case.enterContext(patch('stripe._api_requestor._APIRequestor.request_raw',
            side_effect=AssertionError('Recovery fixtures cannot contact Stripe.')))
        yield case
    finally:
        assert case.doCleanups(), 'Synthetic recovery adapter cleanup failed.'
        assert network is None or not network.called, 'Recovery attempted an external HTTP request.'
        assert provider_http is None or not provider_http.called, 'Recovery attempted a real Stripe request.'


def seed_engines():
    recovery.guard()
    seed_posting_purchases()
    seed_leave_balance()
    verify_engines()


def seed_posting_purchases():
    recovery.guard()
    from billing.models import PostingPurchaseRequest
    from billing.posting_purchase_events import handle_posting_payment
    from billing.posting_purchase_policy import policy_fingerprint
    from billing.posting_purchase_provider import expire_posting_checkout
    from billing.posting_purchase_publication import publish_paid_purchase
    from billing.test_posting_purchases import PostingPurchaseFixtures
    from shifts.models import ShiftPostingDraft

    with synthetic_case(PostingPurchaseFixtures) as case:
        for index, key in enumerate((PUBLISHED_REQUEST, RECONCILIATION_REQUEST)):
            if index:
                case.draft = ShiftPostingDraft.objects.create(user=case.owner, pharmacy=case.pharmacy,
                    payload={'employmentType': 'FULL_TIME', 'roleNeeded': 'ASSISTANT'})
            body = {**case.request_data(), 'request_key': key}
            case.prepare(body)
            receipt = PostingPurchaseRequest.objects.select_related('purchase', 'attempt').get(
                original_actor_id=case.owner.pk, request_key=key)
            assert receipt.fingerprint == policy_fingerprint(body)
            purchase, attempt = receipt.purchase, receipt.attempt
            response = case.resume(purchase, attempt)
            assert response.status_code == 200, response.data
            attempt.refresh_from_db()
            if index:
                expired = expire_posting_checkout(actor=case.owner,
                    purchase_id=purchase.pk, attempt_id=attempt.pk)
                assert expired.state == expired.State.EXPIRED
            payment = handle_posting_payment(case.paid_session(attempt))
            assert payment is not None
            # Under TestCase on_commit is deferred; in the actual rehearsal it
            # may already have run. The real publisher is idempotent in both.
            published = publish_paid_purchase(purchase.pk)
            assert published.publication_state == (
                published.Publication.RECONCILIATION if index else published.Publication.PUBLISHED)
        assert case.provider_create.call_count == 2
        assert case.provider_expire.call_count == 1


def seed_leave_balance():
    recovery.guard()
    from workforce.leave_balance_imports import import_openings, preview_openings
    from workforce.leave_balance_ledger import configure_policy
    from workforce.leave_balance_models import LeaveBalanceAccount
    from workforce.leave_balance_posting import reverse_entry
    from workforce.tests.test_leave_balances import LeaveBalanceFixture

    with synthetic_case(LeaveBalanceFixture) as case:
        rows = case.opening_rows('20')
        preview = preview_openings(case.owner, case.pharmacy, rows,
            source_reference=OPENING_SOURCE, cutover_policy=CUTOVER)
        batch = import_openings(case.owner, case.pharmacy, OPENING_BATCH, rows,
            source_reference=OPENING_SOURCE, cutover_policy=CUTOVER, preview_hash=preview['preview_hash'])
        case.account = LeaveBalanceAccount.objects.get(pk=batch.receipts[0]['account_id'])
        accrued = case.accrue(source_key=ACCRUAL_SOURCE)
        configure_policy(case.owner, case.pharmacy, case.scope.account_code, expected_version=1,
            effective_from=case.opening_at.date(), effective_to=None,
            inputs={**case.inputs, 'source': 'synthetic://recovery-entitlement/v2'})
        leave = case.approve_balance(case.leave())
        assert leave.status == 'APPROVED'
        reverse_entry(case.owner, accrued.pk, source_key=REVERSAL_SOURCE, source_version='1',
            reason='Synthetic recovery source correction', source_reference='SYNTHETIC_RECOVERY_CORRECTION')


def verify_engines():
    recovery.guard()
    verify_posting_purchases()
    verify_leave_balance()


def verify_posting_purchases():
    """Read only: verify two distinct, persisted outcomes, not provider truth."""
    recovery.guard()
    from billing.models import PostingPurchaseRequest
    from billing.posting_purchase_policy import policy_fingerprint
    from billing.test_posting_purchases import synthetic_policy
    from shifts.models import ShiftPostingDraft, ShiftSlotAssignment

    receipts = list(PostingPurchaseRequest.objects.select_related(
        'purchase__payment', 'purchase__published_shift', 'attempt').filter(
        request_key__in=[PUBLISHED_REQUEST, RECONCILIATION_REQUEST]))
    assert len(receipts) == 2, 'Recovered posting request receipts are missing.'
    assert len({r.purchase_id for r in receipts}) == 2, 'Recovered posting purchases were conflated.'
    assert len({r.attempt_id for r in receipts}) == 2, 'Recovered posting attempts were conflated.'
    assert len({r.purchase.payment_id for r in receipts}) == 2, 'Recovered posting payments were conflated.'
    for receipt in receipts:
        purchase, attempt = receipt.purchase, receipt.attempt
        assert (attempt.purchase_id == purchase.pk and purchase.requested_by_id == receipt.original_actor_id
            == purchase.original_actor_id == purchase.billing_contact_id == purchase.billing_owner_id_snapshot
            and purchase.pharmacy_id == purchase.original_pharmacy_id and purchase.billing_scope == 'owner'
            and purchase.billing_organization_id_snapshot is None
            and purchase.request_receipts.count() == purchase.attempts.count() == 1
            and len(receipt.fingerprint) == 64), 'Recovered posting request/actor/account binding changed.'
        assert (purchase.policy == synthetic_policy() and purchase.policy_version == purchase.policy['version']
            and purchase.policy_hash == policy_fingerprint(purchase.policy)
            and purchase.payload_hash == policy_fingerprint(purchase.posting_payload)
            and purchase.amount_cents == 12345 and purchase.currency == 'aud'
            and purchase.posting_payload['pharmacy'] == purchase.pharmacy_id
            and purchase.posting_payload['employment_type'] == 'FULL_TIME'
            and purchase.posting_payload['description'] == 'Synthetic posting contract.'
            and purchase.draft_revision == 1 and len(purchase.quote_hash) == 64
            and purchase.quote_expires_at > purchase.created_at
            and ShiftPostingDraft.objects.filter(pk=purchase.draft_id, user_id=purchase.original_actor_id,
                pharmacy_id=purchase.pharmacy_id, revision=purchase.draft_revision).exists()
            ), 'Recovered posting payload/policy/quote binding changed.'
        metadata = attempt.parameters['metadata']
        assert (attempt.parameter_hash == policy_fingerprint(attempt.parameters)
            and metadata['posting_purchase_id'] == str(purchase.pk)
            and metadata['posting_attempt_id'] == str(attempt.pk)
            and metadata['actor_user_id'] == str(purchase.original_actor_id)
            and metadata['pharmacy_id'] == str(purchase.original_pharmacy_id)
            and metadata['posting_payload_hash'] == purchase.payload_hash
            and metadata['posting_policy_hash'] == purchase.policy_hash
            and metadata['posting_policy_version'] == purchase.policy_version
            and metadata['provider_mode'] == 'test'
            and attempt.parameters['client_reference_id'] == str(purchase.pk)
            and attempt.parameters['line_items'][0]['price_data']['unit_amount'] == purchase.amount_cents
            and attempt.parameters['payment_intent_data']['metadata'] == metadata
            and attempt.state == attempt.State.PAID and attempt.checkout_url == ''
            and attempt.stripe_session_id == 'cs_test_' + attempt.pk.hex
            and attempt.provider_expires_at is not None
            ), 'Recovered posting provider parameters or paid attempt changed.'
        payment = purchase.payment
        assert (payment is not None and attempt.payment_id == payment.pk
            and payment.owner_id == purchase.billing_contact_id
            and payment.payment_type == 'posting' and payment.payment_method == 'card'
            and payment.status == 'paid' and payment.amount_aud == Decimal('123.45')
            and payment.paid_at == purchase.paid_at and purchase.paid_at is not None
            and payment.stripe_payment_intent_id == 'pi_' + attempt.pk.hex
            and payment.stripe_invoice_id == 'in_' + attempt.pk.hex
            and payment.refunded_amount_aud == 0), 'Recovered posting money/invoice binding changed.'
        if str(receipt.request_key) == PUBLISHED_REQUEST:
            shift = purchase.published_shift
            assert (purchase.publication_state == purchase.Publication.PUBLISHED and shift is not None
                and purchase.original_published_shift_id == shift.pk == payment.shift_id
                and shift.pharmacy_id == purchase.original_pharmacy_id
                and shift.created_by_id == purchase.original_actor_id
                and shift.employment_type == 'FULL_TIME' and shift.description == purchase.posting_payload['description']
                and not purchase.reconciliation_reason and not payment.reconciliation_required
                and not ShiftSlotAssignment.objects.filter(shift=shift).exists()
                ), 'Recovered paid posting publication changed.'
        else:
            assert (purchase.publication_state == purchase.Publication.RECONCILIATION
                and purchase.published_shift_id is None and purchase.original_published_shift_id is None
                and payment.shift_id is None and payment.reconciliation_required
                and purchase.reconciliation_reason == payment.reconciliation_reason
                == 'POSTING_PAID_AFTER_CONFIRMED_EXPIRY'), 'Recovered posting reconciliation was lost.'


def verify_leave_balance():
    """Read only: require original facts, exact compensation and approval evidence."""
    recovery.guard()
    from workforce.leave_balance_ledger import balance
    from workforce.leave_balance_models import LeaveBalanceAccount, LeaveBalanceImport
    from workforce.leave_balance_policy import decimal_text, fingerprint
    from workforce.models import EmploymentEngagement

    batch = LeaveBalanceImport.objects.filter(batch_key=OPENING_BATCH).first()
    assert batch is not None and len(batch.receipts) == 1, 'Recovered leave opening import is missing.'
    account = LeaveBalanceAccount.objects.select_related('scope__current_policy', 'membership').filter(
        pk=batch.receipts[0]['account_id']).first()
    assert (account is not None and account.initialized_at is not None and account.opening_as_of is not None
        and account.last_posted_at is not None and account.revision == 4
        and account.unit == 'fixture-hours' and account.scope.account_code == 'FIXTURE_ANNUAL'
        and account.scope.pharmacy_id == batch.pharmacy_id == account.membership.pharmacy_id
        and batch.recorded_by_id == account.scope.pharmacy.owner.user_id
        and batch.authority_reference == AUTHORITY), 'Recovered leave account identity or revision changed.'
    policies = list(account.scope.policies.order_by('version'))
    assert (len(policies) == 2 and [p.version for p in policies] == [1, 2]
        and account.scope.current_policy_id == policies[1].pk
        and policies[0].inputs['source'] == 'synthetic://test-entitlement/v1'
        and policies[1].inputs == {**policies[0].inputs, 'source': 'synthetic://recovery-entitlement/v2'}
        ), 'Recovered leave policy history or active version changed.'
    for policy in policies:
        assert (policy.recorded_by_id == batch.recorded_by_id and policy.authority_reference == AUTHORITY
            and policy.inputs['unit'] == 'fixture-hours' and policy.inputs['approval_basis'] == 'POSTED_AS_OF_APPROVAL'
            and policy.inputs['accrual_numerator'] == '1.000000'
            and policy.inputs['accrual_denominator'] == '10.000000'
            and policy.inputs['charge_factor'] == '1.000000'), 'Recovered synthetic leave policy inputs changed.'
        policy.clean()  # Validates its stored content hash without writing.
    entries = list(account.entries.select_related('policy', 'reverses', 'leave').order_by('pk'))
    assert ([e.kind for e in entries] == ['OPENING', 'ACCRUAL', 'COMMITMENT', 'REVERSAL']
        and [e.quantity for e in entries] == list(map(Decimal, ['20', '8', '-7.5', '-8']))
        and [e.policy_id for e in entries] == [policies[0].pk, policies[0].pk, policies[1].pk, policies[0].pk]
        ), 'Recovered leave original and compensating facts changed or are missing.'
    opening, accrual, commitment, reversal = entries
    assert (batch.evidence['source_reference'] == OPENING_SOURCE and batch.evidence['cutover_policy'] == CUTOVER
        and batch.evidence['rows'] == [opening.evidence['row']]
        and opening.evidence == {'source_reference': OPENING_SOURCE, 'cutover_policy': CUTOVER,
            'row': batch.evidence['rows'][0]}
        and batch.request_hash == fingerprint({'payload': batch.evidence, 'actor_id': batch.recorded_by_id,
            'authority_reference': batch.authority_reference})
        and batch.receipts == [{'account_id': account.pk, 'entry_id': opening.pk, 'revision': 1,
            'membership_id': account.membership_id, 'quantity': '20.000000', 'unit': account.unit}]
        and opening.effective_at == account.opening_as_of and opening.source_type == 'OPENING_IMPORT'
        and opening.source_key == fingerprint({'batch': OPENING_BATCH, 'member': account.membership_id,
            'scope': account.scope_id})), 'Recovered leave certified opening receipt changed.'
    leave = commitment.leave
    assert (accrual.source_key == ACCRUAL_SOURCE and accrual.source_type == 'ACCRUAL'
        and accrual.evidence['basis_quantity'] == '80.000000'
        and accrual.evidence['source_request']['actor_id'] == batch.recorded_by_id
        and accrual.evidence['source_request']['source_key'] == ACCRUAL_SOURCE
        and reversal.source_key == REVERSAL_SOURCE and reversal.source_type == 'REVERSAL'
        and reversal.reverses_id == accrual.pk and reversal.quantity == -accrual.quantity
        and reversal.effective_at == accrual.effective_at and reversal.leave_id is None
        ), 'Recovered leave accrual or linked reversal changed.'
    assert (leave is not None and leave.status == 'APPROVED' and leave.membership_id == account.membership_id
        and leave.user_id == account.membership.user_id and leave.pharmacy_id == batch.pharmacy_id
        and leave.pay_treatment_snapshot['classification'] == 'PAID'
        and commitment.source_type == 'LEAVE_APPROVAL' and commitment.source_key == str(leave.pk)
        and commitment.authority_reference == 'EXISTING_CANONICAL_LEAVE_APPROVAL'
        and commitment.evidence['requested_quantity'] == '7.500000'
        and commitment.evidence['account_id'] == account.pk and commitment.evidence['account_revision'] == 2
        and commitment.evidence['policy_id'] == policies[1].pk
        and commitment.evidence['policy_hash'] == policies[1].content_hash
        and commitment.evidence['evidence']['revision'] == 'fixture-work-v1'
        and commitment.evidence['request']['id'] == leave.pk
        and commitment.evidence['request']['membership_id'] == account.membership_id
        and commitment.evidence['request']['pharmacy_id'] == batch.pharmacy_id
        ), 'Recovered leave approval commitment or frozen evidence changed.'
    employment = accrual.evidence['employment']
    assert EmploymentEngagement.objects.filter(pk=employment['id'], membership_id=account.membership_id,
        public_id=employment['public_id'], employment_type='FULL_TIME').exists(), 'Recovered employment source is missing.'
    assert commitment.evidence['evidence']['segments'][0]['employment'] == employment, 'Recovered work source binding changed.'
    for entry in entries:
        entry.clean()
        assert entry.recorded_by_id == batch.recorded_by_id and entry.source_version == '1'
        assert entry.authority_reference == (commitment.authority_reference if entry == commitment else AUTHORITY)
        payload = {'policy_id': entry.policy_id, 'policy_hash': entry.policy.content_hash, 'kind': entry.kind,
            'quantity': decimal_text(entry.quantity), 'source_type': entry.source_type, 'source_key': entry.source_key,
            'source_version': entry.source_version, 'evidence': entry.evidence,
            'effective_at': entry.effective_at.isoformat(), 'reverses_id': entry.reverses_id,
            'leave_id': entry.leave_id, 'recorded_by': entry.recorded_by_id,
            'authority_reference': entry.authority_reference}
        assert entry.request_hash == fingerprint(payload), 'Recovered leave entry fingerprint changed.'
    projection = balance(account, history=True)
    assert (projection['posted'] == '20.000000' and projection['approved_commitments'] == '7.500000'
        and projection['available'] == '12.500000' and projection['status'] == 'READY'
        and len(projection['history']) == 4), 'Recovered exact leave projection changed.'
