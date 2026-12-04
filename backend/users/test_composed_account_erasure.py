"""Production lifecycle composition: minimal financial retention and private erasure."""
import json
from datetime import time, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.db import connection, transaction
from django.db.models.deletion import ProtectedError
from django.test import TestCase, override_settings
from django.utils import timezone

from billing.models import (AccountFinancialIdentity, FulfillmentCheckout, OwnerSubscription,
                            ShiftPayment, SubscriptionPaymentReceipt)
from chat.models import Conversation, Message
from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from invoicing.models import Invoice
from memberships.models import Membership
from notifications.models import AlertEvent, Notification
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding, RefereeResponse
from onboarding.referee_models import RefereeRequest
from onboarding.referee_requests import issue_request, request_token
from shifts.models import ShiftPostingDraft
from talent.models import PersonalCalendarBusyInterval, PersonalCalendarConnection, SavedProfessionalContact, UserAvailability
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, ContactMessage, UserSession
from worker_finance.models import CatalogueItem, Customer, Expense, Receipt
from workforce.models import EmploymentEngagement, Timesheet, TimesheetPeriod

STORAGES = {'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage'},
            'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}}


class ComposedErasureFixture:
    def setUp(self):
        super().setUp()
        self.user = make_user('OTHER_STAFF', first_name='Private', last_name='Identity', is_otp_verified=True)
        self.original_identity = {key: getattr(self.user, key) for key in ('first_name', 'last_name', 'email')}
        self.profile = OtherStaffOnboarding.objects.create(user=self.user, role_type='ASSISTANT',
            short_bio='Private biography', tfn_number='private-tax-identifier',
            abn_entity_name='Private trading identity', certificate='required/verification-proof.pdf',
            certificate_verified=True)
        for target in ('users.lifecycle.deliver_email_best_effort', 'users.device_sessions.notify_auth_changed',
                       'notifications.services._broadcast', 'notifications.services._send_expo_push',
                       'notifications.alerts.queue_alert_email', 'onboarding.services.referee_erasure.cancel_referee_reminder'):
            patcher = patch(target)
            patcher.start()
            self.addCleanup(patcher.stop)

    def due(self):
        now = timezone.now()
        return AccountLifecycle.objects.create(user=self.user, state='DELETION_PENDING',
            requested_at=now - timedelta(days=30), deletion_due_at=now, intents_closed_at=now)

    def erase(self):
        row = AccountLifecycle.objects.filter(user=self.user).first() or self.due()
        with self.captureOnCommitCallbacks(execute=True):
            self.assertTrue(finalize_account_deletion(self.user.pk, now=row.deletion_due_at))
        self.user.refresh_from_db()
        self.profile.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)
        self.assertEqual(self.profile.short_bio, None)
        self.assertEqual(self.profile.tfn_number, None)
        self.assertEqual(self.profile.certificate.name, 'required/verification-proof.pdf')
        self.assertTrue(self.profile.certificate_verified)


