"""GM21-Q06/Q16: actual marketplace transactions create scoped delivery receipts."""
from unittest.mock import patch
from types import SimpleNamespace
from datetime import timedelta
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from uuid import uuid4

from django.contrib import admin
from django.core.exceptions import PermissionDenied
from django.db import close_old_connections, connection
from django.forms import modelform_factory
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from marketplace.agreement_terms import listing_terms
from marketplace.models import (ListingEscalationStep, MarketplaceAuditEvent, MarketplaceExchange, MarketplaceExchangeParticipant,
    MarketplaceImage, MarketplaceListing, MarketplaceNotificationOutbox, MarketplaceReport, MarketplaceTermsAcceptance)
from marketplace import notification_events as events
from marketplace.notification_port import record_marketplace_update
from marketplace.test_replay import API, ReplayFixture
from marketplace.test_receiving_manager import TransferFixture
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import _deliver_notification
from organizations.models import Pharmacy, PharmacyAdmin
from users.models import User


class NotificationAssertions:
    def receipt(self, event_type, user=None):
        return MarketplaceNotificationOutbox.objects.get(event_type=event_type, recipient=user or self.tom)

    def dispatch(self, row):
        self.assertTrue(events.dispatch_marketplace_update(row.pk))
        event = AlertEvent.objects.get(user=row.recipient, event_key=f'marketplace:{row.pk}')
        self.assertIsNotNone(event.notification_id)
        self.assertEqual(event.email_status, 'pending')
        return event

    def assert_denied_channels(self, event, user):
        with patch('notifications.alerts.send_mail') as send, patch('notifications.services._broadcast') as broadcast, \
                patch('notifications.services._send_expo_push') as push:
            deliver_alert_email(event.pk)
            _deliver_notification(event.notification)
        send.assert_not_called()
        broadcast.assert_not_called()
        push.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        for endpoint in ('alerts', 'notifications'):
            client = self.client_for(user)
            self.assertEqual(client.get(f'/api/v1/{endpoint}/{event.notification_id}/').status_code, 404)
            inbox = client.get(f'/api/v1/{endpoint}/')
            self.assertNotIn(event.notification_id, [row['id'] for row in inbox.data['results']])


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True,
                   MARKETPLACE_READ_ENABLED=True)
