# M17 foundation administration history — 30 November 2026

## Scope and decision

This forward recovery slice closes the Organization, Pharmacy and Chain platform-administration gap identified in `M17_AUTHORITY_GRANT_HISTORY_20261130.md`. It uses the existing OTP-protected admin routes, requires a bounded reason and a current form version, and writes permanent `DomainAction` evidence in the same transaction as the actual scalar and many-to-many changes.

The scope was reviewed with the recovery coordinator. This does not introduce a new owner-transfer workflow. A pharmacy with unresolved OWNER grants, a proposed owner's pending/inactive membership, or an organization reassignment with a pending/accepted claim is refused with a concrete explanation. The existing consent, grant and claim lifecycles must resolve those conditions first. A clean ownership correction can proceed. No invitation is accepted or reactivated, and no OWNER grant is retained or revoked as an implicit side effect.

## Implementation and ownership

| Owner | Change | Result |
| --- | --- | --- |
| organizations | `FoundationHistoryAdminMixin` used by Organization, Pharmacy and Chain admin | Fresh administration permission, versioned forms, canonical parent/account locks, current owner validation and transactional history |
| organizations | `lock_admin_foundations(..., strong_pharmacies=True)` | Organization → Shift → strong Pharmacy frontier before sorted Users; the existing grant-only default remains unchanged |
| organizations | `foundation_facts` selectors | Shared bounded facts and affected owner references, with no authorization or persistence hidden in the selector |
| organizations | Chain owner choice predicate | Resolves the Owner account's role, instead of testing an onboarding profile's different MANAGER/PHARMACIST role vocabulary |
| organizations | Marketplace review validation | Checks proposed address values and the newly locked owner profile, including withdrawn identity verification |
| memberships | Immutable port for ownership-boundary validation | Preserves accepted membership; refuses unresolved OWNER grants, including historical grants held by a third account |
| memberships | Administrator invitation parent mutex | Existing invitation semantics preserved; parent scope precedes Users and a changed ownership/organization snapshot requires a fresh request |
| support | Foundation fact schema and per-owner export | Internal records use the accurate foundation kind; each owner sees only the snapshot belonging to that owner |
| CI | New HTTP and PostgreSQL labels | Included in both the hosted PostgreSQL command and Full Isolated QA |

Organization and Pharmacy locks are acquired before Users. A Chain row follows the sorted User and owner-profile locks. The actual current Chain-to-Pharmacy through rows are also locked: a foreign-key parent lock alone does not serialize deletion of an existing link. These locks remain held through `save_related` and the permanent history insert. New pharmacy foreign-key references wait for the strong Pharmacy parent lock. Newly discovered owner/profile/scope changes fail closed rather than introducing a late, unsorted User or parent lock.

The Chain predicate correction is state-only migration `client_profile.0113_chain_owner_account_choice`; it does not change a physical database column or rewrite historical migrations.

## Permanent facts and privacy

The new category is `foundation`. The bounded discriminator is `foundation_kind = ORGANIZATION | PHARMACY | CHAIN`. `owner_reference` is a nullable positive account ID; organization and pharmacy references remain bounded numeric identifiers. Pharmacy facts additionally include boolean verification flags and the finite `marketplace_review_state` enum. Chain facts contain its active flag and the actual saved, sorted pharmacy identifiers.

Names, emails, contact details, free-form review notes, addresses and documents never enter these snapshots. Changed field **names** can identify the type of correction without retaining the former or new private value. Organization records and ownerless organization-chain records have no affected-account subject and remain internal.

For an owner transfer, the old owner can receive only the old ownership snapshot and the new owner only the new one. Neither receives the other account ID or the other owner's pharmacy scope. A third account receives no case export. Claim operations prepared by the separate canonical claim lane use the finite public actor label `pharmacy_owner`; foundation admin operations retain `platform_support`. The generic staff-only history writer is unchanged.

## Light Senior Review and negative controls

The implementation was checked against the actual registered OTP/CSRF routes, existing grant adapters, canonical booking preservation and the current membership/claim boundaries. No assertion, snapshot threshold, authentication gate or membership consent check was weakened.

The isolated adapter-before control retained the new bounded helper/schema, corrected Chain choice predicate, marketplace validation and authored tests, while restoring only the original Organization/Pharmacy/Chain admin registrations. Eighteen of the 22 test methods then failed, comprising 14 failed assertions and eight missing-history errors across the methods/subtests; four control methods passed. These are functional failures, not module-loading or fixture failures.

Four additional focused defects were reproduced before their respective corrections:

| Reproduction | Observed failure before correction | Corrected behavior |
| --- | --- | --- |
| Owner identity verification withdrawn while the real form waits on the owner User | Form returned 302 and approved the stale cached identity | Fresh locked profile is rebound into form data; returns 400 with no pharmacy/history mutation |
| Actual administrator invitation paused at Membership insertion while a foundation edit waits | PostgreSQL reported a real User/Pharmacy deadlock | Invitation acquires the parent frontier first; both authorized operations complete |
| Actual `remove_pharmacy` API action during a paused foundation history commit | Membership removal completed before the admin's evidence committed | Existing through-row locks hold removal until the prior scope and history commit |
| Marketplace approval and address clearing in the same real form | Form returned 302 while clearing the required state | Proposed address is validated and the form remains invalid without writing |

The final run also checks model permissions lost during waits, a proposed owner becoming Explorer, an original owner changed behind a Shift wait, a changed owner-profile account mapping, a newly discovered Chain scope, competing ownership corrections, owner locks held through evidence, new claim foreign-key waits, and complete rollback of both booking freeze and deferred marketplace notices if history persistence fails.

## Validation record

Product source: `21d0979a99e3bbec9e523f3ae66ca7155c5fd286`, following `34f9ee6c6` and `cce799489` on cumulative base `f0a8986390d52c8fa415b5170fc8fbfb3eaebe48`.

| Check | Executed result |
| --- | --- |
| Real PostgreSQL foundation, existing grant/membership, booking, history and OTP cohort | **126 passed**, zero failures/skips, 136.942 seconds |
| New controls contained in that 126-test cohort | **22** actual form methods and **12** PostgreSQL controls |
| Architecture, startup and model ownership | **9 passed**, zero failures/skips, 8.264 seconds |
| `makemigrations --check --dry-run` | No changes detected |
| State-only migration SQL | No-op; no physical schema operations |
| Changed Python, shell/workflow syntax and whitespace | Passed |

The exact source, commands, results and local log digests are recorded in `evidence/package-c-20261130/foundation-admin-history-summary.json`. PostgreSQL checks use an isolated PostgreSQL 16 database with `fsync=on`; the ordinary form, grant, booking and privacy checks run against that same engine. Fixtures use synthetic accounts, businesses and private values. Provider delivery is not invoked by these tests.

Architecture/startup/model-ownership checks, changed-source syntax, shell/workflow syntax and migration consistency are separate controls. The runtime-cycle ledger is deliberately left for the coordinator to regenerate against the cumulative source.

## Remaining acceptance boundary

This is a foundation administration and locking slice. The coordinator owns the canonical claim-response writer and its separate interleaving evidence, the ordinary organization API corrections, cumulative source integration and exact-source hosted gates. Final M17 Full Senior Package Testing, native device acceptance and owner/provider obligations remain the package-level acceptance process. The local checks here do not declare the cumulative package accepted.
