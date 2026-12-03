"""Characterization of the deployed Celery task contracts (PR C: client_profile/tasks.py decomposition).

These tests pin what workers, beat, queued messages and callers rely on, and the current behaviour of the task
implementations. They reach the implementation through the registered task objects (``task.run.__globals__``) and
the Celery registry, never through a module path, so the same tests prove equivalence before and after the
implementation moves to its owning app. Known defects are pinned as they are (``CURRENT BEHAVIOUR``) and changed only
by a dedicated behaviour-fix commit.
"""
import inspect
from contextlib import nullcontext
from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone
from types import SimpleNamespace
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import make_owner_with_pharmacy, make_user

User = get_user_model()

LEGACY_TASKS = {
    # name: (signature, decorator queue, effective queue for string dispatch, effective queue for task.apply_async)
    "client_profile.tasks.verify_filefield_task": (
        "(model_name, object_pk, file_field, first_name=None, last_name=None, email=None, verification_field=None, **kwargs)",
        "ocr", "ocr", "ocr",
    ),
    "client_profile.tasks.verify_abn_task": (
        "(model_name, object_pk, abn_number, first_name, last_name, email, **kwargs)", "ocr", "ocr", "ocr",
    ),
    "client_profile.tasks.verify_ahpra_task": (
        "(model_name, object_pk, ahpra_number, first_name, last_name, email, **kwargs)", "ocr", "ocr", "ocr",
    ),
    "client_profile.tasks.run_all_verifications": (
        "(model_name, object_pk, is_create=False)", "default", "default", "default",
    ),
    "client_profile.tasks.final_evaluation": (
        "(model_name, object_pk, retry_count=0, is_reminder=False)", "default", "default", "default",
    ),
    "client_profile.tasks.send_shift_reminders": ("()", "notifications", "notifications", "notifications"),
    "client_profile.tasks.run_referee_reminder": (
        "(model_name: str, pk: int, ref_idx: int) -> None", "notifications", "notifications", "notifications",
    ),
    "client_profile.tasks.email_membership_application_submitted": (
        "(app_id: int)", "notifications", "notifications", "notifications",
    ),
    # A by-name dispatch (core.task_queue.async_task -> send_task) ignores the decorator queue; an explicit
    # CELERY_TASK_ROUTES entry keeps review_updated/rejected on "notifications" like submitted/approved.
    "client_profile.tasks.email_membership_application_review_updated": (
        "(app_id: int, changes: list[dict] | None = None)", "notifications", "notifications", "notifications",
    ),
    "client_profile.tasks.email_membership_application_approved": (
        "(app_id: int)", "notifications", "notifications", "notifications",
    ),
    "client_profile.tasks.email_membership_application_rejected": (
        "(app_id: int)", "notifications", "notifications", "notifications",
    ),
}

LEGACY_BEAT = {
    'ahpra-overdue-alerts': ('onboarding.tasks.alert_overdue_ahpra_checks', {}),
    "marketplace-escalations-every-minute": ("marketplace.tasks.process_goods_escalations", {}),
    "ethical-marketplace-escalations-every-minute": ("ethical_marketplace.tasks.process_ethical_escalations", {}),
    "calendar-birthdays-daily": ("client_profile.calendar_tasks.generate_all_birthday_events", {"queue": "notifications"}),
    "calendar-work-notes-hourly": ("client_profile.calendar_tasks.send_shift_start_work_note_notifications", {"queue": "notifications"}),
    "calendar-work-notes-9am-fallback": ("client_profile.calendar_tasks.send_9am_work_note_fallback", {"queue": "notifications"}),
    "booking-reminders-every-five-minutes": ("shifts.tasks.send_due_booking_reminders", {"queue": "notifications"}),
    "publish-editorial-revisions": ("public_hub.tasks.publish_scheduled_content", {}),
}


_LOADED = []


def celery_app():
    from core.celery import app

    if not _LOADED:  # load once, before any test patches django.apps
        app.loader.import_default_modules()
        _LOADED.append(True)
    return app


def task(name):
    return celery_app().tasks[name]


def impl(task_name, name):
    """A module-level name as the task implementation sees it (wherever that implementation lives)."""
    return task(task_name).run.__globals__[name]


def patch_impl(task_name, **names):
    """Patch the task implementation's collaborators with the supplied fixture.

    Pure provider/log fixtures have no database row. Their existing fetch stub
    also supplies the new row-lock boundary; real PostgreSQL tests exercise its
    account-state and contention guarantees in onboarding.test_account_erasure_fences.
    """
    if 'fetch_instance_with_retries' in names and 'locked_verification_profile' not in names:
        fetch = names['fetch_instance_with_retries']
        names['locked_verification_profile'] = lambda model, pk: nullcontext(fetch(model, pk))
    return mock.patch.dict(task(task_name).run.__globals__, names)


