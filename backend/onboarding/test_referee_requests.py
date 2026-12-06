"""Actual email/API/app request composition, current recipients and terminal decisions."""
from datetime import timedelta
import time
from unittest.mock import patch
from django.contrib.contenttypes.models import ContentType
from django.core.signing import TimestampSigner
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_user
from onboarding.models import PharmacistOnboarding, RefereeResponse
from onboarding.referee_models import RefereeRequest
from onboarding.referee_requests import issue_request, request_token, request_path, read_request
from notifications.models import AlertEvent
from notifications.delivery_port import authorize_alert_delivery, authorize_email_delivery


class RefereeRequestTests(TestCase):
    def setUp(self):
        self.candidate = make_user('PHARMACIST', first_name='Candidate', last_name='Example', is_otp_verified=True)
        self.referee = make_user('OTHER_STAFF', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.candidate, referee1_name='Referee Example',
            referee1_email=self.referee.email, referee1_relation='manager', referee1_workplace='Test pharmacy',
            referee1_last_sent=timezone.now())
        self.request = issue_request(self.profile, 1)
        self.token = request_token(self.request)

    def url(self, token=None, reject=False):
        return BASE + ('onboarding/referee-reject/' if reject else 'onboarding/submit-reference/') + str(token or self.token) + '/'

    def test_email_context_is_server_authorized_and_query_text_cannot_supply_identity(self):
        response = client_for().get(self.url() + '?candidate_name=Forged&position_applied_for=Forged')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {'state': 'OPEN', 'candidate_name': 'Candidate Example',
            'position_applied_for': 'Pharmacist', 'referee_name': 'Referee Example'})
        self.assertEqual(response['Cache-Control'], 'no-store')

    def test_app_request_requires_exact_current_verified_account(self):
        self.assertIn(client_for().get(self.url(self.request.pk)).status_code, [401, 403])
        self.assertEqual(client_for(self.candidate).get(self.url(self.request.pk)).status_code, 403)
        self.assertEqual(client_for(self.referee).get(self.url(self.request.pk)).status_code, 200)
        self.referee.is_otp_verified = False
        self.referee.save(update_fields=['is_otp_verified'])
        self.assertEqual(client_for(self.referee).get(self.url(self.request.pk)).status_code, 403)

    def test_changed_contact_revokes_both_paths_and_reissue_has_new_identity(self):
        self.profile.referee1_email = 'new-referee@example.test'
        self.profile.save(update_fields=['referee1_email'])
        self.assertEqual(client_for().get(self.url()).status_code, 403)
        self.assertEqual(client_for(self.referee).get(self.url(self.request.pk)).status_code, 403)
        fresh = issue_request(self.profile, 1)
        self.assertNotEqual(fresh.pk, self.request.pk)
        self.request.refresh_from_db()
        self.assertEqual(self.request.state, 'REVOKED')

    def test_expiry_and_closed_subject_deny_private_context(self):
        RefereeRequest.objects.filter(pk=self.request.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(client_for().get(self.url()).status_code, 403)
        RefereeRequest.objects.filter(pk=self.request.pk).update(expires_at=timezone.now() + timedelta(days=1))
        self.candidate.is_active = False
        self.candidate.save(update_fields=['is_active'])
        self.assertEqual(client_for().get(self.url()).status_code, 403)

    def test_submit_is_idempotent_and_decline_cannot_overwrite_confirmation(self):
        with patch('onboarding.referee_requests.cancel_referee_reminder'):
            first = client_for().post(self.url(), {'would_rehire': 'yes', 'referee_name': 'Referee Example'}, format='json')
            repeat = client_for(self.referee).post(self.url(self.request.pk), {'would_rehire': 'yes', 'referee_name': 'Referee Example'}, format='json')
            changed = client_for().post(self.url(), {'would_rehire': 'no'}, format='json')
            decline = client_for().post(self.url(reject=True), {}, format='json')
        self.assertEqual((first.status_code, repeat.status_code, changed.status_code, decline.status_code), (201, 200, 400, 200))
        self.assertEqual(decline.data['state'], 'SUBMITTED')
        self.profile.refresh_from_db()
        self.assertTrue(self.profile.referee1_confirmed)
        self.assertFalse(self.profile.referee1_rejected)
        self.assertEqual(RefereeResponse.objects.count(), 1)

    def test_decline_is_terminal_across_web_and_app(self):
        with patch('onboarding.referee_requests.cancel_referee_reminder') as cancel:
            first = client_for(self.referee).post(self.url(self.request.pk, reject=True), {}, format='json')
            again = client_for().post(self.url(reject=True), {}, format='json')
            submit = client_for().post(self.url(), {'would_rehire': 'yes'}, format='json')
        self.assertEqual((first.status_code, again.status_code, submit.status_code), (200, 200, 400))
        self.assertEqual(cancel.call_count, 1)
        self.assertFalse(RefereeResponse.objects.exists())

    def test_invalid_payload_cannot_consume_invitation(self):
        for body in [{}, {'would_rehire': ''}, {'would_rehire': 'maybe'}]:
            response = client_for().post(self.url(), body, format='json')
            self.assertEqual(response.status_code, 400)
        self.request.refresh_from_db()
        self.assertEqual(self.request.state, 'OPEN')

    def test_scoped_notification_uses_uuid_and_rechecks_at_actual_read_delivery(self):
        from onboarding.referee_requests import _notify
        with self.captureOnCommitCallbacks(execute=True), patch('notifications.alerts.deliver_created_notification'):
            _notify(self.request)
        event = AlertEvent.objects.get(event_key=f'referee:{self.request.pk}', user=self.referee)
        self.assertEqual(event.action_url, request_path(self.request))
        self.assertNotIn(self.token, event.action_url)
        self.assertTrue(authorize_alert_delivery(event))
        self.referee.email = 'changed-address@example.test'
        self.referee.save(update_fields=['email'])
        self.assertFalse(authorize_alert_delivery(event))

    def test_actual_signed_email_policy_blocks_replaced_or_erased_recipients(self):
        from onboarding.emails import send_referee_emails
        from onboarding.referee_delivery import deliver_current_referee_message
        with patch('onboarding.emails.async_task') as send, patch('onboarding.verification.reminders.schedule_referee_reminder'), self.captureOnCommitCallbacks(execute=True):
            send_referee_emails(self.profile)
        self.assertEqual(send.call_args.args, ('onboarding.tasks.deliver_referee_message', str(self.request.pk)))
        self.assertEqual(send.call_args.kwargs, {'reminder': False})
        with patch('onboarding.referee_delivery.send_email_now') as smtp:
            deliver_current_referee_message(str(self.request.pk))
        payload = smtp.call_args.kwargs
        self.assertNotIn('candidate_name=', payload['context']['confirm_url'])
        arguments = {key: payload[key] for key in ['template_name', 'recipient_list', 'context']}
        self.assertTrue(authorize_email_delivery(**arguments))
        self.profile.referee1_name = 'Changed nominee'
        self.profile.save(update_fields=['referee1_name'])
        self.assertFalse(authorize_email_delivery(**arguments))
        self.assertFalse(authorize_email_delivery(template_name=payload['template_name'],
            recipient_list=[self.referee.email], context={}))
        with patch('onboarding.referee_delivery.send_email_now') as smtp:
            deliver_current_referee_message(str(self.request.pk))
        smtp.assert_not_called()

    def test_decline_notifies_only_current_candidate_once(self):
        from onboarding.referee_delivery import deliver_current_referee_message
        with patch('onboarding.tasks.deliver_referee_message.delay') as queue, patch('notifications.alerts.deliver_created_notification'), patch('onboarding.referee_requests.cancel_referee_reminder'), self.captureOnCommitCallbacks(execute=True):
            first = client_for().post(self.url(reject=True), {}, format='json')
            again = client_for().post(self.url(reject=True), {}, format='json')
        self.assertEqual((first.status_code, again.status_code), (200, 200))
        queue.assert_called_once_with(str(self.request.pk), declined=True)
        event = AlertEvent.objects.get(event_key=f'referee-declined:{self.request.pk}')
        self.assertEqual(event.user_id, self.candidate.pk)
        with patch('onboarding.referee_delivery.send_email_now') as smtp:
            deliver_current_referee_message(str(self.request.pk), declined=True)
        self.assertEqual(smtp.call_args.kwargs['recipient_list'], [self.candidate.email])
        self.candidate.is_active = False
        self.candidate.save(update_fields=['is_active'])
        self.assertFalse(authorize_alert_delivery(event))
        with patch('onboarding.referee_delivery.send_email_now') as smtp:
            deliver_current_referee_message(str(self.request.pk), declined=True)
        smtp.assert_not_called()

    def test_resend_rechecks_existing_recipient_and_reissues_changed_binding(self):
        from rest_framework.exceptions import ValidationError
        self.referee.is_active = False
        self.referee.save(update_fields=['is_active'])
        with self.assertRaises(ValidationError):
            issue_request(self.profile, 1)
        self.referee.is_active = True
        self.referee.email = 'moved-recipient@example.test'
        self.referee.save(update_fields=['is_active', 'email'])
        replacement = issue_request(self.profile, 1)
        self.assertNotEqual(replacement.pk, self.request.pk)
        self.assertIsNone(replacement.referee_id)
        self.request.refresh_from_db()
        self.assertEqual(self.request.state, 'REVOKED')

    def test_different_nominee_after_negative_reference_receives_fresh_request(self):
        from onboarding.services.referees import apply_referees_tab
        with patch('onboarding.referee_requests.cancel_referee_reminder'):
            response = client_for().post(self.url(), {'would_rehire': 'no', 'additional_comments': 'Previous private narrative'}, format='json')
        self.assertEqual(response.status_code, 201)
        self.profile.refresh_from_db()
        apply_referees_tab(self.profile, {'referee1_email': 'another@example.test'}, False)
        fresh = issue_request(self.profile, 1)
        self.assertNotEqual(fresh.pk, self.request.pk)
        self.assertFalse(RefereeResponse.objects.exists())
        with patch('onboarding.referee_requests.cancel_referee_reminder'):
            response = client_for().post(self.url(request_token(fresh)), {'would_rehire': 'yes'}, format='json')
        self.assertEqual(response.status_code, 201)

    def test_erasure_redacts_unclaimed_email_invitation(self):
        from onboarding.services.referees import erase_account_reference_requests
        RefereeRequest.objects.filter(pk=self.request.pk).update(referee=None)
        erase_account_reference_requests(self.referee)
        self.request.refresh_from_db()
        self.assertEqual((self.request.state, self.request.recipient_email), ('REVOKED', ''))

    def test_legacy_capability_cannot_bypass_new_request_identity(self):
        legacy = TimestampSigner().sign(f'pharmacistonboarding:{self.profile.pk}:1')
        self.assertEqual(client_for().get(self.url(legacy)).status_code, 403)
        malformed = TimestampSigner().sign('not-a-profile:1:1')
        self.assertEqual(client_for().get(self.url(malformed)).status_code, 403)

    def test_legacy_issued_request_remains_compatible_until_replaced(self):
        self.request.delete()
        legacy = TimestampSigner().sign(f'pharmacistonboarding:{self.profile.pk}:1')
        self.assertEqual(client_for().get(self.url(legacy)).status_code, 200)
        self.profile.referee1_last_sent = timezone.now() + timedelta(minutes=2)
        self.profile.save(update_fields=['referee1_last_sent'])
        self.assertEqual(client_for().get(self.url(legacy)).status_code, 403)

    def test_historical_response_without_request_receipt_is_not_an_idempotent_retry(self):
        self.request.delete()
        payload = {'would_rehire': 'yes', 'referee_name': 'Referee Example'}
        previous = RefereeResponse.objects.create(content_type=ContentType.objects.get_for_model(self.profile),
            object_id=self.profile.pk, referee_index=1, **payload)
        legacy = TimestampSigner().sign(f'pharmacistonboarding:{self.profile.pk}:1')
        for body in (payload, {**payload, 'would_rehire': 'no'}):
            with self.subTest(body=body), patch('onboarding.referee_requests.cancel_referee_reminder') as cancel:
                response = client_for().post(self.url(legacy), body, format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(response.data, {'detail': 'A reference has already been submitted for this candidate.'})
                cancel.assert_not_called()
        self.assertFalse(RefereeRequest.objects.exists())
        self.assertEqual(RefereeResponse.objects.count(), 1)
        previous.refresh_from_db()
        self.assertEqual(previous.would_rehire, 'yes')

    def test_open_request_cannot_acknowledge_a_prior_response_as_its_own_receipt(self):
        payload = {'would_rehire': 'yes', 'referee_name': 'Referee Example'}
        RefereeResponse.objects.create(content_type=ContentType.objects.get_for_model(self.profile),
            object_id=self.profile.pk, referee_index=1, **payload)
        with patch('onboarding.referee_requests.cancel_referee_reminder') as cancel:
            response = client_for().post(self.url(), payload, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data, {'detail': 'A reference has already been submitted for this candidate.'})
        cancel.assert_not_called()
        self.request.refresh_from_db()
        self.assertEqual(self.request.state, 'OPEN')
        self.assertIsNone(self.request.completed_at)
        self.assertEqual(RefereeResponse.objects.count(), 1)

    def test_legacy_submission_receipt_allows_only_the_identical_validated_response(self):
        self.request.delete()
        legacy = TimestampSigner().sign(f'pharmacistonboarding:{self.profile.pk}:1')
        payload = {'would_rehire': 'yes', 'referee_name': 'Referee Example', 'additional_comments': 'Original response'}
        with patch('onboarding.referee_requests.cancel_referee_reminder') as cancel:
            first = client_for().post(self.url(legacy), payload, format='json')
            repeat = client_for().post(self.url(legacy), payload, format='json')
            changed = client_for().post(self.url(legacy), {**payload, 'additional_comments': 'Changed response'}, format='json')
        self.assertEqual((first.status_code, repeat.status_code, changed.status_code), (201, 200, 400))
        self.assertEqual(changed.data, {'detail': 'This reference request has already been answered.'})
        cancel.assert_called_once()
        receipt = RefereeRequest.objects.get()
        self.assertEqual(receipt.state, 'SUBMITTED')
        self.assertIsNotNone(receipt.completed_at)
        self.assertEqual(RefereeResponse.objects.count(), 1)
        self.assertEqual(RefereeResponse.objects.get().additional_comments, 'Original response')

    def test_another_legacy_capability_cannot_replay_a_recorded_submission(self):
        self.request.delete()
        value = f'pharmacistonboarding:{self.profile.pk}:1'
        issued = time.time()
        with patch('django.core.signing.time.time', return_value=issued):
            legacy = TimestampSigner().sign(value)
        with patch('django.core.signing.time.time', return_value=issued + 2):
            different = TimestampSigner().sign(value)
        with patch('onboarding.referee_requests.cancel_referee_reminder') as cancel:
            first = client_for().post(self.url(legacy), {'would_rehire': 'yes'}, format='json')
            other = client_for().post(self.url(different), {'would_rehire': 'yes'}, format='json')
        self.assertEqual((first.status_code, other.status_code), (201, 403))
        cancel.assert_called_once()
        self.assertEqual(RefereeRequest.objects.count(), 1)
        self.assertEqual(RefereeResponse.objects.count(), 1)

    def test_an_expired_legacy_receipt_does_not_acknowledge_a_retry(self):
        self.request.delete()
        legacy = TimestampSigner().sign(f'pharmacistonboarding:{self.profile.pk}:1')
        with patch('onboarding.referee_requests.cancel_referee_reminder') as cancel:
            first = client_for().post(self.url(legacy), {'would_rehire': 'yes'}, format='json')
            self.assertEqual(first.status_code, 201, first.data)
            RefereeRequest.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
            repeat = client_for().post(self.url(legacy), {'would_rehire': 'yes'}, format='json')
        self.assertEqual(repeat.status_code, 403)
        cancel.assert_called_once()
        self.assertEqual(RefereeResponse.objects.count(), 1)

    def test_erasure_preserves_confirmation_and_allows_resubmission(self):
        from onboarding.services.referees import erase_account_reference_requests

        with patch('onboarding.referee_requests.cancel_referee_reminder'):
            response = client_for().post(self.url(), {'would_rehire': 'yes', 'additional_comments': 'Private referee statement'}, format='json')
        self.assertEqual(response.status_code, 201)
        erase_account_reference_requests(self.referee)
        self.request.refresh_from_db()
        self.assertEqual((self.request.state, self.request.recipient_email, self.request.referee_id), ('REVOKED', '', None))
        self.assertFalse(RefereeResponse.objects.exists())
        self.assertEqual(client_for().get(self.url()).status_code, 403)
        with (
            patch('onboarding.emails.async_task') as send,
            patch('onboarding.verification.reminders.schedule_referee_reminder') as schedule,
            self.captureOnCommitCallbacks(execute=True),
        ):
            response = client_for(self.candidate).patch(BASE + 'pharmacist/onboarding/me/', {
                'tab': 'referees', 'submitted_for_verification': True,
                'referee1_email': 'replacement@example.test',
                'referee2_name': 'Second Referee', 'referee2_email': 'second@example.test',
                'referee2_relation': 'manager', 'referee2_workplace': 'Other pharmacy',
            }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.profile.refresh_from_db()
        self.assertTrue(self.profile.referee1_confirmed)
        for field in ('name', 'email', 'relation', 'workplace', 'last_sent'):
            self.assertIsNone(getattr(self.profile, f'referee1_{field}'))
        requests = RefereeRequest.objects.filter(candidate=self.candidate)
        self.assertEqual(list(requests.filter(referee_index=1).values_list('pk', 'state')),
                         [(self.request.pk, 'REVOKED')])
        second_request = requests.get(referee_index=2, state='OPEN')
        self.assertEqual(second_request.recipient_email, 'second@example.test')
        send.assert_called_once_with('onboarding.tasks.deliver_referee_message', str(second_request.pk), reminder=False)
        schedule.assert_called_once_with('pharmacistonboarding', self.profile.pk, 2)
