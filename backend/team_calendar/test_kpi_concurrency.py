"""Real PostgreSQL validation for overlapping, ordinary KPI setup requests."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest import skipUnless
from zoneinfo import ZoneInfo

from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from team_calendar.models import PharmacyTarget
from users.models import User


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks.')
class KpiConcurrentSetupTests(TransactionTestCase):
    def test_overlapping_launches_do_not_partially_create_or_duplicate_a_store(self):
        owner, first = make_owner_with_pharmacy('KPI first')
        _, second = make_owner_with_pharmacy('KPI second')
        _, third = make_owner_with_pharmacy('KPI third')
        for pharmacy in (first, second, third):
            pharmacy.owner_id = first.owner_id
            pharmacy.timezone = 'Australia/Brisbane'
            pharmacy.save(update_fields=['owner', 'timezone'])
        day = timezone.localdate(timezone=ZoneInfo('Australia/Brisbane')) + timedelta(days=1)
        fields = {'title': 'Customer app registrations', 'preset': 'app-signups', 'unit': 'count',
                  'goal': '10', 'period': 'weekly', 'starts_on': day.isoformat(),
                  'repeats': True, 'roles': ['ASSISTANT']}
        before_submit = Barrier(2)

        def launch(ids):
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '8s'")
                client = client_for(User.objects.get(pk=owner.pk))
                before_submit.wait(timeout=8)
                response = client.post('/api/v1/calendar-targets/portfolio/',
                    {'pharmacy_ids': ids, 'target': fields}, format='json')
                return ids, response.status_code
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(launch, [second.pk, first.pk])
            two = pool.submit(launch, [third.pk, second.pk])
            results = [one.result(timeout=20), two.result(timeout=20)]
        self.assertCountEqual([status for _, status in results], [201, 400])
        winner = next(ids for ids, status in results if status == 201)
        targets = PharmacyTarget.objects.all()
        self.assertCountEqual(list(targets.values_list('pharmacy_id', flat=True)), winner)
        self.assertEqual(targets.values('cohort_id').distinct().count(), 1)
