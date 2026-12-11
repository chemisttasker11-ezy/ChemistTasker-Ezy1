from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member, make_user
from organizations.models import Organization
from team_calendar.models import PharmacyTarget, PharmacyTargetEntry, PharmacyTargetRevision
from users.models import OrganizationMembership


PORTFOLIO = '/api/v1/calendar-targets/portfolio/'


class TargetManagementTests(TestCase):
    def setUp(self):
        self.owner, self.first = make_owner_with_pharmacy('Gold Coast')
        self.other, self.second = make_owner_with_pharmacy('Tweed')
        self.third_owner, self.third = make_owner_with_pharmacy('Another store')
        # Same owner, independent stores; no shared organisation authority.
        self.second.owner = self.first.owner
        self.first.timezone = 'Australia/Brisbane'
        self.second.timezone = 'Australia/Sydney'
        self.third.timezone = 'Australia/Perth'
        self.first.save(update_fields=['timezone'])
        self.second.save(update_fields=['timezone', 'owner'])
        self.third.save(update_fields=['timezone'])
        self.owner_api = client_for(self.owner)
        self.worker, _ = make_staff_member(self.first, role='ASSISTANT')
        self.staff = client_for(self.worker)
        clock = patch('django.utils.timezone.now', return_value=datetime(2028, 3, 1, 0, tzinfo=timezone.utc))
        self.now = clock.start()
        self.addCleanup(clock.stop)
        self.active_on = '2028-03-01'

    def single(self, pharmacy):
        return f'/api/v1/calendar-targets/{pharmacy.pk}/'

    def fields(self, **overrides):
        return {'title': 'App sign-ups', 'unit': 'count', 'preset': 'app-signups', 'period': 'weekly',
                'goal': '10', 'starts_on': self.active_on, 'repeats': True, 'roles': ['ASSISTANT'], **overrides}

    def bulk(self, api, stores, **overrides):
        return api.post(PORTFOLIO, {'pharmacy_ids': [store.pk for store in stores],
                                    'target': self.fields(**overrides)}, format='json')

    def created_target(self, api=None, pharmacy=None, **overrides):
        api = api or self.owner_api
        pharmacy = pharmacy or self.first
        row = api.post(self.single(pharmacy), self.fields(**overrides), format='json')
        self.assertEqual(row.status_code, 201, row.data)
        return row.data['id']

    def action(self, target, action, **fields):
        return self.owner_api.post(f'{self.single(self.first)}{target}/manage/',
                                   {'action': action, **fields}, format='json')

    def contribution(self, target, **fields):
        return self.staff.post(f'{self.single(self.first)}{target}/contributions/', {
            'value': '2', 'request_id': str(uuid4()), 'period_start': self.active_on, **fields,
        }, format='json')

    def rows(self, api=None, pharmacy=None, **params):
        return (api or self.owner_api).get(self.single(pharmacy or self.first), params).data['items']

    def test_bulk_owners_compare_independent_stores_and_staff_cannot_get_portfolio(self):
        result = self.bulk(self.owner_api, [self.second, self.first])
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual({item['pharmacy_id'] for item in result.data['items']}, {self.first.pk, self.second.pk})
        by_store = {item['pharmacy_id']: item['id'] for item in result.data['items']}
        self.assertEqual(self.contribution(by_store[self.first.pk]).status_code, 201)
        board = self.owner_api.get(PORTFOLIO)
        self.assertEqual(board.status_code, 200, board.data)
        self.assertEqual({store['id'] for store in board.data['pharmacies']}, {self.first.pk, self.second.pk})
        self.assertEqual(len(board.data['items']), 2)
        self.assertEqual({row['comparison_key'] for row in board.data['items']}, {'preset:app-signups:count:weekly'})
        self.assertEqual({row['pharmacy_id']: Decimal(row['total']) for row in board.data['items']},
                         {self.first.pk: 2, self.second.pk: 0})
        self.assertTrue(all(not row['can_record'] and row['can_manage'] for row in board.data['items']))
        self.assertEqual(self.staff.get(PORTFOLIO).status_code, 403)
        self.assertEqual(self.bulk(self.staff, [self.first]).status_code, 403)
        self.assertEqual(self.staff.post(f'{self.single(self.first)}{by_store[self.first.pk]}/manage/',
                                         {'action': 'pause'}, format='json').status_code, 403)
        unrelated = client_for(self.third_owner).get(PORTFOLIO)
        self.assertEqual([store['id'] for store in unrelated.data['pharmacies']], [self.third.pk])
        self.assertEqual(unrelated.data['items'], [])

    def test_org_wide_and_assigned_area_management_scope(self):
        chain, other_chain = Organization.objects.create(name='Test group'), Organization.objects.create(name='Other')
        for store, org in [(self.first, chain), (self.second, chain), (self.third, other_chain)]:
            store.organization = org
            store.save(update_fields=['organization'])
        org_admin = make_user('ORG_ADMIN')
        OrganizationMembership.objects.create(user=org_admin, organization=chain, role='ORG_ADMIN', admin_level='MANAGER')
        org_api = client_for(org_admin)
        result = self.bulk(org_api, [self.first, self.second])
        self.assertEqual(result.status_code, 201, result.data)
        area = make_user('ORG_ADMIN')
        area_grant = OrganizationMembership.objects.create(user=area, organization=chain, role='REGION_ADMIN', admin_level='MANAGER')
        area_grant.pharmacies.add(self.second)
        area_api = client_for(area)
        board = area_api.get(PORTFOLIO)
        self.assertEqual({row['pharmacy_id'] for row in board.data['items']}, {self.second.pk})
        self.assertEqual({row['id'] for row in board.data['pharmacies']}, {self.second.pk})
        first_id = PharmacyTarget.objects.get(pharmacy=self.first).pk
        self.assertEqual(area_api.post(f'{self.single(self.first)}{first_id}/manage/',
                                        {'action': 'pause'}, format='json').status_code, 403)
        self.assertEqual(self.bulk(area_api, [self.first, self.second], title='Must not partially create').status_code, 403)
        self.assertFalse(PharmacyTarget.objects.filter(title='Must not partially create').exists())
        narrower = make_user('ORG_ADMIN')
        restricted = OrganizationMembership.objects.create(user=narrower, organization=chain, role='REGION_ADMIN', admin_level='ROSTER_MANAGER')
        restricted.pharmacies.add(self.second)
        self.assertEqual(client_for(narrower).get(PORTFOLIO).status_code, 403)
        self.assertEqual(self.bulk(org_api, [self.first, self.third], title='Not across orgs').status_code, 403)
        self.assertFalse(PharmacyTarget.objects.filter(title='Not across orgs').exists())

    def test_late_collision_rolls_back_and_common_custom_definition_only(self):
        self.created_target(pharmacy=self.second)
        duplicate = self.bulk(self.owner_api, [self.first, self.second])
        self.assertEqual(duplicate.status_code, 400)
        self.assertFalse(PharmacyTarget.objects.filter(pharmacy=self.first).exists())
        bulk = self.bulk(self.owner_api, [self.first, self.second], title='Team milestones', preset='')
        self.assertEqual(bulk.status_code, 201, bulk.data)
        self.created_target(pharmacy=self.second, title='Different custom metric', preset='')
        rows = self.owner_api.get(PORTFOLIO).data['items']
        keys = {row['comparison_key'] for row in rows if row['title'] == 'Team milestones'}
        self.assertEqual(len(keys), 1)
        different = next(row for row in rows if row['title'] == 'Different custom metric')
        self.assertTrue(different['comparison_key'].startswith('target:'))
        self.assertNotIn(different['comparison_key'], keys)

    def test_a_goal_adjustment_defaults_to_the_next_site_period_and_preserves_closed_totals(self):
        target = self.created_target()
        self.assertEqual(self.contribution(target).status_code, 201)
        change = self.action(target, 'adjust', goal='15')
        self.assertEqual(change.status_code, 200, change.data)
        self.assertEqual(self.action(target, 'adjust', goal='15').status_code, 200)
        current, = self.rows()
        self.assertEqual(Decimal(current['goal']), 10)
        self.assertEqual(current['next_goal'], {'goal': '15.00', 'effective_on': '2028-03-06'})
        self.assertEqual(Decimal(current['total']), 2)
        self.now.return_value += timedelta(days=5)
        current, = self.rows()
        self.assertEqual((Decimal(current['goal']), Decimal(current['total'])), (15, 0))
        self.assertEqual(self.action(target, 'adjust', goal='20', effective='current').status_code, 200)
        self.assertEqual(Decimal(self.rows()[0]['goal']), 20)
        historic, = self.rows(date=self.active_on)
        self.assertEqual((Decimal(historic['goal']), Decimal(historic['total'])), (10, 2))
        self.assertFalse(historic['can_manage'])
        changes = list(PharmacyTargetRevision.objects.filter(target_id=target).order_by('pk'))
        self.assertEqual([(revision.previous_goal, revision.goal) for revision in changes], [(10, 15), (15, 20)])
        self.assertTrue(all(revision.actor_id == self.owner.pk for revision in changes))

    def test_pause_and_end_freeze_new_writes_without_losing_history_or_known_receipt(self):
        target = self.created_target()
        token = str(uuid4())
        initial = self.contribution(target, request_id=token)
        self.assertEqual(initial.status_code, 201)
        for _ in range(2):
            self.assertEqual(self.action(target, 'pause').status_code, 200)
        paused, = self.rows(api=self.staff)
        self.assertEqual(paused['status'], 'paused')
        self.assertFalse(paused['can_record'])
        self.assertEqual(self.contribution(target).status_code, 400)
        retry = self.contribution(target, request_id=token)
        self.assertEqual((retry.status_code, retry.data['id']), (200, initial.data['id']))
        self.assertEqual(self.action(target, 'resume').status_code, 200)
        self.assertEqual(self.contribution(target).status_code, 201)
        self.assertEqual(self.action(target, 'end').status_code, 200)
        self.assertEqual(self.action(target, 'end').status_code, 200)
        self.assertEqual(self.action(target, 'resume').status_code, 400)
        self.assertEqual(self.contribution(target).status_code, 400)
        self.assertEqual(self.contribution(target, request_id=token).status_code, 200)
        self.assertEqual(PharmacyTargetEntry.objects.filter(target_id=target).count(), 2)
        self.now.return_value += timedelta(days=7)
        self.assertFalse(self.rows())
        history, = self.rows(api=self.staff, date=self.active_on)
        self.assertEqual((history['status'], Decimal(history['total']), Decimal(history['goal'])), ('ended', 4, 10))
        self.assertEqual(list(PharmacyTargetRevision.objects.filter(target_id=target).order_by('pk').values_list('action', flat=True)),
                         ['pause', 'resume', 'end'])

    def test_future_goal_and_naturally_completed_target(self):
        target = self.created_target(period='custom', repeats=False, starts_on='2028-03-03', ends_on='2028-03-04')
        scheduled, = self.rows()
        self.assertEqual(scheduled['status'], 'scheduled')
        self.assertTrue(scheduled['can_adjust_next'])
        self.assertEqual(self.action(target, 'pause').status_code, 400)
        self.assertEqual(self.action(target, 'resume').status_code, 400)
        self.assertFalse(self.rows(api=self.staff))
        self.assertEqual(self.action(target, 'adjust', goal='11').status_code, 200)
        self.assertEqual(Decimal(self.rows()[0]['goal']), 11)
        self.now.return_value += timedelta(days=2)
        self.assertFalse(self.rows()[0]['can_adjust_next'])
        self.assertEqual(self.action(target, 'adjust', goal='12').status_code, 400)
        self.assertEqual(self.action(target, 'adjust', goal='12', effective='current').status_code, 200)
        self.now.return_value += timedelta(days=2)
        self.assertEqual(self.action(target, 'pause').status_code, 400)
        closed, = self.rows(date='2028-03-04')
        self.assertEqual((closed['status'], Decimal(closed['goal'])), ('completed', 12))

    def test_ending_a_scheduled_target_does_not_project_future_zeroes(self):
        target = self.created_target(period='daily', starts_on='2028-03-03')
        self.assertEqual(self.action(target, 'end').status_code, 200)
        self.assertEqual(self.rows()[0]['status'], 'ended')
        self.assertFalse(self.rows(api=self.staff))
        self.now.return_value += timedelta(days=3)
        self.assertFalse(self.rows())