class MarketplaceNotificationTests(NotificationAssertions, ReplayFixture, TestCase):
    def published(self, *, sell=False, **listing):
        payload = self.create_payload(**({'mode': 'SELL', 'amount': '10.00'} if sell else {}), **listing)
        created = self.client_for(self.tom).post(API + 'listings/', payload, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        listing_id = created.data['id']
        self.assertEqual(self.submit(listing_id, uuid4()).status_code, 200)
        audience = self.audience(listing_id, uuid4(), expected_version=2, current_circle='PLATFORM', schedule=[])
        self.assertEqual(audience.status_code, 200, audience.data)
        return listing_id

    def enquiry(self, listing_id=None):
        listing_id = listing_id or self.published()
        payload = {'client_request_id': str(uuid4()), 'buying_pharmacy': self.nadia_site.pk,
                   'message': 'Private opening message', 'terms': {**listing_terms(MarketplaceListing.objects.get(pk=listing_id)), 'notes': 'Private pickup arrangement'}}
        response = self.client_for(self.nadia).post(API + f'listings/{listing_id}/enquiries/', payload, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data, payload

    def test_actual_listing_create_and_replay_record_one_private_update(self):
        payload = self.create_payload()
        created = self.client_for(self.tom).post(API + 'listings/', payload, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        rows = MarketplaceNotificationOutbox.objects.filter(recipient=self.tom, event_type='listing_created')
        self.assertEqual(rows.count(), 1)
        first = rows.get()
        replay = self.client_for(self.tom).post(API + 'listings/', payload, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(rows.count(), 1)
        self.assertEqual(rows.get().pk, first.pk)
        self.assertNotIn('Private', str(first.safe_payload))
        self.assertFalse(MarketplaceNotificationOutbox.objects.exclude(recipient=self.tom).exists())

    def test_update_publication_price_withdraw_and_images_use_actual_hooks(self):
        listing_id = self.listing_for()
        changed = self.patch_listing(listing_id, uuid4())
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(self.receipt('listing_updated').safe_payload['version'], '2')
        image = self.upload(listing_id, uuid4())
        self.assertEqual(image.status_code, 201, image.data)
        self.assertEqual(self.client_for(self.tom).delete(API + f'images/{image.data["id"]}/').status_code, 204)
        self.assertEqual(self.receipt('image_added').safe_payload['target_id'], str(listing_id))
        self.assertEqual(self.receipt('image_removed').safe_payload['target_id'], str(listing_id))
        self.assertEqual(self.submit(listing_id, uuid4(), version=2).status_code, 200)
        self.receipt('listing_published')
        withdrawn = self.client_for(self.tom).post(API + f'listings/{listing_id}/withdraw/', {'expected_version': 3}, format='json')
        self.assertEqual(withdrawn.status_code, 200, withdrawn.data)
        self.receipt('listing_withdrawn')

    def test_price_edit_notifies_current_exchange_parties_and_conflict_has_no_receipt(self):
        listing_id = self.published(sell=True)
        self.enquiry(listing_id)
        key = uuid4()
        response = self.keyed(self.tom, 'patch', API + f'listings/{listing_id}/', {'expected_version': 3, 'amount': '12.00'}, key)
        self.assertEqual(response.status_code, 200, response.data)
        rows = MarketplaceNotificationOutbox.objects.filter(event_type='listing_price_changed')
        self.assertEqual(set(rows.values_list('recipient_id', flat=True)), {self.tom.pk, self.nadia.pk})
        self.keyed(self.tom, 'patch', API + f'listings/{listing_id}/', {'expected_version': 3, 'amount': '12.00'}, key)
        conflict = self.keyed(self.tom, 'patch', API + f'listings/{listing_id}/', {'expected_version': 3, 'amount': '99.00'}, key)
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(rows.count(), 2)

    def test_enquiry_message_terms_accept_and_both_confirmations_have_one_receipt_per_party(self):
        exchange, payload = self.enquiry()
        stored = MarketplaceExchange.objects.get(pk=exchange['id'])
        retry = self.client_for(self.nadia).post(API + f'listings/{stored.listing_id}/enquiries/', payload, format='json')
        self.assertEqual(retry.status_code, 200)
        message = self.client_for(self.nadia).post(API + f'exchanges/{stored.pk}/messages/', {'body': 'Private next message'}, format='json')
        self.assertEqual(message.status_code, 201, message.data)
        proposed = self.client_for(self.nadia).post(API + f'exchanges/{stored.pk}/propose-terms/',
            {'expected_version': 1, 'terms': {**stored.proposed_terms, 'notes': 'Private terms'}}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        acceptance = {'expected_version': 2, 'client_request_id': str(uuid4())}
        accepted = self.client_for(self.tom).post(API + f'exchanges/{stored.pk}/accept/', acceptance, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(self.client_for(self.tom).post(API + f'exchanges/{stored.pk}/accept/', acceptance, format='json').status_code, 200)
        for user, version in ((self.tom, 3), (self.nadia, 4)):
            confirmation = self.client_for(user).post(API + f'exchanges/{stored.pk}/confirm-completion/',
                {'expected_version': version}, format='json')
            self.assertEqual(confirmation.status_code, 200, confirmation.data)
        for event_type in ('exchange_created', 'exchange_message', 'exchange_terms_proposed', 'exchange_accepted',
                           'exchange_confirmation', 'exchange_completed'):
            with self.subTest(event_type=event_type):
                rows = MarketplaceNotificationOutbox.objects.filter(event_type=event_type)
                self.assertEqual(set(rows.values_list('recipient_id', flat=True)), {self.tom.pk, self.nadia.pk})
                self.assertEqual(rows.count(), 2)
                self.assertNotIn('Private', str(list(rows.values_list('safe_payload', flat=True))))
                event = self.dispatch(rows.get(recipient=self.nadia))
                self.assertEqual(event.action_url, '/marketplace/exchanges')
                self.assertNotIn('Private', event.notification.body)

    def test_decline_and_cancel_produce_scoped_updates(self):
        for action, kind in (('decline', 'exchange_declined'), ('cancel', 'exchange_cancelled')):
            exchange, _ = self.enquiry()
            response = self.client_for(self.tom if action == 'decline' else self.nadia).post(API + f'exchanges/{exchange["id"]}/{action}/',
                {'expected_version': 1}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type=kind).count(), 2)

    def test_audience_expansion_only_notifies_newly_eligible_owner_and_retry_is_stable(self):
        listing_id = self.listing_for()
        self.submit(listing_id, uuid4())
        third, profile, pharmacy = self.verified_owner('blocked')
        User.objects.filter(pk=third.pk).update(is_mobile_verified=False)
        key = uuid4()
        for _ in range(2):
            response = self.audience(listing_id, key, expected_version=2, current_circle='PLATFORM', schedule=[])
            self.assertEqual(response.status_code, 200, response.data)
        rows = MarketplaceNotificationOutbox.objects.filter(event_type='audience_expanded')
        self.assertEqual(set(rows.values_list('recipient_id', flat=True)), {self.tom.pk, self.nadia.pk})
        self.assertEqual(rows.count(), 2)
        owner_event = self.dispatch(rows.get(recipient=self.tom))
        self.assertEqual(owner_event.action_url, '/marketplace/mine')
        audience = MarketplaceListing.objects.get(pk=listing_id).audience
        audience.current_circle = 'OWNED_CHAIN'
        audience.save()
        stale = rows.get(recipient=self.nadia)
        self.assertFalse(events.dispatch_marketplace_update(stale.pk))
        stale.refresh_from_db()
        self.assertEqual(stale.status, 'SUPPRESSED')
        self.assertFalse(AlertEvent.objects.filter(user=self.nadia).exists())

    @override_settings(MARKETPLACE_ESCALATION_ENABLED=True)
    def test_scheduled_expansion_runs_actual_producer_once(self):
        from marketplace.tasks import process_goods_escalations
        listing_id = self.listing_for()
        self.submit(listing_id, uuid4())
        listing = MarketplaceListing.objects.get(pk=listing_id)
        listing.audience.maximum_circle = 'PLATFORM'
        listing.audience.save()
        step = ListingEscalationStep.objects.create(listing=listing, target_circle='PLATFORM',
            due_at=timezone.now() - timedelta(seconds=1), schedule_version=2)
        self.assertEqual(process_goods_escalations(), 1)
        self.assertEqual(process_goods_escalations(), 0)
        row = self.receipt('audience_expanded', self.nadia)
        self.assertEqual(row.safe_payload['version'], f'schedule:{step.pk}')

    def test_current_exchange_participant_revocation_blocks_app_email_push_and_destination(self):
        exchange, _ = self.enquiry()
        event = self.dispatch(self.receipt('exchange_created', self.nadia))
        MarketplaceExchangeParticipant.objects.filter(exchange_id=exchange['id'], user=self.nadia).update(blocked_at=timezone.now())
        self.assert_denied_channels(event, self.nadia)
        self.assertEqual(self.client_for(self.nadia).get(API + f'exchanges/{exchange["id"]}/').status_code, 404)
        self.assertEqual(self.client_for(self.nadia).get(API + 'me/exchanges/').data, [])

    def test_current_owner_revocation_blocks_queued_update(self):
        listing_id = self.listing_for()
        image = self.upload(listing_id, uuid4())
        self.assertEqual(image.status_code, 201, image.data)
        row = self.receipt('listing_created')
        Pharmacy.objects.filter(pk=self.tom_site.pk).update(owner=self.nadia_profile)
        self.assertFalse(events.dispatch_marketplace_update(row.pk))
        row.refresh_from_db()
        self.assertEqual(row.status, 'SUPPRESSED')
        self.assertFalse(AlertEvent.objects.exists())
        for path in ('me/listings/', 'me/listings/dashboard/'):
            response = self.client_for(self.tom).get(API + path)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data, [])
        self.assertEqual(self.client_for(self.tom).get(API + f'images/{image.data["id"]}/').status_code, 404)

    def test_source_transaction_rollback_has_no_domain_or_notification_effect(self):
        with patch('marketplace.views.MarketplaceRequestReceipt.objects.create', side_effect=RuntimeError('receipt failed')):
            response = self.client_for(self.tom).post(API + 'listings/', self.create_payload(), format='json')
        self.assertEqual(response.status_code, 500)
        self.assertFalse(MarketplaceListing.objects.exists())
        self.assertFalse(MarketplaceNotificationOutbox.objects.exists())

    def test_actual_commit_broker_failure_is_recovered_once_without_duplicate_alerts(self):
        with patch('marketplace.notification_events.queue_marketplace_update', side_effect=RuntimeError('broker offline')), self.captureOnCommitCallbacks(execute=True):
            self.listing_for()
        row = self.receipt('listing_created')
        self.assertEqual(row.status, 'PENDING')
        self.assertEqual(events.recover_marketplace_updates(), 1)
        self.assertEqual(events.recover_marketplace_updates(), 0)
        self.assertFalse(events.dispatch_marketplace_update(row.pk))
        self.assertEqual(AlertEvent.objects.count(), 1)

    def test_pre_delivery_failure_is_retryable_and_smtp_uncertainty_is_not(self):
        self.listing_for()
        row = self.receipt('listing_created')
        with patch('marketplace.notification_events.emit_alert', side_effect=RuntimeError('database temporarily unavailable')):
            self.assertFalse(events.dispatch_marketplace_update(row.pk))
        row.refresh_from_db()
        self.assertEqual((row.status, row.attempts), ('PENDING', 1))
        self.assertGreater(row.next_retry_at, timezone.now())
        self.assertEqual(events.recover_marketplace_updates(), 0)
        MarketplaceNotificationOutbox.objects.filter(pk=row.pk).update(next_retry_at=timezone.now() - timedelta(seconds=1))
        event = self.dispatch(row)
        with patch('notifications.alerts.send_mail', side_effect=TimeoutError('SMTP result unknown')) as send:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        self.assertEqual(send.call_count, 1)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'uncertain')

    def test_email_uses_current_address_and_both_mandatory_channels(self):
        AlertPreference.objects.create(user=self.tom, category='marketplace', app_enabled=False, email_enabled=False)
        self.listing_for()
        event = self.dispatch(self.receipt('listing_created'))
        User.objects.filter(pk=self.tom.pk).update(email='current-marketplace@example.test')
        with override_settings(FRONTEND_BASE_URL='https://chemist.example'), patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
        self.assertEqual(send.call_args.args[3], ['current-marketplace@example.test'])
        self.assertIn('https://chemist.example/marketplace/mine', send.call_args.args[1])
        self.assertTrue(event.notification.payload['important'])

    def test_transient_current_access_check_retries_before_smtp_without_duplicate_send(self):
        self.listing_for()
        event = self.dispatch(self.receipt('listing_created'))
        with patch('marketplace.notification_events.authorize_marketplace_alert', side_effect=RuntimeError('temporary policy lookup')), \
                patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'pending')
        send.assert_not_called()
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        send.assert_called_once()

    def test_forged_or_orphan_receipt_destination_is_unavailable_everywhere(self):
        self.listing_for()
        event = self.dispatch(self.receipt('listing_created'))
        AlertEvent.objects.filter(pk=event.pk).update(action_url='/dashboard/owner/pharmacies/999')
        self.assert_denied_channels(event, self.tom)
        forged = Notification.objects.create(user=self.tom, title='Forged', payload={'kind': 'marketplace_update'}, action_url='/marketplace')
        self.assertEqual(self.client_for(self.tom).get(f'/api/v1/alerts/{forged.pk}/').status_code, 404)

    def test_admin_title_edit_preserves_a_concurrent_hide_and_reservation(self):
        from marketplace.admin import MarketplaceListingAdmin

        listing_id = self.published()
        listing = MarketplaceListing.objects.get(pk=listing_id)
        moderator = User.objects.create_user(email='market-moderator@example.test', is_active=True, is_staff=True, is_superuser=True, role='OWNER')
        request = SimpleNamespace(user=moderator)
        listing_admin = MarketplaceListingAdmin(MarketplaceListing, admin.site)
        form = modelform_factory(MarketplaceListing, fields=('title',))({'title': 'Updated title'}, instance=listing)
        self.assertTrue(form.is_valid(), form.errors)
        stale = form.save(commit=False)

        listings = MarketplaceListing.objects.filter(pk=listing_id)
        listing_admin.hide_selected(request, listings)
        listings.update(availability_status='RESERVED')
        hidden = listings.get()
        listing_admin.save_model(request, stale, form, True)

        saved = listings.get()
        self.assertEqual(saved.title, 'Updated title')
        self.assertEqual(saved.publication_status, 'HIDDEN')
        self.assertEqual(saved.availability_status, 'RESERVED')
        self.assertEqual(saved.version, hidden.version + 1)

    def test_real_report_and_admin_moderation_actions_are_audited_and_idempotent(self):
        from marketplace.admin import MarketplaceImageAdmin, MarketplaceListingAdmin, MarketplaceReportAdmin
        listing_id = self.published()
        image = self.upload(listing_id, uuid4())
        report = self.client_for(self.nadia).post(API + 'reports/', {'listing': listing_id, 'reason': 'Private report evidence'}, format='json')
        self.assertEqual(report.status_code, 201, report.data)
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='report_created').count(), 2)
        moderator = User.objects.create_user(email='market-moderator@example.test', is_active=True, is_staff=True, is_superuser=True, role='OWNER')
        request = SimpleNamespace(user=moderator)
        listing_admin = MarketplaceListingAdmin(MarketplaceListing, admin.site)
        listing_admin.hide_selected(request, MarketplaceListing.objects.filter(pk=listing_id))
        listing_admin.hide_selected(request, MarketplaceListing.objects.filter(pk=listing_id))
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='listing_moderated').count(), 1)
        image_admin = MarketplaceImageAdmin(MarketplaceImage, admin.site)
        image_admin.reject_images(request, MarketplaceImage.objects.filter(pk=image.data['id']))
        image_admin.reject_images(request, MarketplaceImage.objects.filter(pk=image.data['id']))
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='image_moderated').count(), 1)
        report = MarketplaceReport.objects.get()
        report.status = 'REVIEWED'
        report_admin = MarketplaceReportAdmin(MarketplaceReport, admin.site)
        report_admin.save_model(request, report, None, True)
        report_admin.save_model(request, report, None, True)
        reviewed = self.receipt('report_reviewed', self.nadia)
        event = self.dispatch(reviewed)
        self.assertEqual(event.kind, 'marketplace_moderation')
        self.assertNotIn('Private', event.notification.body)
        self.assertEqual(MarketplaceNotificationOutbox.objects.filter(event_type='report_reviewed').count(), 3)

    def test_fictional_batch_safety_report_is_scoped_and_reviewed_privately(self):
        from marketplace.moderation import moderate_listing, save_report_review

        affected = self.published(title='Fictional Model 41 cabinet', description='Fictional batch A41')
        unaffected = self.published(title='Fictional Model 41 cabinet', description='Fictional batch B41')
        reason = 'Synthetic safety notice QA-41: only batch A41 is affected.'
        reported = self.client_for(self.nadia).post(API + 'reports/',
            {'listing': affected, 'reason': reason}, format='json')
        self.assertEqual(reported.status_code, 201, reported.data)
        self.assertEqual(set(reported.data), {'reference'})
        report = MarketplaceReport.objects.get(public_reference=reported.data['reference'])
        self.assertEqual(str(report.listing_id), affected)
        self.assertEqual(report.reason, reason)
        self.assertEqual(report.status, 'OPEN')

        report.status = 'REVIEWED'
        with self.assertRaises(PermissionDenied):
            save_report_review(actor=self.nadia, report=report)
        moderator = User.objects.create_user(email='qa-batch-moderator@example.test',
            is_active=True, is_staff=True, is_superuser=True, role='OWNER')
        self.assertTrue(save_report_review(actor=moderator, report=report))
        self.assertTrue(moderate_listing(actor=moderator, listing_id=affected, publication_status='HIDDEN'))

        anonymous = APIClient()
        self.assertEqual(anonymous.get(API + f'listings/{affected}/').status_code, 404)
        self.assertEqual(anonymous.get(API + f'listings/{unaffected}/').status_code, 200)
        self.assertEqual(anonymous.post(API + 'reports/',
            {'listing': affected, 'reason': 'Other synthetic report'}, format='json').status_code, 404)
        self.assertEqual(MarketplaceReport.objects.count(), 1)
        report.refresh_from_db()
        self.assertEqual(report.status, 'REVIEWED')
        self.assertEqual(MarketplaceAuditEvent.objects.filter(action='REPORT_REVIEWED',
            target_id=str(report.pk)).values_list('safe_changes', flat=True).get(), {'status': 'REVIEWED'})
        reporter_notice = self.dispatch(self.receipt('report_reviewed', self.nadia)).notification
        self.assertEqual(reporter_notice.body, 'A marketplace report review was recorded. '
                         'Open ChemistTasker to review the current details.')
        self.assertNotIn('QA-41', repr((reporter_notice.body, reporter_notice.payload)))

    def test_anonymous_public_report_creates_only_an_opaque_receipt(self):
        public = self.published()
        private = self.listing_for()
        anonymous = APIClient()
        self.assertEqual(anonymous.post(API + 'reports/',
            {'listing': private, 'reason': 'Fictional private item'}, format='json').status_code, 404)
        result = anonymous.post(API + 'reports/',
            {'listing': public, 'reason': 'Fictional safety concern'}, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(set(result.data), {'reference'})
        report = MarketplaceReport.objects.get(public_reference=result.data['reference'])
        self.assertIsNone(report.reporter)
        self.assertEqual(str(report.listing_id), public)

    def test_explicit_empty_recipients_do_not_broadcast(self):
        listing_id = self.listing_for()
        before = MarketplaceNotificationOutbox.objects.count()
        self.assertEqual(record_marketplace_update(event_type='listing_updated', target_type='listing',
            target_id=listing_id, version='manual', recipient_ids=[None]), 0)
        self.assertEqual(MarketplaceNotificationOutbox.objects.count(), before)


@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True,
                   MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
class TransferNotificationTests(NotificationAssertions, TransferFixture, TestCase):
    def test_actual_transfer_lifecycle_informs_current_receiving_manager_and_owner_once(self):
        key = uuid4()
        row = self.propose(key=key)
        self.propose(key=key)
        authorised = self.act(self.manager, row, 'authorise', key=uuid4())
        self.assertEqual(authorised.status_code, 200, authorised.data)
        dispatched = self.act(self.tom, authorised.data, 'dispatch')
        self.assertEqual(dispatched.status_code, 200, dispatched.data)
        received = self.act(self.manager, dispatched.data, 'receive')
        self.assertEqual(received.status_code, 200, received.data)
        for event_type in ('transfer_proposed', 'transfer_authorised', 'transfer_dispatched', 'transfer_received'):
            rows = MarketplaceNotificationOutbox.objects.filter(event_type=event_type)
            self.assertEqual(set(rows.values_list('recipient_id', flat=True)), {self.tom.pk, self.manager.pk})
            self.assertEqual(rows.count(), 2)
            event = self.dispatch(rows.get(recipient=self.manager))
            self.assertEqual(event.action_url, '/marketplace/transfers')
            self.assertNotIn('receiving desk', str(rows.first().safe_payload))

    def test_manager_revocation_after_receipt_rechecks_all_channels(self):
        self.propose()
        event = self.dispatch(self.receipt('transfer_proposed', self.manager))
        PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)
        self.assert_denied_channels(event, self.manager)

    def test_manager_revocation_before_dispatch_suppresses_without_any_alert(self):
        self.propose()
        row = self.receipt('transfer_proposed', self.manager)
        PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)
        self.assertFalse(events.dispatch_marketplace_update(row.pk))
        row.refresh_from_db()
        self.assertEqual(row.status, 'SUPPRESSED')
        self.assertFalse(AlertEvent.objects.filter(user=self.manager).exists())


