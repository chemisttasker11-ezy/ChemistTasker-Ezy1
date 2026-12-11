from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, SimpleTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from memberships.models import Membership
from team_calendar.models import PharmacyTargetEntry
from team_calendar.targets import period_window


class TargetPeriodTests(SimpleTestCase):
    def test_boundaries(self):
        start = date(2028, 2, 23)
        for cadence, expected in [
            ('daily', (date(2028, 2, 29), date(2028, 2, 29))),
            ('weekly', (date(2028, 2, 28), date(2028, 3, 5))),
            ('monthly', (start, date(2028, 2, 29))),
        ]:
            row = SimpleNamespace(starts_on=start, ends_on=None, period=cadence, repeats=True)
            self.assertEqual(period_window(row, date(2028, 2, 29)), expected)
            self.assertIsNone(period_window(row, start.replace(day=22)))
            row.repeats = False
            self.assertIsNone(period_window(row, date(2028, 3, 1)))
        row = SimpleNamespace(starts_on=start, ends_on=date(2028, 3, 3), period='custom', repeats=False)
        self.assertEqual(period_window(row, row.ends_on), (start, row.ends_on))
        self.assertIsNone(period_window(row, date(2028, 3, 4)))


class TargetApiTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('KPI store')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker, self.member = make_staff_member(self.pharmacy, role='ASSISTANT')
        self.second, _ = make_staff_member(self.pharmacy, role='ASSISTANT')
        self.uninvolved, _ = make_staff_member(self.pharmacy, role='TECHNICIAN')
        self.other, self.other_pharmacy = make_owner_with_pharmacy('Another KPI store')
        self.manager, self.staff = client_for(self.owner), client_for(self.worker)
        self.base = f'/api/v1/calendar-targets/{self.pharmacy.pk}/'
        self.clock = patch('django.utils.timezone.now', return_value=datetime(2028, 2, 29, 14, 5, tzinfo=timezone.utc))
        self.now = self.clock.start()
        self.addCleanup(self.clock.stop)

    def create(self, **fields):
        return self.manager.post(self.base, {
            'title': 'Customer app sign-ups', 'preset': 'app-signups', 'unit': 'count',
            'period': 'daily', 'goal': '5', 'starts_on': '2028-03-01', 'repeats': True,
            'roles': ['ASSISTANT'], **fields,
        }, format='json')

    def test_only_involved_staff_see_kpis_and_own_history(self):
        row = self.create()
        self.assertEqual(row.status_code, 201, row.data)
        self.assertEqual(self.manager.get(self.base).data['today'], '2028-03-01')
        target_id = row.data['id']
        uri = f'{self.base}{target_id}/contributions/'
        self.assertFalse(client_for(self.uninvolved).get(self.base).data['items'])
        self.assertEqual(client_for(self.uninvolved).get(uri).status_code, 404)
        self.assertEqual(client_for(self.other).get(self.base).status_code, 403)
        self.assertEqual(self.staff.post(self.base, {}, format='json').status_code, 403)
        key = str(uuid4())
        for value, expected in [('2', 201), ('2', 200), ('3', 400)]:
            self.assertEqual(self.staff.post(uri, {'value': value, 'request_id': key, 'period_start': '2028-03-01'}, format='json').status_code, expected)
        second = client_for(self.second)
        added = second.post(uri, {'value': '4', 'request_id': str(uuid4()), 'period_start': '2028-03-01'}, format='json')
        self.assertEqual(added.status_code, 201, added.data)
        self.assertEqual(second.post(uri, {'value': '1.5', 'request_id': str(uuid4()), 'period_start': '2028-03-01'}, format='json').status_code, 400)
        staff_list = self.staff.get(self.base).data
        self.assertFalse(staff_list['presets'])
        self.assertEqual(Decimal(staff_list['items'][0]['total']), 6)
        self.assertEqual(Decimal(staff_list['items'][0]['mine']), 2)
        self.assertTrue(staff_list['items'][0]['can_record'])
        own_history = self.staff.get(uri).data['items']
        self.assertEqual(len(own_history), 1)
        self.assertIsNone(own_history[0]['actor'])
        void = f"{uri}{added.data['id']}/void/"
        self.assertEqual(self.staff.post(void, {}, format='json').status_code, 403)
        self.assertEqual(self.manager.post(void, {}, format='json').status_code, 200)
        self.assertEqual(self.manager.post(void, {}, format='json').status_code, 200)
        self.assertEqual(PharmacyTargetEntry.objects.count(), 2)
        self.assertIsNotNone(PharmacyTargetEntry.objects.get(pk=added.data['id']).voided_at)
        self.assertEqual(Decimal(self.staff.get(self.base).data['items'][0]['total']), 2)
        self.member.is_active = False
        self.member.save(update_fields=['is_active'])
        self.assertEqual(self.staff.get(self.base).status_code, 403)

    def test_new_period_has_zero_history_remains_and_retry_stays_in_original_period(self):
        row = self.create()
        uri = f"{self.base}{row.data['id']}/contributions/"
        fields = {'value': '1', 'request_id': str(uuid4()), 'period_start': '2028-03-01'}
        self.assertEqual(self.staff.post(uri, fields, format='json').status_code, 201)
        self.now.return_value = datetime(2028, 3, 1, 14, 5, tzinfo=timezone.utc)
        receipt = self.staff.post(uri, fields, format='json')
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(receipt.data['period_start'], '2028-03-01')
        late = self.staff.post(uri, {**fields, 'request_id': str(uuid4())}, format='json')
        self.assertEqual(late.status_code, 400)
        self.assertEqual(Decimal(self.staff.get(self.base).data['items'][0]['total']), 0)
        old = self.staff.get(self.base, {'date': '2028-03-01'}).data['items'][0]
        self.assertEqual(Decimal(old['total']), 1)
        self.assertFalse(old['can_record'])

    def test_financial_values_are_manager_only_and_custom_dates_validate(self):
        invalid = self.create(preset='sales', unit='aud', title='Sales', period='custom', repeats=False)
        self.assertEqual(invalid.status_code, 400)
        created = self.create(preset='sales', unit='aud', title='Sales', period='custom', repeats=False, ends_on='2028-03-12', goal='12000.55')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertFalse(self.staff.get(self.base).data['items'])
        uri = f"{self.base}{created.data['id']}/contributions/"
        fields = {'value': '12.34', 'request_id': str(uuid4()), 'period_start': '2028-03-01'}
        self.assertEqual(self.staff.post(uri, fields, format='json').status_code, 404)
        self.assertEqual(self.manager.post(uri, fields, format='json').status_code, 201)
        self.assertEqual(Decimal(self.manager.get(self.base).data['items'][0]['total']), Decimal('12.34'))
        self.assertEqual(self.create(preset='medscheck', title='MedsCheck', roles=['ASSISTANT']).status_code, 400)

    def test_same_worker_crosses_week_boundary_using_each_pharmacy_clock(self):
        self.other_pharmacy.timezone = 'Australia/Sydney'
        self.other_pharmacy.save(update_fields=['timezone'])
        Membership.objects.create(user=self.worker, pharmacy=self.other_pharmacy, role='ASSISTANT',
                                  status=Membership.Status.ACCEPTED)
        self.now.return_value = datetime(2026, 12, 6, 4, 0, tzinfo=timezone.utc)
        start = '2026-12-06'
        other_base = f'/api/v1/calendar-targets/{self.other_pharmacy.pk}/'
        payload = {'title': 'Scripts counted', 'unit': 'count', 'period': 'weekly', 'goal': '20',
                   'starts_on': start, 'repeats': True, 'roles': ['ASSISTANT']}
        for client, uri in [(self.manager, self.base), (client_for(self.other), other_base)]:
            created = client.post(uri, payload, format='json')
            self.assertEqual(created.status_code, 201, created.data)
        self.now.return_value = datetime(2026, 12, 13, 13, 30, tzinfo=timezone.utc)
        key = str(uuid4())
        for uri, local_day, week in [(self.base, '2026-12-13', '2026-12-07'),
                                     (other_base, '2026-12-14', '2026-12-14')]:
            listing = self.staff.get(uri).data
            self.assertEqual(listing['today'], local_day)
            row = listing['items'][0]
            self.assertEqual(row['period_start'], week)
            response = self.staff.post(f"{uri}{row['id']}/contributions/",
                {'value': '1', 'request_id': key, 'period_start': week}, format='json')
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(response.data['period_start'], week)
