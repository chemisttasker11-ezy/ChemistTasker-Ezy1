"""Model-signal receivers and AppConfig.ready() hooks: what runs when a model changes, and what runs at startup.

RECORDED pins every model-signal receiver the project connects (sender -> receiver). A receiver that appears twice,
from a compatibility path or from a new module shows up here for review instead of silently changing what a save
does. Domain ready() hooks import their own signals or onboarding's deployment checks; billing additionally performs its exact no-I/O provider-key preflight. The composition hook has one exact,
configuration-only binding sequence, checked in a cold process: no queries, HTTP or task dispatch.
Third-party receivers (axes) and Django's post_migrate handlers are not pinned.
"""
import ast
import weakref
from pathlib import Path

from django.apps import apps
from django.db.models import signals as model_signals
from django.test import SimpleTestCase

BACKEND = Path(__file__).resolve().parent.parent
PROJECT_PACKAGES = {path.name for path in BACKEND.iterdir() if (path / "__init__.py").exists()}

RECORDED = {
    "pre_save": [
        "ethical_marketplace.EthicalListing -> ethical_marketplace.signals.enforce_ethical_listing_scope",
        "marketplace.ListingAudiencePolicy -> marketplace.signals.validate_listing_audience",
        "marketplace.MarketplaceListing -> marketplace.signals.enforce_listing_seller_policy",
        "workforce.EmploymentEngagement -> workforce.signals.employment_engagement_before_save",
    ],
    "post_save": [
        "attendance.AttendanceCorrection -> workforce.signals.attendance_correction_changed",
        "attendance.AttendanceEvent -> workforce.signals.attendance_event_changed",
        "attendance.AttendanceSession -> workforce.signals.attendance_session_changed",
        "attendance.ProvisionalAttendance -> workforce.signals.provisional_attendance_changed",
        "chat.Message -> chat.signals.broadcast_new_message",
        "client_profile.ExplorerOnboarding -> rewards.signals.award_pill_referrals_when_onboarding_verified",
        "client_profile.Membership -> chat.signals.sync_membership_to_community_chat",
        "client_profile.OtherStaffOnboarding -> rewards.signals.award_pill_referrals_when_onboarding_verified",
        "client_profile.OwnerOnboarding -> rewards.signals.award_pill_referrals_when_onboarding_verified",
        "client_profile.PharmacistOnboarding -> rewards.signals.award_pill_referrals_when_onboarding_verified",
        "client_profile.Shift -> workforce.signals.roster_shift_changed",
        "client_profile.ShiftSlot -> workforce.signals.roster_slot_changed",
        "client_profile.ShiftSlotAssignment -> workforce.signals.assignment_saved",
        "marketplace.ListingAudiencePolicy -> marketplace.signals.initialise_pharmacy_audience",
        "rewards.PillLedgerEntry -> rewards.signals.record_pill_movement_notice",
        "workforce.EmploymentEngagement -> workforce.signals.employment_engagement_changed",
        "workforce.MembershipWorkSettings -> workforce.signals.work_settings_changed",
        "workforce.RosterPeriod -> workforce.signals.roster_period_changed",
        "workforce.WorkforceLeaveRequest -> workforce.signals.workforce_leave_changed",
    ],
    "pre_delete": [
        "client_profile.ShiftSlotAssignment -> workforce.signals.assignment_before_delete",
    ],
    "post_delete": [
        "chat.Message -> chat.signals.purge_deleted_message_attachment",
        "client_profile.ShiftSlot -> workforce.signals.roster_slot_changed",
        "client_profile.ShiftSlotAssignment -> workforce.signals.assignment_deleted",
        "workforce.WorkforceLeaveRequest -> workforce.signals.workforce_leave_changed",
    ],
    "m2m_changed": [],
}


def project_receivers():
    senders = {id(model): model._meta.label for model in apps.get_models(include_auto_created=True)}
    senders[id(None)] = "*"
    found = {}
    for name in RECORDED:
        rows = []
        for entry in getattr(model_signals, name).receivers:
            sender_key, ref = entry[0][1], entry[1]
            receiver = ref() if isinstance(ref, (weakref.ReferenceType, weakref.WeakMethod)) else ref
            module = getattr(receiver, "__module__", "") or ""
            if module.split(".")[0] not in PROJECT_PACKAGES:
                continue
            sender = senders.get(sender_key, "<unknown sender>")
            rows.append(f"{sender} -> {module}.{receiver.__qualname__}")
        found[name] = sorted(rows)  # a receiver connected twice appears twice
    return found


def ready_hooks():
    for apps_py in sorted(BACKEND.glob("*/apps.py")):
        tree = ast.parse(apps_py.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.FunctionDef) and node.name == "ready":
                yield apps_py.parent.name, node


