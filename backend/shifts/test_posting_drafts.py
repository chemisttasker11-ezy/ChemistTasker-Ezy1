import uuid
from unittest.mock import patch

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftPostingDraft
from users.authority_lock import lock_authority_users


BASE = '/api/v1/shift-posting-drafts/'


class PrivatePostingDraftTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Draft pharmacy')
        self.other, self.foreign = make_owner_with_pharmacy('Foreign pharmacy')
        self.client = client_for(self.owner)
        self.id = str(uuid.uuid4())
        self.body = {'id': self.id, 'pharmacy_id': self.pharmacy.pk, 'expected_revision': 0,
                     'payload': {'description': 'Unfinished private copy', 'roleNeeded': '', 'slots': []}}

    def save(self, **changes):
        return self.client.post(BASE, {**self.body, **changes}, format='json')

    def test_private_draft_survives_reload_without_creating_a_shift(self):
        self.body['payload']['slots'] = [{'date': '', 'startTime': '', 'endTime': '',
                                         'isRecurring': False, 'recurringDays': [], 'recurringEndDate': None}]
        before = Shift.objects.count()
        saved = self.save()
        self.assertEqual(saved.status_code, 201, saved.data)
        self.assertEqual(saved.data['revision'], 1)
        self.assertEqual(Shift.objects.count(), before)
        reloaded = client_for(self.owner).get(f'{BASE}{self.id}/')
        self.assertEqual(reloaded.data['payload'], self.body['payload'])
        self.assertEqual(reloaded['Cache-Control'], 'private, no-store')
        listing = self.client.get(BASE, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual([row['id'] for row in listing.data], [self.id])

    def test_automatic_widening_keeps_only_relative_cadence_in_a_private_draft(self):
        before = Shift.objects.count()
        payload = {**self.body['payload'], 'automaticWidening': {'everyHours': 24}, 'escalationDates': {}}
        response = self.save(payload=payload)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.client.get(f'{BASE}{self.id}/').data['payload'], payload)
        self.assertEqual(self.save(payload=payload).data['revision'], 1)
        self.assertEqual(Shift.objects.count(), before)

    def test_automatic_widening_rejects_fixed_instants_and_unrecognized_settings(self):
        for extra in (
            {'automaticWidening': {'everyHours': 24}, 'escalationDates': {'PLATFORM': '2030-01-01T10:00:00+10:00'}},
            {'automaticWidening': {'everyHours': 24, 'schedule': {'PLATFORM': '2030-01-01T10:00:00+10:00'}}},
            {'automaticWidening': {'everyHours': True}},
            {'automaticWidening': {'everyHours': 6}},
            {'automaticWidening': {'everyHours': '12'}},
        ):
            with self.subTest(extra=extra):
                self.assertEqual(self.save(payload={**self.body['payload'], **extra}).status_code, 400)
        self.assertFalse(ShiftPostingDraft.objects.exists())

    def test_private_to_creator_even_when_another_actor_manages_same_pharmacy(self):
        self.save()
        admin_user = make_user('OWNER')
        PharmacyAdmin.objects.create(user=admin_user, pharmacy=self.pharmacy, is_active=True,
                                    admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        admin = client_for(admin_user)
        self.assertEqual(admin.get(BASE, {'pharmacy_id': self.pharmacy.pk}).data, [])
        self.assertEqual(admin.get(f'{BASE}{self.id}/').status_code, 404)
        self.assertEqual(admin.post(BASE, self.body, format='json').status_code, 404)
        self.assertEqual(admin.delete(f'{BASE}{self.id}/', {'expected_revision': 1}, format='json').status_code, 404)
        self.assertEqual(client_for(self.other).get(BASE, {'pharmacy_id': self.pharmacy.pk}).status_code, 403)
        self.assertEqual(self.save(pharmacy_id=self.foreign.pk).status_code, 403)

    def test_retries_and_stale_versions_never_overwrite_newer_device_work(self):
        first = self.save()
        self.assertEqual(self.save().data, first.data)
        changed = {'description': 'Second device update', 'slots': []}
        second = self.save(expected_revision=1, payload=changed)
        self.assertEqual(second.data['revision'], 2)
        self.assertEqual(self.save(expected_revision=1, payload=changed).data, second.data)
        self.assertEqual(self.save(expected_revision=1, payload={'description': 'Stale overwrite'}).status_code, 409)
        self.assertEqual(self.client.delete(f'{BASE}{self.id}/', {'expected_revision': 1}, format='json').status_code, 409)
        self.assertEqual(ShiftPostingDraft.objects.get(pk=self.id).payload, changed)

    def test_deleted_draft_cannot_be_resurrected_by_delayed_create_or_save(self):
        self.save()
        self.assertEqual(self.client.delete(f'{BASE}{self.id}/', {'expected_revision': 1}, format='json').status_code, 204)
        self.assertEqual(self.save().status_code, 404)
        self.assertEqual(self.save(expected_revision=1).status_code, 404)
        self.assertEqual(self.client.get(f'{BASE}{self.id}/').status_code, 404)
        self.assertEqual(self.client.get(BASE, {'pharmacy_id': self.pharmacy.pk}).data, [])
        tombstone = ShiftPostingDraft.objects.get(pk=self.id)
        self.assertIsNotNone(tombstone.deleted_at)
        self.assertEqual(tombstone.payload, {})

    def test_revoked_scope_denies_saved_read_write_and_delete(self):
        manager = make_user('OWNER')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        client = client_for(manager)
        self.assertEqual(client.post(BASE, self.body, format='json').status_code, 201)
        admin.is_active = False
        admin.save(update_fields=['is_active'])
        self.assertEqual(client.get(f'{BASE}{self.id}/').status_code, 403)
        self.assertEqual(client.post(BASE, {**self.body, 'expected_revision': 1}, format='json').status_code, 403)
        self.assertEqual(client.delete(f'{BASE}{self.id}/', {'expected_revision': 1}, format='json').status_code, 403)

    def test_write_rechecks_current_site_grant_after_acquiring_authority_locks(self):
        manager = make_user('OWNER')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                             admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        client = client_for(manager)
        first = client.post(BASE, self.body, format='json')
        self.assertEqual(first.status_code, 201, first.data)
        retry = client.post(BASE, self.body, format='json')
        self.assertEqual((retry.status_code, retry.data), (200, first.data))

        def refresh_authority_and_withdraw_site_grant(account_ids):
            current = lock_authority_users(account_ids)
            PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=False)
            return current

        new_id = str(uuid.uuid4())
        edited = {**self.body, 'expected_revision': 1, 'payload': {'description': 'Stale manager edit'}}
        for method, path, data in (
            ('post', BASE, {**self.body, 'id': new_id}),
            ('post', BASE, edited),
            ('post', BASE, self.body),
            ('delete', f'{BASE}{self.id}/', {'expected_revision': 1}),
        ):
            with self.subTest(method=method, path=path, data=data):
                # Model an authority refresh that removes the persisted site
                # capability after the request's initial read, not a live race.
                PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=True)
                with patch('shifts.posting_drafts.lock_authority_users',
                           side_effect=refresh_authority_and_withdraw_site_grant) as lock:
                    response = getattr(client, method)(path, data, format='json')
                lock.assert_called_once_with([manager.pk])
                self.assertEqual(response.status_code, 403, response.data)
                self.assertNotIn('payload', response.data)
                row = ShiftPostingDraft.objects.get(pk=self.id)
                self.assertEqual((row.revision, row.payload, row.deleted_at), (1, self.body['payload'], None))
                self.assertFalse(ShiftPostingDraft.objects.filter(pk=new_id).exists())
        self.assertEqual(ShiftPostingDraft.objects.count(), 1)
        self.assertFalse(Shift.objects.exists())

    def test_write_respects_current_lifecycle_policy_without_consuming_revision(self):
        self.assertEqual(self.save().status_code, 201)
        with patch('shifts.posting_drafts.current_account_can_participate', return_value=False) as current:
            response = self.save(expected_revision=1, payload={'description': 'Not applied'})
            self.assertEqual(response.status_code, 403, response.data)
        current.assert_called_once_with(self.owner.pk)
        row = ShiftPostingDraft.objects.get(pk=self.id)
        self.assertEqual((row.revision, row.payload, row.deleted_at), (1, self.body['payload'], None))
        continued = self.save(expected_revision=1, payload={'description': 'Permitted changed draft'})
        self.assertEqual(continued.status_code, 200, continued.data)
        self.assertEqual(continued.data['revision'], 2)

    def test_invalid_authority_fields_and_unsafe_shapes_are_rejected(self):
        for payload in ({'editingShiftId': 99}, {'pharmacyId': self.foreign.pk}, {'canPostAnonymously': True},
                        {'slots': [{}]}, {'slotRateRows': [None]}, {'description': []},
                        {'description': 'x' * 131073}):
            with self.subTest(payload_keys=list(payload)):
                self.assertEqual(self.save(payload=payload).status_code, 400)
        self.assertFalse(ShiftPostingDraft.objects.exists())
        self.assertEqual(self.client.get(BASE, {'pharmacy_id': 'broken'}).status_code, 400)
        self.assertIn(client_for().get(BASE, {'pharmacy_id': self.pharmacy.pk}).status_code, (401, 403))
