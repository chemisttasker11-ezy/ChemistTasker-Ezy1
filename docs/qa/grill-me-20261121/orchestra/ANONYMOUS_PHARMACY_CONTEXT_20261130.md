# GM-11-Q07 — anonymous pharmacy work context

## Existing owner authority

Original answer row085 selects KEEP with the specific qualification “only hiding
the name and the address”. The original question named services/software in the
older proposed hidden list. The owner's specific qualification permits these two
structured context fields; an older recommendation or source comment does not
supersede it. This is an implementation gap, not a renewed approval request.

Sources under `docs/qa/grill-me-20261121/`:
`codex-handover/research/answers-all-379.txt:85–86`,
`codex-handover/research/areas/GM-11-audience-escalation.md:241–260`,
`codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md:701–702`, and
`OWNER_DECISION_LEDGER.md:3–13`.

GM-11-Q08 and decision37 keep pharmacy identity hidden until paid booking or
explicit trial confirmation. The existing current-viewer authority and all
identifying/contact/coordinate/internal-field redaction remain unchanged.

## Bounded correction

The existing anonymous pharmacy projection retains `services` and `software`
as canonical registry-code arrays. Known aliases are normalized and duplicates
removed. Unknown strings, contact text, nested values and malformed legacy JSON
are excluded. A field absent from a partial identity projection is not added.
The explicit allowlist remains; the full pharmacy serializer is never spread into
an anonymous response. Stored legacy data is not rewritten by a read.

The change belongs to `organizations.pharmacy_profile` and the existing
`anonymize_pharmacy_detail` projection. It does not create another visibility rule
or change booking/payment behavior.

The shared web detail component (used by Vite and Next) and Expo detail component
show a distinctly labeled **Pharmacy software** row using the existing registry
helpers. Software-only context is visible; empty or unknown software adds no row.
The existing services, workload and support display remains. Pharmacy software
context does not become a required or preferred shift skill.

No shared API, type or export contract, registry data, appearance fixture,
reference screenshot or comparison tolerance changed. New regression fixtures
supply explicit synthetic canonical/legacy context; no old assertion was removed
or loosened to accept the change.

## Actual verification

The checks ran on an isolated correction based on
`e888d4154a0faf85431237aa54387886eb74601f`, with the source fingerprints below.
They do not claim that the correction was already on the published e888 tree.

| Check | Actual outcome |
|---|---|
| New actual unbooked-offer API regression on unchanged e888 production | 1 ran, 1 expected failure: services were absent (`None != ['VACCINATION']`), after all preceding identity/contact/private-field assertions passed. |
| Preliminary six new UI controls on unchanged component source | 4 failed on the missing “Pharmacy software” row; 2 retained-service controls passed; 0 skipped. This control preceded the final clean dependency install. |
| Focused backend/profile/privacy/serializer cohort after correction | **43 passed, 0 failed, 0 skipped**; ordinary SQLite via `core.contract_test_settings`. All 1,410 backend/registry/contract inputs were identical before and after execution. |
| Complete registered `m5-post-shift-components.test.cjs` after clean install | **25 passed, 0 failed, 0 skipped**, including the six new actual API-adapter/mapper/component controls. |
| Vite application TypeScript | `tsc -p tsconfig.app.json --noEmit`, exit 0. |
| Expo application TypeScript | `tsc --noEmit`, exit 0. |

The backend command selected
`organizations.test_pharmacy_profile_contract`,
`shifts.test_shift_actions_contract.PharmacyAnonymityTests`,
`billing.test_posted_booking_policy` and `core.test_serializer_decomposition`,
with `--settings=core.contract_test_settings --verbosity=2 --noinput` and the
existing synthetic Shared Core CI environment. Existing modules retain the new
cases in authoritative hosted commands. The tests exercise the real unbooked
API, unpaid reservation, checkout/webhook handlers and explicit trial confirmation;
external provider transport remains captured by the existing test fixtures.

All client checks unset `NODE_PATH`. The full registered file and both app checks
reported unchanged source across 2,551 client/shared/dist inputs. The input digest
was `84100252338d4d33b0c2c297718fbc24e42f1b942a576729942df1f642ac1d9a`.

This local proof is ordinary SQLite functional/privacy coverage. It is not a new
PostgreSQL race result, provider-live result, pixel comparison or native device
acceptance. Later hosted PostgreSQL and required acceptance gates must use the
published correction source; predecessor passes do not substitute for them.

## Frozen source and receipts

Both implementation halves received independent read-only review at these exact
binary diff SHA256 values:

- Backend production files only:
  `7994afefc40235993b5e0c1f17c813fe48d9078628bb6ea127231fd8accb890f`.
- All five backend implementation/test files:
  `91877dfab9a743af67352ec4a7d7dcb9808c642a5e4979a86eef809e82b71b54`.
- The two UI components and existing registered component test file:
  `edd109b5464fc3e813e0c84f73324c1026d1f1064ac102838339a7594a80731a`.

Retained receipts under `acceptance-evidence-20261130/` are
`ci/row085-before-after-receipt.json`,
`ci/row085-backend-focused-receipt.json`,
`ci/row085-backend-source-before.json`, and
`handover/row085-ui-receipt.json`. They contain exact commands, source hashes,
raw-log paths and result counts. The final backend log SHA256 is
`2330c28a39b1987b3c5b6a0b052da10b95a6bb11173a4ce3f59c7f46c79e19db`;
the complete registered UI log SHA256 is
`1bc2d6311afe38f709a8206581a1c049242ead2093139b8f3df7d921e1b47ca4`.
