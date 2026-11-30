import uuid

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftPostingDraft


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

    def test_invalid_authority_fields_and_unsafe_shapes_are_rejected(self):
        for payload in ({'editingShiftId': 99}, {'pharmacyId': self.foreign.pk}, {'canPostAnonymously': True},
                        {'slots': [{}]}, {'slotRateRows': [None]}, {'description': []},
                        {'description': 'x' * 131073}):
            with self.subTest(payload_keys=list(payload)):
                self.assertEqual(self.save(payload=payload).status_code, 400)
        self.assertFalse(ShiftPostingDraft.objects.exists())
        self.assertEqual(self.client.get(BASE, {'pharmacy_id': 'broken'}).status_code, 400)
        self.assertIn(client_for().get(BASE, {'pharmacy_id': self.pharmacy.pk}).status_code, (401, 403))
