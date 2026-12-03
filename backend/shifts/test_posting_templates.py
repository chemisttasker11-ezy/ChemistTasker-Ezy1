from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from unittest import skipUnless
from uuid import UUID

from django.db import close_old_connections, connection, connections, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from billing.models import FulfillmentCheckout, PostingPurchase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import Organization, PharmacyAdmin
from shifts.models import Shift, ShiftPostingDraft, ShiftPostingTemplate
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, OrganizationMembership


BASE = '/api/v1/shift-posting-templates/'


class PostingTemplateTests(TestCase):
    def setUp(self):
        self.owner, self.site = make_owner_with_pharmacy('Pattern site')
        self.other_owner, self.other_site = make_owner_with_pharmacy('Other pattern site')
        self.manager = make_user('OWNER')
        self.grant = PharmacyAdmin.objects.create(
            pharmacy=self.site, user=self.manager, is_active=True, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
        )
        PharmacyAdmin.objects.create(
            pharmacy=self.other_site, user=self.manager, is_active=True, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER,
        )
        self.form = {
            'roleNeeded': 'PHARMACIST', 'employmentType': 'LOCUM', 'description': 'Dispensary coverage',
            'supportOnShift': [{'role': 'ASSISTANT', 'count': 1}], 'mustHave': ['VACCINATION'],
            'singleUserOnly': True,
        }
        self.windows = [{'start_time': '22:00', 'end_time': '06:00'}]

    def create(self, actor=None, **changes):
        return client_for(actor or self.owner).post(BASE, {
            'pharmacy_id': self.site.pk, 'name': 'Saturday late', 'draft': self.form, **changes,
        }, format='json')

    def detail(self, pattern_id):
        return f'{BASE}{pattern_id}/'

    def test_create_list_apply_rename_delete_are_separate_from_shifts_and_private_drafts(self):
        draft = ShiftPostingDraft.objects.create(user=self.owner, pharmacy=self.site,
            payload={'description': 'Unfinished application', 'slots': []}, revision=4)
        draft_values = ShiftPostingDraft.objects.filter(pk=draft.pk).values().get()
        with self.captureOnCommitCallbacks() as callbacks:
            created = self.create(name='  Saturday late  ', clock_windows=self.windows)
            self.assertEqual(created.status_code, 201, getattr(created, 'data', None))
            detail = self.detail(UUID(created.data['id']))
            initial = {
                'id': created.data['id'], 'pharmacy_id': self.site.pk, 'name': 'Saturday late', 'revision': 1,
                'draft': {**self.form, 'workloadTags': [], 'niceToHave': [], 'flexibleTiming': False},
                'clock_windows': self.windows,
                'settings': {'pay': {}, 'audience': {}, 'automaticEscalation': None},
                'eligible_audience': ['FULL_PART_TIME', 'LOCUM_CASUAL'],
            }
            self.assertEqual(created.data, initial)
            self.assertEqual(created['Cache-Control'], 'private, no-store')
            browser = client_for(self.owner)
            listed = browser.get(BASE, {'pharmacy_id': self.site.pk})
            self.assertEqual(listed.data, [{
                'id': created.data['id'], 'pharmacy_id': self.site.pk, 'name': 'Saturday late', 'revision': 1,
            }])
            applied = browser.get(detail, {'pharmacy_id': self.site.pk})
            self.assertEqual(applied.data, initial)
            self.assertEqual(applied['Cache-Control'], 'private, no-store')
            args = {'pharmacy_id': self.site.pk, 'expected_revision': 1}
            renamed = browser.patch(detail, {**args, 'name': 'Saturday evening'}, format='json')
            self.assertEqual(renamed.data, {**initial, 'name': 'Saturday evening', 'revision': 2})
            for rejected in (
                browser.patch(detail, {**args, 'name': 'Stale rename'}, format='json'),
                browser.delete(detail, args, format='json'),
            ):
                self.assertEqual((rejected.status_code, rejected.data['code']), (409, 'PATTERN_CHANGED'))
            erased = browser.delete(detail, {**args, 'expected_revision': 2}, format='json')
            self.assertEqual(erased.status_code, 204)
            self.assertEqual(browser.get(detail, {'pharmacy_id': self.site.pk}).status_code, 404)
        self.assertEqual(callbacks, [])
        self.assertFalse(ShiftPostingTemplate.objects.exists())
        self.assertFalse(Shift.objects.exists())
        self.assertEqual(ShiftPostingDraft.objects.filter(pk=draft.pk).values().get(), draft_values)

    def test_author_and_pharmacy_are_required_even_for_current_owner_and_support(self):
        row = self.create(self.manager).data
        detail = self.detail(row['id'])
        for other in (self.owner, make_user('OWNER', is_superuser=True, is_staff=True)):
            browser = client_for(other)
            self.assertEqual(browser.get(BASE, {'pharmacy_id': self.site.pk}).data, [])
            self.assertEqual(browser.get(detail, {'pharmacy_id': self.site.pk}).status_code, 404)
            args = {'pharmacy_id': self.site.pk, 'expected_revision': 1}
            self.assertEqual(browser.patch(detail, {**args, 'name': 'Other name'}, format='json').status_code, 404)
            self.assertEqual(browser.delete(detail, args, format='json').status_code, 404)
        browser = client_for(self.manager)
        self.assertEqual(browser.get(detail, {'pharmacy_id': self.other_site.pk}).status_code, 404)
        self.assertEqual(self.create(self.other_owner).status_code, 404)
        self.assertIn(client_for().get(BASE, {'pharmacy_id': self.site.pk}).status_code, (401, 403))
        self.grant.is_active = False
        self.grant.save(update_fields=['is_active'])
        args = {'pharmacy_id': self.site.pk, 'expected_revision': 1}
        self.assertEqual(browser.get(BASE, {'pharmacy_id': self.site.pk}).status_code, 404)
        self.assertEqual(browser.get(detail, {'pharmacy_id': self.site.pk}).status_code, 404)
        self.assertEqual(browser.patch(detail, {**args, 'name': 'Revoked rename'}, format='json').status_code, 404)
        self.assertEqual(browser.delete(detail, args, format='json').status_code, 404)
        self.assertEqual(ShiftPostingTemplate.objects.get(pk=row['id']).name, 'Saturday late')

    def test_unicode_name_uniqueness_is_local_to_author_and_site(self):
        self.assertEqual(self.create(self.manager, name='Frühschicht').status_code, 201)
        conflict = self.create(self.manager, name='  FRÜHSCHICHT  ')
        self.assertEqual((conflict.status_code, conflict.data['code']), (409, 'PATTERN_NAME_TAKEN'))
        second = self.create(self.manager, name='Different pattern')
        rename = client_for(self.manager).patch(self.detail(second.data['id']), {
            'pharmacy_id': self.site.pk, 'expected_revision': 1, 'name': 'FRÜHSCHICHT',
        }, format='json')
        self.assertEqual((rename.status_code, rename.data['code']), (409, 'PATTERN_NAME_TAKEN'))
        self.assertEqual(self.create(self.manager, name='FRÜHSCHICHT', pharmacy_id=self.other_site.pk).status_code, 201)
        self.assertEqual(self.create(name='FRÜHSCHICHT').status_code, 201)

    def test_named_pattern_roundtrips_proposed_pay_audience_and_relative_automatic_plan_only(self):
        settings = {
            'pay': {
                'rateType': 'FLEXIBLE', 'ownerBonus': '0', 'paymentPreference': 'TFN',
                'locumSuperIncluded': False, 'rateWeekday': '70.00', 'rateSaturday': '80.50',
                'rateSunday': '90.00', 'ratePublicHoliday': '100.00', 'rateEarlyMorning': '',
                'rateLateNight': '110.25', 'ftptPayMode': 'ANNUAL', 'minHourly': '52.25',
                'maxHourly': '80', 'minAnnual': '95000', 'maxAnnual': '115000.50', 'superPercent': '12.00',
            },
            'audience': {
                'visibility': 'LOCUM_CASUAL', 'escalationRegion': 'north',
                'postAnonymously': True, 'notifyPharmacyStaff': False, 'notifyFavoriteStaff': True,
                'notifyChainMembers': True,
            },
            'automaticEscalation': {'everyHours': 24},
        }
        draft = ShiftPostingDraft.objects.create(user=self.owner, pharmacy=self.site,
            payload={'description': 'An unrelated draft'})
        old_draft = ShiftPostingDraft.objects.filter(pk=draft.pk).values().get()
        previous_site = type(self.site).objects.filter(pk=self.site.pk).values().get()
        client = client_for(self.owner)
        with self.captureOnCommitCallbacks() as callbacks:
            created = self.create(settings=settings)
            self.assertEqual(created.status_code, 201, getattr(created, 'data', None))
            self.assertEqual(created.data['settings'], settings)
            url = self.detail(created.data['id'])
            fetched = client.get(url, {'pharmacy_id': self.site.pk})
            self.assertEqual(fetched.data['settings'], settings)
            self.assertNotIn('settings', client.get(BASE, {'pharmacy_id': self.site.pk}).data[0])
            renamed = client.patch(url, {'pharmacy_id': self.site.pk,
                'expected_revision': 1, 'name': 'Private reused settings'}, format='json')
            self.assertEqual(renamed.data['settings'], settings)
        self.assertEqual(callbacks, [])
        self.assertEqual(ShiftPostingDraft.objects.filter(pk=draft.pk).values().get(), old_draft)
        self.assertEqual(type(self.site).objects.filter(pk=self.site.pk).values().get(), previous_site)
        self.assertFalse(Shift.objects.exists())
        self.assertFalse(PostingPurchase.objects.exists())
        self.assertFalse(FulfillmentCheckout.objects.exists())

    def test_legacy_and_partial_settings_do_not_invent_saved_preferences(self):
        legacy = ShiftPostingTemplate.objects.create(user=self.owner, pharmacy=self.site, name='Before settings',
            name_key='before settings', draft=self.form)
        fetched = client_for(self.owner).get(self.detail(legacy.pk), {'pharmacy_id': self.site.pk})
        self.assertEqual(fetched.data['settings'], {'pay': {}, 'audience': {}, 'automaticEscalation': None})
        created = self.create(settings={'pay': {'locumSuperIncluded': False}})
        self.assertEqual(created.status_code, 201, getattr(created, 'data', None))
        self.assertEqual(created.data['settings'], {
            'pay': {'locumSuperIncluded': False}, 'audience': {}, 'automaticEscalation': None,
        })

    def test_details_project_current_ordered_audience_without_claiming_saved_selection_is_eligible(self):
        created = self.create(settings={'audience': {'visibility': 'PLATFORM'}})
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data.get('eligible_audience'), ['FULL_PART_TIME', 'LOCUM_CASUAL'])
        browser = client_for(self.owner)
        url = self.detail(created.data['id'])
        self.site.abn_verified = True
        self.site.save(update_fields=['abn_verified'])
        current = browser.get(url, {'pharmacy_id': self.site.pk})
        self.assertEqual(current.data.get('eligible_audience'), ['FULL_PART_TIME', 'LOCUM_CASUAL', 'PLATFORM'])
        self.assertEqual(current.data['settings']['audience']['visibility'], 'PLATFORM')

        organization = Organization.objects.create(name='Synthetic pattern region', regional_escalation_enabled=True)
        self.site.organization = organization
        self.site.save(update_fields=['organization'])
        region = OrganizationMembership.objects.create(user=make_user('OWNER'), organization=organization,
                                                       role='REGION_ADMIN', region='North')
        region.pharmacies.add(self.site)
        self.assertEqual(browser.get(url, {'pharmacy_id': self.site.pk}).data.get('eligible_audience'),
                         ['FULL_PART_TIME', 'LOCUM_CASUAL', 'REGION', 'ORG_CHAIN', 'PLATFORM'])
        organization.regional_escalation_enabled = False
        organization.save(update_fields=['regional_escalation_enabled'])
        self.site.abn_verified = False
        self.site.save(update_fields=['abn_verified'])
        stale = browser.get(url, {'pharmacy_id': self.site.pk})
        self.assertEqual(stale.data.get('eligible_audience'), ['FULL_PART_TIME', 'LOCUM_CASUAL', 'ORG_CHAIN'])
        self.assertEqual(stale.data['settings']['audience']['visibility'], 'PLATFORM')
        self.assertNotIn('eligible_audience', browser.get(BASE, {'pharmacy_id': self.site.pk}).data[0])
        self.assertFalse(Shift.objects.exists())

    def test_saved_terms_are_proposals_not_authority_to_post_at_the_old_rate(self):
        created = self.create(settings={'pay': {'rateType': 'FLEXIBLE', 'rateWeekday': '49.99'},
                                       'audience': {'visibility': 'LOCUM_CASUAL'}})
        self.assertEqual(created.status_code, 201, created.data)
        terms = created.data['settings']
        # A future selected date uses the real posting path. The private
        # pattern, even freshly saved, is not an exception to today's floor.
        posted = client_for(self.owner).post('/api/v1/shifts/', {
            'pharmacy': self.site.pk, 'role_needed': self.form['roleNeeded'],
            'employment_type': self.form['employmentType'], 'rate_type': terms['pay']['rateType'],
            'visibility': terms['audience']['visibility'], 'rate_weekday': terms['pay']['rateWeekday'],
            'slots': [{'date': str(timezone.localdate() + timedelta(days=2)),
                       'start_time': '09:00', 'end_time': '17:00', 'rate': '49.99'}],
        }, format='json')
        self.assertEqual(posted.status_code, 400, posted.data)
        self.assertIn('AUD $50.00', str(posted.data))
        self.assertFalse(Shift.objects.exists())
        self.assertFalse(PostingPurchase.objects.exists())

    def test_disallows_absolute_times_recipient_identifiers_and_unsafe_term_values(self):
        invalid = [
            None, [], {'providerCheckoutId': 'checkout_demo'}, {'pay': None},
            {'pay': {'rateWeekday': 80}}, {'pay': {'rateWeekday': 'NaN'}}, {'pay': {'rateWeekday': '1e3'}},
            {'pay': {'rateSaturday': '-1'}}, {'pay': {'rateSunday': '75.123'}},
            {'pay': {'ownerBonus': '10000'}}, {'pay': {'superPercent': '100.01'}},
            {'pay': {'minHourly': '90', 'maxHourly': '80'}},
            {'pay': {'paymentPreference': 'card'}}, {'pay': {'ftptPayMode': 'DAILY'}},
            {'pay': {'locumSuperIncluded': 'true'}}, {'pay': {'slotRateRows': [{'rate': '80'}]}},
            {'audience': {'visibility': 'FOREIGN'}}, {'audience': {'escalationRegion': 'x' * 256}},
            {'audience': {'notifyFavoriteStaff': 1}}, {'audience': {'recipientIds': [1]}},
            {'audience': {'dedicatedUserId': 1}}, {'audience': {'timeslotDate': '2026-04-15'}},
            {'automaticEscalation': {'everyHours': 4}}, {'automaticEscalation': {'everyHours': True}},
            {'automaticEscalation': {'everyHours': 24, 'startsAt': '2026-04-15T13:00:00Z'}},
            {'automaticEscalation': {'everyHours': 48, 'recipientIds': [1]}},
        ]
        for settings in invalid:
            with self.subTest(settings=settings):
                response = self.create(settings=settings)
                self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(ShiftPostingTemplate.objects.exists())

    def test_job_type_is_descriptive_including_ft_pt_and_invalid_or_unsafe_content_is_refused(self):
        for employment in ('LOCUM', 'CASUAL', 'FULL_TIME', 'PART_TIME'):
            created = self.create(name=employment, draft={'roleNeeded': 'PHARMACIST', 'employmentType': employment})
            self.assertEqual(created.status_code, 201, getattr(created, 'data', None))
            self.assertEqual(created.data['draft']['employmentType'], employment)
            self.assertEqual(created.data['clock_windows'], [])
        for extra in ({'visibility': 'PLATFORM'}, {'date': '2026-06-15'}, {'slots': []}, {'rateWeekday': '85'},
                      {'dedicatedUserId': 3}, {'rosterPeriodId': 3}, {'vacancyCount': 2}, {'checkoutId': 'x'},
                      {'supportOnShift': [{'role': 'ASSISTANT', 'count': 1, 'worker_id': 2}]},
                      {'supportOnShift': [{'role': 'ASSISTANT', 'count': True}]},
                      {'employmentType': 'FAKE'}, {'flexibleTiming': 'false'}, {'mustHave': ['NOT_A_CAPABILITY']},
                      {'niceToHave': ['VACCINATION']}, {'workloadTags': ['private-ad-hoc-value']}):
            with self.subTest(extra=extra):
                self.assertEqual(self.create(draft={**self.form, **extra}).status_code, 400)
        for windows in (
            [{'start_time': '9:00', 'end_time': '17:00'}],
            [{'start_time': '09:00', 'end_time': '09:00'}],
            [{'start_time': '09:00', 'end_time': '17:00', 'date': '2026-01-01'}],
            [{'start_time': '09:00', 'end_time': '17:00', 'recurring_days': [1]}],
        ):
            self.assertEqual(self.create(clock_windows=windows).status_code, 400)
        self.assertEqual(self.create(name=' ').status_code, 400)
        self.assertEqual(self.create(name='x' * 81).status_code, 400)
        self.assertEqual(ShiftPostingTemplate.objects.count(), 4)
        self.assertFalse(ShiftPostingDraft.objects.exists())
        self.assertFalse(Shift.objects.exists())

    def test_cancelable_closure_blocks_access_and_final_soft_erasure_removes_only_author_patterns(self):
        self.assertEqual(self.create(self.manager).status_code, 201)
        self.assertEqual(self.create().status_code, 201)
        old_draft = ShiftPostingDraft.objects.create(user=self.manager, pharmacy=self.site,
            payload={'description': 'Not the template storage'})
        now = timezone.now()
        lifecycle = AccountLifecycle.objects.create(
            user=self.manager, state=AccountLifecycle.State.DELETION_PENDING,
            requested_at=now - timedelta(days=30), deletion_due_at=now - timedelta(seconds=1),
            intents_closed_at=now - timedelta(days=30),
        )
        self.assertEqual(client_for(self.manager).get(BASE, {'pharmacy_id': self.site.pk}).status_code, 404)
        self.assertEqual(self.create(self.manager, name='Pending author cannot create').status_code, 404)
        self.assertTrue(ShiftPostingTemplate.objects.filter(user=self.manager).exists())
        # Normal soft deletion retains the account row, so the explicit hook is required.
        self.assertTrue(finalize_account_deletion(self.manager.pk, now=now))
        lifecycle.refresh_from_db()
        self.manager.refresh_from_db()
        self.assertEqual(lifecycle.state, AccountLifecycle.State.DELETED)
        self.assertIsNotNone(self.manager.deleted_at)
        self.assertFalse(ShiftPostingTemplate.objects.filter(user=self.manager).exists())
        self.assertTrue(ShiftPostingTemplate.objects.filter(user=self.owner).exists())
        self.assertTrue(ShiftPostingDraft.objects.filter(pk=old_draft.pk).exists())


