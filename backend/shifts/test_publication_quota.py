"""GM-24-Q29: count the local day of first actual public advertising."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection, connections, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from shifts.escalation import auto_escalate_due_shifts
from shifts.limits import MAX_PUBLIC_SHIFTS_PER_DAY
from shifts.models import Shift, ShiftSlot


class QuotaFixtures:
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Quota test pharmacy')
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        self.start = timezone.make_aware(datetime.combine(timezone.localdate(), time(0, 5)))
        self.day = timezone.localdate() + timedelta(days=10)
        for name in ('shifts.posting.announce_posted_shift',
                     'shifts.posting.announce_availability_matches',
                     'shifts.announcements.record_public_availability_matches'):
            notifier = patch(name)
            notifier.start()
            self.addCleanup(notifier.stop)

    def shift(self, **attrs):
        options = {'visibility': 'LOCUM_CASUAL', 'role_needed': 'ASSISTANT', 'employment_type': 'CASUAL', **attrs}
        return Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, **options)

    def slot(self, shift, **attrs):
        return ShiftSlot.objects.create(shift=shift, date=self.day, start_time=time(9), end_time=time(17), **attrs)

    def fill(self, count=MAX_PUBLIC_SHIFTS_PER_DAY):
        for _ in range(count):
            self.shift(visibility='PLATFORM', escalate_to_platform=self.start)

    def post(self, **overrides):
        return client_for(self.owner).post('/api/v1/shifts/', {
            'pharmacy': self.pharmacy.pk, 'role_needed': 'ASSISTANT', 'employment_type': 'CASUAL',
            'visibility': 'PLATFORM', 'slots': [{'date': str(self.day), 'start_time': '09:00', 'end_time': '17:00'}],
            **overrides,
        }, format='json')

    def assert_quota(self, response):
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn(f'Maximum of {MAX_PUBLIC_SHIFTS_PER_DAY} public shifts per day', str(response.data))


class PublicPublicationQuotaTests(QuotaFixtures, TestCase):
    def test_overnight_deferred_ad_counts_on_actual_day_and_keeps_due_date(self):
        self.fill(MAX_PUBLIC_SHIFTS_PER_DAY - 1)
        due = self.start - timedelta(minutes=10)
        shift = self.shift(escalate_to_platform=due)
        self.slot(shift)
        with patch('django.utils.timezone.now', return_value=self.start):
            auto_escalate_due_shifts(self.start)
            auto_escalate_due_shifts(self.start)
            self.assert_quota(self.post())
        shift.refresh_from_db()
        self.assertEqual((shift.visibility, shift.escalate_to_platform), ('PLATFORM', due))
        self.assertEqual((shift.public_published_at, shift.public_published_pharmacy_id),
                         (self.start, self.pharmacy.pk))

    def test_initial_public_post_keeps_supplied_schedule_but_counts_actual_day(self):
        self.fill(MAX_PUBLIC_SHIFTS_PER_DAY - 1)
        later = self.start + timedelta(days=1)
        with patch('django.utils.timezone.now', return_value=self.start):
            created = self.post(escalate_to_platform=later.isoformat())
            self.assertEqual(created.status_code, 201, created.data)
            self.assert_quota(self.post())
        saved = Shift.objects.get(pk=created.data['id'])
        self.assertEqual(saved.escalate_to_platform, later)
        self.assertEqual((saved.public_published_at, saved.public_published_pharmacy_id),
                         (self.start, self.pharmacy.pk))

    def test_manager_edit_manual_and_direct_open_ad_share_one_cap(self):
        self.fill(MAX_PUBLIC_SHIFTS_PER_DAY - 1)
        edited, manual = self.shift(), self.shift()
        self.slot(edited)
        self.slot(manual)
        client = client_for(self.owner)
        with patch('django.utils.timezone.now', return_value=self.start):
            url = f'/api/v1/shifts/{edited.pk}/'
            changed = client.patch(url, {'visibility': 'PLATFORM'}, format='json')
            self.assertEqual(changed.status_code, 200, changed.data)
            updated = client.patch(url, {'description': 'Corrected ordinary post copy'}, format='json')
            self.assertEqual(updated.status_code, 200, updated.data)
            self.assert_quota(client.post(f'/api/v1/shifts/{manual.pk}/escalate/',
                                          {'target_visibility': 'PLATFORM'}, format='json'))
            self.assert_quota(client.post('/api/v1/roster-shifts/create-open-shift/', {
                'pharmacy_id': self.pharmacy.pk, 'role_needed': 'ASSISTANT', 'visibility': 'PLATFORM',
                'slot_date': str(self.day), 'start_time': '09:00', 'end_time': '17:00',
            }, format='json'))
        edited.refresh_from_db()
        manual.refresh_from_db()
        self.assertEqual((edited.public_published_at, edited.public_published_pharmacy_id),
                         (self.start, self.pharmacy.pk))
        self.assertIsNone(manual.public_published_at)
        self.assertEqual(manual.visibility, 'LOCUM_CASUAL')

    def test_widening_previously_public_post_keeps_evidence_and_checks_current_cap(self):
        self.fill()
        yesterday = self.start - timedelta(days=1)
        shift = self.shift(public_published_at=yesterday, public_published_pharmacy_id=self.pharmacy.pk)
        self.slot(shift)
        client = client_for(self.owner)
        url = f'/api/v1/shifts/{shift.pk}/'
        with patch('django.utils.timezone.now', return_value=self.start):
            self.assert_quota(client.patch(url, {'visibility': 'PLATFORM'}, format='json'))
        shift.refresh_from_db()
        self.assertEqual((shift.visibility, shift.public_published_at), ('LOCUM_CASUAL', yesterday))

    def test_direct_roster_open_ad_records_the_same_first_publication_stamp(self):
        self.fill(MAX_PUBLIC_SHIFTS_PER_DAY - 1)
        with patch('django.utils.timezone.now', return_value=self.start):
            opened = client_for(self.owner).post('/api/v1/roster-shifts/create-open-shift/', {
                'pharmacy_id': self.pharmacy.pk, 'role_needed': 'ASSISTANT', 'visibility': 'PLATFORM',
                'slot_date': str(self.day), 'start_time': '09:00', 'end_time': '17:00',
            }, format='json')
            self.assertEqual(opened.status_code, 201, opened.data)
            self.assert_quota(self.post())
        saved = Shift.objects.get(pk=opened.data['shift_id'])
        self.assertEqual((saved.public_published_at, saved.public_published_pharmacy_id),
                         (self.start, self.pharmacy.pk))


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL publication mutex')
class PublicationQuotaPostgresTests(QuotaFixtures, TransactionTestCase):
    def test_two_authorized_posts_for_final_place_resolve_after_normal_retry(self):
        self.fill(MAX_PUBLIC_SHIFTS_PER_DAY - 1)

        def contender():
            try:
                return self.post()
            finally:
                connections.close_all()

        with patch('django.utils.timezone.now', return_value=self.start), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                accepted = self.post()
                self.assertEqual(accepted.status_code, 201, accepted.data)
                busy = pool.submit(contender).result(timeout=20)
                self.assertEqual(busy.status_code, 409, busy.data)
            self.assert_quota(self.post())
        self.assertEqual(Shift.objects.filter(public_published_at=self.start,
                                              public_published_pharmacy_id=self.pharmacy.pk).count(), 1)