class TaskIdentityContractTests(SimpleTestCase):
    def test_every_legacy_task_is_registered_once_under_its_historical_name(self):
        app = celery_app()
        for name in LEGACY_TASKS:
            self.assertIn(name, app.tasks)
            self.assertEqual(app.tasks[name].name, name)

    def test_legacy_python_imports_are_the_registered_task_objects(self):
        from client_profile import tasks as legacy

        app = celery_app()
        for name in LEGACY_TASKS:
            attribute = name.rsplit(".", 1)[1]
            imported = getattr(legacy, attribute)
            imported = getattr(imported, "_get_current_object", lambda: imported)()  # shared_task returns a proxy
            self.assertIs(imported, app.tasks[name], name)

    def test_one_implementation_function_per_task_name(self):
        # a canonical task and a compatibility wrapper registered under the same name would differ here
        app = celery_app()
        functions = {}
        for name in LEGACY_TASKS:
            functions.setdefault(app.tasks[name].run, []).append(name)
        self.assertTrue(all(len(names) == 1 for names in functions.values()))

    def test_no_task_name_is_declared_twice_in_shipped_code(self):
        # Celery keeps the last registration under a name silently; a compatibility wrapper registered under a
        # canonical task's name would replace it depending on import order.
        import ast as ast_module

        from core.test_backend_ownership_boundaries import runtime_files

        declared = {}
        for rel, _path, tree in runtime_files():
            for node in ast_module.walk(tree):
                if not isinstance(node, (ast_module.FunctionDef, ast_module.AsyncFunctionDef)):
                    continue
                for decorator in node.decorator_list:
                    if not isinstance(decorator, ast_module.Call):
                        continue
                    for keyword in decorator.keywords:
                        if keyword.arg == "name" and isinstance(keyword.value, ast_module.Constant):
                            declared.setdefault(keyword.value.value, []).append(f"{rel}:{node.lineno}")
        self.assertTrue(set(LEGACY_TASKS) <= set(declared))
        self.assertEqual({name: where for name, where in declared.items() if len(where) > 1}, {})

    def test_verification_pipeline_is_dispatched_only_by_itself(self):
        # CURRENT BEHAVIOUR (product decision, not a defect): run_all_verifications / final_evaluation are a retained,
        # supported pipeline, but no user flow dispatches them. In particular a manual AHPRA change (admin or onboarding
        # serializer) does not enqueue final_evaluation. Wiring a dispatcher in is a separate, deliberate change.
        import ast as ast_module

        from core.test_backend_ownership_boundaries import runtime_files

        names = {"client_profile.tasks.run_all_verifications", "client_profile.tasks.final_evaluation"}
        sites = set()
        for rel, _path, tree in runtime_files():
            for node in ast_module.walk(tree):
                if isinstance(node, ast_module.Constant) and node.value in names:
                    sites.add(rel)
                elif isinstance(node, ast_module.Attribute) and node.attr in {"delay", "apply_async", "s", "si"}:
                    if ast_module.unparse(node.value) in {"final_evaluation", "run_all_verifications"}:
                        sites.add(rel)
        # the pipeline schedules itself; settings only route the names
        self.assertEqual(sites, {"onboarding/tasks.py", "core/settings.py"})

    def test_signatures_are_unchanged(self):
        for name, (signature, *_queues) in LEGACY_TASKS.items():
            self.assertEqual(str(inspect.signature(task(name).run)), signature, name)

    def test_queues_and_effective_routes_are_unchanged(self):
        router = celery_app().amqp.router

        def routed(name, task_type=None):
            # apply_async merges the task's own options (its decorator queue) before routing; send_task does not
            options = task_type._get_exec_options() if task_type is not None else {}
            queue = router.route(dict(options), name, args=(), kwargs={}, task_type=task_type).get("queue")
            return getattr(queue, "name", queue)

        for name, (_signature, decorator_queue, by_name, by_object) in LEGACY_TASKS.items():
            self.assertEqual(task(name).queue, decorator_queue, name)
            self.assertEqual(routed(name), by_name, f"{name} via send_task")
            self.assertEqual(routed(name, task(name)), by_object, f"{name} via apply_async")

    def test_every_route_pattern_routes_a_registered_task(self):
        """A CELERY_TASK_ROUTES key that matches no registered task is dead configuration."""
        from fnmatch import fnmatchcase

        from django.conf import settings

        registered = [name for name in celery_app().tasks if not name.startswith("celery.")]
        for pattern in settings.CELERY_TASK_ROUTES:
            self.assertTrue(any(fnmatchcase(name, pattern) for name in registered), pattern)

    def test_beat_entries_preserve_legacy_and_include_pitch_receipt_cleanup(self):
        from celery.schedules import crontab

        beat = celery_app().conf.beat_schedule
        expected = {
            **LEGACY_BEAT,
            "optional-availability-review-reminders": ("talent.tasks.send_due_availability_reviews", {"queue": "notifications"}),
            "completed-shift-manager-reviews": ("ratings.tasks.send_due_completion_reviews", {"queue": "notifications"}),
            "shift-audience-escalations-every-five-minutes": ("shifts.tasks.process_due_audience_escalations", {"queue": "notifications"}),
            "unfilled-shift-reminders-every-five-minutes": ("shifts.tasks.send_due_unfilled_reminders", {"queue": "notifications"}),
            "cancellation-support-deadlines-every-five-minutes": ("shifts.tasks.send_due_cancellation_support_reminders", {"queue": "notifications"}),
            "retry-booking-cancellation-refunds": ("billing.tasks.retry_booking_cancellation_refunds", {}),
            "settle-booking-cancellation-reposts": ("billing.tasks.settle_booking_cancellation_reposts", {}),
            "recover-paid-posting-purchases": ("billing.tasks.recover_paid_posting_purchases", {}),
            "completed-standalone-leave-service": ("workforce.tasks.post_due_standalone_leave_accruals", {}),
            "recover-due-account-deletions": ("users.lifecycle_tasks.recover_account_deletions", {}),
            "retry-profile-file-erasures": ("onboarding.tasks.retry_profile_file_erasures", {}),
            "retry-recorded-gov-id-deletions": ("onboarding.tasks.retry_gov_id_deletions", {}),
            "cleanup-pitch-receipts-daily": ("talent.tasks.cleanup_expired_pitch_receipts", {}),
            "talent-reminders-daily": ("talent.tasks.send_due_talent_reminders", {}),
            "employment-expiry-reminders-daily": ("workforce.tasks.send_due_employment_expiry_reminders", {"queue": "notifications"}),
            "award-source-update-notices-hourly": ("workforce.tasks.send_award_update_notices", {"queue": "notifications"}),
            "expire-shift-payment-reservations": ("billing.tasks.expire_payment_reservations", {}),
            "deliver-pending-alert-emails": ("notifications.tasks.deliver_pending_alert_emails", {"queue": "notifications"}),
            "recover-marketplace-notifications": ("marketplace.tasks.recover_marketplace_notifications", {"queue": "notifications"}),
            "retry-subscription-cancellations": ("billing.tasks.retry_subscription_cancellations", {}),
            "expire-subscription-renewal-grace": ("billing.tasks.expire_subscription_grace", {}),
            "invoice-four-day-reminders": ("worker_finance.tasks.send_due_invoice_reminders", {"queue": "email"}),
            "retry-chat-attachment-deletions": ("chat.tasks.retry_attachment_deletions", {}),
            "deliver-pending-booking-agreements": ("shifts.tasks.deliver_pending_agreements", {"queue": "email"}),
            "recover-clashing-intents-every-five-minutes": ("shifts.tasks.recover_clashing_intents", {"queue": "notifications"}),
        }
        self.assertEqual(
            {key: (entry["task"], entry.get("options", {})) for key, entry in beat.items()},
            expected,
        )
        self.assertEqual(
            beat["cleanup-pitch-receipts-daily"]["schedule"],
            crontab(hour=2, minute=30),
        )
        self.assertEqual(beat["talent-reminders-daily"]["schedule"], crontab(hour=9, minute=0))
        self.assertEqual(beat["employment-expiry-reminders-daily"]["schedule"], crontab(hour=21, minute=0))
        self.assertIn("workforce.tasks.send_due_employment_expiry_reminders", celery_app().tasks)
        self.assertIn("workforce.tasks.send_award_update_notices", celery_app().tasks)
        self.assertEqual(beat['award-source-update-notices-hourly']['schedule'], 3600.0)
        self.assertEqual(beat['recover-paid-posting-purchases']['schedule'], 300.0)
        self.assertIn('billing.tasks.recover_paid_posting_purchases', celery_app().tasks)
        self.assertEqual(beat['completed-standalone-leave-service']['schedule'], 3600.0)
        self.assertIn('workforce.tasks.post_due_standalone_leave_accruals', celery_app().tasks)
        self.assertIn("talent.tasks.send_due_talent_reminders", celery_app().tasks)
        self.assertEqual(beat["retry-recorded-gov-id-deletions"]["schedule"], crontab(minute="*/15"))
        self.assertIn("onboarding.tasks.retry_gov_id_deletions", celery_app().tasks)
        self.assertEqual(beat["recover-due-account-deletions"]["schedule"], 300.0)
        self.assertEqual(beat["retry-profile-file-erasures"]["schedule"], crontab(minute="*/15"))
        for key in ("recover-due-account-deletions", "retry-profile-file-erasures"):
            self.assertIn(beat[key]["task"], celery_app().tasks)
        self.assertEqual(beat["expire-shift-payment-reservations"]["schedule"], 60.0)
        self.assertIn("billing.tasks.expire_payment_reservations", celery_app().tasks)
        self.assertEqual(beat["booking-reminders-every-five-minutes"]["schedule"], 300.0)
        self.assertIn("shifts.tasks.send_due_booking_reminders", celery_app().tasks)
        self.assertNotIn("shift-reminders-hourly", beat)
        for key, seconds in {
            "recover-marketplace-notifications": 60.0,
            "retry-subscription-cancellations": 300.0,
            "expire-subscription-renewal-grace": 3600.0,
            "invoice-four-day-reminders": 3600.0,
            "retry-chat-attachment-deletions": 300.0,
            "deliver-pending-booking-agreements": 60.0,
        }.items():
            self.assertEqual(beat[key]["schedule"], seconds)
            self.assertIn(beat[key]["task"], celery_app().tasks)

    @override_settings(CELERY_TASK_ALWAYS_EAGER=False)
    def test_string_dispatch_resolves_every_legacy_name(self):
        from core import task_queue

        app = celery_app()
        for name in LEGACY_TASKS:
            with mock.patch.object(app, "send_task") as send_task, \
                    mock.patch.object(task_queue, "current_app", app):
                task_queue.async_task(name, 1, 2, flag=True)
            send_task.assert_called_once_with(name, args=(1, 2), kwargs={"flag": True})

    @override_settings(CELERY_TASK_ALWAYS_EAGER=True)
    def test_eager_string_dispatch_uses_registered_task_without_broker(self):
        from core import task_queue

        app = celery_app()
        name = 'users.tasks.send_email_task'
        with mock.patch.object(app, 'send_task') as send_task, \
                mock.patch.object(app.tasks[name], 'apply_async') as apply_async, \
                mock.patch.object(task_queue, 'current_app', app):
            task_queue.async_task('users.tasks.send_async_email', suppress_auto_notification=True)
        send_task.assert_not_called()
        apply_async.assert_called_once_with(args=(), kwargs={})


ABR_HTML = """
<div itemtype="http://schema.org/LocalBusiness"><table><tbody>
<tr><th>Entity name:</th><td><span itemprop="legalName">EXAMPLE&nbsp;PHARMACY PTY LTD</span></td></tr>
<tr><th>ABN status:</th><td>Active from 18 Aug 2020</td></tr>
<tr><th>Entity type:</th><td>Australian Private Company</td></tr>
<tr><th>Goods &amp; Services Tax (GST):</th><td>Registered from 1 September 2023 to 30 Jun 2024</td></tr>
</tbody></table></div>
"""


