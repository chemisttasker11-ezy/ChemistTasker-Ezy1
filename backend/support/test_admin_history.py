from types import SimpleNamespace
from unittest.mock import patch

from django.contrib import admin
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser, Permission
from django.core.exceptions import PermissionDenied
from django.http import Http404
from django.http import HttpResponse
from django.test import RequestFactory, TestCase

from core.admin_site import ChemistTaskerOTPAdminSite
from support.admin import AdminActionAdmin
from support.models import AdminAction


class PermanentAdminHistoryTests(TestCase):
    def setUp(self):
        self.staff = get_user_model().objects.create_user(
            email="support@example.test", password="test", role="OWNER", is_staff=True,
        )
        self.staff.is_verified = lambda: True
        self.factory = RequestFactory()
        self.site = ChemistTaskerOTPAdminSite(name="history_test")

    def request(self, method="post", data=None, user=None):
        request = getattr(self.factory, method)("/admin/users/user/1/change/", data or {})
        request.user = user or self.staff
        request._dont_enforce_csrf_checks = True
        request.resolver_match = SimpleNamespace(url_name="users_user_change", kwargs={"object_id": "1"})
        return request

    def only_new_action(self, seen):
        # occurred_at ties within one Windows clock tick (15.6 ms) and the UUID
        # tiebreak is random, so .first() can return an older row.
        action = AdminAction.objects.exclude(pk__in=seen).get()
        seen.add(action.pk)
        return action

    def test_success_records_safe_metadata_and_survives_actor_removal(self):
        request = self.request(data={"password": "never-copy-this", "reason": "private", "token": "secret"})
        response = self.site.admin_view(lambda request: HttpResponse(status=204))(request)
        self.assertEqual(response.status_code, 204)
        action = AdminAction.objects.get()
        self.assertEqual(action.actor_reference, str(self.staff.pk))
        self.assertEqual(action.operation, "users_user_change")
        self.assertEqual(action.target_reference, "1")
        self.assertEqual(action.response_status, 204)
        self.assertNotIn("never-copy-this", str(action.__dict__))
        self.assertNotIn("secret", str(action.__dict__))
        self.staff.delete()
        self.assertEqual(AdminAction.objects.count(), 1)

    def test_read_and_unverified_requests_do_not_record_or_execute_mutations(self):
        calls = []
        def view(request):
            calls.append(request.method)
            return HttpResponse()
        self.site.admin_view(view)(self.request("get"))
        self.assertEqual(calls, ["GET"])
        self.staff.is_verified = lambda: False
        response = self.site.admin_view(view)(self.request())
        self.assertEqual(response.status_code, 302)
        self.assertEqual(calls, ["GET"])
        self.assertFalse(AdminAction.objects.exists())

    def test_anonymous_and_nonstaff_cannot_reach_mutation(self):
        def view(request):
            self.fail("Unauthorised action executed")
        self.assertEqual(self.site.admin_view(view)(self.request(user=AnonymousUser())).status_code, 302)
        self.staff.is_staff = False
        self.assertEqual(self.site.admin_view(view)(self.request()).status_code, 302)
        self.assertFalse(AdminAction.objects.exists())

    def test_denied_authorized_staff_action_keeps_http_outcome(self):
        response = self.site.admin_view(lambda request: HttpResponse(status=403))(self.request())
        self.assertEqual(response.status_code, 403)
        self.assertEqual(AdminAction.objects.get().response_status, 403)

    def test_logout_keeps_the_authenticated_actor_in_history(self):
        actor_id = self.staff.pk
        def logout(request):
            request.user = AnonymousUser()
            return HttpResponse(status=302)
        self.site.admin_view(logout)(self.request())
        self.assertEqual(AdminAction.objects.get().actor_reference, str(actor_id))

    def test_missing_audit_persistence_rolls_back_successful_action(self):
        def view(request):
            get_user_model().objects.filter(pk=self.staff.pk).update(first_name="changed")
            return HttpResponse(status=302)
        with patch("core.admin_site.record_admin_request", side_effect=RuntimeError("audit unavailable")):
            with self.assertRaisesMessage(RuntimeError, "audit unavailable"):
                self.site.admin_view(view)(self.request())
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.first_name, "")
        self.assertFalse(AdminAction.objects.exists())

    def test_history_cannot_be_modified_or_deleted_through_model_or_queryset(self):
        self.site.admin_view(lambda request: HttpResponse())(self.request())
        action = AdminAction.objects.get()
        for mutation in (
            lambda: action.save(), lambda: action.delete(),
            lambda: AdminAction.objects.filter(pk=action.pk).update(response_status=204),
            lambda: AdminAction.objects.filter(pk=action.pk).delete(),
        ):
            with self.assertRaises(ValueError):
                mutation()
        self.assertEqual(AdminAction.objects.get().response_status, 200)

    def test_registered_action_metadata_retains_safe_references_without_arbitrary_input(self):
        class ExampleAdmin(admin.ModelAdmin):
            actions = ("test_action",)

            @admin.action(description="Example")
            def test_action(self, request, queryset):
                return None

            def changelist_view(self, request, extra_context=None):
                return HttpResponse()

        model_admin = ExampleAdmin(get_user_model(), self.site)
        self.staff.is_superuser = True
        self.site.admin_view(model_admin.changelist_view)(self.request(data={
            "action": "test_action", "_selected_action": ["1", "2", "1"],
        }))
        action = AdminAction.objects.get()
        self.assertEqual(action.target_type, "users.User")
        self.assertEqual(action.action_name, "test_action")
        self.assertEqual(action.selected_count, 2)
        self.assertEqual(action.selected_references, ["1", "2"])
        self.site.admin_view(model_admin.changelist_view)(self.request(data={"action": "personal@example.test"}))
        self.assertEqual(self.only_new_action({action.pk}).action_name, "")

    def test_history_export_requires_view_permission_and_preserves_private_cache_control(self):
        self.site.admin_view(lambda request: HttpResponse())(self.request())
        model_admin = AdminActionAdmin(AdminAction, self.site)
        request = self.request()
        self.assertEqual(model_admin.export_selected_history(request, AdminAction.objects.all()).status_code, 403)
        self.staff.user_permissions.add(Permission.objects.get(codename="view_adminaction", content_type__app_label="support"))
        user = get_user_model().objects.get(pk=self.staff.pk)
        response = model_admin.export_selected_history(self.request(user=user), AdminAction.objects.all())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertIn(b'"operation": "users_user_change"', response.content)
        self.assertFalse(model_admin.has_add_permission(request))
        self.assertFalse(model_admin.has_change_permission(request))
        self.assertFalse(model_admin.has_delete_permission(request))

    def test_bulk_action_uses_the_clicked_selector_and_discards_unsafe_object_references(self):
        class ExampleAdmin(admin.ModelAdmin):
            actions = ("approve",)
            @admin.action(description="Approve")
            def approve(self, request, queryset):
                return None
            def changelist_view(self, request, extra_context=None):
                return HttpResponse()
        self.staff.is_superuser = True
        model_admin = ExampleAdmin(get_user_model(), self.site)
        request = self.request(data={"action": ["approve", ""], "index": "0", "_selected_action": ["12", "21"]})
        request.resolver_match.kwargs["object_id"] = "synthetic-private-reference"
        self.site.admin_view(model_admin.changelist_view)(request)
        action = AdminAction.objects.get()
        self.assertEqual(action.action_name, "approve")
        self.assertEqual(action.selected_references, ["12", "21"])
        self.assertEqual(action.target_reference, "")

    def test_raised_permission_denied_rolls_back_mutation_but_records_denial(self):
        class ExampleAdmin(admin.ModelAdmin):
            def change_view(self, request, object_id, extra_context=None):
                # A real ModelAdmin denial raises instead of returning a response.
                if not self.has_change_permission(request):
                    raise PermissionDenied
                return HttpResponse()
        model_admin = ExampleAdmin(get_user_model(), self.site)
        with self.assertRaises(PermissionDenied):
            self.site.admin_view(model_admin.change_view)(self.request(), "1")
        self.assertEqual(AdminAction.objects.get().response_status, 403)

    def test_not_found_action_rolls_back_and_records_safe_metadata(self):
        def view(request):
            get_user_model().objects.filter(pk=self.staff.pk).update(first_name="changed")
            raise Http404
        with self.assertRaises(Http404):
            self.site.admin_view(view)(self.request())
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.first_name, "")
        self.assertEqual(AdminAction.objects.get().response_status, 404)

    def test_audit_action_selection_matches_actual_django_response_action(self):
        executed = []
        class ExampleAdmin(admin.ModelAdmin):
            actions = ("approve",)
            @admin.action(description="Approve")
            def approve(self, request, queryset):
                executed.extend(queryset.values_list("pk", flat=True))
                return HttpResponse(status=204)
            def message_user(self, *args, **kwargs):
                pass
            def changelist_view(self, request, extra_context=None):
                return self.response_action(request, self.get_queryset(request)) or HttpResponse(status=400)
        self.staff.is_superuser = True
        model_admin = ExampleAdmin(get_user_model(), self.site)
        seen = set()
        for actions, index, should_execute in [(["approve", ""], "0", True), (["approve", ""], "bogus", True),
                                                (["", "approve"], "999", True), (["approve", ""], "999", False)]:
            with self.subTest(actions=actions, index=index):
                executed.clear()
                request = self.request(data={"action": actions, "index": index, "_selected_action": [str(self.staff.pk)]})
                response = self.site.admin_view(model_admin.changelist_view)(request)
                self.assertEqual(executed, [self.staff.pk] if should_execute else [])
                self.assertEqual(response.status_code, 204 if should_execute else 400)
                action = self.only_new_action(seen)
                self.assertEqual(action.action_name, "approve" if should_execute else "")
                self.assertEqual(action.selected_references, [str(self.staff.pk)] if should_execute else [])

    def test_bulk_scope_matches_django_boolean_normalization(self):
        executed = []
        class ExampleAdmin(admin.ModelAdmin):
            actions = ("approve",)
            @admin.action(description="Approve")
            def approve(self, request, queryset):
                executed.extend(queryset.values_list("pk", flat=True))
                return HttpResponse(status=204)
            def changelist_view(self, request, extra_context=None):
                return self.response_action(request, self.get_queryset(request))
        other = get_user_model().objects.create_user(email="second@example.test", password="test", role="OWNER")
        self.staff.is_superuser = True
        model_admin = ExampleAdmin(get_user_model(), self.site)
        seen = set()
        for raw, all_rows in [("true", True), ("True", True), ("on", True), ("1", True), ("0", False), ("false", False)]:
            with self.subTest(raw=raw):
                executed.clear()
                request = self.request(data={"action": "approve", "_selected_action": [str(self.staff.pk)], "select_across": raw})
                self.assertEqual(self.site.admin_view(model_admin.changelist_view)(request).status_code, 204)
                self.assertEqual(set(executed), {self.staff.pk, other.pk} if all_rows else {self.staff.pk})
                self.assertEqual(self.only_new_action(seen).select_across, all_rows)
