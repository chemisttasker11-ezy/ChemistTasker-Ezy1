"""Claim mail must rebuild current, authorized identity at actual dispatch."""
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from organizations.claim_delivery import deliver_current_claim_email, queue_claim_email
from organizations.models import Organization, Pharmacy, PharmacyClaim
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, OrganizationMembership, User
from users.tasks import send_email_now


class ClaimDeliveryFixture:
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private claim pharmacy')
        self.admin = make_user('PHARMACY_MANAGER', first_name='Private', last_name='Admin')
        self.organization = Organization.objects.create(name='Private claim organization', slug=uuid4().hex)
        self.membership = OrganizationMembership.objects.create(user=self.admin,
            organization=self.organization, role='ORG_ADMIN')
        self.claim = PharmacyClaim.objects.create(pharmacy=self.pharmacy, organization=self.organization,
            requested_by=self.admin, message='Private request message')
        for target in ('users.lifecycle.deliver_email_best_effort', 'users.device_sessions.notify_auth_changed',
                       'notifications.services._broadcast', 'notifications.services._send_expo_push'):
            patcher = patch(target)
            patcher.start()
            self.addCleanup(patcher.stop)

    def erase(self, user):
        now = timezone.now()
        AccountLifecycle.objects.create(user=user, state='DELETION_PENDING', requested_at=now,
            deletion_due_at=now, intents_closed_at=now)
        self.assertTrue(finalize_account_deletion(user.pk, now=now))

    def legacy_payload(self, *, response=False):
        # Pre-upgrade queue schema captured from the actual old helpers in the
        # three-failure baseline. New call sites must no longer construct it.
        if response:
            self.claim.mark_rejected(self.owner, 'Private owner response')
        return {'subject': 'Private legacy claim subject',
            'recipient_list': [self.admin.email if response else self.owner.email],
            'template_name': 'emails/pharmacy_claim_response.html' if response else 'emails/pharmacy_claim_request.html',
            'context': {'owner_name': self.owner.get_full_name() or self.owner.email,
                'pharmacy_name': self.pharmacy.name, 'organization_name': self.organization.name,
                'message': self.claim.message, 'response_message': self.claim.response_message,
                'status_display': self.claim.get_status_display(), 'action_url': '/dashboard/claim-requests'}}


class LegacyClaimEmailTests(ClaimDeliveryFixture, TestCase):
    def test_prepared_owner_request_cannot_send_after_owner_erasure(self):
        payload = self.legacy_payload()
        self.erase(self.owner)
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
            send_email_now(**payload)
        smtp.assert_not_called()

    def test_prepared_response_cannot_send_to_erased_organization_admin(self):
        payload = self.legacy_payload(response=True)
        self.erase(self.admin)
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
            send_email_now(**payload)
        smtp.assert_not_called()

    def test_prepared_response_cannot_send_to_removed_organization_admin(self):
        payload = self.legacy_payload(response=True)
        self.membership.delete()
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
            send_email_now(**payload)
        smtp.assert_not_called()


class CurrentClaimEmailTests(ClaimDeliveryFixture, TestCase):
    def test_queue_contains_only_references_and_registers_the_actual_email_task(self):
        from users.task_dispatch import registered_task_name
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            queue_claim_email(self.claim.pk, self.owner.pk)
        self.assertEqual(len(callbacks), 1)
        with patch('organizations.claim_delivery.async_task') as queued:
            callbacks[0]()
        self.assertEqual(queued.call_args.args, ('organizations.tasks.deliver_claim_email', self.claim.pk, self.owner.pk))
        self.assertEqual(queued.call_args.kwargs, {'response': False})
        self.assertEqual(registered_task_name('organizations.tasks.deliver_claim_email'),
                         'organizations.tasks.deliver_claim_email')

    def test_current_owner_request_reaches_real_preparation_and_smtp_boundary(self):
        with patch('django.core.mail.message.EmailMultiAlternatives.send', autospec=True, return_value=1) as smtp:
            self.assertTrue(deliver_current_claim_email(self.claim.pk, self.owner.pk))
        smtp.assert_called_once()
        message = smtp.call_args.args[0]
        self.assertEqual(message.to, [self.owner.email])
        self.assertIn('Private request message', message.body)
        self.assertEqual(message.subject, 'A pharmacy claim needs your review')

    def test_current_response_delivers_to_one_current_admin(self):
        self.claim.mark_rejected(self.owner, 'Private owner response')
        with patch('django.core.mail.message.EmailMultiAlternatives.send', autospec=True, return_value=1) as smtp:
            self.assertTrue(deliver_current_claim_email(self.claim.pk, self.admin.pk, response=True))
        self.assertEqual(smtp.call_args.args[0].to, [self.admin.email])
        self.assertIn('Private owner response', smtp.call_args.args[0].body)

    def test_current_email_change_does_not_send_to_cached_old_address(self):
        User.objects.filter(pk=self.owner.pk).update(email='current-owner@example.test')
        with patch('django.core.mail.message.EmailMultiAlternatives.send', autospec=True, return_value=1) as smtp:
            self.assertTrue(deliver_current_claim_email(self.claim.pk, self.owner.pk))
        self.assertEqual(smtp.call_args.args[0].to, ['current-owner@example.test'])

    def test_replaced_owner_does_not_receive_or_redirect_the_old_job(self):
        _, replacement = make_owner_with_pharmacy('Replacement')
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=replacement.owner)
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
            self.assertFalse(deliver_current_claim_email(self.claim.pk, self.owner.pk))
        smtp.assert_not_called()

    def test_current_recipient_or_requester_loses_admin_eligibility(self):
        for user in (self.owner, self.admin):
            with self.subTest(user=user.pk):
                original = user.role
                User.objects.filter(pk=user.pk).update(role='EXPLORER')
                with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
                    self.assertFalse(deliver_current_claim_email(self.claim.pk, self.owner.pk))
                smtp.assert_not_called()
                User.objects.filter(pk=user.pk).update(role=original)

    def test_response_rechecks_membership_and_erased_source_actor(self):
        self.claim.mark_rejected(self.owner, 'Private response')
        self.membership.delete()
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
            self.assertFalse(deliver_current_claim_email(self.claim.pk, self.admin.pk, response=True))
        smtp.assert_not_called()
        OrganizationMembership.objects.create(user=self.admin, organization=self.organization, role='ORG_ADMIN')
        self.erase(self.owner)
        with patch('django.core.mail.message.EmailMultiAlternatives.send') as smtp:
            self.assertFalse(deliver_current_claim_email(self.claim.pk, self.admin.pk, response=True))
        smtp.assert_not_called()