class AbrIntegrationContractTests(SimpleTestCase):
    def helpers(self):
        name = "client_profile.tasks.verify_abn_task"
        return impl(name, "abn_lookup"), impl(name, "_parse_abn_html_fields")

    def test_parse_registered_gst_with_end_date(self):
        _lookup, parse = self.helpers()
        self.assertEqual(parse(ABR_HTML), {
            "entity_name": "EXAMPLE PHARMACY PTY LTD",
            "abn_status": "Active from 18 Aug 2020",
            "entity_type": "Australian Private Company",
            "gst_text": "Registered from 1 September 2023 to 30 Jun 2024",
            "abn_gst_registered": True,
            "abn_gst_from": date(2023, 9, 1),
            "abn_gst_to": date(2024, 6, 30),
        })

    def test_parse_not_registered_for_gst(self):
        _lookup, parse = self.helpers()
        html = ABR_HTML.replace("Registered from 1 September 2023 to 30 Jun 2024", "Not currently registered for GST")
        parsed = parse(html)
        self.assertEqual(
            (parsed["abn_gst_registered"], parsed["abn_gst_from"], parsed["abn_gst_to"]), (False, None, None)
        )

    def test_parse_empty_and_malformed_html(self):
        _lookup, parse = self.helpers()
        self.assertEqual(parse(""), {})
        self.assertEqual(parse(None), {})
        self.assertEqual(parse("<html><body>no table</body></html>"), {})

    def test_lookup_success_returns_legal_name_and_html(self):
        lookup, _parse = self.helpers()
        response = mock.Mock(text=ABR_HTML)
        with mock.patch("requests.get", return_value=response) as get:
            # CURRENT BEHAVIOUR: the lookup returns the raw legal name; only the parser normalises the non-breaking space
            self.assertEqual(lookup("51824753556"), ("EXAMPLE\xa0PHARMACY PTY LTD", ABR_HTML))
        get.assert_called_once_with("https://abr.business.gov.au/ABN/View?id=51824753556", timeout=20)
        response.raise_for_status.assert_called_once_with()

    def test_lookup_provider_failure_returns_empty_result(self):
        lookup, _parse = self.helpers()
        with mock.patch("requests.get", side_effect=OSError("network down")):
            self.assertEqual(lookup("51824753556"), ("", None))

    def test_synchronous_consumers_use_the_same_helpers(self):
        from organizations import views as organization_views
        from worker_finance import views as finance_views  # noqa: F401  (imports the helpers inside a view)

        lookup, parse = self.helpers()
        self.assertIs(organization_views.abn_lookup, lookup)
        self.assertIs(organization_views._parse_abn_html_fields, parse)


class ReminderMarkerContractTests(SimpleTestCase):
    TASK = "client_profile.tasks.run_referee_reminder"

    def test_redis_key_formats_are_unchanged(self):
        referee_key = impl(self.TASK, "_referee_reminder_key")
        final_key = impl("client_profile.tasks.final_evaluation", "_final_evaluation_reminder_key")
        self.assertEqual(referee_key("PharmacistOnboarding", 7, 2), "celery:referee-reminder:PharmacistOnboarding:7:2")
        self.assertEqual(final_key("OtherStaffOnboarding", 9), "celery:final-evaluation-reminder:OtherStaffOnboarding:9")

    def test_schedule_sets_marker_with_ttl_and_enqueues_once(self):
        schedule = impl(self.TASK, "schedule_referee_reminder")
        redis_client = mock.Mock()
        redis_client.set.return_value = True
        now = datetime(2026, 1, 5, 10, 0, tzinfo=dt_timezone.utc)
        with mock.patch.dict(schedule.__globals__, {"_reminder_redis": lambda: redis_client}), \
                mock.patch.object(task(self.TASK), "apply_async") as apply_async, \
                mock.patch("django.utils.timezone.now", return_value=now):
            schedule("PharmacistOnboarding", 7, 1, hours=2)
        redis_client.set.assert_called_once_with(
            "celery:referee-reminder:PharmacistOnboarding:7:1", "1", ex=2 * 3600 + 3600, nx=True
        )
        apply_async.assert_called_once_with(
            args=("PharmacistOnboarding", 7, 1), eta=now + timedelta(hours=2), queue="notifications"
        )

    def test_schedule_default_delay_is_48_hours(self):
        schedule = impl(self.TASK, "schedule_referee_reminder")
        self.assertEqual(schedule.__globals__["REFEREE_REMINDER_HOURS"], 48.0)
        redis_client = mock.Mock()
        redis_client.set.return_value = True
        with mock.patch.dict(schedule.__globals__, {"_reminder_redis": lambda: redis_client}), \
                mock.patch.object(task(self.TASK), "apply_async"):
            schedule("PharmacistOnboarding", 7, 1)
        self.assertEqual(redis_client.set.call_args.kwargs["ex"], 48 * 3600 + 3600)

    def test_failed_enqueue_removes_the_marker_and_propagates(self):
        # SET NX + enqueue behave as one operation: a marker without a queued task would block every later schedule
        schedule = impl(self.TASK, "schedule_referee_reminder")
        redis_client = mock.Mock()
        redis_client.set.return_value = True
        with mock.patch.dict(schedule.__globals__, {"_reminder_redis": lambda: redis_client}), \
                mock.patch.object(task(self.TASK), "apply_async", side_effect=ConnectionError("broker down")), \
                self.assertLogs(schedule.__module__, level="ERROR"), \
                self.assertRaises(ConnectionError):
            schedule("PharmacistOnboarding", 7, 1)
        redis_client.delete.assert_called_once_with("celery:referee-reminder:PharmacistOnboarding:7:1")

    def test_existing_marker_prevents_a_second_enqueue(self):
        schedule = impl(self.TASK, "schedule_referee_reminder")
        redis_client = mock.Mock()
        redis_client.set.return_value = None  # NX refused: a reminder is already scheduled
        with mock.patch.dict(schedule.__globals__, {"_reminder_redis": lambda: redis_client}), \
                mock.patch.object(task(self.TASK), "apply_async") as apply_async:
            schedule("PharmacistOnboarding", 7, 1)
        apply_async.assert_not_called()

    def test_cancel_deletes_the_marker(self):
        cancel = impl(self.TASK, "cancel_referee_reminder")
        cancel_all = cancel.__globals__["cancel_all_referee_reminders"]
        redis_client = mock.Mock()
        redis_client.delete.return_value = 1
        with mock.patch.dict(cancel.__globals__, {"_reminder_redis": lambda: redis_client}):
            self.assertEqual(cancel("PharmacistOnboarding", 7, 2), 1)
            self.assertEqual(cancel_all("PharmacistOnboarding", 7), 2)
        self.assertEqual(
            [c.args[0] for c in redis_client.delete.call_args_list],
            [
                "celery:referee-reminder:PharmacistOnboarding:7:2",
                "celery:referee-reminder:PharmacistOnboarding:7:1",
                "celery:referee-reminder:PharmacistOnboarding:7:2",
            ],
        )

    def test_scheduling_failure_while_sending_referee_emails_is_logged_not_raised(self):
        # Reminders are non-critical for the request: the e-mails still go out and the profile is saved, but the
        # failure is visible in the log instead of being swallowed.
        from onboarding import emails

        meta = SimpleNamespace(model_name="pharmacistonboarding")
        obj = SimpleNamespace(
            _meta=meta, pk=7,
            user=SimpleNamespace(get_full_name=lambda: "Ann Lee", first_name="Ann", last_name="Lee", email="a@example.com"),
            referee1_email="ref1@example.com", referee1_confirmed=False, referee1_rejected=False,
            referee1_name="R1", referee1_workplace="W", referee1_relation="Manager",
            referee2_email="", referee2_confirmed=False, referee2_rejected=False,
            save=mock.Mock(),
        )
        with mock.patch.object(emails, "async_task") as sent, \
                mock.patch("django.db.transaction.on_commit", side_effect=lambda callback: callback()), \
                mock.patch("onboarding.referee_requests.issue_request", return_value=SimpleNamespace(pk="11111111-1111-4111-8111-111111111111")), \
                mock.patch("onboarding.verification.reminders.schedule_referee_reminder",
                           side_effect=ConnectionError("broker down")), \
                self.assertLogs("onboarding.emails", level="ERROR") as logs:
            emails.send_referee_emails(obj)
        sent.assert_called_once()
        obj.save.assert_called_once()
        self.assertIn("ref_idx=1", " ".join(logs.output))

    def test_reminder_for_a_deleted_profile_is_a_terminal_no_op(self):
        # an ETA reminder can run after the onboarding profile was deleted: clear the marker, log, finish successfully
        from django.core.exceptions import ObjectDoesNotExist

        class Missing(ObjectDoesNotExist):
            pass

        model = mock.Mock()
        model.DoesNotExist = Missing
        model.objects.get.side_effect = Missing()
        deleted = []
        run = task(self.TASK)
        with patch_impl(
            self.TASK,
            apps=SimpleNamespace(get_model=lambda label, name: model),
            _marker_get=lambda key: True,
            _marker_delete=lambda key: deleted.append(key) or 1,
            cancel_referee_reminder=lambda m, pk, idx: deleted.append(f"cancel:{m}:{pk}:{idx}") or 1,
            async_task=mock.Mock(side_effect=AssertionError("no e-mail for a deleted profile")),
        ), self.assertLogs(run.run.__module__, level="INFO") as logs:
            self.assertIsNone(run.run("PharmacistOnboarding", 7, 2))
        self.assertEqual(deleted, ["cancel:PharmacistOnboarding:7:2"])
        self.assertIn("pk=7", " ".join(logs.output))

    def test_reminder_calls_are_never_silently_swallowed(self):
        import ast as ast_module

        from core.test_backend_ownership_boundaries import runtime_files

        reminder_calls = {"schedule_referee_reminder", "cancel_referee_reminder", "cancel_all_referee_reminders"}
        offenders = []
        for rel, _path, tree in runtime_files():
            for node in ast_module.walk(tree):
                if not isinstance(node, ast_module.Try):
                    continue
                called = {
                    ast_module.unparse(c.func).rsplit(".", 1)[-1]
                    for statement in node.body for c in ast_module.walk(statement) if isinstance(c, ast_module.Call)
                }
                if not called & reminder_calls:
                    continue
                for handler in node.handlers:
                    if all(isinstance(statement, ast_module.Pass) for statement in handler.body):
                        offenders.append(f"{rel}:{handler.lineno}")
        self.assertEqual(offenders, [])

    def test_synchronous_consumers_use_the_same_reminder_functions(self):
        from onboarding import views as onboarding_views

        self.assertIs(onboarding_views.cancel_referee_reminder, impl(self.TASK, "cancel_referee_reminder"))


