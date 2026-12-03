"""Validate the Phase 3 synthetic plan offline. Never seeds or connects to anything.

Examples (from repository root):
  python scripts/phase3_synthetic_trial_preflight.py
  python scripts/phase3_synthetic_trial_preflight.py --print-runtime-template
  python scripts/phase3_synthetic_trial_preflight.py --runtime-contract local-contract.json
  python scripts/phase3_synthetic_trial_preflight.py --run-id UUID --source-sha SHA --source-tree TREE

The runtime JSON describes a proposed disposable process, not its measured state.
Passing this check is not evidence that a deployed runtime or any account is safe.
"""
import argparse
from collections import Counter
import csv
import hashlib
import io
import json
from pathlib import Path
import re


DEFAULT_MANIFEST = Path(__file__).resolve().parents[1] / (
    "docs/qa/grill-me-20261121/phase3/synthetic-trial-accounts.csv"
)
DEFAULT_LEDGER = DEFAULT_MANIFEST.with_name("synthetic-trial-events.csv")
FIELDS = ("account", "persona", "scope", "variant")
EVENT_FIELDS = ("scenario", "day", "actors", "sites", "requires", "modes",
                "action", "expected", "negative", "evidence")
EVENT_MODES = frozenset(("api", "browser", "installed", "physical", "provider-sandbox", "local-recovery"))
SITES = {
    "P01": {"state": "QLD", "authority": "direct-shared-owner", "payroll": "off"},
    "P02": {"state": "QLD", "authority": "direct-shared-owner", "payroll": "on"},
    "P03": {"state": "QLD", "authority": "independent", "payroll": "off"},
    "P04": {"state": "NSW", "authority": "organisation", "payroll": "off"},
    "P05": {"state": "QLD", "authority": "organisation", "payroll": "on"},
}
SCOPES = {
    "OWNER": frozenset(SITES),
    "ORG_STAFF": frozenset(("P04", "P05")),
    "MANAGER": frozenset(SITES),
    "PHARMACIST": frozenset((*SITES, "PUBLIC")),
    "OTHER_STAFF": frozenset(SITES),
    "EXPLORER": frozenset(("NONE",)),
    "SUPPORT": frozenset(("CASE01",)),
    "ADMIN": frozenset(("ISOLATED_ONLY",)),
}
ROLE_COUNTS = Counter(OWNER=3, ORG_STAFF=4, MANAGER=3, PHARMACIST=10, OTHER_STAFF=10,
                      EXPLORER=3, SUPPORT=1, ADMIN=1)
IDS = frozenset(f"A{n:02d}" for n in range(1, 36))
# Approved local test topology: scope and variant must match each planned scenario.
SCENARIOS = {
    "A01": ("OWNER", "P01|P02", "direct multi-site owner"),
    "A02": ("OWNER", "P03", "current independent proprietor"),
    "A03": ("ORG_STAFF", "P04|P05", "organisation admin"),
    "A04": ("ORG_STAFF", "P04|P05", "chief admin"),
    "A05": ("ORG_STAFF", "P04", "regional roster manager"),
    "A06": ("ORG_STAFF", "P05", "regional communications manager"),
    "A07": ("MANAGER", "P01", "manager"),
    "A08": ("MANAGER", "P02", "roster manager"),
    "A09": ("MANAGER", "P03", "communications manager"),
    "A10": ("OWNER", "P03", "future proprietor no active authority"),
    "A11": ("PHARMACIST", "P01", "full-time employee"),
    "A12": ("PHARMACIST", "P02", "part-time employee"),
    "A13": ("PHARMACIST", "P04|P05", "group worker"),
    "A14": ("PHARMACIST", "P03", "casual employee"),
    "A15": ("PHARMACIST", "P01", "favourite ABN locum"),
    "A16": ("PHARMACIST", "P04", "favourite locum additional configured eligibility"),
    "A17": ("PHARMACIST", "PUBLIC", "ABN contractor overlapping offers"),
    "A18": ("PHARMACIST", "PUBLIC", "TFN per-shift if eligible"),
    "A19": ("PHARMACIST", "PUBLIC", "credential eligibility changes"),
    "A20": ("PHARMACIST", "P05", "pending then withdrawn invitation"),
    "A21": ("OTHER_STAFF", "P01", "intern first half"),
    "A22": ("OTHER_STAFF", "P04", "intern second half"),
    "A23": ("OTHER_STAFF", "P02", "technician full-time"),
    "A24": ("OTHER_STAFF", "P05", "technician part-time"),
    "A25": ("OTHER_STAFF", "P01", "part-time assistant certified hours"),
    "A26": ("OTHER_STAFF", "P03", "junior assistant below service boundary"),
    "A27": ("OTHER_STAFF", "P05", "junior assistant beyond service boundary"),
    "A28": ("OTHER_STAFF", "P04", "student employee"),
    "A29": ("OTHER_STAFF", "P02|P04", "assistant one membership removed mid-session"),
    "A30": ("EXPLORER", "NONE", "adult"),
    "A31": ("EXPLORER", "NONE", "junior"),
    "A32": ("EXPLORER", "NONE", "overseas verification simulated"),
    "A33": ("SUPPORT", "CASE01", "existing limited support grant"),
    "A34": ("ADMIN", "ISOLATED_ONLY", "synthetic control"),
    "A35": ("OTHER_STAFF", "P03", "fresh assistant unseeded registration"),
}
NON_LITERAL_ROLES = {
    "A07": "Delegated PharmacyAdmin MANAGER at P01 for an eligible invited user.",
    "A08": "Delegated PharmacyAdmin ROSTER_MANAGER at P02 for an eligible invited user.",
    "A09": "Delegated PharmacyAdmin COMMUNICATION_MANAGER at P03 for an eligible invited user.",
    "A33": "Limited active Django staff with the existing support permissions; independent of CASE01 parties.",
    "A34": "Existing Django administrator control, disposable isolation only.",
    "A35": "Registration-only OTHER_STAFF; never provisioned by the initial fixture.",
}
RUNTIME_CONTRACT = {
    "environment": "test",
    "data_origin": "synthetic-only",
    "database": "sqlite-memory",
    "broker": "memory",
    "scheduler": "disabled",
    "email": "memory-capture",
    "sms": "disabled",
    "push": "disabled",
    "payments": "offline-fake",
    "external_network": "denied",
}


