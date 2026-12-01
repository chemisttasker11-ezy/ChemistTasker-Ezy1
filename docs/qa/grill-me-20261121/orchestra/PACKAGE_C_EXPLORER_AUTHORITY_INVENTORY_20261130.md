# Read-only legacy Explorer administration inventory

The original unpublished source `f1aefb3be00c900bc7a1e27f2e04767575aab0f9` could not be retrieved. This forward implementation reconstructs its documented GM-24-W01 inventory contract; it does not claim recovery of the original bytes or reuse its historical 46-test result.

Run `python backend/manage.py report_explorer_authority --limit 100` in an authorized isolated or deployed environment. If `next_after_user_id` is present, pass that value as `--after-user-id`. A specific account can be inspected with `--user-id`. The JSON reports retained staff flags, organization/pharmacy grants and ownership IDs; it excludes names, emails, region labels and other free text. Inactive historical grants are included so operators do not mistake the report for a grant-removal recommendation.

The command performs SELECTs only. It has no remediation/apply option and never changes identity, memberships, accepted work, grants or ownership. Current runtime/admin entry gates separately reject Explorer administration. Existing legitimate worker history remains available through the canonical subject-scoped routes.

The synthetic controls inspect actual SQL, verify unchanged rows, exercise owner-only residue and bounded pagination, and reject malformed options. No production inventory or remediation was executed. Any remediation remains a separately authorized owner decision after reviewing concrete affected records and their obligations.

Validation: all seven controls passed with `core.contract_test_settings`: the three inventory controls and the four existing Explorer runtime-authority controls. The command remained SELECT-only and the existing worker/admin access assertions were preserved. This is fresh execution evidence for the reconstructed implementation; it does not establish a production remediation outcome.
