from contextlib import redirect_stdout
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
