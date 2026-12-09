"""Real PostgreSQL permanence, privacy and case export authorization."""
import json
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import DatabaseError, connection, transaction
from django.http import Http404
from django.test import RequestFactory, TestCase, TransactionTestCase

from support.admin import DomainActionAdmin
from support.case_history import export_case_history, register_case_history
from support.domain_history import public_action, record_domain_action
from support.models import AdminAction, DomainAction


class DomainHistoryTests(TestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_superuser(email='history-admin@example.test', password='synthetic', role='OWNER')
        self.subject = get_user_model().objects.create_user(email='private-subject@example.test', password='synthetic', role='PHARMACIST')
        self.request = RequestFactory().post('/admin/support/domainaction/export-case/')
        self.request.user = self.actor

    def record(self, **changes):
        values = dict(actor=self.actor, category='account', operation='support_correction',
            reason_code='SUPPORT_CORRECTION', target_type='users.User', target_reference=self.subject.pk,
            subject_references=[self.subject.pk], before={'is_active': True}, after={'is_active': True},
            changed_fields=['first_name'])
        values.update(changes)
        return record_domain_action(**values)

    def test_minimal_permanent_action_survives_both_actor_and_subject_deletion(self):
        row = self.record()
        actor, subject = self.actor.pk, self.subject.pk
        self.actor.delete()
        self.subject.delete()
        row.refresh_from_db()
        self.assertEqual(row.actor_reference, str(actor))
        self.assertEqual(row.subject_references, [str(subject)])
        self.assertNotIn('private-subject', json.dumps(row.before))
        self.assertEqual(row.changed_fields, ['first_name'])

    def test_retries_are_idempotent_and_conflicting_event_key_is_rejected(self):
        key = str(uuid4())
        row = self.record(event_key=key)
        self.assertEqual(self.record(event_key=key).pk, row.pk)
        with self.assertRaises(ValidationError):
            self.record(event_key=key, after={'is_active': False})
        self.assertEqual(DomainAction.objects.count(), 1)

    def test_case_projection_replaces_domain_action_with_matching_event_uuid(self):
        from support import case_history
        key = str(uuid4())
        row = self.record(event_key=key)
        original = case_history._SOURCES['users.User']
        self.addCleanup(case_history._SOURCES.__setitem__, 'users.User', original)
        register_case_history('users.User', 'users.view_user', lambda *args: [{
            'reference': key, 'occurred_at': row.occurred_at.isoformat(), 'actor': 'account_holder',
            'operation': row.operation, 'reason_code': 'EVIDENCE_REVIEW',
            'before': row.before, 'after': row.after,
        }])
        output = export_case_history(request=self.request, target_type='users.User',
            target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))
        self.assertEqual(len(output['records']), 1)
        self.assertEqual(output['records'][0]['reference'], key)
        self.assertEqual(output['records'][0]['reason_code'], 'SUPPORT_CORRECTION')
        self.assertEqual(output['records'][0]['actor'], 'platform_support')
        self.assertEqual(output['records'][0]['changed_fields'], [])

    def test_unapproved_facts_and_freeform_reasons_never_enter_permanent_history(self):
        for changes in [
            {'before': {'email': 'private@example.test'}}, {'after': {'state': 'token=private'}},
            {'after': {'amount_cents': True}}, {'after': {'fee_state': 'synthetic-secret'}},
            {'reason_code': 'A private document or person'}, {'after': {'expires_at': '2026-11-30T12:00:00'}},
            {'actor': self.subject},
        ]:
            with self.subTest(changes=changes), self.assertRaises((ValidationError, PermissionDenied)):
                self.record(**changes)
        self.assertFalse(DomainAction.objects.exists())

    def test_current_canonical_cancellation_remedies_are_explicitly_supported(self):
        from support.domain_history import safe_snapshot
        for remedy in ('not_requested', 'choice_required', 'repost_credit', 'refund_pending',
                       'refund_review', 'refund_confirmed', 'refund_submitted', 'no_show_pending',
                       'no_show_repost', 'no_show_review', 'pills_review', 'pills_returned',
                       'repost_pills', 'repost_completed', 'repost_review'):
            self.assertEqual(safe_snapshot({'platform_remedy': remedy}), {'platform_remedy': remedy})
        with self.assertRaises(ValidationError):
            safe_snapshot({'platform_remedy': 'private_provider_token'})

    def test_support_verification_snapshot_retains_qualification_flags_without_documents(self):
        from onboarding.admin_history import verification_snapshot
        profile = SimpleNamespace(verified=True, dispensary_qualification_verified=True,
                                  ahpra_proof_verified=False, certificate_verified=True,
                                  government_id='private-document-name', identity_secondary_file=None)
        value = verification_snapshot(profile)
        self.assertTrue(value['dispensary_qualification_verified'])
        self.assertFalse(value['ahpra_proof_verified'])
        self.assertTrue(value['certificate_verified'])
        self.assertTrue(value['evidence_present'])
        self.assertNotIn('private-document-name', json.dumps(value))

    def test_postgres_guards_block_raw_updates_and_deletes_on_both_histories(self):
        self.assertEqual(connection.vendor, 'postgresql', 'This regression requires real PostgreSQL triggers.')
        domain = self.record()
        generic = AdminAction.objects.create(actor_reference=str(self.actor.pk), operation='test', response_status=200)
        for row in (domain, generic):
            table = connection.ops.quote_name(row._meta.db_table)
            for query in (f'UPDATE {table} SET actor_reference=%s WHERE id=%s', f'DELETE FROM {table} WHERE id=%s'):
                values = ['0', row.pk] if query.startswith('UPDATE') else [row.pk]
                with self.subTest(model=type(row).__name__, query=query), self.assertRaises(DatabaseError):
                    with transaction.atomic(), connection.cursor() as cursor:
                        cursor.execute(query, values)
            row.refresh_from_db()
            self.assertEqual(row.actor_reference, str(self.actor.pk))

    def test_model_and_queryset_mutations_are_refused(self):
        row = self.record()
        for operation in (row.save, row.delete,
                          lambda: DomainAction.objects.filter(pk=row.pk).update(reason_code='USER_REQUEST'),
                          lambda: DomainAction.objects.filter(pk=row.pk).delete()):
            with self.assertRaises(ValueError):
                operation()

    def test_export_is_one_case_and_affected_account_without_staff_or_other_subject_ids(self):
        other = get_user_model().objects.create_user(email='other-private@example.test', password='synthetic', role='OWNER')
        row = self.record(subject_references=[self.subject.pk, other.pk])
        self.record(target_reference=other.pk, subject_references=[other.pk])
        output = export_case_history(request=self.request, target_type='users.User',
            target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))
        self.assertEqual(len(output['records']), 1)
        self.assertEqual(output['records'][0]['reference'], str(row.pk))
        self.assertNotIn('actor_reference', output['records'][0])
        self.assertNotIn('subject_references', output['records'][0])
        self.assertEqual(output['records'][0]['actor'], 'platform_support')
        self.assertEqual(DomainAction.objects.filter(category='export').get().after, {'record_count': 1})
        with self.assertRaises(Http404):
            export_case_history(request=self.request, target_type='users.User',
                target_reference=str(other.pk), subject_reference=str(self.subject.pk))

    def test_export_requires_all_current_permissions_and_revoked_staff_cannot_use_cached_user(self):
        self.record()
        self.actor.is_superuser = False
        self.actor.save(update_fields=['is_superuser'])
        codes = [('support', 'view_domainaction'), ('support', 'export_domainaction'), ('users', 'view_user')]
        for app, code in codes:
            with self.assertRaises(PermissionDenied):
                export_case_history(request=self.request, target_type='users.User',
                    target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))
            self.actor.user_permissions.add(Permission.objects.get(content_type__app_label=app, codename=code))
        self.assertEqual(len(export_case_history(request=self.request, target_type='users.User',
            target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))['records']), 1)
        type(self.actor).objects.filter(pk=self.actor.pk).update(is_staff=False)
        with self.assertRaises(PermissionDenied):
            export_case_history(request=self.request, target_type='users.User',
                target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))

    def test_export_audit_outage_returns_no_download(self):
        self.record()
        with patch('support.case_history.record_domain_action', side_effect=RuntimeError('audit unavailable')):
            with self.assertRaisesMessage(RuntimeError, 'audit unavailable'):
                export_case_history(request=self.request, target_type='users.User',
                    target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))
        self.assertFalse(DomainAction.objects.filter(category='export').exists())

    def test_canonical_legal_agreement_projection_excludes_document_body_and_other_accounts(self):
        from users.legal import current_legal_versions, record_legal_agreements
        rows = record_legal_agreements(user=self.subject, versions=current_legal_versions(), source='account')
        row = rows[0]
        output = export_case_history(request=self.request, target_type='users.LegalAgreement',
            target_reference=str(row.pk), subject_reference=str(self.subject.pk))
        self.assertEqual(output['records'], [{
            'reference': str(row.pk), 'occurred_at': row.accepted_at.isoformat(), 'actor': 'account_holder',
            'operation': 'legal_document_accepted', 'reason_code': 'SELF_REQUEST', 'before': {'accepted': False},
            'after': {'accepted': True, 'document': row.document, 'version': row.version,
                      'content_sha256': row.content_sha256}, 'changed_fields': ['accepted'],
        }])
        self.assertNotIn('document_snapshot', json.dumps(output))
        with self.assertRaises(Http404):
            export_case_history(request=self.request, target_type='users.LegalAgreement',
                target_reference=str(row.pk), subject_reference=str(self.actor.pk))
        with self.assertRaises(Http404):
            export_case_history(request=self.request, target_type='users.LegalAgreement',
                target_reference=str(uuid4()), subject_reference=str(self.subject.pk))

    def test_user_export_keeps_support_corrections_and_account_transitions(self):
        from users.lifecycle_models import AccountLifecycleAction
        correction = self.record()
        transition = AccountLifecycleAction.objects.create(subject_reference=self.subject.pk,
            actor_reference=self.subject.pk, reason_code='SELF_REQUEST', request_id=uuid4(),
            action='PAUSE', previous_state='ACTIVE', next_state='PAUSED',
            created_at=correction.occurred_at + timedelta(seconds=1))
        output = export_case_history(request=self.request, target_type='users.User',
            target_reference=self.subject.pk, subject_reference=self.subject.pk)
        self.assertEqual(output['records'], [public_action(correction, subject_reference=self.subject.pk), {
            'reference': str(transition.pk), 'occurred_at': transition.created_at.isoformat(),
            'actor': 'account_holder', 'operation': 'pause', 'reason_code': 'SELF_REQUEST',
            'before': {'state': 'ACTIVE'}, 'after': {'state': 'PAUSED'}, 'changed_fields': ['state'],
        }])

    def test_case_provider_cannot_inject_unapproved_fields_or_actor_identity(self):
        from support import case_history
        row = self.record()
        original = case_history._SOURCES['users.User']
        self.addCleanup(case_history._SOURCES.__setitem__, 'users.User', original)
        register_case_history('users.User', 'users.view_user', lambda *args: [{
            'reference': '12', 'occurred_at': row.occurred_at.isoformat(), 'actor': 'account_holder',
            'operation': 'account_paused', 'reason_code': 'SELF_REQUEST',
            'before': {'state': 'ACTIVE'}, 'after': {'state': 'PAUSED'}, 'actor_reference': 'private@example.test',
        }])
        output = export_case_history(request=self.request, target_type='users.User',
            target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))
        self.assertNotIn('private@example.test', json.dumps(output))
        register_case_history('users.User', 'users.view_user', lambda *args: [{
            'reference': '12', 'occurred_at': row.occurred_at.isoformat(), 'actor': 'account_holder',
            'operation': 'account_paused', 'reason_code': 'SELF_REQUEST', 'after': {'email': 'private@example.test'},
        }])
        with self.assertRaises(ValidationError):
            export_case_history(request=self.request, target_type='users.User',
                target_reference=str(self.subject.pk), subject_reference=str(self.subject.pk))


class DomainHistoryTransactionTests(TransactionTestCase):
    def test_evidence_writer_refuses_a_separate_transaction(self):
        actor = get_user_model().objects.create_superuser(email='transaction-admin@example.test', password='synthetic', role='OWNER')
        with self.assertRaisesMessage(RuntimeError, 'commit with its domain action'):
            record_domain_action(actor=actor, category='account', operation='test', reason_code='USER_REQUEST',
                target_type='users.User', target_reference=actor.pk, subject_references=[actor.pk], before={}, after={})
