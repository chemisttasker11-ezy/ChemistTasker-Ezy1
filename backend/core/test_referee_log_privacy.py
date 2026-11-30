"""Configured request logs hide referee capabilities without changing live routes."""
from contextlib import contextmanager
from datetime import timedelta
from io import StringIO
import logging
from unittest.mock import patch
from urllib.parse import quote
from uuid import uuid4

from django.core.signing import TimestampSigner
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_user
from onboarding.models import PharmacistOnboarding, RefereeResponse
from onboarding.referee_requests import issue_request, request_token


@contextmanager
def configured_console():
    # Exercise the application's real configured handler/formatter, rather than
    # replacing it with assertLogs (which would bypass the redaction boundary).
    handler = next(handler for handler in logging.getLogger('django').handlers
                   if handler.name == 'console')
    output = StringIO()
    with patch.object(handler, 'stream', output):
        yield output


class RefereeLogFormattingTests(SimpleTestCase):
    def test_current_and_legacy_signed_paths_are_redacted_in_all_route_shapes(self):
        tokens = [TimestampSigner(salt='onboarding.referee-request.v1').sign(str(uuid4())),
                  TimestampSigner().sign('pharmacistonboarding:17:1'), str(uuid4())]
        prefixes = [BASE + 'onboarding/submit-reference/', BASE + 'onboarding/referee-reject/',
                    'https://example.test/referee/questionnaire/',
                    'https://example.test/onboarding/referee-reject/']
        for token in tokens:
            for prefix in prefixes:
                for value in (token, quote(token, safe='')):
                    with self.subTest(prefix=prefix, token_type='encoded' if value != token else 'raw'):
                        with configured_console() as output:
                            logging.getLogger('django.request').warning('Forbidden: %s', prefix + value + '/')
                        self.assertNotIn(value, output.getvalue())
                        self.assertIn(prefix + '[REDACTED]/', output.getvalue())
                        self.assertIn('Forbidden', output.getvalue())

    def test_server_request_line_redacts_capability_and_query_tail(self):
        path = BASE + 'onboarding/submit-reference/private-signed-capability/?token=private-query-capability'
        with configured_console() as output:
            logging.getLogger('django.server').warning('"%s" %s %s', 'POST ' + path + ' HTTP/1.1', 403, 123)
        self.assertNotIn('private-signed-capability', output.getvalue())
        self.assertNotIn('private-query-capability', output.getvalue())
        self.assertIn('POST ' + BASE + 'onboarding/submit-reference/[REDACTED]/ HTTP/1.1', output.getvalue())
        self.assertIn('403 123', output.getvalue())

    def test_exception_and_stack_rendering_cannot_reintroduce_the_path_token(self):
        path = BASE + 'onboarding/referee-reject/private-exception-capability/'
        with configured_console() as output:
            logging.getLogger('django.request').error('Failed request %s', path,
                exc_info=(RuntimeError, RuntimeError(path), None), stack_info=True)
        self.assertNotIn('private-exception-capability', output.getvalue())
        self.assertIn('RuntimeError', output.getvalue())
        self.assertIn('Stack (most recent call last)', output.getvalue())

    def test_mapping_arguments_are_scrubbed_without_mutating_the_record(self):
        path = '/referee/questionnaire/private-mapping-capability'
        request = object()
        record = logging.LogRecord('django.request', logging.WARNING, __file__, 1,
            'Rejected %(path)s with %(status)s', ({'path': path, 'status': 403},), None)
        record.request = request
        with configured_console() as output:
            logging.getLogger('django.request').handle(record)
        self.assertNotIn('private-mapping-capability', output.getvalue())
        self.assertIn('[REDACTED] with 403', output.getvalue())
        self.assertEqual(record.args, {'path': path, 'status': 403})
        self.assertIs(record.request, request)

    def test_unrelated_diagnostic_paths_and_statuses_remain_readable(self):
        with configured_console() as output:
            logging.getLogger('django.request').warning('Not Found: %s (status %s)',
                BASE + 'pharmacies/42/', 404)
        self.assertIn('Not Found: ' + BASE + 'pharmacies/42/ (status 404)', output.getvalue())
        self.assertNotIn('[REDACTED]', output.getvalue())


class RefereeRequestLogPrivacyTests(TestCase):
    def setUp(self):
        self.candidate = make_user('PHARMACIST', first_name='Candidate', last_name='Example')
        self.referee = make_user('OTHER_STAFF', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.candidate,
            referee1_name='Referee Example', referee1_email=self.referee.email,
            referee1_relation='manager', referee1_workplace='Test pharmacy', referee1_last_sent=timezone.now())
        self.invitation = issue_request(self.profile, 1)
        self.token = request_token(self.invitation)

    def path(self, *, token=None, reject=False):
        route = 'referee-reject' if reject else 'submit-reference'
        return BASE + f'onboarding/{route}/{token or self.token}/'

    def test_actual_denied_signed_and_uuid_requests_never_log_the_capability(self):
        self.invitation.expires_at = timezone.now() - timedelta(seconds=1)
        self.invitation.save(update_fields=['expires_at'])
        for token in (self.token, str(self.invitation.pk)):
            for reject in (False, True):
                path = self.path(token=token, reject=reject)
                with self.subTest(reject=reject, signed=token == self.token), configured_console() as output:
                    response = client_for(self.referee).post(path, {'would_rehire': 'yes'}, format='json')
                self.assertEqual(response.status_code, 403, response.data)
                self.assertNotIn(token, output.getvalue())
                self.assertIn('[REDACTED]', output.getvalue())
                self.assertEqual(response.wsgi_request.path, path)
                self.assertEqual(response.wsgi_request.resolver_match.kwargs['token'], token)

    def test_actual_payload_refusal_still_returns_400_and_hides_signed_path(self):
        path = self.path()
        with configured_console() as output:
            response = client_for().post(path, {}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertNotIn(self.token, output.getvalue())
        self.assertIn('Bad Request', output.getvalue())
        self.assertIn('[REDACTED]', output.getvalue())
        self.assertEqual(response.wsgi_request.resolver_match.kwargs['token'], self.token)
        self.assertFalse(RefereeResponse.objects.exists())

    def test_signed_and_authenticated_uuid_read_and_completion_remain_usable(self):
        signed = client_for().get(self.path())
        account = client_for(self.referee).get(self.path(token=str(self.invitation.pk)))
        self.assertEqual((signed.status_code, account.status_code), (200, 200))
        self.assertEqual(signed.data, account.data)
        self.assertEqual(signed.data['candidate_name'], 'Candidate Example')
        with patch('onboarding.verification.reminders._reminder_redis'):
            completed = client_for().post(self.path(), {'would_rehire': 'yes'}, format='json')
        self.assertEqual(completed.status_code, 201, completed.data)
        self.assertEqual(completed.wsgi_request.resolver_match.kwargs['token'], self.token)
        self.assertEqual(RefereeResponse.objects.count(), 1)