@override_settings(VERIFICATION_EXTRA_REQUIREMENTS=["gov_id", "referees"])
class FinalEvaluationContractTests(SimpleTestCase):
    """The evaluation mechanics under the tightened policy (ID and referees required); the light default is below."""
    TASK = "client_profile.tasks.final_evaluation"

    def run_task(self, obj, *, marker=False, enqueue_error=None, **kwargs):
        model = mock.Mock()
        model.objects.get.return_value = obj
        model.DoesNotExist = Exception
        fake_apps = SimpleNamespace(get_model=lambda label, name: model)
        calls = SimpleNamespace(set=[], delete=[], sent=[])
        self.calls = calls  # readable when the task raises
        final_evaluation = task(self.TASK)
        with mock.patch("django.apps.apps", fake_apps), \
                patch_impl(
                    self.TASK,
                    profile_accepts_verification=lambda profile: True,  # this fixture represents a current account
                    _marker_get=lambda key: marker,
                    _marker_set=lambda key, timeout, **kw: calls.set.append((key, timeout)),
                    _marker_delete=lambda key: calls.delete.append(key),
                    notification_already_sent=lambda o, kind: False,
                    mark_notification_sent=lambda o, kind: calls.sent.append(kind),
                ), \
                mock.patch("users.task_dispatch.async_task") as async_task, \
                mock.patch("onboarding.emails.send_referee_emails") as referee_emails, \
                mock.patch.object(final_evaluation, "apply_async", side_effect=enqueue_error) as apply_async:
            final_evaluation.run("PharmacistOnboarding", 5, **kwargs)
        return calls, async_task, referee_emails, apply_async

    def pharmacist(self, **values):
        defaults = dict(
            pk=5, user=SimpleNamespace(email="p@example.com", first_name="Pat", id=11, role="PHARMACIST",
                                       is_otp_verified=True, is_mobile_verified=True), user_id=11,
            payment_preference="TFN", abn="", tfn_number="", verified=False,
            gov_id_verified=True, gov_id_verification_note="", ahpra_verified=True, ahpra_verification_note="",
            referee1_confirmed=True, referee2_confirmed=True, referee1_rejected=False, referee2_rejected=False,
        )
        defaults.update(values)
        obj = SimpleNamespace(**defaults)
        obj.save = mock.Mock()
        return obj

    def test_pending_automated_check_reschedules_in_20_seconds(self):
        obj = self.pharmacist(ahpra_verified=False)
        calls, async_task, _emails, apply_async = self.run_task(obj)
        apply_async.assert_called_once()
        self.assertEqual(apply_async.call_args.kwargs["args"], ("PharmacistOnboarding", 5))
        self.assertEqual(apply_async.call_args.kwargs["kwargs"], {"retry_count": 1})
        self.assertEqual(apply_async.call_args.kwargs["queue"], "default")
        self.assertEqual(calls.delete, [])
        async_task.assert_not_called()

    def test_pending_referee_schedules_one_48_hour_reminder(self):
        obj = self.pharmacist(referee2_confirmed=False)
        calls, _async_task, _emails, apply_async = self.run_task(obj)
        self.assertEqual(calls.set, [("celery:final-evaluation-reminder:PharmacistOnboarding:5", 48 * 3600 + 3600)])
        apply_async.assert_called_once()
        self.assertEqual(apply_async.call_args.kwargs["kwargs"], {"is_reminder": True})
        obj.save.assert_called_once_with(update_fields=["verified"])

    def test_failed_48_hour_enqueue_removes_the_marker_and_propagates(self):
        obj = self.pharmacist(referee2_confirmed=False)
        with self.assertLogs(task(self.TASK).run.__module__, level="ERROR"), self.assertRaises(ConnectionError):
            self.run_task(obj, enqueue_error=ConnectionError("broker down"))
        key = "celery:final-evaluation-reminder:PharmacistOnboarding:5"
        self.assertEqual(self.calls.set, [(key, 48 * 3600 + 3600)])
        self.assertEqual(self.calls.delete, [key])

    def test_reminder_run_without_marker_is_skipped(self):
        obj = self.pharmacist(referee2_confirmed=False)
        _calls, _async_task, emails, apply_async = self.run_task(obj, is_reminder=True, marker=False)
        emails.assert_not_called()
        apply_async.assert_not_called()

    # --- The supported pipeline's bounded loop (C-H1). ---
    # State first, then a bounded 20-second re-check loop (retry_count advances), and a limit that stops ONLY that
    # loop: the 48-hour referee reminder marker survives, and a profile that completes on the last run still gets a
    # final state.

    def test_target_quick_recheck_advances_retry_count(self):
        for current in (0, 5, 15):  # re-check while retry_count <= 15 (same boundary as the old > 15 guard)
            obj = self.pharmacist(ahpra_verified=False)
            _calls, _async_task, _emails, apply_async = self.run_task(obj, retry_count=current)
            apply_async.assert_called_once()
            self.assertEqual(apply_async.call_args.kwargs["kwargs"], {"retry_count": current + 1})
            self.assertEqual(apply_async.call_args.kwargs["queue"], "default")

    def test_target_limit_stops_only_the_quick_loop(self):
        obj = self.pharmacist(ahpra_verified=False)
        calls, _async_task, _emails, apply_async = self.run_task(obj, retry_count=16)
        quick = [c for c in apply_async.call_args_list if c.kwargs.get("kwargs", {}).get("retry_count") is not None]
        self.assertEqual(quick, [])
        self.assertEqual(calls.delete, [])  # nothing cancelled: the profile is still pending

    def test_target_limit_preserves_eventual_evaluation_for_manual_only_pending_check(self):
        # Owner pharmacists, and pharmacists whose referees are already complete, can wait on manual AHPRA with no
        # existing 48-hour referee marker. Bounding the 20-second loop must not make that retained pipeline terminal.
        obj = self.pharmacist(ahpra_verified=False)
        calls, _async_task, _emails, apply_async = self.run_task(obj, retry_count=16)
        key = "celery:final-evaluation-reminder:PharmacistOnboarding:5"
        self.assertEqual(calls.set, [(key, 48 * 3600 + 3600)])
        apply_async.assert_called_once()
        self.assertEqual(apply_async.call_args.kwargs["kwargs"], {"is_reminder": True})
        self.assertEqual(apply_async.call_args.kwargs["queue"], "default")
        self.assertEqual(calls.delete, [])

    def test_target_limit_keeps_the_48_hour_reminder(self):
        obj = self.pharmacist(ahpra_verified=False, referee2_confirmed=False)
        calls, _async_task, _emails, apply_async = self.run_task(obj, retry_count=16, marker=True)
        self.assertEqual(calls.delete, [])
        apply_async.assert_not_called()  # marker exists: no second reminder, and the quick loop is over

    def test_target_state_is_evaluated_before_the_limit(self):
        obj = self.pharmacist()  # everything verified by the time this late run executes
        with mock.patch("django.db.transaction.on_commit"):
            calls, async_task, _emails, _apply_async = self.run_task(obj, retry_count=16)
        self.assertTrue(obj.verified)
        self.assertEqual(calls.sent, ["verified"])

        obj = self.pharmacist(gov_id_verified=False, gov_id_verification_note="Name mismatch")
        calls, _async_task, _emails, _apply_async = self.run_task(obj, retry_count=16)
        self.assertEqual(calls.sent, ["failed"])

    def test_target_reminder_run_starts_its_own_bounded_loop(self):
        obj = self.pharmacist(ahpra_verified=False, referee2_confirmed=False)
        calls, _async_task, emails, apply_async = self.run_task(obj, is_reminder=True, marker=True)
        emails.assert_called_once()
        quick = [c for c in apply_async.call_args_list if c.kwargs.get("kwargs", {}).get("retry_count") is not None]
        self.assertEqual([c.kwargs["kwargs"] for c in quick], [{"retry_count": 1}])

    def test_failed_check_marks_unverified_and_notifies_once(self):
        obj = self.pharmacist(gov_id_verified=False, gov_id_verification_note="Name mismatch")
        calls, async_task, _emails, apply_async = self.run_task(obj)
        self.assertFalse(obj.verified)
        self.assertEqual(calls.sent, ["failed"])
        self.assertEqual(async_task.call_args.args[0], "users.tasks.send_async_email")
        self.assertEqual(async_task.call_args.kwargs["context"]["verification_reasons"], ["Name mismatch"])
        apply_async.assert_not_called()

    @override_settings(VERIFICATION_EXTRA_REQUIREMENTS=[])
    def test_light_policy_ignores_optional_id_and_referees(self):
        obj = self.pharmacist(gov_id_verified=False, gov_id_verification_note="Name mismatch", referee2_confirmed=False)
        with mock.patch("django.db.transaction.on_commit"):
            calls, _async_task, emails, _apply_async = self.run_task(obj)
        self.assertTrue(obj.verified)
        self.assertEqual(calls.sent, ["verified"])
        emails.assert_not_called()

    def test_success_marks_verified_and_notifies_once(self):
        obj = self.pharmacist()
        with mock.patch("django.db.transaction.on_commit"):
            calls, async_task, _emails, _apply_async = self.run_task(obj)
        self.assertTrue(obj.verified)
        self.assertEqual(calls.sent, ["verified"])
        self.assertEqual(async_task.call_args.kwargs["template_name"], "emails/profile_verified.html")


