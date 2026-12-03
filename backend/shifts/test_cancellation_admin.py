import json
from types import SimpleNamespace
from uuid import uuid4

from django.contrib.auth.models import Permission
from django.core.exceptions import PermissionDenied
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse

from core.admin_site import otp_admin_site
from shifts.booking_cancellation import submit_case_response
from shifts.cancellation_admin import (
    AppealAnswerDueFilter, BookingCancellationAdmin, CancellationActionInline, FirstReviewDueFilter, SupportDueFilter,
)
from shifts.cancellation_models import BookingCancellation
from shifts.test_booking_cancellation import CancellationFixture
from support.models import AdminAction


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationSupportAdminTests(CancellationFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.case = self.cancel()
        self.model_admin = BookingCancellationAdmin(BookingCancellation, otp_admin_site)
        self.factory = RequestFactory()
        self.support.is_verified = lambda: True

    def request(self, method='post', data=None, user=None):
        request = getattr(self.factory, method)('/admin/shifts/bookingcancellation/review/', data or {})
        request.user = user or self.support
        request._dont_enforce_csrf_checks = True
        request.resolver_match = SimpleNamespace(url_name='shifts_bookingcancellation_resolve', kwargs={'object_id': str(self.case.pk)})
        return request

    def test_no_raw_case_add_change_delete_or_history_mutation_path(self):
        request = self.request()
        self.assertFalse(self.model_admin.has_add_permission(request))
        self.assertFalse(self.model_admin.has_change_permission(request, self.case))
        self.assertFalse(self.model_admin.has_delete_permission(request, self.case))
        self.assertEqual(set(f.name for f in BookingCancellation._meta.fields) - set(self.model_admin.readonly_fields), set())
        inline = CancellationActionInline(BookingCancellation, otp_admin_site)
        self.assertFalse(inline.has_add_permission(request, self.case))
        self.assertFalse(inline.has_change_permission(request, self.case))
        self.assertFalse(inline.can_delete)

    def test_actual_admin_review_records_canonical_reason_before_after_and_retries_once(self):
        key = str(uuid4())
        data = {'outcome': 'uphold', 'summary': 'Reviewed both parties and the frozen booking.', 'request_key': key,
                'reason_code': 'EVIDENCE_REVIEW'}
        view = otp_admin_site.admin_view(self.model_admin.resolve_view)
        response = view(self.request(data=data), self.case.pk)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, reverse('otpadmin:shifts_bookingcancellation_change', args=[self.case.pk]))
        self.assertEqual(view(self.request(data=data), self.case.pk).status_code, 302)
        self.case.refresh_from_db()
        action = self.case.actions.get(kind='resolution_uphold')
        self.assertEqual(action.summary, data['summary'])
        self.assertEqual(action.original_actor_id, self.support.pk)
        self.assertEqual(action.before['state'], 'cancelled')
        self.assertEqual(action.after['state'], 'resolved')
        self.assertEqual(self.case.state, 'resolved')
        self.assertEqual(AdminAction.objects.filter(operation='shifts_bookingcancellation_resolve').count(), 2)

    def test_view_only_support_cannot_resolve_and_missing_reason_cannot_change_case(self):
        self.support.is_superuser = False
        self.support.save(update_fields=['is_superuser'])
        permission = Permission.objects.get(content_type__app_label='shifts', codename='view_bookingcancellation')
        self.support.user_permissions.add(permission)
        with self.assertRaises(PermissionDenied):
            self.model_admin.resolve_view(self.request(data={'outcome': 'uphold', 'request_key': uuid4()}), self.case.pk)
        self.support.is_superuser = True
        self.support.save(update_fields=['is_superuser'])
        response = self.model_admin.resolve_view(self.request(data={'outcome': 'uphold', 'request_key': uuid4()}), self.case.pk)
        self.assertIn('summary', response.context_data['form'].errors)
        self.case.refresh_from_db()
        self.assertEqual(self.case.state, 'cancelled')

    def test_private_proof_requires_separate_permission_and_is_never_in_default_export(self):
        submit_case_response(self.worker, case_id=self.case.pk, kind='dispute', message='Review requested.',
            request_key=uuid4(), evidence='Synthetic private medical evidence')
        response = self.model_admin.export_view(self.request('get'), self.case.pk)
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(b'Synthetic private', response.content)
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertEqual(AdminAction.objects.get().target_reference, str(self.case.pk))
        response = self.model_admin.export_view(self.request('get', {'include_evidence': '1'}), self.case.pk)
        self.assertIn('Synthetic private medical evidence', str(json.loads(response.content)))
        self.support.is_superuser = False
        self.support.save(update_fields=['is_superuser'])
        self.support.user_permissions.add(Permission.objects.get(content_type__app_label='shifts', codename='view_bookingcancellation'))
        with self.assertRaises(PermissionDenied):
            self.model_admin.export_view(self.request('get', {'include_evidence': '1'}), self.case.pk)
        self.assertEqual(self.model_admin.export_view(self.request('get'), self.case.pk).status_code, 200)

    def test_participants_and_revoked_support_cannot_export_global_case_history(self):
        for user in (self.worker, self.owner, self.other_owner):
            with self.assertRaises(PermissionDenied):
                self.model_admin.export_view(self.request('get', user=user), self.case.pk)
        # Even an earlier request/user instance cannot retain revoked authority.
        type(self.support).objects.filter(pk=self.support.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            self.model_admin.export_view(self.request('get'), self.case.pk)

    def test_resolution_template_and_overdue_financial_review_are_reachable(self):
        response = self.model_admin.resolve_view(self.request('get'), self.case.pk)
        response.render()
        self.assertContains(response, 'Record support action')
        self.assertContains(response, 'Record first support review without deciding the case')
        self.assertContains(response, 'Uphold after review')
        self.assertContains(response, 'Keep private evidence out of it')
        self.case.state = 'resolved'
        self.case.support_due_at = self.now
        self.case.save(update_fields=['state', 'support_due_at'])
        due = SupportDueFilter(self.request('get'), {'support_due': ['overdue']}, BookingCancellation, self.model_admin)
        self.assertTrue(due.queryset(self.request('get'), BookingCancellation.objects.all()).filter(pk=self.case.pk).exists())


    def test_new_queue_filters_distinguish_open_unknown_and_answered_clocks(self):
        request = self.request('get')
        def visible(clock_filter, selection):
            due = clock_filter(request, {clock_filter.parameter_name: [selection]}, BookingCancellation, self.model_admin)
            return due.queryset(request, BookingCancellation.objects.all()).filter(pk=self.case.pk).exists()

        BookingCancellation.objects.filter(pk=self.case.pk).update(support_first_review_due_at=self.now,
                                                                  appeal_response_due_at=self.now)
        self.assertTrue(visible(FirstReviewDueFilter, 'overdue'))
        self.assertTrue(visible(AppealAnswerDueFilter, 'overdue'))
        BookingCancellation.objects.filter(pk=self.case.pk).update(support_first_review_due_at=None,
                                                                  appeal_responded_at=self.now)
        self.assertTrue(visible(FirstReviewDueFilter, 'unconfigured'))
        self.assertFalse(visible(AppealAnswerDueFilter, 'overdue'))
        BookingCancellation.objects.filter(pk=self.case.pk).update(support_first_review_opened_at=None)
        self.assertFalse(visible(FirstReviewDueFilter, 'unconfigured'))
