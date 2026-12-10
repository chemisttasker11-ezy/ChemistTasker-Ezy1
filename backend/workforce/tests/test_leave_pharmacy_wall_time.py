from datetime import datetime, timezone
from unittest.mock import patch

from django.test import TestCase

from client_profile.characterization_support import client_for
from workforce.models import WorkforceLeaveRequest
from workforce.tests.test_leave_pay_treatment import LeaveTreatmentFixture


class PharmacyLocalLeaveContracts(LeaveTreatmentFixture, TestCase):
    def post(self, start='2030-01-07T11:00', end='2030-01-07T13:00', **extra):
        with patch('workforce.leave_service.async_task'):
            return client_for(self.worker).post('/api/v1/workforce/leave/', {
                'membership_id': self.member.pk, 'leave_type': 'UNPAID',
                'pharmacy_local_start': start, 'pharmacy_local_end': end, **extra,
            }, format='json')

    def test_equal_wall_times_use_membership_pharmacy_zone(self):
        for site_zone, start_hour in (('Australia/Melbourne', 0), ('Australia/Brisbane', 1)):
            self.pharmacy.timezone = site_zone
            self.pharmacy.save(update_fields=['timezone'])
            response = self.post()
            self.assertEqual(response.status_code, 201, response.content)
            row = WorkforceLeaveRequest.objects.get(pk=response.data['id'])
            self.assertEqual(row.start_at, datetime(2030, 1, 7, start_hour, tzinfo=timezone.utc))
            self.assertEqual(row.end_at, datetime(2030, 1, 7, start_hour + 2, tzinfo=timezone.utc))
            self.assertEqual(response.data['timezone'], site_zone)

    def test_rejects_nonexistent_repeated_and_invalid_wall_times(self):
        self.pharmacy.timezone = 'Australia/Melbourne'
        self.pharmacy.save(update_fields=['timezone'])
        for start, end in (
            ('2026-10-04T02:30', '2026-10-04T04:00'),
            ('2026-04-05T02:30', '2026-04-05T04:00'),
            ('2030-02-29T11:00', '2030-03-01T13:00'),
            ('2030-01-07T11:00+08:00', '2030-01-07T13:00'),
            ('2030-01-07T13:00', '2030-01-07T11:00'),
        ):
            self.assertEqual(self.post(start, end).status_code, 400)
        self.assertFalse(WorkforceLeaveRequest.objects.exists())

    def test_rejects_mixed_formats_and_missing_zone(self):
        mixed = self.post(start_at='2030-01-07T11:00:00Z')
        self.assertEqual(mixed.status_code, 400)
        self.pharmacy.timezone = ''
        self.pharmacy.state = ''
        self.pharmacy.postcode = ''
        self.pharmacy.save(update_fields=['timezone', 'state', 'postcode'])
        refused = self.post()
        self.assertEqual(refused.status_code, 400)
        self.assertIn('time zone is not available', str(refused.data))
        self.assertFalse(WorkforceLeaveRequest.objects.exists())

    def test_legacy_clients_can_still_submit_absolute_instants(self):
        with patch('workforce.leave_service.async_task'):
            response = client_for(self.worker).post('/api/v1/workforce/leave/', {
                'membership_id': self.member.pk, 'leave_type': 'UNPAID',
                'start_at': '2030-01-07T01:00:00Z', 'end_at': '2030-01-07T03:00:00Z',
            }, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(WorkforceLeaveRequest.objects.get(pk=response.data['id']).start_at,
                         datetime(2030, 1, 7, 1, tzinfo=timezone.utc))