class FetchInstanceContractTests(SimpleTestCase):
    def test_found_object_is_returned(self):
        fetch = impl("client_profile.tasks.verify_abn_task", "fetch_instance_with_retries")
        model = mock.Mock()
        model.objects.get.return_value = "object"
        self.assertEqual(fetch(model, 3, max_retries=2, sleep_sec=0), "object")

    def model(self, side_effect):
        from django.core.exceptions import ObjectDoesNotExist

        class Missing(ObjectDoesNotExist):
            pass

        model = mock.Mock()
        model.DoesNotExist = Missing
        model.objects.get.side_effect = [Missing() if item is None else item for item in side_effect]
        return model

    def test_object_that_appears_late_is_returned_after_retries(self):
        fetch = impl("client_profile.tasks.verify_abn_task", "fetch_instance_with_retries")
        model = self.model([None, None, "object"])
        with self.assertLogs(fetch.__module__, level="WARNING") as logs:
            self.assertEqual(fetch(model, 3, max_retries=5, sleep_sec=0), "object")
        self.assertEqual(model.objects.get.call_count, 3)
        self.assertEqual(len(logs.records), 2)

    def test_object_that_never_appears_raises_does_not_exist_after_max_retries(self):
        fetch = impl("client_profile.tasks.verify_abn_task", "fetch_instance_with_retries")
        model = self.model([None, None, None])
        with self.assertLogs(fetch.__module__, level="WARNING"), self.assertRaises(model.DoesNotExist):
            fetch(model, 3, max_retries=3, sleep_sec=0)
        self.assertEqual(model.objects.get.call_count, 3)


class DocumentVerificationContractTests(SimpleTestCase):
    TASK = "client_profile.tasks.verify_filefield_task"

    def run_task(self, obj, *, ocr=None, local_path=None, **kwargs):
        model = mock.Mock()
        fake_apps = SimpleNamespace(get_model=lambda label, name: model)
        overrides = {"apps": fake_apps, "fetch_instance_with_retries": lambda m, pk: obj}
        if local_path is not None:
            overrides["get_local_file_or_download"] = lambda field: local_path
        if ocr is not None:
            overrides["azure_ocr"] = ocr
        with patch_impl(self.TASK, **overrides):
            task(self.TASK).run(
                "OtherStaffOnboarding", 5, "certificate", "Ann", "Lee", "ann@example.com", "certificate_verified",
                **kwargs,
            )

    def onboarding(self, **values):
        fields = dict(
            user=SimpleNamespace(first_name="Ann", last_name="Lee", email="ann@example.com"),
            certificate=None, certificate_verified=None, certificate_verification_note="",
        )
        fields.update(values)
        obj = SimpleNamespace(**fields)
        obj.save = mock.Mock()
        return obj

    def test_existing_note_skips_the_run(self):
        obj = self.onboarding(certificate_verification_note="done")
        self.run_task(obj, note_field="certificate_verification_note")
        obj.save.assert_not_called()

    def test_missing_file_is_not_verified_with_a_fixed_note(self):
        obj = self.onboarding()
        self.run_task(obj, note_field="certificate_verification_note")
        self.assertIs(obj.certificate_verified, False)
        self.assertEqual(obj.certificate_verification_note, "No file uploaded for this verification.")

    def test_name_match_and_mismatch(self):
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as handle:
            handle.write(b"\x89PNG")
            path = handle.name
        obj = self.onboarding(certificate="file")
        self.run_task(obj, local_path=path, ocr=lambda p: {"lines": ["ANN LEE"]}, note_field="certificate_verification_note")
        self.assertIs(obj.certificate_verified, True)
        self.assertEqual(obj.certificate_verification_note, "")
        import os

        self.assertFalse(os.path.exists(path))  # a temporary download is removed

        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as handle:
            path = handle.name
        obj = self.onboarding(certificate="file")
        self.run_task(obj, local_path=path, ocr=lambda p: {"lines": ["SOMEONE ELSE"]}, note_field="certificate_verification_note")
        self.assertIs(obj.certificate_verified, False)
        self.assertEqual(obj.certificate_verification_note, "Name mismatch found in your uploaded document")

    def test_ocr_failure_note_is_fixed_and_secret_free(self):
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as handle:
            path = handle.name

        secret = "SECRET-" + "OCR"  # built at runtime: a traceback shows source lines, never runtime values

        def failing(_path):
            raise RuntimeError(f"https://ocr.example/?key={secret}")

        obj = self.onboarding(certificate="file")
        with self.assertLogs(task(self.TASK).run.__module__, level="WARNING") as logs:
            self.run_task(obj, local_path=path, ocr=failing, note_field="certificate_verification_note")
        self.assertEqual(obj.certificate_verification_note, "OCR processing failed.")
        self.assertNotIn("SECRET-OCR", " ".join(logs.output))

    def test_pdf_detection(self):
        import tempfile

        is_pdf = impl(self.TASK, "ocr_input_path_for_file").__globals__["is_pdf_file"]
        with tempfile.NamedTemporaryFile(suffix=".bin", delete=False) as handle:
            handle.write(b"%PDF-1.7")
        self.assertTrue(is_pdf(handle.name))
        self.assertTrue(is_pdf("/missing/file.PDF"))
        self.assertFalse(is_pdf("/missing/file.png"))