class TermsChangeNotificationTests(NotificationAssertions, ReplayFixture, TestCase):
    def test_changed_terms_reach_every_prior_acceptor_in_resumable_idempotent_batches(self):
        outsider = User.objects.create_user(email='no-marketplace-terms@example.test', role='PHARMACIST')
        with patch('marketplace.policy.CURRENT_TERMS_VERSION', '2026-11'):
            MarketplaceTermsAcceptance.objects.create(user=self.nadia, version='2026-11')
            self.assertEqual(events.record_terms_changes(limit=1), 1)
            self.assertEqual(events.record_terms_changes(limit=1), 1)
            self.assertEqual(events.record_terms_changes(limit=1), 0)
            rows = MarketplaceNotificationOutbox.objects.filter(event_type='terms_changed')
            self.assertEqual(set(rows.values_list('recipient_id', flat=True)), {self.tom.pk, self.nadia.pk})
            self.assertFalse(rows.filter(recipient=outsider).exists())
            event = self.dispatch(rows.get(recipient=self.tom))
            with patch('notifications.alerts.send_mail', return_value=1) as send:
                deliver_alert_email(event.pk)
            self.assertEqual(event.kind, 'marketplace_terms_changed')
            self.assertEqual(event.action_url, '/terms-of-service')
            self.assertIn('terms have changed', send.call_args.args[1])
            self.assertIn('/terms-of-service', send.call_args.args[1])

    def test_superseded_terms_notice_and_inactive_or_deleted_recipient_cannot_deliver(self):
        with patch('marketplace.policy.CURRENT_TERMS_VERSION', '2026-10'):
            events.record_terms_changes()
            event = self.dispatch(self.receipt('terms_changed', self.tom))
            old = self.receipt('terms_changed', self.nadia)
        with patch('marketplace.policy.CURRENT_TERMS_VERSION', '2026-11'):
            self.assertFalse(events.dispatch_marketplace_update(old.pk))
            self.assert_denied_channels(event, self.tom)
            User.objects.filter(pk=self.tom.pk).update(is_active=False)
            User.objects.filter(pk=self.nadia.pk).update(deleted_at=timezone.now())
            self.assertEqual(events.record_terms_changes(), 0)


@skipUnless(connection.vendor == 'postgresql', 'Real outbox and SMTP claims require PostgreSQL row locks.')
@override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True)
class MarketplaceNotificationConcurrencyTests(NotificationAssertions, ReplayFixture, TransactionTestCase):
    def race(self, function):
        barrier = Barrier(2)

        def worker():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return function()
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(worker) for _ in range(2)]
            return [future.result(timeout=20) for future in futures]

    def test_duplicate_workers_create_one_app_receipt_and_claim_email_only_once(self):
        with patch('marketplace.notification_events.queue_marketplace_update'):
            self.listing_for()
        row = self.receipt('listing_created')
        with patch('notifications.alerts.queue_alert_email') as queued, patch('notifications.services._broadcast'), \
                patch('notifications.services._send_expo_push'):
            outcomes = self.race(lambda: events.dispatch_marketplace_update(row.pk))
        self.assertEqual(sorted(outcomes), [False, True])
        self.assertEqual(AlertEvent.objects.count(), 1)
        self.assertEqual(Notification.objects.count(), 1)
        queued.assert_called_once()
        event = AlertEvent.objects.get()
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            self.race(lambda: deliver_alert_email(event.pk))
        send.assert_called_once()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'sent')
