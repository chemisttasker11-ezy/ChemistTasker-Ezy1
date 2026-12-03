from unittest.mock import patch
from django.test import TestCase
from client_profile.characterization_support import client_for, make_user
from notifications.alerts import emit_alert, deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification


class AlertFoundationTests(TestCase):
    def setUp(self):
        self.user = make_user('PHARMACIST')
        self.client = client_for(self.user)

    def test_deduplication_and_mandatory_bypass(self):
        AlertPreference.objects.create(user=self.user, category='confirmations', app_enabled=False, email_enabled=False)
        with self.captureOnCommitCallbacks(execute=False):
            for _ in range(2):
                emit_alert(event_key='payment:123', kind='booking_confirmed', recipient_ids=[self.user.pk])
        self.assertEqual(AlertEvent.objects.count(), 1)
        event = AlertEvent.objects.get()
        self.assertIsNotNone(event.notification)
        self.assertEqual(event.email_status, 'pending')
        self.assertTrue(event.notification.payload['important'])
        self.assertNotIn('123', event.notification.body)

    def test_optional_channels_respect_preference(self):
        AlertPreference.objects.create(user=self.user, category='offers', app_enabled=False, email_enabled=False)
        emit_alert(event_key='offer:1', kind='offer_declined', recipient_ids=[self.user.pk])
        event = AlertEvent.objects.get()
        self.assertIsNone(event.notification)
        self.assertEqual(event.email_status, 'skipped')

    def test_notice_overrides_are_per_channel_and_can_return_to_the_category_default(self):
        url = '/api/v1/alert-preferences/'
        self.assertEqual(self.client.patch(url, {
            'category': 'offers', 'app_enabled': False, 'email_enabled': False,
        }, format='json').status_code, 200)
        for channel in ('app_enabled', 'email_enabled'):
            saved = self.client.patch(url, {'kind': 'offer_declined', channel: True}, format='json')
            self.assertEqual(saved.status_code, 200, saved.data)
        self.assertEqual(saved.data['events']['offer_declined']['channels'], {'app_enabled': True, 'email_enabled': True})
        self.assertEqual(saved.data['events']['offer_expired']['channels'], {'app_enabled': None, 'email_enabled': None})
        self.assertEqual(saved.data['categories']['offers'], {'app_enabled': False, 'email_enabled': False})
        other = client_for(make_user('PHARMACIST')).get(url)
        self.assertEqual(other.data['events']['offer_declined']['channels'], {'app_enabled': None, 'email_enabled': None})

        for kind in ('offer_declined', 'offer_expired'):
            emit_alert(event_key=kind, kind=kind, recipient_ids=[self.user.pk])
        opted_in = AlertEvent.objects.get(event_key='offer_declined')
        inherited = AlertEvent.objects.get(event_key='offer_expired')
        self.assertIsNotNone(opted_in.notification_id)
        self.assertEqual(opted_in.email_status, 'pending')
        self.assertIsNone(inherited.notification_id)
        self.assertEqual(inherited.email_status, 'skipped')

        reset = self.client.patch(url, {'kind': 'offer_declined', 'app_enabled': None}, format='json')
        self.assertEqual(reset.status_code, 200, reset.data)
        self.assertEqual(reset.data['events']['offer_declined']['channels'], {'app_enabled': None, 'email_enabled': True})
        emit_alert(event_key='reset', kind='offer_declined', recipient_ids=[self.user.pk])
        event = AlertEvent.objects.get(event_key='reset')
        self.assertIsNone(event.notification_id)
        self.assertEqual(event.email_status, 'pending')

    def test_queued_email_rechecks_the_notice_override_without_changing_sibling_or_reviving_a_skip(self):
        url = '/api/v1/alert-preferences/'
        for kind in ('offer_declined', 'offer_expired'):
            emit_alert(event_key=kind, kind=kind, recipient_ids=[self.user.pk])
        disabled = self.client.patch(url, {'kind': 'offer_declined', 'email_enabled': False}, format='json')
        self.assertEqual(disabled.status_code, 200, disabled.data)
        declined = AlertEvent.objects.get(kind='offer_declined')
        expired = AlertEvent.objects.get(kind='offer_expired')
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(declined.pk)
            self.assertEqual(self.client.patch(url, {'kind': 'offer_declined', 'email_enabled': True},
                                               format='json').status_code, 200)
            deliver_alert_email(declined.pk)
            deliver_alert_email(expired.pk)
        declined.refresh_from_db()
        expired.refresh_from_db()
        self.assertEqual((declined.email_status, expired.email_status), ('skipped', 'sent'))
        send.assert_called_once()

    def test_reserved_channels_and_mixed_preference_targets_are_rejected(self):
        url = '/api/v1/alert-preferences/'
        before = self.client.get(url).data['events']
        self.assertEqual(before['hub_tag']['channels'], {'email_enabled': None})
        self.assertEqual(before['public_shift_availability_match']['channels'], {'email_enabled': None})
        self.assertNotIn('booking_confirmed', before)
        self.assertNotIn('rating_received', before)
        for payload in (
            {'kind': 'booking_confirmed', 'email_enabled': False},
            {'kind': 'rating_received', 'app_enabled': False},
            {'kind': 'hub_tag', 'app_enabled': False},
            {'kind': 'public_shift_availability_match', 'app_enabled': True},
            {'kind': ['offer_declined'], 'email_enabled': True},
            {'kind': 'offer_declined', 'email_enabled': 'false'},
            {'kind': 'offer_declined', 'category': 'offers', 'email_enabled': True},
        ):
            with self.subTest(payload=payload):
                self.assertEqual(self.client.patch(url, payload, format='json').status_code, 400)
        self.assertFalse(AlertPreference.objects.filter(user=self.user).exists())
        update = self.client.patch(url, {'kind': 'public_shift_availability_match', 'email_enabled': False}, format='json')
        self.assertEqual(update.status_code, 200, update.data)
        self.assertEqual(update.data['events']['public_shift_availability_match']['channels'], {'email_enabled': False})
        self.assertEqual(update.data['events']['offer_expired']['channels'], {'app_enabled': None, 'email_enabled': None})

    def test_pills_return_is_durable_app_only_even_if_a_legacy_email_row_is_pending(self):
        with self.captureOnCommitCallbacks(execute=True), patch('notifications.alerts.queue_alert_email') as queue:
            emit_alert(event_key='pill-return:91', kind='pill_booking_returned',
                       recipient_ids=[self.user.pk], action_url='/dashboard/pharmacist/pills')
        event = AlertEvent.objects.get()
        self.assertIsNotNone(event.notification_id)
        self.assertTrue(event.notification.payload['important'])
        self.assertEqual(event.email_status, 'skipped')
        queue.assert_not_called()
        AlertEvent.objects.filter(pk=event.pk).update(email_status='pending')
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        send.assert_not_called()

    def test_talent_email_link_survives_app_preference_opt_out(self):
        from django.test import override_settings
        AlertPreference.objects.create(user=self.user, category='reminders', app_enabled=False, email_enabled=True)
        path = '/dashboard/pharmacist/interests?pitch=1'
        emit_alert(event_key='talent:1:renew:2026-12-01', kind='talent_renewal_due',
                   recipient_ids=[self.user.pk], action_url=path)
        event = AlertEvent.objects.get()
        self.assertIsNone(event.notification)
        self.assertEqual(event.action_url, path)
        with override_settings(FRONTEND_BASE_URL='https://example.test'), patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
        self.assertIn('https://example.test' + path, send.call_args.args[1])
        self.assertNotIn('talent:1', send.call_args.args[1])

    def test_queued_optional_email_respects_current_preference_and_is_not_revived(self):
        emit_alert(event_key='late-pref:1', kind='offer_declined', recipient_ids=[self.user.pk])
        event = AlertEvent.objects.get()
        preference = AlertPreference.objects.create(user=self.user, category='offers', email_enabled=False)
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
            preference.email_enabled = True
            preference.save(update_fields=['email_enabled'])
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        send.assert_not_called()

    def test_queued_mandatory_email_ignores_optional_preference_but_not_deactivation(self):
        emit_alert(event_key='money:1', kind='booking_confirmed', recipient_ids=[self.user.pk])
        emit_alert(event_key='money:2', kind='booking_confirmed', recipient_ids=[self.user.pk])
        AlertPreference.objects.create(user=self.user, category='confirmations', email_enabled=False)
        first, second = AlertEvent.objects.order_by('pk')
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(first.pk)
            self.user.is_active = False
            self.user.save(update_fields=['is_active'])
            deliver_alert_email(second.pk)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((first.email_status, second.email_status), ('sent', 'skipped'))
        send.assert_called_once()

    def test_invalid_action_paths_cannot_be_persisted_to_any_channel(self):
        for path in ('//example.test', '/\\\\example.test', '/\t/example.test',
                     '/\x00example.test', '/\x7fexample.test', '/a b', '/' + 'x' * 512):
            with self.subTest(path=path), self.assertRaises(ValueError):
                emit_alert(event_key='bad-link', kind='booking_confirmed',
                           recipient_ids=[self.user.pk], action_url=path)
        self.assertFalse(AlertEvent.objects.exists())
        self.assertFalse(Notification.objects.exists())

    def test_uncertain_email_is_not_resent(self):
        emit_alert(event_key='offer:2', kind='offer_declined', recipient_ids=[self.user.pk])
        event = AlertEvent.objects.get()
        with patch('notifications.alerts.send_mail', side_effect=TimeoutError) as send:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'uncertain')
        self.assertEqual(send.call_count, 1)

    def test_alert_mark_all_does_not_mark_chat(self):
        chat = Notification.objects.create(user=self.user, type=Notification.Type.MESSAGE, title='Chat')
        alert = Notification.objects.create(user=self.user, type=Notification.Type.ALERT, title='Alert')
        listing = self.client.get('/api/v1/alerts/')
        self.assertEqual([r['id'] for r in listing.data['results']], [alert.pk])
        self.assertEqual(self.client.post('/api/v1/alerts/mark-read/', {}, format='json').status_code, 200)
        chat.refresh_from_db()
        alert.refresh_from_db()
        self.assertIsNone(chat.read_at)
        self.assertIsNotNone(alert.read_at)
        self.assertEqual(client_for().get('/api/v1/alerts/').status_code, 401)


    def test_queue_failure_does_not_undo_committed_event_or_send_email(self):
        with patch('notifications.alerts.queue_alert_email', side_effect=RuntimeError), patch('notifications.alerts.send_mail') as send:
            with self.captureOnCommitCallbacks(execute=True):
                emit_alert(event_key='queue:1', kind='offer_declined', recipient_ids=[self.user.pk])
        self.assertEqual(AlertEvent.objects.get(event_key='queue:1').email_status, 'pending')
        send.assert_not_called()

    def test_priority_and_legacy_chat_payload_exclusion(self):
        normal = Notification.objects.create(user=self.user, title='Normal')
        important = Notification.objects.create(user=self.user, title='Important', payload={'important': True})
        chat = Notification.objects.create(user=self.user, title='Chat', payload={'room_id': 7})
        response = self.client.get('/api/v1/alerts/')
        self.assertEqual([row['id'] for row in response.data['results']], [important.pk, normal.pk])
        self.client.post('/api/v1/alerts/mark-read/', {}, format='json')
        chat.refresh_from_db()
        self.assertIsNone(chat.read_at)

    def test_empty_ids_does_not_mark_anything(self):
        alert = Notification.objects.create(user=self.user, type=Notification.Type.ALERT, title='Alert')
        response = self.client.post('/api/v1/alerts/mark-read/', {'ids': []}, format='json')
        self.assertEqual(response.data['marked'], 0)
        alert.refresh_from_db()
        self.assertIsNone(alert.read_at)

    def test_catalogue_financial_alert_retains_private_inbox_and_email_amount_not_expo_preview(self):
        from users.models import DeviceToken

        DeviceToken.objects.create(user=self.user, platform='android', token='ExponentPushToken[synthetic-money]')
        AlertPreference.objects.create(user=self.user, category='money', app_enabled=False, email_enabled=False)
        amount = 'A$876.54'
        path = '/dashboard/alerts'
        with (
            patch('notifications.alerts.resolve_alert_content', return_value=f'Refund recorded: {amount}'),
            patch('notifications.alerts.queue_alert_email', side_effect=deliver_alert_email),
            patch('notifications.alerts.authorize_alert_delivery', return_value=True),
            patch('notifications.services.authorize_alert_delivery', return_value=True),
            patch('notifications.alerts.send_mail', return_value=1) as smtp,
            patch('notifications.services.requests.post') as expo,
            self.captureOnCommitCallbacks(execute=True),
        ):
            expo.return_value.status_code = 200
            expo.return_value.json.return_value = {'data': [{'status': 'ok'}]}
            emit_alert(event_key='synthetic:refund:1', kind='platform_refund_recorded',
                       recipient_ids=[self.user.pk], action_url=path)
        event = AlertEvent.objects.get()
        self.assertEqual(event.email_status, 'sent')
        self.assertIn(amount, event.notification.body)
        self.assertIn(amount, smtp.call_args.args[1])
        self.assertEqual(expo.call_count, 1)
        message = expo.call_args.kwargs['json'][0]
        self.assertNotIn(amount, str(message))
        self.assertEqual(message['data'], {
            'kind': 'platform_refund_recorded', 'category': 'money', 'important': True,
            'notification_id': event.notification_id, 'action_url': path,
        })