def validate_manifest(source):
    reader = csv.DictReader(source, strict=True)
    if tuple(reader.fieldnames or ()) != FIELDS:
        raise ValueError("Expected only the four synthetic-manifest columns.")
    seen, coverage, counts = set(), set(), Counter()
    for row in reader:
        if set(row) != set(FIELDS) or any(not row[key] for key in FIELDS):
            raise ValueError("Incomplete or oversized synthetic-manifest row.")
        account, role, scope, variant = (row[key] for key in FIELDS)
        if account not in IDS or account in seen:
            raise ValueError("Expected 35 unique synthetic account identifiers A01–A35.")
        values = scope.split("|")
        if (role not in SCOPES or len(values) != len(set(values))
                or not set(values) <= SCOPES[role]
                or ("PUBLIC" in values and len(values) != 1)):
            raise ValueError(f"Invalid role/scope combination for {account}.")
        # Exact synthetic descriptions leave no unvalidated field for personal data.
        if (role, scope, variant) != SCENARIOS[account]:
            raise ValueError(f"Synthetic relationship or qualification changed for {account}.")
        seen.add(account)
        coverage.update(set(values) & SITES.keys())
        counts[role] += 1
    if seen != IDS or counts != ROLE_COUNTS or coverage != set(SITES):
        raise ValueError("Synthetic trial must include all five sites and the 35 planned personas.")
    return {
        "counts_by_persona": dict(counts),
        "sites": SITES,
        "identities_planned": len(seen),
        "max_initial_identities": len(seen) - 1,
        "non_literal_role_mappings": NON_LITERAL_ROLES,
    }


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Runtime contract contains a duplicate key.")
        result[key] = value
    return result


def validate_runtime_contract(source):
    contract = json.load(source, object_pairs_hook=_unique_object)
    # Exact match rejects extra fields (including URLs/secrets) and unknown settings.
    if contract != RUNTIME_CONTRACT:
        raise ValueError("Expected the exact disposable runtime declaration; stage and external sinks are refused.")


def _values(value, label, *, optional=False):
    if optional and value == "-":
        return ()
    values = tuple(value.split("|"))
    if not all(values) or len(set(values)) != len(values):
        raise ValueError(f"Invalid or repeated {label}.")
    return values