@override_settings(STORAGES=STORAGES)
class ComposedAccountErasureTests(ComposedErasureFixture, TestCase):
    def test_actual_account_route_and_unmodified_production_ports_complete_after_thirty_days(self):
        response = client_for(self.user).delete('/api/v1/account/',
            {'reason': 'Private departure reason', 'pause_offered': True}, format='json')
        self.assertEqual(response.status_code, 202, response.data)
        row = AccountLifecycle.objects.get(user=self.user)
        self.assertEqual(row.deletion_due_at - row.requested_at, timedelta(days=30))
        self.assertFalse(finalize_account_deletion(self.user.pk, now=row.deletion_due_at - timedelta(seconds=1)))
        self.erase()
        row.refresh_from_db()
        self.assertEqual(row.state, 'DELETED')
        self.assertEqual(row.reason, '')
        self.assertFalse(AccountFinancialIdentity.objects.filter(user=self.user).exists())
        self.assertFalse(finalize_account_deletion(self.user.pk, now=row.deletion_due_at))

    def test_finalization_erases_private_draft_payload_and_preserves_retry_fence(self):
        owner, pharmacy = make_owner_with_pharmacy()
        private = ShiftPostingDraft.objects.create(user=self.user, pharmacy=pharmacy,
                                                   payload={'description': 'Private scratch text'}, revision=2)
        other = ShiftPostingDraft.objects.create(user=owner, pharmacy=pharmacy,
                                                 payload={'description': 'Other author'})
        prior_deletion = timezone.now() - timedelta(days=1)
        tombstone = ShiftPostingDraft.objects.create(user=self.user, pharmacy=pharmacy,
                                                     deleted_at=prior_deletion)

        due = self.due()
        self.assertFalse(finalize_account_deletion(self.user.pk, now=due.deletion_due_at - timedelta(seconds=1)))
        private.refresh_from_db()
        self.assertEqual(private.payload, {'description': 'Private scratch text'})
        self.erase()

        private.refresh_from_db()
        tombstone.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(private.payload, {})
        self.assertIsNotNone(private.deleted_at)
        self.assertEqual(private.revision, 2)
        self.assertEqual(tombstone.deleted_at, prior_deletion)
        self.assertEqual(other.payload, {'description': 'Other author'})
        self.assertIsNone(other.deleted_at)

    def test_private_contacts_availability_calendars_bookmarks_and_inbox_are_erased_only_for_subject(self):
        other = make_user('OTHER_STAFF')
        for user in (self.user, other):
            ContactMessage.objects.create(user=user, name='Private sender', email=user.email,
                subject='Private subject', message='Private body', source='web')
            UserAvailability.objects.create(user=user, date=timezone.now().date(), start_time=time(9),
                end_time=time(17), notes='Private schedule')
            SavedProfessionalContact.objects.create(user=user, kind='ORGANIZATION', reference='123')
            connection = PersonalCalendarConnection.objects.create(user=user, device_id=uuid4(), consent_id=uuid4(), import_enabled=True)
            PersonalCalendarBusyInterval.objects.create(connection=connection, start_at=timezone.now(),
                end_at=timezone.now() + timedelta(hours=1))
            notification = Notification.objects.create(user=user, title='Private inbox', body='Private reminder')
            AlertEvent.objects.create(user=user, event_key='retained-replay-key', kind='offer_declined',
                notification=notification, action_url='/dashboard/private', email_status='pending')
        UserSession.objects.create(user=self.user, sid='synthetic-private-session', device_label='Private device name',
            client_kind='native', expires_at=timezone.now() + timedelta(days=1))
        self.erase()
        for model in (ContactMessage, UserAvailability, SavedProfessionalContact, PersonalCalendarConnection, Notification):
            self.assertFalse(model.objects.filter(user=self.user).exists())
            self.assertTrue(model.objects.filter(user=other).exists())
        receipt = AlertEvent.objects.get(user=self.user)
        self.assertEqual((receipt.notification_id, receipt.action_url, receipt.email_status), (None, '', 'skipped'))
        session = UserSession.objects.get(user=self.user)
        self.assertEqual(session.device_label, '')
        self.assertIsNotNone(session.revoked_at)

    def test_financial_identity_is_minimal_encrypted_and_existing_records_are_unchanged(self):
        payment = ShiftPayment.objects.create(owner=self.user, payment_type='fulfillment', payment_method='card',
            amount_aud='25.00', status='paid')
        invoice = Invoice.objects.create(user=self.user, status='paid', source_snapshot={'immutable': 'accepted terms'},
            payload={'historic': 'financial identity'}, total='123.45')
        expense = Expense.objects.create(owner=self.user, supplier='Supplier', description='Work expense',
            incurred_on=timezone.now().date(), amount='12.50')
        receipt = Receipt.objects.create(expense=expense, filename='receipt.pdf', media_type='application/pdf',
            sha256='a' * 64, size=5, content=b'proof')
        originals = {type(row): type(row).objects.filter(pk=row.pk).values().get()
                     for row in (payment, invoice, expense, receipt)}
        self.erase()
        archive = AccountFinancialIdentity.objects.get(user=self.user)
        self.assertEqual(json.loads(archive.identity_json), self.original_identity)
        self.assertEqual(set(archive.record_classes), {'billing.ShiftPayment', 'invoicing.Invoice', 'worker_finance.Expense'})
        self.assertEqual((archive.required_years, archive.basis, archive.clock_status), (7, 'D59_GM26_Q40', 'OWNER_DECISION_PENDING'))
        self.assertIsNotNone(archive.captured_at)
        self.assertFalse(any(field.name in ('expires_at', 'retention_start_at') for field in archive._meta.fields))
        with connection.cursor() as cursor:
            cursor.execute('SELECT identity_json FROM billing_accountfinancialidentity WHERE id=%s', [archive.pk])
            ciphertext = cursor.fetchone()[0]
        self.assertTrue(ciphertext.startswith('enc1$'))
        for private in (*self.original_identity.values(), 'private-tax-identifier', 'Private biography'):
            self.assertNotIn(private, ciphertext)
        for model, original in originals.items():
            self.assertEqual(model.objects.filter(pk=original['id']).values().get(), original)
        with self.assertRaises(ProtectedError):
            self.user.delete()
        with self.assertRaises(ValidationError):
            archive.save()
        with self.assertRaises(ValidationError):
            archive.delete()

    def test_complete_invoice_snapshot_needs_no_extra_personal_identity_archive(self):
        invoice = Invoice.objects.create(user=self.user, issuer_first_name='Historical', issuer_last_name='Issuer',
            issuer_email='historical@example.test', issuer_abn='51824753556', status='paid')
        original = Invoice.objects.filter(pk=invoice.pk).values().get()
        self.erase()
        self.assertFalse(AccountFinancialIdentity.objects.filter(user=self.user).exists())
        self.assertEqual(Invoice.objects.filter(pk=invoice.pk).values().get(), original)

    def test_paid_subscription_and_checkout_keep_existing_provider_facts_and_minimal_owner_identity(self):
        subscription = OwnerSubscription.objects.create(owner=self.user)
        receipt = SubscriptionPaymentReceipt.objects.create(subscription=subscription,
            provider_invoice_id='synthetic-retained-invoice', provider_subscription_id='synthetic-subscription',
            provider_customer_id='synthetic-customer', component='base', amount_paid_cents=1200)
        checkout = FulfillmentCheckout.objects.create(actor=self.user, original_shift_id=123,
            parameter_hash='a' * 64, expected_amount_cents=1200, state='complete')
        originals = {type(row): type(row).objects.filter(pk=row.pk).values().get()
                     for row in (subscription, receipt, checkout)}
        self.erase()
        self.assertEqual(set(AccountFinancialIdentity.objects.get(user=self.user).record_classes),
                         {'billing.OwnerSubscription', 'billing.FulfillmentCheckout'})
        for model, original in originals.items():
            self.assertEqual(model.objects.filter(pk=original['id']).values().get(), original)

    def test_unpurchased_subscription_does_not_create_an_identity_archive(self):
        OwnerSubscription.objects.create(owner=self.user)
        self.erase()
        self.assertFalse(AccountFinancialIdentity.objects.filter(user=self.user).exists())

    def test_payroll_and_legacy_assignment_identity_is_preserved_with_accepted_snapshots(self):
        owner, pharmacy = make_owner_with_pharmacy('Financial retention pharmacy')
        member = Membership.objects.create(user=self.user, pharmacy=pharmacy, role='ASSISTANT', status='ACCEPTED')
        day = timezone.now().date() - timedelta(days=45)
        engagement = EmploymentEngagement.objects.create(membership=member, effective_from=day,
            role='ASSISTANT', employment_type='FULL_TIME', pay_basis='ABOVE_AWARD', rate_weekday='30',
            rate_saturday='40', rate_sunday='50', rate_public_holiday='60', created_by=owner, updated_by=owner,
            award_rate_snapshot={'accepted': 'original rates'})
        period = TimesheetPeriod.objects.create(pharmacy=pharmacy, start_date=day, end_date=day, created_by=owner)
        sheet = Timesheet.objects.create(period=period, user=self.user, membership=member)
        _, _, assignment = make_assignment(pharmacy, owner, self.user, day=day)
        originals = {type(row): type(row).objects.filter(pk=row.pk).values().get() for row in (engagement, sheet, assignment)}
        self.erase()
        archive = AccountFinancialIdentity.objects.get(user=self.user)
        self.assertEqual(set(archive.record_classes), {'workforce.EmploymentEngagement', 'workforce.Timesheet', 'client_profile.ShiftSlotAssignment'})
        for model, original in originals.items():
            self.assertEqual(model.objects.filter(pk=original['id']).values().get(), original)

    def test_private_finance_templates_are_removed_and_linked_financial_customer_is_preserved(self):
        unused = Customer.objects.create(owner=self.user, name='Unused private contact')
        used = Customer.objects.create(owner=self.user, name='Financial customer', notes='Private contact note', phone='0400000000')
        invoice = Invoice.objects.create(user=self.user, customer=used, issuer_first_name='Historical',
            issuer_email='historical@example.test', payload={'customer': {'name': 'Original financial customer'}})
        CatalogueItem.objects.create(owner=self.user, name='Private reusable template')
        self.erase()
        self.assertFalse(Customer.objects.filter(pk=unused.pk).exists())
        self.assertFalse(CatalogueItem.objects.filter(owner=self.user).exists())
        used.refresh_from_db(); invoice.refresh_from_db()
        self.assertEqual((used.name, used.notes, used.phone), ('Financial customer', '', ''))
        self.assertEqual(invoice.payload, {'customer': {'name': 'Original financial customer'}})

    def test_shared_chat_history_is_preserved_under_the_explicit_owner_policy(self):
        _, pharmacy = make_owner_with_pharmacy()
        member = Membership.objects.create(user=self.user, pharmacy=pharmacy, role='ASSISTANT', status='ACCEPTED')
        room = Conversation.objects.create(type=Conversation.Type.GROUP, title='Retained shared history')
        message = Message.objects.create(conversation=room, sender=member, body='Existing shared conversation')
        self.erase()
        message.refresh_from_db()
        self.assertEqual(message.body, 'Existing shared conversation')
        self.assertEqual(message.sender_id, member.pk)

    def test_failure_after_retention_rolls_back_identity_archive_and_all_private_erasure(self):
        ShiftPayment.objects.create(owner=self.user, payment_type='fulfillment', payment_method='card',
            amount_aud='25.00', status='paid')
        contact = ContactMessage.objects.create(user=self.user, name='Private', email=self.user.email,
            subject='Private', message='Private', source='web')
        row = self.due()
        with patch('composition.account_erasure.notification_erasure.erase_private_account_data',
                   side_effect=RuntimeError('Synthetic final cleanup interruption')):
            with self.assertRaisesMessage(RuntimeError, 'Synthetic final cleanup interruption'):
                finalize_account_deletion(self.user.pk, now=row.deletion_due_at)
        self.user.refresh_from_db(); self.profile.refresh_from_db(); row.refresh_from_db()
        self.assertIsNone(self.user.deleted_at)
        self.assertEqual(self.profile.short_bio, 'Private biography')
        self.assertTrue(ContactMessage.objects.filter(pk=contact.pk).exists())
        self.assertEqual(row.state, 'DELETION_PENDING')
        self.assertFalse(AccountFinancialIdentity.objects.filter(user=self.user).exists())
        self.erase()


