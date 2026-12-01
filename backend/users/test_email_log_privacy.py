"""Real email preparation keeps private payloads out of persistent application logs."""
from django.test import SimpleTestCase
from users.tasks import prepare_email_message


class EmailPreparationPrivacyTests(SimpleTestCase):
    def test_identity_and_capability_remain_in_email_but_never_enter_logs(self):
        private_name = 'Private Candidate Log Probe'
        private_email = 'private-recipient-log-probe@example.test'
        private_token = 'private-capability-log-probe'
        with self.assertLogs('users.tasks', level='DEBUG') as captured:
            message = prepare_email_message(
                subject=f'Reference request for {private_name}', recipient_list=[private_email],
                template_name='emails/referee_request.html', text_template='emails/referee_request.txt',
                context={'candidate_name': private_name, 'referee_name': 'Recipient',
                    'confirm_url': f'https://example.test/referee/{private_token}',
                    'reject_url': f'https://example.test/decline/{private_token}'})
        self.assertEqual(message.to, [private_email])
        self.assertIn(private_name, message.subject)
        self.assertIn(private_token, message.body)
        output = '\n'.join(captured.output)
        for private_value in (private_name, private_email, private_token):
            self.assertNotIn(private_value, output)
        self.assertIn('emails/referee_request.html', output)