@override_settings(FRONTEND_BASE_URL="https://app.example")
class MembershipNotificationContractTests(TestCase):
    def setUp(self):
        from memberships.models import MembershipApplication, MembershipInviteLink
        from organizations.models import Organization, PharmacyAdmin
        from users.models import OrganizationMembership

        self.owner, self.pharmacy = make_owner_with_pharmacy()
        organization = Organization.objects.create(name="Contract Org", slug="contract-org")
        self.pharmacy.organization = organization
        self.pharmacy.save(update_fields=["organization"])
        self.admin = make_user("OWNER")
        PharmacyAdmin.objects.create(user=self.admin, pharmacy=self.pharmacy)
        self.org_admin = make_user("OWNER")
        OrganizationMembership.objects.create(user=self.org_admin, organization=organization, role="ORG_ADMIN")
        link = MembershipInviteLink.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, category="FULL_PART_TIME",
            expires_at=timezone.now() + timedelta(days=7),
        )
        self.applicant = make_user("OTHER_STAFF")
        self.app = MembershipApplication.objects.create(
            invite_link=link, pharmacy=self.pharmacy, category="FULL_PART_TIME", role="ASSISTANT",
            first_name="Ann", last_name="Lee", mobile_number="0400000001", email=self.applicant.email,
            submitted_by=self.applicant,
        )

    def run_task(self, name, *args):
        sent = []
        with patch_impl(name, send_async_email=lambda **kwargs: sent.append(kwargs)):
            task(name).run(*args)
        return sent

    def test_submitted_notifies_owner_admin_and_org_admin_with_role_urls(self):
        sent = self.run_task("client_profile.tasks.email_membership_application_submitted", self.app.id)
        by_email = {mail["recipient_list"][0]: mail for mail in sent}
        self.assertEqual(set(by_email), {self.owner.email, self.admin.email, self.org_admin.email})
        detail = f"?workspace=internal&pharmacy_id={self.pharmacy.id}&view=detail&pharmacyId={self.pharmacy.id}"
        self.assertEqual(
            by_email[self.owner.email]["context"]["manage_url"],
            f"https://app.example/dashboard/owner/manage-pharmacies{detail}",
        )
        self.assertEqual(
            by_email[self.org_admin.email]["context"]["manage_url"],
            f"https://app.example/dashboard/organization/manage-pharmacies{detail}",
        )
        owner_mail = by_email[self.owner.email]
        self.assertEqual(owner_mail["subject"], f"New membership application — {self.pharmacy.name}")
        self.assertEqual(owner_mail["template_name"], "emails/membership_application_submitted.html")
        self.assertEqual(owner_mail["notification"]["user_ids"], [self.owner.id])
        self.assertEqual(owner_mail["notification"]["payload"], {
            "application_id": self.app.id, "pharmacy_id": self.pharmacy.id,
            "category": "FULL_PART_TIME", "role": "ASSISTANT",
        })
        self.assertEqual(owner_mail["context"]["category"], "Full/Part-time (Pharmacy staff)")

    def test_owner_who_is_also_admin_keeps_the_owner_role(self):
        from organizations.models import PharmacyAdmin

        PharmacyAdmin.objects.filter(user=self.admin).delete()
        PharmacyAdmin.objects.create(user=self.owner, pharmacy=self.pharmacy)
        sent = self.run_task("client_profile.tasks.email_membership_application_submitted", self.app.id)
        owner_mail = [m for m in sent if m["recipient_list"] == [self.owner.email]]
        self.assertEqual(len(owner_mail), 1)
        self.assertIn("/dashboard/owner/", owner_mail[0]["context"]["manage_url"])

    def test_review_updated_lists_changed_fields(self):
        changes = [{"field": "role", "from": "ASSISTANT", "to": "TECHNICIAN"}, {"field": ""}, {"field": "pay_rate", "to": 1}]
        sent = self.run_task("client_profile.tasks.email_membership_application_review_updated", self.app.id, changes)
        self.assertEqual(len(sent), 1)
        mail = sent[0]
        self.assertEqual([c["label"] for c in mail["context"]["changes"]], ["Role", "Pay Rate"])
        self.assertEqual(mail["notification"]["body"], "The pharmacy reviewed and updated: Role, Pay Rate.")
        self.assertEqual(mail["notification"]["user_ids"], [self.applicant.id])
        self.assertEqual(self.run_task("client_profile.tasks.email_membership_application_review_updated", self.app.id, []), [])

    def test_approved_and_rejected_applicant_notifications(self):
        approved = self.run_task("client_profile.tasks.email_membership_application_approved", self.app.id)[0]
        self.assertEqual(approved["subject"], f"Your application to {self.pharmacy.name} was approved")
        self.assertEqual(approved["context"]["category"], "Pharmacy staff")
        self.assertIsNone(approved["context"]["employment_terms"])
        self.assertEqual(approved["notification"]["user_ids"], [self.applicant.id])
        rejected = self.run_task("client_profile.tasks.email_membership_application_rejected", self.app.id)[0]
        self.assertEqual(rejected["notification"]["payload"], {"application_id": self.app.id, "status": "REJECTED"})
        self.assertTrue(rejected["context"]["membership_url"].endswith("/memberships"))

    def test_missing_application_is_a_no_op(self):
        for name in (
            "client_profile.tasks.email_membership_application_submitted",
            "client_profile.tasks.email_membership_application_approved",
            "client_profile.tasks.email_membership_application_rejected",
        ):
            self.assertEqual(self.run_task(name, 987654), [])


class ShiftReminderContractTests(TestCase):
    TASK = "client_profile.tasks.send_shift_reminders"

    def setUp(self):
        from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment

        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.pharmacy.timezone = "Australia/Sydney"  # UTC+11 in January
        self.pharmacy.save(update_fields=["timezone"])
        self.worker = make_user("PHARMACIST")
        self.now = datetime(2026, 1, 5, 0, 30, tzinfo=dt_timezone.utc)  # 11:30 local
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST", employment_type="LOCUM")

        def assign(day, start):
            slot = ShiftSlot.objects.create(shift=shift, date=day, start_time=start, end_time=time(23, 59))
            return ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=day, user=self.worker)

        self.inside = assign(date(2026, 1, 5), time(23, 45))   # local start 12h15 ahead: inside [12h, 13h)
        self.before = assign(date(2026, 1, 5), time(23, 15))   # 11h45 ahead: outside
        self.after = assign(date(2026, 1, 6), time(0, 30))     # 13h00 ahead: outside (window end is exclusive)

    def test_legacy_queued_message_is_noop_after_reminder_cutover(self):
        from notifications.models import AlertEvent, Notification
        before = Notification.objects.count()
        with mock.patch("users.task_dispatch.async_task") as dispatch:
            task(self.TASK).run()
        dispatch.assert_not_called()
        self.assertEqual(Notification.objects.count(), before)
        self.assertFalse(AlertEvent.objects.exists())


