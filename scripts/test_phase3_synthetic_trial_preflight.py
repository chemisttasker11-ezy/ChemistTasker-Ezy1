from contextlib import redirect_stdout
import builtins
import hashlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import phase3_synthetic_trial_preflight as preflight


class SyntheticTrialPreflightTests(unittest.TestCase):
    def setUp(self):
        self.manifest = preflight.DEFAULT_MANIFEST.read_text(encoding="utf-8")

    def validate(self, text):
        return preflight.validate_manifest(io.StringIO(text))

    def test_exact_checked_in_manifest_has_five_sites_and_one_registration_only_account(self):
        result = self.validate(self.manifest)
        self.assertEqual(result["identities_planned"], 35)
        self.assertEqual(result["max_initial_identities"], 34)
        self.assertEqual(result["sites"]["P04"]["state"], "NSW")
        self.assertEqual(len(result["sites"]), 5)
        self.assertEqual(set(result["non_literal_role_mappings"]), {"A07", "A08", "A09", "A33", "A34", "A35"})

    def test_duplicate_missing_and_unknown_identifiers_are_rejected(self):
        for changed in (self.manifest.replace("A35,", "A34,", 1),
                        self.manifest.rsplit("A35,", 1)[0],
                        self.manifest.replace("A35,", "Z35,", 1)):
            with self.subTest(), self.assertRaises(ValueError):
                self.validate(changed)

    def test_canonical_grant_scenarios_refuse_broad_or_unqualified_scope(self):
        for before, after in (("A05,ORG_STAFF,P04,", "A05,ORG_STAFF,P04|P05,"),
                              ("A10,OWNER,P03,future proprietor no active authority",
                               "A10,OWNER,P03,current proprietor"),
                              ("A17,PHARMACIST,PUBLIC,", "A17,PHARMACIST,PUBLIC|P01,"),
                              ("A26,OTHER_STAFF,P03,", "A26,OTHER_STAFF,P05,"),
                              ("A33,SUPPORT,CASE01,", "A33,SUPPORT,P01,"),
                              ("A35,OTHER_STAFF,P03,fresh assistant unseeded registration",
                               "A35,OTHER_STAFF,P03,preverified assistant")):
            with self.subTest(account=before[:3]), self.assertRaises(ValueError):
                self.validate(self.manifest.replace(before, after, 1))

    def test_manifest_refuses_contact_columns_and_unstructured_identifier_data(self):
        for text in (self.manifest.replace("scope,variant", "scope,variant,email", 1),
                     self.manifest.replace("casual employee", "contact person@example.test", 1),
                     self.manifest.replace("casual employee", "0400000000", 1),
                     self.manifest.replace("casual employee", "Contact Person", 1),
                     self.manifest.replace("casual employee", "https://example.test", 1)):
            with self.subTest(), self.assertRaises(ValueError):
                self.validate(text)

    def test_runtime_contract_refuses_stage_or_external_sinks(self):
        for field, unsafe in {"environment": "staging", "database": "remote-postgres",
                              "data_origin": "copied-production", "email": "smtp", "sms": "live",
                              "push": "external", "payments": "provider-test-mode",
                              "external_network": "allowed", "scheduler": "live",
                              "broker": "redis-external"}.items():
            with self.subTest(field=field), self.assertRaises(ValueError):
                preflight.validate_runtime_contract(io.StringIO(json.dumps({**preflight.RUNTIME_CONTRACT, field: unsafe})))
        with self.assertRaises(ValueError):
            preflight.validate_runtime_contract(io.StringIO('{"email":"smtp","email":"memory-capture"}'))

    def test_cli_never_connects_and_distinguishes_declaration_from_runtime_verification(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "local-contract.json"
            path.write_text(json.dumps(preflight.RUNTIME_CONTRACT), encoding="utf-8")
            out = io.StringIO()
            with patch("socket.socket", side_effect=AssertionError("Network forbidden")), redirect_stdout(out):
                self.assertEqual(preflight.main(["--runtime-contract", str(path)]), 0)
        result = json.loads(out.getvalue())
        self.assertEqual(result["runtime_declaration"], "validated-shape-only")
        self.assertFalse(result["runtime_verified"])
        self.assertFalse(result["accounts_created"])


class SyntheticTrialRunPlanTests(unittest.TestCase):
    RUN_ID = "92224955-f246-4a01-a9dd-054495cf51e1"
    SHA = "a" * 40
    TREE = "b" * 40

    def setUp(self):
        self.manifest = preflight.DEFAULT_MANIFEST.read_bytes()
        self.ledger = preflight.DEFAULT_LEDGER.read_bytes()

    def validate(self, text):
        return preflight.validate_event_ledger(io.StringIO(text))

    def test_checked_in_ledger_covers_roles_sites_and_all_seven_days(self):
        events = self.validate(self.ledger.decode())
        self.assertEqual({day["day"] for day in events}, set(range(1, 8)))
        self.assertEqual({actor for event in events for actor in event["actors"]}, preflight.IDS)
        self.assertEqual({site for event in events for site in event["sites"]}, set(preflight.SITES))
        self.assertIn("A35", events[0]["actors"])
        self.assertEqual(events[-1]["requires"], ("D7-RECONCILE",))
        self.assertTrue(any("physical" in event["modes"] for event in events))
        self.assertTrue(any("provider-sandbox" in event["modes"] for event in events))

    def test_unknown_actor_site_mode_or_missing_scope_is_refused(self):
        text = self.ledger.decode()
        replacements = (
            ("A35|A02|A09", "Z99|A02|A09", "Unknown actor"),
            ('"P03"', '"P06"', "Unknown actor"),
            ('"P03"', '"P05"', "Site has no declared in-scope actor"),
            ('"api|browser"', '"api|production"', "Unknown actor"),
            ('"Redacted OTP receipt and membership status."', '"Reach person@example.test."', "no contact"),
        )
        for before, after, message in replacements:
            with self.subTest(after=after), self.assertRaisesRegex(ValueError, message):
                self.validate(text.replace(before, after, 1))

    def test_dependency_cycle_unknown_forward_or_repeated_edge_is_refused(self):
        text = self.ledger.decode()
        for invalid in ("D8-UNKNOWN", "D7-CLEANUP", "D4-LOCATION", "D3-CHECKOUT|D3-CHECKOUT"):
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, "dependency|Dependency"):
                self.validate(text.replace('"P01","D3-CHECKOUT","api|installed|physical"',
                                           f'"P01","{invalid}","api|installed|physical"', 1))
        missing = "\n".join(row for row in text.splitlines() if not row.startswith('"D5-LEDGER"'))
        with self.assertRaisesRegex(ValueError, "Dependency"):
            self.validate(missing)

    def test_registration_and_final_reconciliation_are_mandatory(self):
        text = self.ledger.decode()
        with self.assertRaisesRegex(ValueError, "cannot be used before"):
            self.validate(text.replace("A03|A04|A06|A20", "A03|A04|A06|A20|A35", 1))
        with self.assertRaisesRegex(ValueError, "must be reconciled"):
            self.validate(text.replace("D1-REGISTER|D1-EXPLORERS|D4-LOCATION", "D1-REGISTER|D1-EXPLORERS"))
        with self.assertRaisesRegex(ValueError, "must be reconciled"):
            self.validate(text.replace('"D7-RECONCILE","local-recovery"', '"-","local-recovery"'))
        eligible = text.replace("A01|A02|A05|A07|A08|A09|A10", "A01|A02|A05|A07|A08|A09|A10|A35", 1)
        self.assertIn("A35", self.validate(eligible.replace(
            '"P01|P02|P03|P04","-","api|browser"', '"P01|P02|P03|P04","D1-REGISTER","api|browser"', 1,
        ))[2]["actors"])

    def test_run_plan_has_distinct_safe_cleanup_scope_and_immutable_input_digests(self):
        args = [self.SHA, self.TREE, self.manifest, self.ledger]
        run = preflight.plan_run(self.RUN_ID, *args)["run_plan"]
        other = preflight.plan_run("4bdddcc4-8969-4cc5-b415-fa01cc04daac", *args)["run_plan"]
        cleanup = run["cleanup"]
        self.assertNotEqual(cleanup["planned_runtime_root"], other["cleanup"]["planned_runtime_root"])
        self.assertNotEqual(cleanup["planned_postgres_name"], other["cleanup"]["planned_postgres_name"])
        self.assertTrue(cleanup["planned_runtime_root"].endswith(f"/{self.RUN_ID}/runtime"))
        self.assertTrue(cleanup["retain_evidence"].endswith(f"/{self.RUN_ID}/evidence"))
        self.assertEqual(cleanup["required_resource_label"]["chemisttasker.phase3-trial.run"], self.RUN_ID)
        self.assertFalse(cleanup["resource_ids_verified"])
        self.assertFalse(cleanup["operations_executed"])
        self.assertFalse(run["source_identity_verified"])
        self.assertEqual(run["registration_only"], ["A35"])
        self.assertEqual(run["manifest_sha256"], hashlib.sha256(self.manifest).hexdigest())
        self.assertEqual(run["ledger_sha256"], hashlib.sha256(self.ledger).hexdigest())

    def test_path_escape_non_v4_and_unpinned_source_or_incomplete_arguments_are_refused(self):
        for bad in ("../../staging", "local-1", self.RUN_ID.upper(), self.RUN_ID.replace("-4a01-", "-3a01-")):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, "version-4"):
                preflight.plan_run(bad, self.SHA, self.TREE, self.manifest, self.ledger)
        with self.assertRaisesRegex(ValueError, "full lower-case Git object"):
            preflight.plan_run(self.RUN_ID, "main", self.TREE, self.manifest, self.ledger)
        with self.assertRaises(SystemExit) as error, patch("sys.stderr", new_callable=io.StringIO):
            preflight.main(["--run-id", self.RUN_ID])
        self.assertEqual(error.exception.code, 2)

    def test_cli_emits_plan_without_django_database_network_process_or_resource_actions(self):
        out = io.StringIO()
        original_import = builtins.__import__

        def load(name, *args, **kwargs):
            if name == "django" or name.startswith(("django.", "backend.", "core.", "testing.")):
                raise AssertionError("Application imports forbidden")
            return original_import(name, *args, **kwargs)

        # Neither the machine-readable ledger nor the ownership plan is executed.
        with (patch("socket.socket", side_effect=AssertionError("Network forbidden")),
              patch("subprocess.Popen", side_effect=AssertionError("Runtime command forbidden")),
              patch("pathlib.Path.mkdir", side_effect=AssertionError("Resource provisioning forbidden")),
              patch("builtins.__import__", side_effect=load),
              redirect_stdout(out)):
            self.assertEqual(preflight.main(["--run-id", self.RUN_ID, "--source-sha", self.SHA,
                                             "--source-tree", self.TREE]), 0)
        result = json.loads(out.getvalue())
        self.assertEqual(result["result"], "offline-plan-only")
        self.assertFalse(result["runtime_verified"])
        self.assertFalse(result["accounts_created"])
        self.assertFalse(result["run_plan"]["cleanup"]["operations_executed"])
