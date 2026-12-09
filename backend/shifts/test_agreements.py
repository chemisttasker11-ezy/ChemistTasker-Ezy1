"""Accepted terms remain private, versioned, readable and safe to deliver once."""
from copy import deepcopy
from datetime import time, timedelta
from unittest.mock import patch

import fitz
from django.core import mail
from django.db import transaction
from django.template.loader import render_to_string
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding
from organizations.models import PharmacyAdmin
from shifts.agreement_delivery import deliver_agreement, deliver_pending_agreements
from shifts.agreement_documents import render_agreement_pdf
from shifts.agreements import record_booking_agreement
from shifts.engagement import shift_engagement_terms_version
from shifts.models import BookingAgreement, BookingAgreementDelivery, Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment


class AgreementCancellationTableTests(SimpleTestCase):
    @staticmethod
    def render(terms, **snapshot):
        return render_to_string('shifts/booking_agreement.html', {
            'agreement': {'version': 'synthetic-agreement-version'},
            'terms': terms, 'snapshot': snapshot,
        })

    def test_render_uses_frozen_percentages_and_does_not_claim_manager_acceptance(self):
        html = self.render({'cancellation_compensation': {
            'policy_version': 'synthetic-frozen-policy',
            'notice_bands': [{'minimum_notice_hours': 36, 'percent': 4}],
            'before_start_percent': 17, 'at_or_after_start_percent': 21,
        }}, cancellation_agreement_token='not-for-disclosure')
        self.assertIn('synthetic-frozen-policy', html)
        self.assertIn('At least 36 hours', html)
        self.assertIn('Less than 36 hours before start', html)
        self.assertIn('>17%<', html)
        self.assertIn('>21%<', html)
        self.assertNotIn('Pharmacy manager accepted', html)
        self.assertNotIn('not-for-disclosure', html)

    def test_legacy_record_displays_its_own_recorded_policy_and_timestamp(self):
        html = self.render({'cancellation_policy': {
            'version': 'synthetic-historical-policy',
            'bands': [{'notice': 'Historical terms', 'percent': 18}],
        }}, manager_cancellation_acknowledgement={
            'accepted_at': '2026-01-11T01:02:03Z', 'accepted_by_user_id': 'not-for-disclosure',
        })
        self.assertIn('synthetic-historical-policy', html)
        self.assertIn('2026-01-11T01:02:03Z', html)
        self.assertNotIn('not-for-disclosure', html)
        self.assertNotIn('Pharmacy cancellation pay', self.render({}))


class AgreementFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Agreed Pharmacy')
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.street_address = '10 Agreed Street'
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['street_address', 'timezone'])
        self.worker = make_user('PHARMACIST', first_name='Accepted', last_name='Worker')
        PharmacistOnboarding.objects.create(user=self.worker, verified=True)
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='LOCUM', status=Membership.Status.ACCEPTED, is_active=True)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                          role_needed='PHARMACIST', employment_type='LOCUM',
                                          visibility='LOCUM_CASUAL', single_user_only=True)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=timezone.localdate() + timedelta(days=10),
                                              start_time=time(9), end_time=time(17), rate='75.00')
        self.offer = ShiftOffer.objects.create(shift=self.shift, user=self.worker)
        self.terms = {
            'acceptance_required': True, 'engagement_kind': 'INDEPENDENT_CONTRACTOR',
            'payment_preference': 'ABN', 'settlement_channel': 'INVOICE',
            'pharmacy_name': self.pharmacy.name, 'pharmacy_abn': self.pharmacy.abn,
            'worker_name': self.worker.get_full_name(), 'role': 'PHARMACIST',
            'provider_abn': '51824753556', 'gst_registered': True,
            'relationship_notice': 'Recorded relationship notice.',
            'occurrences': [{'slot_id': self.slot.pk, 'date': str(self.slot.date),
                             'start_time': '09:00:00', 'end_time': '17:00:00', 'agreed_rate': '75.00'}],
            'tfn_number': 'PRIVATE-TFN', 'bank_account_number': 'PRIVATE-BANK',
            'super': {'member_number': 'PRIVATE-SUPER'},
        }
        self.list_url = f'/api/v1/shifts/{self.shift.pk}/agreements/'

    def accept(self):
        with patch('shifts.engagement.build_shift_engagement_terms', return_value=deepcopy(self.terms)), \
                patch('billing.utils.get_billing_state_for_pharmacy', return_value='FREE'):
            result = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {
                'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
                'terms_version': shift_engagement_terms_version(self.terms),
            }, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.offer.refresh_from_db()
        return BookingAgreement.objects.get(offer=self.offer)

    @staticmethod
    def pdf_url(row):
        return f'/api/v1/shift-agreements/{row.pk}/pdf/'

    @staticmethod
    def pdf_text(content):
        with fitz.open(stream=content, filetype='pdf') as document:
            return '\n'.join(page.get_text() for page in document)