class VerificationConfigurationTests(SimpleTestCase):
    def test_only_settings_read_environment_files(self):
        # Django settings own the environment; importing a task module must not reread .env files.
        import ast as ast_module

        from core.test_backend_ownership_boundaries import runtime_files

        readers = set()
        for rel, _path, tree in runtime_files():
            for node in ast_module.walk(tree):
                if isinstance(node, ast_module.Call) and ast_module.unparse(node.func).endswith("read_env"):
                    readers.add(rel)
                if isinstance(node, ast_module.ImportFrom) and node.module == "environ":
                    readers.add(rel)
        self.assertEqual(readers, {"core/settings.py"})

    def test_importing_shipped_modules_writes_no_files(self):
        # importing a module (web, worker, beat, management command, test runner) must not create filesystem state
        import ast as ast_module

        from core.test_backend_ownership_boundaries import runtime_files

        writers = {"makedirs", "mkdir", "write_text", "write_bytes", "touch"}

        def opens_for_writing(call):
            mode = call.args[1] if len(call.args) > 1 else next((k.value for k in call.keywords if k.arg == "mode"), None)
            return isinstance(mode, ast_module.Constant) and any(flag in str(mode.value) for flag in "wax+")

        offenders = []
        for rel, _path, tree in runtime_files():
            for statement in tree.body:
                if isinstance(statement, (ast_module.FunctionDef, ast_module.AsyncFunctionDef, ast_module.ClassDef)):
                    continue
                for node in ast_module.walk(statement):
                    if not isinstance(node, ast_module.Call):
                        continue
                    called = ast_module.unparse(node.func).rsplit(".", 1)[-1]
                    if called in writers or (called == "open" and opens_for_writing(node)):
                        offenders.append(f"{rel}:{node.lineno}")
        self.assertEqual(offenders, [])

    @override_settings(AZURE_OCR_ENDPOINT="https://ocr.example.test", AZURE_OCR_KEY="settings-key")
    def test_ocr_client_is_configured_from_settings(self):
        import sys
        import tempfile

        azure_ocr = impl("client_profile.tasks.verify_filefield_task", "azure_ocr")
        client_cls = mock.Mock()
        client_cls.return_value.analyze.return_value = SimpleNamespace(read=None)
        credential = mock.Mock(side_effect=lambda key: f"credential:{key}")
        fake_modules = {
            "azure.ai.vision.imageanalysis": SimpleNamespace(ImageAnalysisClient=client_cls),
            "azure.ai.vision.imageanalysis.models": SimpleNamespace(VisualFeatures=SimpleNamespace(READ="READ")),
            "azure.core.credentials": SimpleNamespace(AzureKeyCredential=credential),
        }
        with tempfile.NamedTemporaryFile(suffix=".png") as image, mock.patch.dict(sys.modules, fake_modules):
            self.assertEqual(azure_ocr(image.name), {"lines": []})
        client_cls.assert_called_once_with(endpoint="https://ocr.example.test", credential="credential:settings-key")

    @override_settings(SCRAPINGBEE_API_KEY="")
    def test_missing_scrapingbee_key_is_an_explicit_configuration_error(self):
        # an assert would vanish under `python -O`; configuration errors must not depend on it
        from django.core.exceptions import ImproperlyConfigured

        ahpra_lookup = impl("client_profile.tasks.verify_ahpra_task", "ahpra_lookup")
        with self.assertRaises(ImproperlyConfigured):
            ahpra_lookup("PHA0001234567", "/tmp/unused.html")

    @override_settings(AHPRA_SOURCE="scrapingbee", SCRAPINGBEE_API_KEY="")
    def test_missing_scrapingbee_key_keeps_the_sanitized_note(self):
        name = "client_profile.tasks.verify_ahpra_task"
        target = SimpleNamespace(ahpra_number="1234567", ahpra_verification_note="", save=lambda **kwargs: None)
        with patch_impl(
            name,
            fetch_instance_with_retries=lambda model, pk: target,
            _update_ahpra_fields=mock.Mock(),
        ), self.assertLogs(task(name).run.__module__, level="ERROR") as logs:
            task(name).run("PharmacistOnboarding", 1, "1234567", "Ann", "Lee", "ann@example.com")
            update = task(name).run.__globals__["_update_ahpra_fields"]
        update.assert_called_once()
        self.assertEqual(update.call_args.args[3], "AHPRA lookup failed. Please try again later.")
        self.assertIn("error_type=ImproperlyConfigured", " ".join(logs.output))


class VerificationArtifactTests(TestCase):
    AHPRA = "client_profile.tasks.verify_ahpra_task"
    PAGE = (
        '<div class="practitioner-detail-header"><h2 class="practitioner-name">Ann Lee</h2>'
        '<div class="reg-types"><span>General</span></div></div>'
        '<div class="practitioner-detail-body"><div class="practitioner-detail-section"><div class="section-row">'
        '<div class="field-title">Registration status</div><div class="field-entry">Registered</div></div>'
        '<div class="section-row"><div class="field-title">Expiry Date</div><div class="field-entry">30/11/2099</div>'
        '</div></div></div>'
    )

    @override_settings(AHPRA_SOURCE="scrapingbee")
    def run_ahpra(self, lookup):
        import os

        target = SimpleNamespace(ahpra_number="1234567", ahpra_verification_note="", save=lambda **kwargs: None)
        update = mock.Mock()
        seen = []

        def fake_lookup(number, path, api_key=None):
            seen.append(path)
            return lookup(path)

        with patch_impl(
            self.AHPRA,
            fetch_instance_with_retries=lambda model, pk: target,
            ahpra_lookup=fake_lookup,
            _update_ahpra_fields=update,
        ):
            task(self.AHPRA).run("PharmacistOnboarding", 1, "1234567", "Ann", "Lee", "ann@example.com")
        self.assertEqual(len(seen), 1)
        self.assertFalse(os.path.exists(seen[0]), "the provider page must not outlive the task")
        return update

    def test_ahpra_page_is_parsed_from_a_temporary_file_that_is_removed(self):
        def write(path):
            with open(path, "w", encoding="utf-8") as handle:
                handle.write(self.PAGE)
            return path

        update = self.run_ahpra(write)
        self.assertEqual(update.call_args.args[2:4], (True, "AHPRA registration is valid and current."))

    def test_temporary_file_is_removed_when_the_lookup_fails(self):
        def fail(path):
            with open(path, "w", encoding="utf-8") as handle:
                handle.write("partial")
            raise RuntimeError("provider down")

        update = self.run_ahpra(fail)
        self.assertEqual(update.call_args.args[3], "AHPRA lookup failed. Please try again later.")

    def test_failed_remote_document_download_removes_partial_temp_file(self):
        import contextlib
        import io
        import os
        import tempfile

        from onboarding.verification import documents

        created = []
        real_named_temporary_file = tempfile.NamedTemporaryFile

        def tracked_temp_file(*args, **kwargs):
            handle = real_named_temporary_file(*args, **kwargs)
            created.append(handle.name)
            return handle

        def fail_after_partial_copy(_source, destination):
            destination.write(b"partial-sensitive-document")
            destination.flush()
            raise OSError("storage stream failed")

        filefield = SimpleNamespace(name="private-id.pdf")
        with mock.patch.object(documents.tempfile, "NamedTemporaryFile", side_effect=tracked_temp_file), \
                mock.patch.object(documents.default_storage, "open",
                                  return_value=contextlib.nullcontext(io.BytesIO(b"source"))), \
                mock.patch.object(documents.shutil, "copyfileobj", side_effect=fail_after_partial_copy), \
                self.assertRaises(OSError):
            documents.get_local_file_or_download(filefield)

        self.assertEqual(len(created), 1)
        self.assertFalse(os.path.exists(created[0]), "partial identity-document temp files must be removed on failure")

    def test_failed_pdf_render_removes_partial_temp_png(self):
        import os
        import sys
        import tempfile

        from onboarding.verification import documents

        created = []
        real_named_temporary_file = tempfile.NamedTemporaryFile

        def tracked_temp_file(*args, **kwargs):
            handle = real_named_temporary_file(*args, **kwargs)
            created.append(handle.name)
            return handle

        class Pixmap:
            def save(self, path):
                with open(path, "wb") as handle:
                    handle.write(b"partial-render")
                raise RuntimeError("render failed")

        page = SimpleNamespace(get_pixmap=lambda **kwargs: Pixmap())
        doc = SimpleNamespace(page_count=1, load_page=lambda index: page, close=mock.Mock())
        fake_fitz = SimpleNamespace(open=lambda path: doc, Matrix=lambda x, y: "matrix")

        with mock.patch.dict(sys.modules, {"fitz": fake_fitz}), \
                mock.patch.object(documents.tempfile, "NamedTemporaryFile", side_effect=tracked_temp_file), \
                self.assertRaises(RuntimeError):
            documents.pdf_first_page_to_png("/tmp/source.pdf")

        self.assertEqual(len(created), 1)
        self.assertFalse(os.path.exists(created[0]), "partial PDF-render temp files must be removed on failure")
        doc.close.assert_called_once()

    def test_abn_verification_discards_stale_result_if_number_changes_during_lookup(self):
        name = "client_profile.tasks.verify_abn_task"
        started = SimpleNamespace(
            abn="11111111111",
            abn_verified=True,
            abn_entity_confirmed=False,
            abn_verification_note="old",
            save=mock.Mock(),
        )
        current = SimpleNamespace(
            abn="51824753556",
            abn_verified=False,
            abn_entity_confirmed=False,
            abn_verification_note="",
            abn_entity_name=None,
            abn_entity_type=None,
            abn_status=None,
            abn_gst_registered=None,
            abn_gst_from=None,
            abn_gst_to=None,
            abn_last_checked=None,
            save=mock.Mock(),
        )
        overrides = {
            "fetch_instance_with_retries": lambda model, pk: started,
            "_fetch_instance_for_update": lambda model, pk: current,
            "abn_lookup": lambda abn: ("OLD ABN PTY LTD", ABR_HTML),
        }
        with patch_impl(name, **overrides), self.assertLogs("onboarding.tasks", level="INFO"):
            task(name).run(
                "PharmacistOnboarding",
                1,
                "11111111111",
                "Ann",
                "Lee",
                "a@example.com",
                note_field="abn_verification_note",
            )
        current.save.assert_not_called()
        self.assertIsNone(current.abn_entity_name)
        self.assertEqual(current.abn, "51824753556")

    def test_abn_failed_lookup_preserves_previous_snapshot_and_marker(self):
        name = "client_profile.tasks.verify_abn_task"
        target = SimpleNamespace(
            abn="51824753556",
            abn_verified=False,
            abn_entity_confirmed=False,
            abn_verification_note="",
            abn_entity_name="PREVIOUS ENTITY",
            abn_entity_type="Previous type",
            abn_status="Active",
            abn_gst_registered=True,
            abn_gst_from=date(2022, 1, 1),
            abn_gst_to=None,
            abn_last_checked=datetime(2026, 9, 1, tzinfo=dt_timezone.utc),
            abn_details_for="11111111111",
            save=mock.Mock(),
        )
        overrides = {
            "fetch_instance_with_retries": lambda model, pk: target,
            "_fetch_instance_for_update": lambda model, pk: target,
            "abn_lookup": lambda abn: (None, None),
        }
        with patch_impl(name, **overrides):
            task(name).run(
                "PharmacistOnboarding", 1, "51824753556", "Ann", "Lee", "a@example.com",
                note_field="abn_verification_note",
            )
        self.assertEqual(target.abn_entity_name, "PREVIOUS ENTITY")
        self.assertEqual(target.abn_entity_type, "Previous type")
        self.assertTrue(target.abn_gst_registered)
        self.assertEqual(target.abn_details_for, "11111111111")
        self.assertEqual(
            target.abn_verification_note,
            "Failed to fetch ABN details. ABN may be invalid or ABR site unavailable.",
        )
        self.assertFalse(target.abn_verified)

    def test_abn_verification_persists_fields_and_writes_no_artifacts(self):
        # The ABR page and a JSON copy of the parsed fields were written to verification_outputs/ after the fields were
        # already saved. Nothing reads them (full-repository reference scan), so the task no longer writes them.
        name = "client_profile.tasks.verify_abn_task"
        target = SimpleNamespace(
            abn="51824753556",
            abn_verified=False, abn_entity_confirmed=False, abn_verification_note="",
            abn_entity_name="", abn_entity_type="", abn_status="", abn_gst_registered=None,
            abn_gst_from=None, abn_gst_to=None, abn_last_checked=None, save=mock.Mock(),
        )
        overrides = {
            "fetch_instance_with_retries": lambda model, pk: target,
            "_fetch_instance_for_update": lambda model, pk: target,
            "abn_lookup": lambda abn: ("EXAMPLE PHARMACY PTY LTD", ABR_HTML),
        }
        with patch_impl(name, **overrides), mock.patch("builtins.open", side_effect=AssertionError("file opened")):
            task(name).run("PharmacistOnboarding", 1, "51824753556", "Ann", "Lee", "a@example.com",
                           note_field="abn_verification_note")
        self.assertEqual(target.abn_entity_name, "EXAMPLE PHARMACY PTY LTD")
        self.assertEqual(target.abn_details_for, "51824753556", "the facts are recorded against the looked-up ABN")
        self.assertEqual(target.abn_gst_from, date(2023, 9, 1))
        self.assertEqual(
            target.abn_verification_note,
            "ABN details fetched from ABR. Review the details below and confirm in the UI if they belong to you.",
        )