class SignalRegistryContractTests(SimpleTestCase):
    def test_model_signal_receivers_are_the_recorded_ones(self):
        self.assertEqual(project_receivers(), RECORDED)

    def test_every_receiver_is_connected_once(self):
        for name, rows in project_receivers().items():
            self.assertEqual(len(rows), len(set(rows)), name)

    def test_receivers_live_in_their_apps_signals_module(self):
        apps_with_ready = {app for app, _node in ready_hooks()}
        for rows in project_receivers().values():
            for row in rows:
                module = row.split(" -> ")[1].rsplit(".", 1)[0]
                app, _, leaf = module.partition(".")
                self.assertEqual(leaf, "signals", row)
                self.assertIn(app, apps_with_ready, row)

    def test_signal_modules_have_no_import_time_work_beyond_registration(self):
        """Signal/check modules may register declarations, but must not execute arbitrary work on import."""

        def call_name(call):
            try:
                return ast.unparse(call.func)
            except Exception:
                return ""

        def executable_calls(statement):
            # Function bodies run on signal delivery, not module import. Decorators,
            # defaults and annotations do run at definition/import time and must be inspected.
            if isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef)):
                nodes = [
                    *statement.decorator_list,
                    *statement.args.defaults,
                    *[value for value in statement.args.kw_defaults if value is not None],
                ]
                if statement.returns is not None:
                    nodes.append(statement.returns)
                for arg in [*statement.args.posonlyargs, *statement.args.args, *statement.args.kwonlyargs]:
                    if arg.annotation is not None:
                        nodes.append(arg.annotation)
                return [node for root in nodes for node in ast.walk(root) if isinstance(node, ast.Call)]
            if isinstance(statement, ast.ClassDef):
                nodes = [*statement.decorator_list, *statement.bases, *[keyword.value for keyword in statement.keywords]]
                calls = [node for root in nodes for node in ast.walk(root) if isinstance(node, ast.Call)]
                # A class body executes immediately at import time; inspect its
                # statements recursively while method/function bodies remain
                # protected by the FunctionDef branch above.
                for child in statement.body:
                    calls.extend(executable_calls(child))
                return calls
            return [node for node in ast.walk(statement) if isinstance(node, ast.Call)]

        hooks = list(ready_hooks())
        for app, _node in hooks:
            if app == "composition":
                # Its exact configuration-only hook is checked below and in cold-process tests.
                continue
            module = "checks" if app == "onboarding" else "signals"
            path = BACKEND / app / f"{module}.py"
            self.assertTrue(path.is_file(), f"{app}.apps.ready imports {module} but {path} is missing")
            tree = ast.parse(path.read_text(encoding="utf-8"))
            forbidden = []
            for statement in tree.body:
                for call in executable_calls(statement):
                    name = call_name(call)
                    # logging.getLogger only creates a logger object. @receiver(...)
                    # only registers the declared receiver; neither may contain a
                    # nested executable call in their arguments.
                    if name in {"logging.getLogger", "receiver"}:
                        nested = [
                            child for child in ast.walk(call)
                            if isinstance(child, ast.Call) and child is not call
                        ]
                        if not nested:
                            continue
                    if app == "onboarding" and ast.dump(call) == ast.dump(
                        ast.parse("register(Tags.security, deploy=True)", mode="eval").body
                    ):
                        # Exactly the deployed, no-I/O system-check registration.
                        # Arguments containing executable calls still fail.
                        continue
                    forbidden.append(f"line {getattr(call, 'lineno', '?')}: {ast.unparse(call)}")
            self.assertEqual(
                forbidden,
                [],
                f"{app}.{module} executes work at import time; move it into a receiver/service: {forbidden}",
            )

    def test_ready_hooks_only_register_signals_or_the_exact_composition_binding(self):
        hooks = list(ready_hooks())
        self.assertTrue(hooks)
        for app, node in hooks:
            if app == "onboarding":
                self.assertEqual(
                    ast.dump(ast.Module(body=node.body, type_ignores=[])),
                    ast.dump(ast.parse("from . import checks")),
                    "Onboarding startup may only register its no-I/O deployment checks.",
                )
                continue
            if app == "billing":
                self.assertEqual(
                    ast.dump(ast.Module(body=node.body, type_ignores=[])),
                    ast.dump(ast.parse(
                        "from . import signals\n"
                        "from .release_guards import validate_provider_preflight\n"
                        "validate_provider_preflight()"
                    )),
                    "Billing startup may only register signals and reject live staging keys without I/O.",
                )
                continue
            if app == "composition":
                self.assertEqual(
                    ast.dump(ast.Module(body=node.body, type_ignores=[])),
                    ast.dump(ast.parse(
                        "from .organization_memberships import configure_organization_memberships\n"
                        "from .identity_memberships import configure_identity_memberships\n"
                        "configure_organization_memberships()\nconfigure_identity_memberships()\n"
                        "from .file_references import configure_file_cleanup\nconfigure_file_cleanup()\n"
                        "from .identity_organizations import configure_identity_organization_reads\n"
                        "configure_identity_organization_reads()\n"
                        "from .foundation_services import configure_foundation_services\n"
                        "configure_foundation_services()\n"
                        "from .support_history import configure_support_history\n"
                        "configure_support_history()\n"
                        "from .account_lifecycle import configure_account_lifecycle\n"
                        "configure_account_lifecycle()"
                    )),
                    "Only the explicit, no-I/O application registry binding is allowed at composition startup.",
                )
                continue
            body = [
                statement for statement in node.body
                if not (isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Constant))
            ]
            self.assertEqual(len(body), 1, f"{app}.apps ready()")
            statement = body[0]
            self.assertIsInstance(statement, ast.ImportFrom, f"{app}.apps ready()")
            self.assertEqual([alias.name for alias in statement.names], ["signals"], f"{app}.apps ready()")
            own_module = (statement.level == 1 and statement.module is None) or (
                statement.level == 0 and statement.module == app
            )
            self.assertTrue(own_module, f"{app}.apps ready() imports {ast.unparse(statement)}")