@override_settings(STORAGES=STORAGES)
class ComposedReferenceErasureTests(ComposedErasureFixture, TestCase):
    def nomination(self, *, issue=True):
        candidate = make_user('PHARMACIST', is_otp_verified=True)
        profile = PharmacistOnboarding.objects.create(user=candidate, referee1_name='Private referee identity',
            referee1_email=self.user.email, referee1_relation='manager', referee1_workplace='Private workplace',
            referee1_last_sent=timezone.now())
        return profile, issue_request(profile, 1) if issue else None

    def test_received_reference_erases_nominee_and_narrative_but_preserves_completed_outcome(self):
        profile, invitation = self.nomination()
        profile.referee1_confirmed = True
        profile.save(update_fields=['referee1_confirmed'])
        answer = RefereeResponse.objects.create(content_type=ContentType.objects.get_for_model(profile),
            object_id=profile.pk, referee_index=1, referee_name='Private referee identity',
            additional_comments='Private reference narrative', would_rehire='yes')
        self.erase()
        profile.refresh_from_db(); invitation.refresh_from_db()
        self.assertTrue(profile.referee1_confirmed)
        for name in ('name', 'email', 'relation', 'workplace', 'last_sent'):
            self.assertIsNone(getattr(profile, f'referee1_{name}'))
        self.assertFalse(RefereeResponse.objects.filter(pk=answer.pk).exists())
        self.assertEqual((invitation.state, invitation.referee_id, invitation.recipient_email,
                          invitation.contact_fingerprint), ('REVOKED', None, '', ''))

    def test_late_reminder_and_cached_profile_cannot_reissue_to_erased_nominee(self):
        profile, invitation = self.nomination()
        stale = PharmacistOnboarding.objects.get(pk=profile.pk)
        self.erase()
        profile.refresh_from_db()
        from onboarding.emails import send_referee_emails
        from onboarding.referee_delivery import deliver_current_referee_message
        from rest_framework.exceptions import ValidationError as APIValidationError
        with patch('onboarding.emails.async_task') as queued, patch('onboarding.referee_delivery.send_email_now') as smtp:
            send_referee_emails(profile, is_reminder=True)
            deliver_current_referee_message(str(invitation.pk), reminder=True)
            with self.assertRaises(APIValidationError):
                send_referee_emails(stale, is_reminder=True)
        queued.assert_not_called(); smtp.assert_not_called()
        self.assertFalse(RefereeRequest.objects.filter(candidate=profile.user, state='OPEN').exists())

    def test_legacy_email_only_nominee_without_request_is_erased(self):
        profile, _ = self.nomination(issue=False)
        self.erase()
        profile.refresh_from_db()
        self.assertIsNone(profile.referee1_email)
        self.assertIsNone(profile.referee1_name)
        self.assertFalse(RefereeRequest.objects.filter(candidate=profile.user).exists())

    def test_replacement_nominee_and_its_response_are_not_erased_by_stale_invitation_binding(self):
        profile, old = self.nomination()
        replacement = make_user('OTHER_STAFF', is_otp_verified=True)
        profile.referee1_email, profile.referee1_name = replacement.email, 'Replacement referee'
        profile.save(update_fields=['referee1_email', 'referee1_name'])
        new = issue_request(profile, 1)
        answer = RefereeResponse.objects.create(content_type=ContentType.objects.get_for_model(profile),
            object_id=profile.pk, referee_index=1, referee_name='Replacement referee',
            additional_comments='Replacement private narrative', would_rehire='yes')
        self.erase()
        profile.refresh_from_db(); old.refresh_from_db(); new.refresh_from_db(); answer.refresh_from_db()
        self.assertEqual(profile.referee1_email, replacement.email)
        self.assertEqual(profile.referee1_name, 'Replacement referee')
        self.assertEqual(answer.additional_comments, 'Replacement private narrative')
        self.assertEqual(new.referee_id, replacement.pk)
        self.assertEqual(new.recipient_email, replacement.email)
        self.assertEqual(old.recipient_email, '')
