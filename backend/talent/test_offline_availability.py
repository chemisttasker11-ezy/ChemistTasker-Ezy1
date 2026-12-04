"""M18 replay goes through the real API and canonical owner/availability validation."""
from datetime import timedelta, time
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_user
from talent.models import AvailabilityOfflineChange, UserAvailability

URL = BASE + 'user-availability/offline-change/'


class OfflineAvailabilityTests(TestCase):
    def setUp(self):
        self.user = make_user('PHARMACIST')
        self.other = make_user('OTHER_STAFF')
        self.client = client_for(self.user)
        self.day = timezone.localdate() + timedelta(days=4)

    def payload(self, **extra):
        return {'request_id': str(uuid4()), 'observed_at': timezone.now().isoformat(),
                'operation': 'create', 'values': {
                    'date': str(self.day), 'start_time': '09:00', 'end_time': '17:00',
                    'is_all_day': False, 'is_recurring': False, 'recurring_days': [],
                    'notes': 'My available hours',
                }, **extra}

    def send(self, payload, actor=None):
        return (client_for(actor) if actor else self.client).post(URL, payload, format='json')

    def row(self):
        return UserAvailability.objects.create(user=self.user, date=self.day,
                                               start_time=time(9), end_time=time(17))

    def test_create_replays_same_receipt_after_unknown_response_and_row_deletion(self):
        payload = self.payload()
        first = self.send(payload)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data['request_id'], payload['request_id'])
        self.assertEqual(self.send(payload).data, first.data)
        self.assertEqual(UserAvailability.objects.count(), 1)
        self.assertNotIn('notes', str(AvailabilityOfflineChange.objects.get().result))
        UserAvailability.objects.all().delete()
        self.assertEqual(self.send(payload).data, first.data)
        self.assertFalse(UserAvailability.objects.exists())

    def test_key_is_scoped_to_account_but_operation_and_payload_are_immutable(self):
        payload = self.payload()
        original = self.send(payload)
        changed = {**payload, 'values': {**payload['values'], 'notes': 'Changed'}}
        self.assertEqual(self.send(changed).status_code, 409)
        second_account = self.send(payload, self.other)
        self.assertEqual(second_account.status_code, 200, second_account.data)
        self.assertNotEqual(original.data['id'], second_account.data['id'])
        self.assertEqual(AvailabilityOfflineChange.objects.count(), 2)

    def test_update_and_delete_require_exact_current_version_and_never_overwrite_newer_work(self):
        row = self.row()
        stale = row.updated_at.isoformat()
        live = self.client.patch(BASE + f'user-availability/{row.pk}/', {'notes': 'Newer online note'}, format='json')
        self.assertEqual(live.status_code, 200)
        self.assertIn('updated_at', live.data)
        for operation in ('update', 'delete'):
            payload = self.payload(operation=operation, id=row.pk, expected_updated_at=stale)
            payload.pop('values')
            if operation == 'update':
                payload['values'] = {'notes': 'Old offline note'}
            self.assertEqual(self.send(payload).status_code, 409)
        row.refresh_from_db()
        self.assertEqual(row.notes, 'Newer online note')
        self.assertFalse(AvailabilityOfflineChange.objects.exists())
        update = self.payload(operation='update', id=row.pk, expected_updated_at=row.updated_at.isoformat(),
                              values={'notes': 'Reviewed draft'})
        applied = self.send(update)
        self.assertEqual(applied.status_code, 200, applied.data)
        self.assertEqual(self.send(update).data, applied.data)
        row.refresh_from_db()
        delete = self.payload(operation='delete', id=row.pk, expected_updated_at=row.updated_at.isoformat())
        delete.pop('values')
        removed = self.send(delete)
        self.assertEqual(removed.status_code, 200, removed.data)
        self.assertEqual(self.send(delete).data, removed.data)
        self.assertFalse(UserAvailability.objects.exists())

    def test_foreign_and_missing_targets_and_unsigned_requests_fail_closed(self):
        row = self.row()
        for operation in ('update', 'delete'):
            payload = self.payload(operation=operation, id=row.pk, expected_updated_at=row.updated_at.isoformat())
            payload.pop('values')
            if operation == 'update':
                payload['values'] = {'notes': 'foreign'}
            self.assertEqual(self.send(payload, self.other).status_code, 404)
        self.assertEqual(client_for().post(URL, self.payload(), format='json').status_code, 401)
        self.assertFalse(AvailabilityOfflineChange.objects.exists())

    def test_expired_future_invalid_times_past_dates_and_unapproved_mutations_do_not_queue_on_server(self):
        invalid = [self.payload(observed_at=(timezone.now() - timedelta(days=15)).isoformat()),
                   self.payload(observed_at=timezone.now().replace(tzinfo=None).isoformat()),
                   self.payload(observed_at=(timezone.now() + timedelta(minutes=10)).isoformat()),
                   self.payload(operation='apply'), self.payload(user_id=self.other.pk),
                   self.payload(operation='update', id=1, values={'notes': 'missing version'})]
        for values in ({'date': str(self.day), 'start_time': '22:00', 'end_time': '06:00'},
                       {'date': str(self.day - timedelta(days=10)), 'start_time': '09:00', 'end_time': '17:00'},
                       {'user': self.other.pk}, {'payment_status': 'paid'}):
            invalid.append(self.payload(values=values))
        for payload in invalid:
            self.assertIn(self.send(payload).status_code, (400, 409), payload)
        self.assertFalse(UserAvailability.objects.exists())
        self.assertFalse(AvailabilityOfflineChange.objects.exists())

    def test_failed_receipt_rolls_back_mutation_and_retry_is_safe(self):
        payload = self.payload()
        with patch.object(AvailabilityOfflineChange.objects, 'create', side_effect=RuntimeError('receipt write failed')):
            with self.assertRaises(RuntimeError):
                self.send(payload)
        self.assertFalse(UserAvailability.objects.exists())
        self.assertEqual(self.send(payload).status_code, 200)

    def test_past_create_and_date_move_keep_explicit_conflict_and_do_not_change_state(self):
        past = str(timezone.localdate() - timedelta(days=1))
        create = self.payload()
        create['values']['date'] = past
        rejected = self.send(create)
        self.assertEqual(rejected.status_code, 409, rejected.data)
        self.assertEqual(rejected.data['code'], 'AVAILABILITY_DATE_PASSED')
        self.assertFalse(UserAvailability.objects.exists())
        row = self.row()
        original_date, original_version = row.date, row.updated_at
        update = self.payload(operation='update', id=row.pk,
                              expected_updated_at=row.updated_at.isoformat(), values={'date': past})
        rejected = self.send(update)
        self.assertEqual(rejected.status_code, 409, rejected.data)
        self.assertEqual(rejected.data['code'], 'AVAILABILITY_DATE_PASSED')
        row.refresh_from_db()
        self.assertEqual((row.date, row.updated_at), (original_date, original_version))
        self.assertFalse(AvailabilityOfflineChange.objects.exists())

    def test_saved_receipt_replays_after_its_schedule_and_replay_window_have_passed(self):
        payload = self.payload()
        first = self.send(payload)
        self.assertEqual(first.status_code, 200, first.data)
        later = timezone.now() + timedelta(days=20)
        with patch('django.utils.timezone.now', return_value=later):
            replay = self.send(payload)
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data, first.data)
        self.assertEqual(UserAvailability.objects.count(), 1)
        self.assertEqual(AvailabilityOfflineChange.objects.count(), 1)

    def test_owner_can_delete_historical_row_and_replay_without_foreign_access(self):
        row = self.row()
        row.date = timezone.localdate() - timedelta(days=20)
        row.save(update_fields=['date', 'updated_at'])
        payload = self.payload(operation='delete', id=row.pk,
                               expected_updated_at=row.updated_at.isoformat())
        payload.pop('values')
        self.assertEqual(self.send(payload, self.other).status_code, 404)
        first = self.send(payload)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(self.send(payload).data, first.data)
        self.assertFalse(UserAvailability.objects.filter(pk=row.pk).exists())
        self.assertEqual(AvailabilityOfflineChange.objects.count(), 1)

    def test_private_availability_and_offline_responses_disable_caching_including_errors(self):
        responses = [self.send(self.payload()), self.client.get(BASE + 'user-availability/'),
                     self.send({}), client_for().post(URL, self.payload(), format='json')]
        self.assertEqual([response.status_code for response in responses], [200, 200, 400, 401])
        for response in responses:
            self.assertEqual(response['Cache-Control'], 'private, no-store')
            self.assertTrue({'authorization', 'cookie'} <= {part.strip().lower() for part in response['Vary'].split(',')})
