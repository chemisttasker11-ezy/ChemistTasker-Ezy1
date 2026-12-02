"""ON-Q09: already-revealed public candidates expose status only to the shift's managers."""
from datetime import time, timedelta

from django.utils import timezone

from client_profile.characterization_support import client_for
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from shifts.models import Shift, ShiftCounterOffer, ShiftCounterOfferSlot, ShiftInterest, ShiftProfileAccessAudit
from shifts.test_shift_actions_contract import API, ShiftActionFixture


class CandidateIndemnityStatusTests(ShiftActionFixture):
    def listed_detail(self, actor, shift):
        response = client_for(actor).get(f'{API}shift-interests/?shift={shift.pk}')
        self.assertEqual(response.status_code, 200, response.data)
        rows = response.data.get('results', response.data)
        self.assertEqual(len(rows), 1, response.data)
        return rows[0]['user_detail']

    def assert_cover_status(self, detail, expected):
        self.assertEqual(detail['indemnity_status'], expected)
        self.assertFalse({'indemnity_insurer', 'indemnity_certificate', 'indemnity_expiry'} & detail.keys())
        self.assertNotIn('Synthetic private insurer', str(detail))
        self.assertNotIn('synthetic-private-cover.pdf', str(detail))

    def test_current_pharmacist_cover_states_after_reveal_and_on_manager_reload(self):
        worker = self.worker()
        shift = self.shift(visibility='PLATFORM', reveal_quota=1)
        ShiftInterest.objects.create(shift=shift, user=worker)
        self.assertIsNone(self.listed_detail(self.owner, shift))
        today = timezone.localdate()
        profile = PharmacistOnboarding.objects.get(user=worker)
        profile.indemnity_insurer = 'Synthetic private insurer'
        profile.indemnity_certificate = 'synthetic-private-cover.pdf'
        profile.indemnity_expiry = today
        profile.save(update_fields=['indemnity_insurer', 'indemnity_certificate', 'indemnity_expiry'])
        revealed, _ = self.post(self.owner, f'shifts/{shift.pk}/reveal_profile/', {'user_id': worker.pk})
        self.assertEqual(revealed.status_code, 200, revealed.data)
        self.assert_cover_status(revealed.data, 'shown')
        self.assert_cover_status(self.listed_detail(self.owner, shift), 'shown')
        self.assertNotIn('indemnity_status', self.listed_detail(worker, shift))

        # A counter-offer projection is not the exact interest review, even after reveal.
        counter = ShiftCounterOffer.objects.create(shift=shift, user=worker)
        ShiftCounterOfferSlot.objects.create(offer=counter, slot=shift.slots.first(),
                                             proposed_start_time=time(9), proposed_end_time=time(17))
        counters = client_for(self.owner).get(f'{API}shifts/{shift.pk}/counter-offers/')
        self.assertEqual(counters.status_code, 200, counters.data)
        self.assertNotIn('indemnity_status', counters.data[0]['user_detail'])

        for expiry, expected in ((today - timedelta(days=1), 'expired'), (None, 'missing')):
            with self.subTest(expected=expected):
                PharmacistOnboarding.objects.filter(pk=profile.pk).update(indemnity_expiry=expiry)
                self.assert_cover_status(self.listed_detail(self.owner, shift), expected)

        # The reviewed interest may remain readable for history, not current status.
        shift.withdrawn_at = timezone.now()
        shift.save(update_fields=['withdrawn_at'])
        self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))
        shift.withdrawn_at = None
        # Do not show the optional status if an older reveal is now on a different audience.
        shift.visibility = 'LOCUM_CASUAL'
        shift.save(update_fields=['visibility', 'withdrawn_at'])
        self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))

    def test_only_intern_other_staff_profiles_have_optional_cover_status(self):
        from client_profile.characterization_support import make_user

        for role in ('INTERN', 'ASSISTANT'):
            with self.subTest(role=role):
                worker = make_user('OTHER_STAFF')
                OtherStaffOnboarding.objects.create(user=worker, role_type=role)
                shift = self.shift(visibility='PLATFORM', reveal_quota=1)
                shift.role_needed = role
                shift.save(update_fields=['role_needed'])
                ShiftInterest.objects.create(shift=shift, user=worker)
                revealed, _ = self.post(self.owner, f'shifts/{shift.pk}/reveal_profile/', {'user_id': worker.pk})
                self.assertEqual(revealed.status_code, 200, revealed.data)
                if role == 'INTERN':
                    self.assert_cover_status(revealed.data, 'missing')
                    self.assert_cover_status(self.listed_detail(self.owner, shift), 'missing')
                else:
                    self.assertNotIn('indemnity_status', revealed.data)
                    self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))

    def test_exact_audit_binds_fallback_interest_to_reviewed_pharmacy(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        from organizations.models import Pharmacy

        worker = self.worker()
        shift = self.shift(visibility='PLATFORM', single_user_only=False, reveal_quota=1)
        slot = shift.slots.first()
        interest = ShiftInterest.objects.create(shift=shift, user=worker, revealed=True)
        detail = self.listed_detail(self.owner, shift)
        self.assertEqual(detail['id'], worker.pk)  # Legacy profile contract is unchanged.
        self.assertNotIn('indemnity_status', detail)
        ShiftProfileAccessAudit.objects.create(shift=shift, slot=slot, target_user=worker, actor=self.owner,
                                               action=ShiftProfileAccessAudit.Action.REVEAL_PROFILE)
        self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))

        result, _ = self.post(self.owner, f'shifts/{shift.pk}/reveal_profile/',
                              {'user_id': worker.pk, 'slot_id': slot.pk})
        self.assertEqual(result.status_code, 200, result.data)
        self.assert_cover_status(result.data, 'missing')
        audit = ShiftProfileAccessAudit.objects.get(resolved_interest_id=interest.pk)
        self.assertEqual((audit.slot_id, audit.revealed_pharmacy_id), (slot.pk, self.pharmacy.pk))
        with CaptureQueriesContext(connection) as queries:
            self.assert_cover_status(self.listed_detail(self.owner, shift), 'missing')
        audit_table = ShiftProfileAccessAudit._meta.db_table
        single = sum(audit_table in item['sql'] for item in queries)
        # Pagination may repeat the annotated expression in COUNT; there is
        # never an audit lookup per serialized candidate.
        self.assertLessEqual(single, 2)
        second = ShiftInterest.objects.create(shift=shift, user=self.worker(), revealed=True)
        with CaptureQueriesContext(connection) as queries:
            response = client_for(self.owner).get(f'{API}shift-interests/?shift={shift.pk}')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(len(response.data.get('results', response.data)), 2)
        self.assertEqual(sum(audit_table in item['sql'] for item in queries), single)
        second.delete()

        # Retained legacy biography at the new pharmacy never reuses the old scope's status.
        new_site = Pharmacy.objects.create(name='Other pharmacy under same owner', owner=self.pharmacy.owner)
        Shift.objects.filter(pk=shift.pk).update(pharmacy=new_site)
        self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))

        # The ordinary explicitly authorized reveal can record the new site without altering its quota.
        refreshed, _ = self.post(self.owner, f'shifts/{shift.pk}/reveal_profile/',
                                 {'user_id': worker.pk, 'slot_id': slot.pk})
        self.assertEqual(refreshed.status_code, 200, refreshed.data)
        self.assert_cover_status(refreshed.data, 'missing')
        shift.refresh_from_db()
        self.assertEqual(shift.reveal_count, 1)
        self.assertTrue(ShiftProfileAccessAudit.objects.filter(
            resolved_interest_id=interest.pk, revealed_pharmacy_id=new_site.pk, slot=slot,
        ).exists())

        # Another application after the original was removed remains generic without its own audit.
        interest.delete()
        ShiftInterest.objects.create(shift=shift, user=worker, revealed=True)
        self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))

    def test_network_reveal_does_not_record_public_disclosure_provenance(self):
        worker = self.worker()
        shift = self.shift(reveal_quota=1)
        interest = ShiftInterest.objects.create(shift=shift, user=worker)
        network, _ = self.post(self.owner, f'shifts/{shift.pk}/reveal_profile/', {'user_id': worker.pk})
        self.assertEqual(network.status_code, 200, network.data)
        self.assertNotIn('indemnity_status', network.data)
        self.assertFalse(ShiftProfileAccessAudit.objects.filter(resolved_interest_id=interest.pk).exists())
        Shift.objects.filter(pk=shift.pk).update(visibility='PLATFORM')
        self.assertNotIn('indemnity_status', self.listed_detail(self.owner, shift))
        revealed, _ = self.post(self.owner, f'shifts/{shift.pk}/reveal_profile/', {'user_id': worker.pk})
        self.assertEqual(revealed.status_code, 200, revealed.data)
        self.assert_cover_status(revealed.data, 'missing')
