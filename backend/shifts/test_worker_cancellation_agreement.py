from datetime import date, datetime, time, timezone
from unittest.mock import patch

from django.test import override_settings

from client_profile.characterization_support import client_for, make_user
from onboarding.models import PharmacistOnboarding
from shifts.cancellation_agreement import manager_cancellation_review
from shifts.models import BookingAgreement, BookingCancellationConsent, ShiftOffer, ShiftSlot
from shifts.test_shift_actions_contract import ShiftActionFixture, queued_emails


class WorkerCancellationAgreementIntegrationTests(ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.candidate = self.worker(employment_type=None)
        PharmacistOnboarding.objects.filter(user=self.candidate).update(
            payment_preference='ABN', abn='51824753556',
            abn_verified=True, abn_entity_confirmed=True,
        )
        self.posted = self.shift(slots=0, visibility='PLATFORM', post_anonymously=True, payment_preference='ABN')
        self.first = ShiftSlot.objects.create(shift=self.posted, date=date(2026, 12, 14),
            start_time=time(9), end_time=time(10), rate='70.00')
        self.second = ShiftSlot.objects.create(shift=self.posted, date=date(2026, 12, 15),
            start_time=time(9), end_time=time(10), rate='80.00')
        self.offer = ShiftOffer.objects.create(shift=self.posted, user=self.candidate)
        self.url = f'/api/v1/shift-offers/{self.offer.pk}/'
        self.client = client_for(self.candidate)
        frozen_clock = patch('django.utils.timezone.now',
                             return_value=datetime(2026, 12, 2, tzinfo=timezone.utc))
        frozen_clock.start()
        self.addCleanup(frozen_clock.stop)

    def _offer_preview(self, client=None):
        response = (client or self.client).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['engagement_terms_preview']

    def _accept(self, version, **body):
        with queued_emails():
            return self.client.post(self.url + 'accept/', {
                'terms_version': version, 'engagement_terms_accepted': True,
                'independent_contractor_status_confirmed': True, **body,
            }, format='json')

    def _awaiting_rows(self, client):
        response = client.get('/api/v1/shift-offers/?status=ACCEPTED_AWAITING_PAYMENT')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['results'] if isinstance(response.data, dict) else response.data

    def test_default_off_keeps_existing_acceptance_and_does_not_claim_new_consent(self):
        preview = self._offer_preview()
        self.assertIn('cancellation_compensation', preview)
        self.assertNotIn('cancellation_policy_consent_required', preview)
        response = self._accept(preview['terms_version'])
        self.assertEqual(response.status_code, 200, response.data)
        self.offer.refresh_from_db()
        self.assertNotIn('cancellation_policy_worker_consent', self.offer.engagement_terms_snapshot)
        self.assertFalse(BookingCancellationConsent.objects.exists())

    @override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
    def test_own_detail_and_accept_are_one_exact_explicit_worker_review(self):
        with override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=False):
            old_terms_version = self._offer_preview()['terms_version']
        preview = self._offer_preview()
        self.assertIs(preview['cancellation_policy_consent_required'], True)
        self.assertNotEqual(preview['terms_version'], old_terms_version)
        self.assertNotEqual(preview['pharmacy_name'], self.pharmacy.name)
        self.assertIsNone(preview['pharmacy_id'])
        self.assertNotIn('cancellation_policy_consent_required', self._offer_preview(self.owner_client) or {})
        self.assertEqual(client_for(make_user('PHARMACIST')).get(self.url).status_code, 404)

        stale = self._accept(old_terms_version, cancellation_policy_accepted=True)
        self.assertEqual((stale.status_code, stale.data['code']), (409, 'TERMS_CHANGED'))
        no_ack = self._accept(preview['terms_version'])
        self.assertEqual((no_ack.status_code, no_ack.data['code']), (400, 'cancellation_agreement_required'))
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

        accepted = self._accept(preview['terms_version'], cancellation_policy_accepted=True)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        snapshot = self.offer.engagement_terms_snapshot
        self.assertEqual(snapshot['cancellation_compensation'], preview['cancellation_compensation'])
        self.assertEqual(snapshot['cancellation_policy_worker_consent']['terms_version'], preview['terms_version'])
        manager_review = manager_cancellation_review(
            shift=self.posted, actor=self.owner, offers=[self.offer], dated_offer_ids={self.offer.pk}, tender='card',
        )
        self.assertEqual(manager_review['status'], 'ready')
        self.assertEqual(manager_review['policy'], preview['cancellation_compensation'])
        agreement = BookingAgreement.objects.get(offer=self.offer)
        self.assertEqual(agreement.snapshot['terms']['cancellation_compensation'], preview['cancellation_compensation'])
        self.assertFalse(self.offer.slot_assignments.exists())
        self.assertFalse(BookingCancellationConsent.objects.exists())

    @override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
    def test_accepted_offer_exposes_the_policy_but_not_internal_worker_consent(self):
        preview = self._offer_preview()
        accepted = self._accept(preview['terms_version'], cancellation_policy_accepted=True)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        saved = self.offer.engagement_terms_snapshot
        proof = 'cancellation_policy_worker_consent'
        self.assertEqual(saved[proof]['terms_version'], preview['terms_version'])

        # Turning off new collection must not expose a proof already on record.
        for enabled in (True, False):
            with self.subTest(enabled=enabled), override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=enabled):
                for viewer, client in (('worker', self.client), ('manager', self.owner_client)):
                    detail = client.get(self.url)
                    self.assertEqual(detail.status_code, 200, detail.data)
                    listed = next(row for row in self._awaiting_rows(client) if row['id'] == self.offer.pk)
                    for payload in (detail.data, listed):
                        with self.subTest(viewer=viewer):
                            projection = payload['engagement_terms_snapshot']
                            self.assertNotIn(proof, projection)
                            for key in ('cancellation_compensation', 'occurrences', 'settlement_channel', 'accepted_at'):
                                self.assertEqual(projection[key], saved[key])

        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot, saved)
        self.assertEqual(manager_cancellation_review(
            shift=self.posted, actor=self.owner, offers=[self.offer], dated_offer_ids={self.offer.pk}, tender='card',
        )['status'], 'ready')

    @override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
    def test_reduced_dates_require_fresh_exact_review_and_keep_original_archive_unchanged(self):
        full = self._offer_preview()
        accepted = self._accept(full['terms_version'], cancellation_policy_accepted=True)
        self.assertEqual(accepted.status_code, 200, accepted.data)
        original = BookingAgreement.objects.get(offer=self.offer)
        before = original.snapshot
        selected = [f'{self.first.pk}:{self.first.date}']
        proposed, _ = self.post(self.owner, f'shift-offers/{self.offer.pk}/propose-reduced-dates/',
                               {'occurrence_ids': selected})
        self.assertEqual(proposed.status_code, 200, proposed.data)
        self.assertNotIn('terms_version', proposed.data['reduced_date_proposal'])
        marker = 'cancellation_policy_review_may_be_required'
        legacy_fields = {'version', 'occurrence_ids', 'occurrences', 'expires_at'}
        own_list_proposal = self._awaiting_rows(self.client)[0]['reduced_date_proposal']
        self.assertEqual(set(own_list_proposal), legacy_fields | {marker})
        self.assertIs(own_list_proposal[marker], True)
        manager_list_proposal = self._awaiting_rows(self.owner_client)[0]['reduced_date_proposal']
        self.assertEqual(set(manager_list_proposal), legacy_fields)
        foreign = client_for(make_user('PHARMACIST'))
        self.assertEqual(self._awaiting_rows(foreign), [])
        self.assertEqual(foreign.get(self.url).status_code, 404)
        self.assertIn(client_for().get('/api/v1/shift-offers/?status=ACCEPTED_AWAITING_PAYMENT').status_code, (401, 403))
        with override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=False):
            self.assertEqual(set(self._awaiting_rows(self.client)[0]['reduced_date_proposal']), legacy_fields)
        detail = self.client.get(self.url)
        revised = detail.data['reduced_date_proposal']
        self.assertNotIn(marker, revised)
        self.assertIs(revised['cancellation_policy_consent_required'], True)
        self.assertEqual(revised['occurrence_ids'], selected)
        self.assertNotEqual(revised['terms_version'], full['terms_version'])
        self.assertEqual(revised['cancellation_compensation'], full['cancellation_compensation'])
        payload = {'version': revised['version'], 'decision': 'accept', 'cancellation_policy_accepted': True}
        stale, _ = self.post(self.candidate, f'shift-offers/{self.offer.pk}/decide-reduced-dates/',
                             {**payload, 'terms_version': full['terms_version']})
        self.assertEqual((stale.status_code, stale.data['code']), (400, 'cancellation_terms_changed'))
        agreed, _ = self.post(self.candidate, f'shift-offers/{self.offer.pk}/decide-reduced-dates/',
                              {**payload, 'terms_version': revised['terms_version']})
        self.assertEqual(agreed.status_code, 200, agreed.data)
        self.offer.refresh_from_db()
        original.refresh_from_db()
        self.assertEqual(original.snapshot, before)
        self.assertEqual(self.offer.engagement_terms_snapshot['cancellation_policy_worker_consent']['occurrence_ids'],
                         selected)
        self.assertEqual(self.offer.engagement_terms_snapshot['booking_occurrence_ids'], selected)
        self.assertFalse(self.offer.slot_assignments.exists())
        self.assertFalse(BookingCancellationConsent.objects.exists())

    @override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
    def test_reduced_date_hint_covers_unknown_dated_source_without_inventing_detail_consent(self):
        with override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=False):
            accepted = self._accept(self._offer_preview()['terms_version'])
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        self.offer.engagement_terms_snapshot.pop('booking_source')
        self.offer.save(update_fields=['engagement_terms_snapshot'])
        proposed, _ = self.post(self.owner, f'shift-offers/{self.offer.pk}/propose-reduced-dates/',
                               {'occurrence_ids': [f'{self.first.pk}:{self.first.date}']})
        self.assertEqual(proposed.status_code, 200, proposed.data)
        proposal = self._awaiting_rows(self.client)[0]['reduced_date_proposal']
        self.assertIs(proposal['cancellation_policy_review_may_be_required'], True)
        self.assertNotIn('cancellation_compensation', proposal)
        detail = self.client.get(self.url).data['reduced_date_proposal']
        self.assertNotIn('cancellation_policy_consent_required', detail)
