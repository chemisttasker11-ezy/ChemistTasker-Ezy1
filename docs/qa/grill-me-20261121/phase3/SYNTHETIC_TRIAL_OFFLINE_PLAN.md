# Seven-day synthetic trial: offline plan only

The [scenario ledger](synthetic-trial-events.csv) expands the existing [seven-day schedule](PHASE3_FRONTEND_AND_MULTI_ACCOUNT_TESTING_PLAN.md) into 19 ordered events using the five sites and 35 identities in [the role manifest](synthetic-trial-accounts.csv). Each ledger row records the actors, sites, prior events, evidence environment, expected result and a negative control. No row runs an operation or grants access. A35 is not part of the 34 initial identities. Do not count A35 until the registration and verification journey produces its own evidence.

## Produce a dry plan

Run from the exact source selected for review. The preflight validates full SHA and tree **syntax** and records the two values as declarations. Check them independently before any future authorized runtime use. The SHA-256 input digests identify the exact manifest and ledger bytes used. The dry run emits structural scenario rows, not free-text input, credentials or contact details.

```sh
python scripts/phase3_synthetic_trial_preflight.py \
  --run-id <lower-case-random-v4-uuid> \
  --source-sha <full-reviewed-commit> \
  --source-tree <full-reviewed-tree>
```

The CLI reads only the supplied plan files. It does not import application settings, launch any subprocess or container, connect to anything, generate logins, create directories or execute cleanup. An optional `--runtime-contract` still validates the existing SQLite-memory declaration only. It cannot attest PostgreSQL, a sink, a provider, any account, or deployment. Treat these results as planning evidence, not readiness.

## Reuse established fixtures and controls

| Ledger area | Relevant existing foundation to inspect and adapt in an authorized disposable harness |
|---|---|
| D1 accounts, invite, authority | `backend/users/test_gm01_auth.py`, `backend/memberships/test_membership_workflows_contract.py`, `backend/organizations/proprietor_test_support.py`. A03 uses actual `OrganizationMembership.ORG_ADMIN` (the primary org owner capability), A04 chief admin, and A07–A09 are delegated `PharmacyAdmin` grants. A33 is limited support staff, not a user-role enum or global admin. |
| D2 roster and cover; D5 balances and timesheets | `backend/attendance_tests/roster_fixtures.py`, `backend/workforce/tests/test_team_cover.py`, `backend/workforce/tests/test_standalone_leave.py`, `backend/workforce/tests/test_timesheet_state_machine.py`. Preserve the P03 configured-but-unknown versus explicitly unconfigured boundary. |
| D3 posting, offers, interrupted payment | `backend/testing/candidate_acceptance_fixture.py`, `backend/testing/native_engine_fixture.py`, `backend/billing/test_posted_booking_policy.py`. Preseed only synthetic qualifications appropriate for that test; keep actual eligibility transitions on the normal product path. |
| D4 kiosk, optional location and invoicing | `backend/attendance_tests/test_kiosk_offline_protocol.py`, `backend/testing/native_location_fixture.py`, `backend/testing/invoice_acceptance_fixture.py`. These fixtures do not attest a physical kiosk, device permissions or real GPS. |
| D6 refunds, marketplace, chats, calendars | `backend/billing/test_cancellation_finance.py`, `backend/testing/marketplace_acceptance_fixture.py`, `backend/chat/test_api.py`, `backend/team_calendar/test_closeout.py`, `backend/talent/test_personal_calendar.py`. Only ordinary synthetic goods and approved policy branches participate. |
| D7 reconciliation and cleanup | The launcher and ownership guard in `frontend_web/e2e/support/start-authenticated-stack.mjs` and `frontend_web/e2e/run-e2e.mjs` are examples for private new run roots and exact container labels. `scripts/rehearse-candidate-recovery.sh` and `scripts/compare-recovery-inventories.py` show exact-source comparison and inventory evidence. None is the seven-day launcher. |

Do not reuse the existing browser or permanent-stage seed wholesale: the browser seed has two sites and preverified identities; permanent stage has a separate bootstrap and may contain restored production records. `scripts/run-staging-qa.sh` is a CI test suite with a workflow-provisioned PostgreSQL service and is not a local trial launcher.

## Cleanup ownership plan

The dry plan deterministically describes a runtime subtree and a separate sibling evidence directory from the UUID, a run-specific PostgreSQL name and the exact resource label to require. These are proposed identifiers, not discovered objects. A future authorized operator must independently verify actual run ownership, immutable resource IDs as well as labels, canonical paths without symlink traversal, and known synthetic provenance. Never delete by name prefix alone. Record sanitized evidence before cleanup, then stop and reconcile only that run. Stop with no cleanup on any mismatch, missing ownership record, uncertain provenance or unknown resource. A different run's database or evidence remains untouched.

The seven-day trial itself still requires a separately approved exact deployment or local isolated PostgreSQL runtime, verified egress denial or captured test destinations, fake or designated sandbox integrations, a durable database across the week, and explicit physical versus installed versus simulated evidence. No account, staging change or trial start is certified by this plan.