class AgreementTests(AgreementFixture, TestCase):
    def test_anonymous_pending_copy_is_private_until_genuine_manager_confirmation(self):
        from shifts.test_shift_actions_contract import confirm_free_booking
        self.shift.post_anonymously = True
        self.shift.save(update_fields=['post_anonymously'])
        agreement = self.accept()
        worker_delivery = agreement.deliveries.get(user=self.worker)
        self.assertEqual(client_for(self.worker).get(self.list_url).data, [])
        denied = client_for(self.worker).get(self.pdf_url(agreement))
        self.assertEqual(denied.status_code, 404)
        self.assertNotIn(self.pharmacy.name, str(denied.data))
        self.assertEqual(len(client_for(self.owner).get(self.list_url).data), 1)
        with patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            self.assertEqual(deliver_agreement(worker_delivery.pk), 'pending')
        smtp.assert_not_called()
        worker_delivery.refresh_from_db()
        self.assertEqual(worker_delivery.attempts, 0)
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertTrue(self.offer.slot_assignments.exists())
        available = client_for(self.worker).get(self.pdf_url(agreement))
        self.assertEqual(available.status_code, 200)
        self.assertIn(self.pharmacy.name, self.pdf_text(available.content))
        BookingAgreementDelivery.objects.filter(pk=worker_delivery.pk).update(retry_at=None)
        with patch('shifts.agreement_delivery.render_agreement_pdf', return_value=b'%PDF-accepted-version'), \
                patch('shifts.agreement_delivery.EmailMessage.send', return_value=1) as smtp:
            self.assertEqual(deliver_agreement(worker_delivery.pk), 'sent')
        smtp.assert_called_once()

    def test_losing_or_withdrawn_anonymous_offer_never_discloses_queued_copy(self):
        self.shift.post_anonymously = True
        self.shift.save(update_fields=['post_anonymously'])
        agreement = self.accept()
        worker_delivery = agreement.deliveries.get(user=self.worker)
        for state in (ShiftOffer.Status.DECLINED, ShiftOffer.Status.EXPIRED):
            self.offer.status = state
            self.offer.save(update_fields=['status'])
            BookingAgreementDelivery.objects.filter(pk=worker_delivery.pk).update(status='pending', retry_at=None)
            with patch('shifts.agreement_delivery.render_agreement_pdf') as render, \
                    patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
                self.assertEqual(deliver_agreement(worker_delivery.pk), 'cancelled')
            render.assert_not_called()
            smtp.assert_not_called()
            self.assertEqual(client_for(self.worker).get(self.list_url).data, [])
            self.assertEqual(client_for(self.worker).get(self.pdf_url(agreement)).status_code, 404)

    def test_real_acceptance_records_both_parties_once_and_keeps_frozen_source(self):
        agreement = self.accept()
        self.assertEqual(set(agreement.deliveries.values_list('user_id', flat=True)), {self.owner.pk, self.worker.pk})
        self.assertEqual(record_booking_agreement(self.offer).pk, agreement.pk)
        self.pharmacy.name = 'Renamed Pharmacy'
        self.pharmacy.street_address = '99 New Address'
        self.pharmacy.save(update_fields=['name', 'street_address'])
        self.worker.first_name = 'Renamed'
        self.worker.save(update_fields=['first_name'])
        self.slot.rate = '999.00'
        self.slot.save(update_fields=['rate'])
        self.assertEqual(record_booking_agreement(self.offer).pk, agreement.pk)
        result = client_for(self.worker).get(self.pdf_url(agreement))
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result['Cache-Control'], 'private, no-store')
        text = self.pdf_text(result.content)
        for expected in ('Agreed Pharmacy', 'Accepted Worker', '10 Agreed Street', '75.00', agreement.version):
            self.assertIn(expected, text)
        for private in ('PRIVATE-TFN', 'PRIVATE-BANK', 'PRIVATE-SUPER', 'Renamed', '99 New Address', '999.00'):
            self.assertNotIn(private, text)
            self.assertNotIn(private, str(agreement.snapshot))
        self.assertEqual(BookingAgreement.objects.count(), 1)
        self.assertEqual(BookingAgreementDelivery.objects.count(), 2)

    def test_rollback_leaves_no_agreement_or_delivery_intent(self):
        with self.assertRaises(RuntimeError), transaction.atomic():
            self.accept()
            raise RuntimeError('Roll back acceptance')
        self.assertFalse(BookingAgreement.objects.exists())
        self.assertFalse(BookingAgreementDelivery.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def test_private_download_and_list_recheck_worker_and_current_manager_scope(self):
        agreement = self.accept()
        manager = make_user('OWNER')
        role = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                             admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        with patch('shifts.agreement_views.render_agreement_pdf', return_value=b'%PDF-safe'):
            for actor in (self.owner, self.worker, manager):
                self.assertEqual(client_for(actor).get(self.pdf_url(agreement)).status_code, 200)
                self.assertEqual(len(client_for(actor).get(self.list_url).data), 1)
            role.is_active = False
            role.save(update_fields=['is_active'])
            for actor in (manager, make_user('OWNER'), make_user('PHARMACIST')):
                self.assertEqual(client_for(actor).get(self.pdf_url(agreement)).status_code, 404)
                self.assertEqual(client_for(actor).get(self.list_url).status_code, 404)
            self.assertIn(client_for().get(self.pdf_url(agreement)).status_code, (401, 403))
            self.offer.status = ShiftOffer.Status.DECLINED
            self.offer.save(update_fields=['status'])
            self.assertEqual(client_for(self.worker).get(self.pdf_url(agreement)).status_code, 200)

    def test_unaccepted_offers_do_not_fabricate_agreements_or_manager_email_authority(self):
        self.assertIsNone(record_booking_agreement(self.offer))
        communications = make_user('OWNER')
        PharmacyAdmin.objects.create(user=communications, pharmacy=self.pharmacy, is_active=True,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        agreement = self.accept()
        self.assertFalse(agreement.deliveries.filter(user=communications).exists())
        self.assertEqual(client_for(communications).get(self.list_url).status_code, 404)

    @override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
    def test_reduced_dates_make_new_copy_and_only_confirmed_version_is_emailed(self):
        from shifts.test_shift_actions_contract import confirm_free_booking

        later = ShiftSlot.objects.create(shift=self.shift, date=self.slot.date + timedelta(days=1),
                                         start_time=time(9), end_time=time(17), rate='75.00')
        self.terms['occurrences'].append({**self.terms['occurrences'][0], 'slot_id': later.pk, 'date': str(later.date)})
        original = self.accept()
        proposed = client_for(self.owner).post(f'/api/v1/shift-offers/{self.offer.pk}/propose-reduced-dates/',
                    {'occurrence_ids': [f'{self.slot.pk}:{self.slot.date}']}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        self.offer.refresh_from_db()
        result = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/decide-reduced-dates/',
                    {'version': self.offer.reduced_date_proposal['version'], 'decision': 'accept'}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        versions = client_for(self.worker).get(self.list_url).data
        self.assertEqual([row['current'] for row in versions], [True, False])
        latest = BookingAgreement.objects.get(pk=versions[0]['id'])
        self.assertNotEqual(latest.version, original.version)
        self.assertEqual(len(latest.snapshot['occurrences']), 1)
        original.refresh_from_db()
        self.assertEqual(len(original.snapshot['occurrences']), 2)
        self.assertEqual(deliver_pending_agreements(), [])
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(deliver_pending_agreements(), ['cancelled', 'cancelled', 'sent', 'sent'])
        self.assertEqual(len(mail.outbox), 2)
        for message in mail.outbox:
            attachment = self.pdf_text(message.attachments[0][1])
            self.assertIn(latest.version, attachment)
            self.assertNotIn(original.version, attachment)
        self.assertEqual(client_for(self.worker).get(self.pdf_url(original)).status_code, 200)

    def test_only_mutually_accepted_amendment_creates_new_version(self):
        original = self.accept()
        self.offer.status = ShiftOffer.Status.ACCEPTED
        self.offer.save(update_fields=['status'])
        assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.slot.date,
            user=self.worker, source_offer=self.offer, unit_rate='75.00', settlement_channel='INVOICE',
            engagement_terms_snapshot=self.offer.engagement_terms_snapshot,
            engagement_terms_accepted_at=self.offer.engagement_terms_accepted_at)
        base = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{assignment.pk}'
        proposal = client_for(self.owner).post(f'{base}/propose-amendment/', {'notes': 'Bring the agreed badge.'}, format='json')
        self.assertEqual(proposal.status_code, 200, proposal.data)
        version = proposal.data['proposal']['version']
        self.assertEqual(client_for(self.owner).post(f'{base}/decide-amendment/',
             {'version': version, 'decision': 'accept'}, format='json').status_code, 403)
        self.assertEqual(BookingAgreement.objects.count(), 1)
        accepted = client_for(self.worker).post(f'{base}/decide-amendment/',
             {'version': version, 'decision': 'accept'}, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        latest = BookingAgreement.objects.exclude(pk=original.pk).get()
        self.assertEqual(latest.snapshot['occurrences'][0]['notes'], 'Bring the agreed badge.')
        self.assertNotIn('notes', original.snapshot['occurrences'][0])
        assignment.refresh_from_db()
        self.assertEqual(record_booking_agreement(self.offer, assignment=assignment).pk, latest.pk)
        self.assertEqual(BookingAgreementDelivery.objects.count(), 4)

    def test_booking_change_display_zone_uses_the_accepted_site_on_both_boards(self):
        self.accept()
        self.offer.status = ShiftOffer.Status.ACCEPTED
        self.offer.engagement_terms_snapshot = {
            **self.offer.engagement_terms_snapshot,
            'booking_occurrence_ids': [f'{self.slot.pk}:{self.slot.date}'],
        }
        self.offer.save(update_fields=['status', 'engagement_terms_snapshot'])
        assignment = ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=self.worker,
            source_offer=self.offer, unit_rate='75.00', settlement_channel='INVOICE',
            engagement_terms_snapshot=self.offer.engagement_terms_snapshot,
            engagement_terms_accepted_at=self.offer.engagement_terms_accepted_at,
        )
        for site, expected in (
            ({'timezone': 'Australia/Sydney'}, 'Australia/Sydney'),
            ({'street_address': 'Unknown synthetic booked site'}, None),
        ):
            with self.subTest(site=site):
                assignment.engagement_terms_snapshot = {
                    **assignment.engagement_terms_snapshot, 'booking_site': site,
                }
                assignment.save(update_fields=['engagement_terms_snapshot'])
                for viewer, endpoint in (
                    (self.owner, 'shifts/confirmed/'),
                    (self.worker, 'my-confirmed-shifts/'),
                ):
                    response = client_for(viewer).get(f'/api/v1/{endpoint}')
                    self.assertEqual(response.status_code, 200, response.data)
                    rows = response.data['results'] if isinstance(response.data, dict) else response.data
                    booked = next(row for row in rows if row['id'] == self.shift.pk)
                    (change,) = booked['booking_changes']
                    self.assertEqual(change['assignment_id'], assignment.pk)
                    self.assertEqual(change['display_timezone'], expected)
                    self.assertEqual((change['start_time'], change['end_time']), ('09:00:00', '17:00:00'))

    def test_first_copy_after_legacy_amendment_preserves_other_agreed_changes_and_site(self):
        from shifts.pharmacy_changes import booking_site
        later = ShiftSlot.objects.create(shift=self.shift, date=self.slot.date + timedelta(days=1),
                                         start_time=time(9), end_time=time(17), rate='75.00')
        self.terms['occurrences'].append({**self.terms['occurrences'][0], 'slot_id': later.pk, 'date': str(later.date)})
        self.accept()
        BookingAgreement.objects.all().delete()  # legacy booking created before agreement copies existed
        rows = []
        for slot, version, note in ((self.slot, 'new-change', 'New accepted note'), (later, 'older-change', 'Earlier accepted note')):
            rows.append(ShiftSlotAssignment.objects.create(shift=self.shift, slot=slot, slot_date=slot.date,
                user=self.worker, source_offer=self.offer, unit_rate='75.00',
                engagement_terms_snapshot={**self.offer.engagement_terms_snapshot, 'booking_site': booking_site(self.pharmacy),
                  'agreed_booking_changes': {'version': version, 'start_time': '09:00:00', 'end_time': '17:00:00', 'break_minutes': 30, 'notes': note}}))
        self.pharmacy.street_address = '99 Changed Street'
        self.pharmacy.save(update_fields=['street_address'])
        copied = record_booking_agreement(self.offer, assignment=rows[0])
        self.assertEqual([row['notes'] for row in copied.snapshot['occurrences']], ['New accepted note', 'Earlier accepted note'])
        self.assertEqual(copied.snapshot['booking_site']['street_address'], '10 Agreed Street')


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class AgreementDeliveryTests(AgreementFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.agreement = self.accept()
        self.delivery = self.agreement.deliveries.get(user=self.worker)

    def confirm(self):
        from shifts.test_shift_actions_contract import confirm_free_booking
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertTrue(self.offer.slot_assignments.exists())

    def test_both_parties_receive_attached_version_once(self):
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        with patch('shifts.agreement_delivery.render_agreement_pdf', wraps=render_agreement_pdf) as render:
            self.assertEqual(deliver_pending_agreements(), [])
        render.assert_not_called()
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(self.agreement.deliveries.exclude(status='pending', attempts=0).exists())
        self.confirm()
        self.assertEqual(deliver_pending_agreements(), ['sent', 'sent'])
        self.assertEqual(deliver_pending_agreements(), [])
        self.assertEqual(deliver_agreement(self.delivery.pk), 'sent')
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual({message.to[0] for message in mail.outbox}, {self.owner.email, self.worker.email})
        for message in mail.outbox:
            attachment = message.attachments[0]
            self.assertEqual(attachment[2], 'application/pdf')
            self.assertIn(self.agreement.version, self.pdf_text(attachment[1]))
            self.assertNotIn('PRIVATE-', self.pdf_text(attachment[1]))

    def test_direct_retry_before_confirmation_does_not_prepare_or_send(self):
        with patch('shifts.agreement_delivery.render_agreement_pdf') as render, \
             patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            self.assertEqual(deliver_agreement(self.delivery.pk), 'pending')
            self.delivery.refresh_from_db()
            self.assertEqual(self.delivery.attempts, 0)
        render.assert_not_called()
        smtp.assert_not_called()

    def test_a_status_marked_accepted_without_a_real_assignment_is_not_confirmation(self):
        self.offer.status = ShiftOffer.Status.ACCEPTED
        self.offer.save(update_fields=['status'])
        self.assertFalse(self.offer.slot_assignments.exists())
        with patch('shifts.agreement_delivery.render_agreement_pdf') as render, \
             patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            self.assertEqual(deliver_pending_agreements(), ['cancelled', 'cancelled'])
        render.assert_not_called()
        smtp.assert_not_called()

    def test_mutually_accepted_amendment_emails_its_own_confirmed_copy_once(self):
        self.confirm()
        self.assertEqual(deliver_pending_agreements(), ['sent', 'sent'])
        mail.outbox.clear()
        assignment = self.offer.slot_assignments.get()
        base = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{assignment.pk}'
        proposed = client_for(self.owner).post(f'{base}/propose-amendment/', {
            'notes': 'Bring the agreed badge.',
        }, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        self.assertEqual(deliver_pending_agreements(), [])
        self.assertEqual(len(mail.outbox), 0)
        accepted = client_for(self.worker).post(f'{base}/decide-amendment/', {
            'version': proposed.data['proposal']['version'], 'decision': 'accept',
        }, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        amended = self.offer.agreements.exclude(pk=self.agreement.pk).get()
        self.assertEqual(deliver_pending_agreements(), ['sent', 'sent'])
        self.assertEqual(deliver_pending_agreements(), [])
        self.assertEqual({message.to[0] for message in mail.outbox}, {self.owner.email, self.worker.email})
        self.assertEqual(len(mail.outbox), 2)
        for message in mail.outbox:
            text = self.pdf_text(message.attachments[0][1])
            self.assertIn(amended.version, text)
            self.assertIn('Bring the agreed badge.', text)
        self.assertEqual(self.agreement.deliveries.filter(status='sent').count(), 2)

    def test_scope_and_mailbox_change_during_preparation_cancel_without_smtp(self):
        self.confirm()
        for case in ('inactive', 'mailbox'):
            BookingAgreementDelivery.objects.filter(pk=self.delivery.pk).update(status='pending', attempts=0)
            self.worker.is_active = True
            self.worker.email = self.delivery.recipient
            self.worker.save(update_fields=['is_active', 'email'])
            def change_then_render(_agreement):
                if case == 'inactive': self.worker.is_active = False
                else: self.worker.email = 'changed@example.test'
                self.worker.save(update_fields=['is_active', 'email'])
                return b'%PDF-synthetic'
            with patch('shifts.agreement_delivery.render_agreement_pdf', side_effect=change_then_render), \
                    patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
                self.assertEqual(deliver_agreement(self.delivery.pk), 'cancelled')
            smtp.assert_not_called()

    def test_anonymous_booking_cancelled_during_rendering_is_not_disclosed(self):
        from shifts.cancellation import cancel_upcoming_assignments
        from shifts.test_shift_actions_contract import confirm_free_booking
        self.shift.post_anonymously = True
        self.shift.save(update_fields=['post_anonymously'])
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertTrue(self.offer.slot_assignments.exists())
        def cancel_then_render(_agreement):
            cancelled = cancel_upcoming_assignments(self.worker)
            self.assertEqual(len(cancelled['cancelled']), 1)
            return b'%PDF-private-copy'
        with patch('shifts.agreement_delivery.render_agreement_pdf', side_effect=cancel_then_render), \
                patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            self.assertEqual(deliver_agreement(self.delivery.pk), 'cancelled')
        smtp.assert_not_called()
        self.assertEqual(client_for(self.worker).get(self.pdf_url(self.agreement)).status_code, 404)

    def test_revoked_manager_is_not_emailed(self):
        manager = make_user('OWNER')
        role = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                             admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        delivery = BookingAgreementDelivery.objects.create(agreement=self.agreement, user=manager, recipient=manager.email)
        role.is_active = False
        role.save(update_fields=['is_active'])
        with patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            self.assertEqual(deliver_agreement(delivery.pk), 'cancelled')
        smtp.assert_not_called()

    def test_preparation_failure_retries_but_uncertain_smtp_never_retries(self):
        self.confirm()
        with patch('shifts.agreement_delivery.render_agreement_pdf', side_effect=ValueError('render unavailable')), \
                patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            self.assertEqual(deliver_agreement(self.delivery.pk), 'failed')
        smtp.assert_not_called()
        BookingAgreementDelivery.objects.filter(pk=self.delivery.pk).update(retry_at=timezone.now() - timedelta(seconds=1))
        with patch('shifts.agreement_delivery.render_agreement_pdf', return_value=b'%PDF-synthetic'), \
                patch('shifts.agreement_delivery.EmailMessage.send', side_effect=TimeoutError('Unknown provider outcome')) as smtp:
            self.assertEqual(deliver_agreement(self.delivery.pk), 'uncertain')
            self.assertEqual(deliver_agreement(self.delivery.pk), 'uncertain')
        smtp.assert_called_once()

    def test_abandoned_preparation_recovers_but_sending_claim_is_fenced(self):
        self.confirm()
        stale = timezone.now() - timedelta(minutes=15)
        self.agreement.deliveries.filter(user=self.owner).update(status='sending', claimed_at=stale)
        self.agreement.deliveries.filter(user=self.worker).update(status='preparing', claimed_at=stale)
        with patch('shifts.agreement_delivery.render_agreement_pdf', return_value=b'%PDF-synthetic'):
            self.assertEqual(deliver_pending_agreements(), ['sent'])
        self.assertEqual(self.agreement.deliveries.get(user=self.owner).status, 'uncertain')
        self.assertEqual(len(mail.outbox), 1)

    def test_outer_transaction_refuses_smtp_before_a_durable_claim(self):
        with patch('shifts.agreement_delivery.EmailMessage.send') as smtp:
            with self.assertRaises(RuntimeError), transaction.atomic():
                deliver_agreement(self.delivery.pk)
        smtp.assert_not_called()