@skipUnless(connection.vendor == 'postgresql', 'PostgreSQL separate-connection authority ordering')
class PostingTemplatePostgresTests(TransactionTestCase):
    def test_create_rechecks_account_state_after_waiting_for_author_mutex(self):
        owner, pharmacy = make_owner_with_pharmacy('Pattern authority race')
        reached_author_mutex = Event()
        user_model = type(owner)

        def delayed_create():
            close_old_connections()

            def mark_user_lock(execute, sql, params, many, context):
                if f'FROM "{user_model._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql:
                    reached_author_mutex.set()
                return execute(sql, params, many, context)

            try:
                with connection.execute_wrapper(mark_user_lock):
                    response = client_for(user_model.objects.get(pk=owner.pk)).post(BASE, {
                        'pharmacy_id': pharmacy.pk, 'name': 'No late private copy',
                        'draft': {'roleNeeded': 'PHARMACIST', 'employmentType': 'LOCUM'},
                    }, format='json')
                    return response.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                author = user_model.objects.select_for_update().get(pk=owner.pk)
                future = pool.submit(delayed_create)
                self.assertTrue(reached_author_mutex.wait(5), 'Create did not reach the account mutex.')
                self.assertFalse(future.done(), 'Create bypassed the account mutex.')
                AccountLifecycle.objects.create(user=author, state=AccountLifecycle.State.DELETION_PENDING)
            self.assertEqual(future.result(timeout=15), 404)
        self.assertFalse(ShiftPostingTemplate.objects.exists())