def validate_event_ledger(source):
    reader = csv.DictReader(source, strict=True)
    if tuple(reader.fieldnames or ()) != EVENT_FIELDS:
        raise ValueError("Expected only the synthetic-scenario ledger columns.")
    events, ancestors, days, people, sites = {}, {}, set(), set(), set()
    latest_day = 0
    for row in reader:
        if set(row) != set(EVENT_FIELDS) or any(not row[key] for key in EVENT_FIELDS):
            raise ValueError("Incomplete or oversized synthetic-scenario row.")
        day = row["day"]
        key = row["scenario"]
        if not re.fullmatch(r"[1-7]", day) or not re.fullmatch(fr"D{day}-[A-Z][A-Z0-9-]{{1,30}}", key):
            raise ValueError("Invalid scenario ID or trial day.")
        if key in events or int(day) < latest_day:
            raise ValueError("Scenarios must be unique and in day order.")
        latest_day = int(day)
        actors = _values(row["actors"], "actor")
        scope = _values(row["sites"], "site", optional=True)
        requires = _values(row["requires"], "dependency", optional=True)
        modes = _values(row["modes"], "evidence mode")
        if not set(actors) <= IDS or not set(scope) <= SITES.keys() or not set(modes) <= EVENT_MODES:
            raise ValueError(f"Unknown actor, site or evidence mode in {key}.")
        declared_sites = {site for actor in actors for site in SCENARIOS[actor][1].split("|")} & SITES.keys()
        if not set(scope) <= declared_sites:
            raise ValueError(f"Site has no declared in-scope actor in {key}.")
        if not set(requires) <= events.keys():
            raise ValueError(f"Dependency must precede its dependent scenario in {key}.")
        ancestors[key] = set(requires).union(*(ancestors[item] for item in requires))
        if key == "D1-REGISTER" and "A35" not in actors:
            raise ValueError("A35 must participate in its registration journey.")
        if "A35" in actors and key != "D1-REGISTER" and "D1-REGISTER" not in ancestors[key]:
            raise ValueError("A35 cannot be used before its registration journey.")
        if any(len(row[field]) > 600 or re.search(r"https?://|@|\d{7,}", row[field], re.I)
               for field in ("action", "expected", "negative", "evidence")):
            raise ValueError(f"Scenario evidence instructions must carry no contact or destination data in {key}.")
        days.add(latest_day)
        people.update(actors)
        sites.update(scope)
        events[key] = {"scenario": key, "day": latest_day, "actors": actors, "sites": scope,
                       "requires": requires, "modes": modes}
    if days != set(range(1, 8)) or people != IDS or sites != set(SITES):
        raise ValueError("The scenario ledger must cover seven days, all 35 actors and all five sites.")
    if (not {"D1-REGISTER", "D7-RECONCILE", "D7-CLEANUP"} <= events.keys()
            or set(events) - {"D7-CLEANUP", "D7-RECONCILE"} != ancestors["D7-RECONCILE"]
            or events["D7-CLEANUP"]["requires"] != ("D7-RECONCILE",)):
        raise ValueError("Every scenario must be reconciled before the final cleanup review.")
    return list(events.values())


def plan_run(run_id, source_sha, source_tree, manifest_bytes, ledger_bytes):
    if not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", run_id):
        raise ValueError("Use a canonical lower-case version-4 run UUID.")
    if any(not re.fullmatch(r"[0-9a-f]{40}", value) for value in (source_sha, source_tree)):
        raise ValueError("Source SHA and tree must be full lower-case Git object IDs.")
    result = validate_manifest(io.StringIO(manifest_bytes.decode("utf-8")))
    events = validate_event_ledger(io.StringIO(ledger_bytes.decode("utf-8")))
    root = f".qa-artifacts/phase3-trial/{run_id}"
    key = "chemisttasker.phase3-trial.run"
    result["run_plan"] = {
        "run_id": run_id, "source_sha_declared": source_sha, "source_tree_declared": source_tree,
        "source_identity_verified": False,
        "manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
        "ledger_sha256": hashlib.sha256(ledger_bytes).hexdigest(),
        "event_count": len(events), "events": events,
        "registration_only": ["A35"],
        "cleanup": {
            "state": "planned-only", "operations_executed": False,
            "resource_ids_verified": False, "retain_evidence": f"{root}/evidence",
            "planned_runtime_root": f"{root}/runtime",
            "planned_postgres_name": "ct_phase3_" + run_id.replace("-", ""),
            "required_resource_label": {key: run_id},
            "guards": ["exact-resource-id-and-label", "canonical-owned-runtime-root",
                       "synthetic-database-provenance", "retain-evidence-before-cleanup",
                       "stop-on-any-mismatch-or-unknown"],
        },
    }
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--scenario-ledger", type=Path)
    parser.add_argument("--run-id")
    parser.add_argument("--source-sha")
    parser.add_argument("--source-tree")
    runtime = parser.add_mutually_exclusive_group()
    runtime.add_argument("--runtime-contract", type=Path)
    runtime.add_argument("--print-runtime-template", action="store_true")
    args = parser.parse_args(argv)
    run_options = (args.run_id, args.source_sha, args.source_tree)
    if (any(value is not None for value in (*run_options, args.scenario_ledger))
            and (not all(run_options) or args.print_runtime_template)):
        parser.error("A run plan requires --run-id, --source-sha and --source-tree together.")
    if args.print_runtime_template:
        print(json.dumps(RUNTIME_CONTRACT, indent=2, sort_keys=True))
        return 0
    try:
        if args.run_id:
            result = plan_run(*run_options, args.manifest.read_bytes(),
                              (args.scenario_ledger or DEFAULT_LEDGER).read_bytes())
        else:
            with args.manifest.open(encoding="utf-8", newline="") as file:
                result = validate_manifest(file)
        if args.runtime_contract:
            with args.runtime_contract.open(encoding="utf-8") as file:
                validate_runtime_contract(file)
    except (OSError, ValueError, csv.Error) as error:
        # Value/CSV errors contain no received payloads. OSError may contain a private path.
        parser.exit(1, f"Offline preflight refused: {'input file unavailable' if isinstance(error, OSError) else error}\n")
    result["result"] = "offline-plan-only"
    result["runtime_declaration"] = "validated-shape-only" if args.runtime_contract else "not-supplied"
    result["runtime_verified"] = result["accounts_created"] = False
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
