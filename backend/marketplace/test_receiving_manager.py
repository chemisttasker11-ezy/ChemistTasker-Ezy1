"""GM21-Q13: receiving managers decide ordinary internal transfers."""
from queue import Queue
from threading import Event, Thread
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import make_user
from marketplace.agreement_terms import listing_terms
from marketplace.models import (
    MarketplaceAuditEvent, MarketplaceExchange, MarketplaceInternalTransfer, MarketplaceListing,
    MarketplaceNotificationOutbox, MarketplaceRequestReceipt,
)
from marketplace.services import accept_exchange
from marketplace.test_replay import API, ReplayFixture, run_parallel
from organizations.models import Organization, Pharmacy, PharmacyAdmin
from users.models import OrganizationMembership


class TransferFixture(ReplayFixture):
    def setUp(self):
        super().setUp()
        self.destination = Pharmacy.objects.create(name='Receiving pharmacy', owner=self.tom_profile, verified=True)
        self.manager, self.admin = self.manager_for(self.destination)
        self.listing_id = self.listing_for()
        result = self.submit(self.listing_id, uuid4())
        self.assertEqual(result.status_code, 200, result.data)

    def manager_for(self, pharmacy, level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER):
        user = make_user('PHARMACIST')
        assignment = PharmacyAdmin.objects.create(user=user, pharmacy=pharmacy, admin_level=level)
        return user, assignment

    def propose(self, *, destination=None, key=None, terms=None):
        response = self.client_for(self.tom).post(API + f'listings/{self.listing_id}/internal-transfers/',
            {'destination_pharmacy': (destination or self.destination).pk, 'transport_terms': terms or {'instructions': 'Collect from receiving desk'}},
            format='json', **({'HTTP_IDEMPOTENCY_KEY': str(key)} if key else {}))
        self.assertIn(response.status_code, (200, 201), response.data)
        return response.data

    def act(self, user, row, action, *, key=None, version=None):
        return self.client_for(user).post(API + f'internal-transfers/{row["id"]}/{action}/',
            {'expected_version': row['version'] if version is None else version}, format='json',
            **({'HTTP_IDEMPOTENCY_KEY': str(key)} if key else {}))


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class ReceivingManagerTests(TransferFixture, TestCase):
    def test_receiving_manager_can_decide_and_receive_while_source_owner_dispatches(self):
        row = self.propose()
        inbox = self.client_for(self.manager).get(API + 'me/internal-transfers/')
        self.assertEqual(inbox.status_code, 200)
        self.assertEqual(inbox['Cache-Control'], 'private, no-store')
        self.assertEqual(inbox.data['count'], 1)
        self.assertEqual(set(inbox.data['results'][0]['allowed_actions']), {'authorise', 'decline'})
        authorised = self.act(self.manager, row, 'authorise')
        self.assertEqual(authorised.status_code, 200, authorised.data)
        listing = MarketplaceListing.objects.get(pk=self.listing_id)
        self.assertEqual(listing.availability_status, 'RESERVED')
        self.assertEqual(self.act(self.manager, authorised.data, 'dispatch').status_code, 404)
        dispatched = self.act(self.tom, authorised.data, 'dispatch')
        self.assertEqual(dispatched.status_code, 200, dispatched.data)
        received = self.act(self.manager, dispatched.data, 'receive')
        self.assertEqual(received.status_code, 200, received.data)
        listing.refresh_from_db()
        self.assertEqual(listing.availability_status, 'COMPLETED')
        audits = MarketplaceAuditEvent.objects.filter(target_type='internal_transfer').order_by('id')
        self.assertEqual(list(audits.values_list('action', 'actor_id', 'acting_pharmacy_id')), [
            ('TRANSFER_PROPOSED', self.tom.pk, self.tom_site.pk),
            ('TRANSFER_AUTHORISE', self.manager.pk, self.destination.pk),
            ('TRANSFER_DISPATCH', self.tom.pk, self.tom_site.pk),
            ('TRANSFER_RECEIVE', self.manager.pk, self.destination.pk),
        ])

    def test_communication_only_source_only_and_unrelated_people_have_no_private_transfer_access(self):
        row = self.propose()
        comms, _ = self.manager_for(self.destination, PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        source_only, _ = self.manager_for(self.tom_site)
        for user in (comms, source_only, self.nadia):
            with self.subTest(user=user.pk):
                self.assertEqual(self.client_for(user).get(API + 'me/internal-transfers/').data['count'], 0)
                self.assertEqual(self.client_for(user).get(API + f'internal-transfers/{row["id"]}/').status_code, 404)
                self.assertEqual(self.act(user, row, 'authorise').status_code, 404)
        self.assertEqual(self.client_for(None).get(API + 'me/internal-transfers/').status_code, 401)

    def test_regional_scope_is_current_for_inbox_and_decision(self):
        org = Organization.objects.create(name='Transfer scope')
        Pharmacy.objects.filter(pk=self.destination.pk).update(organization=org)
        manager = make_user('ORG_STAFF')
        membership = OrganizationMembership.objects.create(user=manager, organization=org, role='REGION_ADMIN')
        row = self.propose()
        self.assertEqual(self.client_for(manager).get(API + 'me/internal-transfers/').data['count'], 0)
        membership.pharmacies.add(self.destination)
        self.assertEqual(self.client_for(manager).get(API + 'me/internal-transfers/').data['count'], 1)
        membership.pharmacies.remove(self.destination)
        self.assertEqual(self.act(manager, row, 'authorise').status_code, 404)

    def test_decision_replay_is_idempotent_but_current_revocation_wins(self):
        row, key = self.propose(), uuid4()
        first = self.act(self.manager, row, 'authorise', key=key)
        self.assertEqual(first.status_code, 200, first.data)
        retry = self.act(self.manager, row, 'authorise', key=key)
        self.assertEqual(retry.data, first.data)
        self.assertEqual(MarketplaceAuditEvent.objects.filter(action='TRANSFER_AUTHORISE').count(), 1)
        conflict = self.act(self.manager, row, 'authorise', key=key, version=2)
        self.assertEqual(conflict.status_code, 409)
        PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)
        self.assertEqual(self.act(self.manager, row, 'authorise', key=key).status_code, 404)
        self.assertEqual(self.client_for(self.manager).get(API + 'me/internal-transfers/').data['count'], 0)

    def test_proposal_retries_and_duplicate_pending_destination_do_not_multiply_transfers(self):
        key = uuid4()
        first = self.propose(key=key)
        self.assertEqual(self.propose(key=key), first)
        self.assertEqual(self.propose(key=uuid4()), first)
        self.assertEqual(MarketplaceInternalTransfer.objects.count(), 1)
        self.assertEqual(MarketplaceAuditEvent.objects.filter(action='TRANSFER_PROPOSED').count(), 1)
        conflict = self.client_for(self.tom).post(API + f'listings/{self.listing_id}/internal-transfers/',
            {'destination_pharmacy': self.destination.pk, 'transport_terms': {'instructions': 'Different terms'}}, format='json')
        self.assertEqual(conflict.status_code, 409)

    def test_receiving_manager_can_decline_without_reserving_or_granting_sale_authority(self):
        row = self.propose()
        declined = self.act(self.manager, row, 'decline')
        self.assertEqual(declined.status_code, 200)
        self.assertEqual(declined.data['state'], 'DECLINED')
        self.assertEqual(MarketplaceListing.objects.get(pk=self.listing_id).availability_status, 'AVAILABLE')
        forged = self.client_for(self.manager).post(API + f'listings/{self.listing_id}/internal-transfers/',
            {'destination_pharmacy': self.destination.pk}, format='json')
        self.assertEqual(forged.status_code, 403)

    def test_stale_version_or_changed_destination_ownership_refuses_decision(self):
        row = self.propose()
        self.assertEqual(self.act(self.manager, row, 'authorise', version=99).status_code, 409)
        Pharmacy.objects.filter(pk=self.destination.pk).update(owner=self.nadia_profile)
        self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 404)
        self.assertEqual(MarketplaceInternalTransfer.objects.get(pk=row['id']).state, 'PROPOSED')
        self.assertEqual(MarketplaceListing.objects.get(pk=self.listing_id).availability_status, 'AVAILABLE')

    def test_existing_buyer_reservation_prevents_internal_authorisation(self):
        row = self.propose()
        listing = MarketplaceListing.objects.get(pk=self.listing_id)
        listing.audience.current_circle = 'PLATFORM'
        listing.audience.save()
        exchange = MarketplaceExchange.objects.create(listing=listing, buyer=self.nadia, buying_pharmacy=self.nadia_site, proposed_terms=listing_terms(listing))
        accept_exchange(exchange.pk, self.tom, 1, uuid4(), {'expected_version': 1})
        rejected = self.act(self.manager, row, 'authorise')
        self.assertEqual(rejected.status_code, 409)
        self.assertEqual(MarketplaceInternalTransfer.objects.get(pk=row['id']).state, 'PROPOSED')

    def test_audit_failure_rolls_back_stock_and_transfer(self):
        row = self.propose()
        original = MarketplaceListing.objects.get(pk=self.listing_id)
        with patch('marketplace.transfers.MarketplaceAuditEvent.objects.create', side_effect=RuntimeError('synthetic audit failure')):
            self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 500)
        stored = MarketplaceListing.objects.get(pk=self.listing_id)
        self.assertEqual((stored.availability_status, stored.version), ('AVAILABLE', original.version))
        self.assertEqual(MarketplaceInternalTransfer.objects.get(pk=row['id']).state, 'PROPOSED')

    def test_commitment_flag_blocks_new_consent_but_keeps_existing_custody_steps(self):
        row = self.propose()
        with override_settings(MARKETPLACE_NEW_COMMITMENTS_ENABLED=False):
            self.assertEqual(self.act(self.manager, row, 'authorise').status_code, 503)
        authorised = self.act(self.manager, row, 'authorise')
        with override_settings(MARKETPLACE_NEW_COMMITMENTS_ENABLED=False):
            dispatched = self.act(self.tom, authorised.data, 'dispatch')
            self.assertEqual(dispatched.status_code, 200)
            self.assertEqual(self.act(self.manager, dispatched.data, 'receive').status_code, 200)


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL row locks required.')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class ReceivingManagerConcurrencyTests(TransferFixture, TransactionTestCase):
    def competing_decisions(self):
        other = Pharmacy.objects.create(name='Second destination', owner=self.tom_profile, verified=True)
        other_manager, _ = self.manager_for(other)
        return [(self.manager, self.propose()), (other_manager, self.propose(destination=other))]

    def test_two_receiving_managers_cannot_reserve_the_same_listing(self):
        decisions = self.competing_decisions()
        results = run_parallel(self, [lambda user=user, row=row: self.act(user, row, 'authorise') for user, row in decisions])
        self.assertEqual(sorted(code for code, _ in results), [200, 409], results)
        self.assertEqual(MarketplaceInternalTransfer.objects.filter(state='AUTHORISED').count(), 1)
        self.assertEqual(MarketplaceAuditEvent.objects.filter(action='TRANSFER_AUTHORISE').count(), 1)

    def test_receiving_consent_respects_a_concurrent_destination_review(self):
        row, key = self.propose(), uuid4()
        listing_version = MarketplaceListing.objects.get(pk=self.listing_id).version
        locked, release, failures = Event(), Event(), Queue()

        def edit_destination():
            close_old_connections()
            try:
                with transaction.atomic():
                    destination = Pharmacy.objects.select_for_update(no_key=True).get(pk=self.destination.pk)
                    destination.marketplace_rereview_required_at = timezone.now()
                    destination.save(update_fields=["marketplace_rereview_required_at"])
                    locked.set()
                    if not release.wait(20):
                        raise AssertionError("The test did not release the pharmacy writer.")
            except BaseException as error:
                failures.put(error)
            finally:
                close_old_connections()

        def assert_no_consent():
            transfer = MarketplaceInternalTransfer.objects.get(pk=row["id"])
            self.assertEqual((transfer.state, transfer.version), ("PROPOSED", row["version"]))
            listing = MarketplaceListing.objects.get(pk=self.listing_id)
            self.assertEqual((listing.availability_status, listing.version), ("AVAILABLE", listing_version))
            self.assertFalse(MarketplaceAuditEvent.objects.filter(
                action="TRANSFER_AUTHORISE", target_type="internal_transfer", target_id=str(transfer.pk)).exists())
            self.assertFalse(MarketplaceRequestReceipt.objects.filter(
                actor=self.manager, action="TRANSFER_AUTHORISE", client_request_id=key).exists())
            self.assertFalse(MarketplaceNotificationOutbox.objects.filter(event_type="transfer_authorised").exists())

        writer = Thread(target=edit_destination, daemon=True)
        writer.start()
        try:
            self.assertTrue(locked.wait(10), "The pharmacy writer did not acquire its lock.")
            busy = self.act(self.manager, row, "authorise", key=key)
            self.assertEqual(busy.status_code, 409, busy.data)
            self.assertEqual(busy.data["detail"].code, "publication_scope_changed")
            assert_no_consent()
        finally:
            release.set()
            writer.join(10)
        self.assertFalse(writer.is_alive())
        if not failures.empty():
            raise failures.get()

        denied = self.act(self.manager, row, "authorise", key=key)
        self.assertEqual(denied.status_code, 403, denied.data)
        self.assertEqual(denied.data["code"], "TRADE_UNAVAILABLE")
        self.assertEqual(set(denied.data), {"code", "message"})
        assert_no_consent()