class VerificationLogPrivacyTests(SimpleTestCase):
    """Operator logs carry identifiers (model, pk, field, result, error type), not personal data or paths."""

    SENSITIVE = ("Ann", "Lee", "Someone Else", "1234567", "51824753556", "/tmp/", "doc-path", "SECRET")

    def assert_clean(self, logs):
        text = " ".join(logs.output)
        for value in self.SENSITIVE:
            self.assertNotIn(value, text)

    def test_document_verification_logs_and_note_hold_no_paths_or_names(self):
        import tempfile

        name = "client_profile.tasks.verify_filefield_task"
        with tempfile.NamedTemporaryFile(prefix="doc-path-", suffix=".png", delete=False) as handle:
            path = handle.name
        target = SimpleNamespace(
            user=SimpleNamespace(first_name="Ann", last_name="Lee", email="ann@example.com"),
            certificate="file", certificate_verified=None, certificate_verification_note="", save=mock.Mock(),
        )
        with patch_impl(
            name,
            apps=SimpleNamespace(get_model=lambda label, model: mock.Mock()),
            fetch_instance_with_retries=lambda model, pk: target,
            get_local_file_or_download=lambda field: path,
            azure_ocr=lambda p: {"lines": ["ANN LEE"]},
        ), self.assertLogs("onboarding", level="DEBUG") as logs:
            task(name).run("OtherStaffOnboarding", 5, "certificate", "Ann", "Lee", "a@x.test", "certificate_verified",
                           note_field="certificate_verification_note")
        self.assert_clean(logs)

        target.certificate_verification_note = ""
        with patch_impl(
            name,
            apps=SimpleNamespace(get_model=lambda label, model: mock.Mock()),
            fetch_instance_with_retries=lambda model, pk: target,
            get_local_file_or_download=lambda field: "/tmp/doc-path-missing.png",
        ), self.assertLogs("onboarding", level="DEBUG") as logs:
            task(name).run("OtherStaffOnboarding", 5, "certificate", "Ann", "Lee", "a@x.test", "certificate_verified",
                           note_field="certificate_verification_note")
        self.assert_clean(logs)
        self.assertEqual(target.certificate_verification_note, "Could not obtain the uploaded file for OCR.")

    @override_settings(AHPRA_SOURCE="scrapingbee")
    def test_ahpra_verification_logs_hold_no_names_or_numbers(self):
        name = "client_profile.tasks.verify_ahpra_task"
        target = SimpleNamespace(ahpra_number="1234567", ahpra_verification_note="", save=lambda **kwargs: None)
        parsed = {"practitioner_name": "Someone Else", "registration_type": "General",
                  "registration_status": "Registered", "expiry_date": "30/11/2099"}
        lookup = mock.Mock(side_effect=lambda number, path, api_key=None: path)
        parse = mock.Mock(return_value=parsed)
        update = mock.Mock()
        with patch_impl(
            name,
            fetch_instance_with_retries=lambda model, pk: target,
            ahpra_lookup=lookup,
            parse_ahpra_html=parse,
            _update_ahpra_fields=update,
        ), self.assertLogs("onboarding", level="DEBUG") as logs:
            task(name).run("PharmacistOnboarding", 5, "1234567", "Ann", "Lee", "a@x.test")
        lookup.assert_called_once()
        parse.assert_called_once_with(lookup.call_args.args[1])
        update.assert_called_once()
        self.assert_clean(logs)

    def test_ahpra_result_save_does_not_log_the_note(self):
        # This assertion covers log content only. The transaction and fresh
        # account guard have independent real PostgreSQL regression tests.
        update = inspect.unwrap(impl("client_profile.tasks.verify_ahpra_task", "_update_ahpra_fields"))
        target = SimpleNamespace(save=mock.Mock())
        model = mock.Mock()
        model.objects.select_for_update.return_value.get.return_value = target
        with mock.patch.dict(update.__globals__, {
            "apps": SimpleNamespace(get_model=lambda label, name: model),
        }), self.assertLogs("onboarding", level="DEBUG") as logs:
            update("PharmacistOnboarding", 5, False, "AHPRA name mismatch: 'Ann Lee' vs 'Someone Else'")
        self.assert_clean(logs)

    def test_abn_lookup_logs_hold_no_abn_or_provider_detail(self):
        from core.integrations.abr import abn_lookup

        with mock.patch("requests.get", side_effect=OSError("https://abr.example/?id=51824753556 SECRET")), \
                self.assertLogs("core.integrations.abr", level="DEBUG") as logs:
            abn_lookup("51824753556")
        self.assert_clean(logs)
