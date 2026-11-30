# M17 authority-grant administration history — 30 November 2026

## Status and authority

This is a new forward Package C implementation of the **OrganizationMembership and PharmacyAdmin platform-admin adapters**. It is not a recovery or republication of unavailable local `79f888a1e8a4d230a554af903e229017f6a1055c`. Package C, M17 and cumulative release acceptance remain incomplete.

Authority: the final Grill plan's **Decision 61**, confirmed by **GM26-Q38** (owner answer ordinal 368: keep a permanent record and share it on request), together with GM26-Q37 and GM15-23. The generic request ledger remains supplemental. The structured domain history records a reason and actual before/after facts in the transaction that changes access.

The source partial is unreferenced commit `df1fcae3e671bd0dff627aa01fd1adb3e1a437be`, parent `e4c05826fbd1c3cb68f79b7a0da4b07bdce66897`, tree `0f16773624f3089693cee0553892a4905557780d`. Its reviewed correction/test child contains this document. Root owns integration and publication; no A/B/main ref or production operation is changed by this slice.

**No test execution is claimed for this cloud-authored slice.** The local executor is unavailable. All new route, transaction and PostgreSQL tests below require hosted execution on the exact integrated source. Earlier passes at e4c or its tree-identical synthetic merge do not validate this implementation.

## Actual behavior

- Add/change forms require a finite administration reason and a full scalar/M2M stale-form HMAC. Generic delete and bulk-delete are disabled. A CSRF-protected, OTP-protected explicit revoke form requires the current version and a reason.
- The request's OTP-verified User object is retained. A separately persisted or locked current actor supplies model permissions, account lifecycle and non-Explorer eligibility before any superuser permission bypass.
- Foundation locks follow Organization → Shift → Pharmacy, followed by the canonical sorted User mutex and grant rows. A current grant that moved outside the held parent/subject set is refused for reload; it never acquires a new parent lock after Users.
- Current subjects are rebound to the locked User. Inactive, deleted, paused, deletion-pending or Explorer accounts cannot receive new or reactivated/expanded access. Historical inaccessible grants remain maintainable and revocable without silently reactivating them.
- Organization role/admin-level/required-field/pharmacy scope validation reuses the existing serializer validator. Current original-owner PharmacyAdmin grants cannot be demoted, deactivated or reassigned through a proposed non-owner target.
- The existing last-Org-Admin count invariant is extracted into a users-owned policy helper. Existing API update/delete positions retain their permissions and 403 behavior. Admin changes also lock the current old/new organizations' Org Admin holders, then refuse a newly discovered unheld holder, so they serialize with the existing API User mutex. A sole Org Admin cannot be deleted, demoted or moved to another organization.
- History is emitted **after ModelAdmin.save_related**, while the form's outer transaction and locks remain held. It therefore captures the persisted pharmacy M2M scope. A history write failure rolls back scalar fields, M2M scope, pending-invitation rejection and grant unlinking.
- Pharmacy administrator revocation calls the membership-owned transition extracted unchanged from the existing API. Pending invitations become rejected and are unlinked; accepted memberships and confirmed work remain intact. A late acceptance cannot resurrect the revoked grant.

## Permanent facts and sharing

The append-only DomainAction model and existing database guard are reused; no model/table/migration is added. Finite facts include grant kind, role/admin level, active/link state, organization reference and selected pharmacy references. Scope is bounded to 1,000 unique pharmacy references; oversized histories refuse the mutation rather than silently truncating it. Arbitrary names, emails, job titles, region text, tokens, identity files and form bodies are excluded.

Grant-holder references are internal scoping metadata. A reassignment concerns both old and new holders, but each requested account export receives only that holder's own before/after scope. The other holder's identity and scope are excluded. A missing recipient context fails closed, and external case projections cannot inject a grant-holder identity. Existing target/account SQL filtering, 1,000-action export limit, current domain-view permission and export audit remain in force.

This slice does not replace or complete the separately identified global OTP/support Explorer guard from the unavailable local work. Its own grant routes check current eligibility. The global support/history read guard remains a separate integration and acceptance obligation.

## Ownership and dependency review

| Owner | Interface/change | Preserved boundary |
| --- | --- | --- |
| support | AuthorityHistoryAdminMixin, finite DomainAction facts and recipient-aware projection | No concrete organizations/memberships/User model imports; permissions and mutexes are injected or resolved through existing generic identity APIs |
| users | OrganizationMembership admin, organization_admin_policy, existing API update/delete callers | Canonical role/scope serializer and sorted User mutex remain authoritative |
| organizations | PharmacyAdmin admin and lock_admin_foundations | Organization → canonical Shift/Pharmacy scope precedes Users; no direct reverse memberships/composition import |
| memberships | deactivate_admin_assignment and validate_admin_membership | The existing revocation transition owns pending invite rejection/unlink; no new cancellation or membership engine |
| composition | Existing identity_organizations and organization_memberships bindings | Additive explicit port callbacks; no startup queries or delivery |
| QA | organizations.test_admin_authority and organizations.test_admin_authority_postgres | Actual registered admin URLs and real PostgreSQL contention, with unchanged framework permission/locking code |

Current B was rechecked before the source artifact: PR280 head `7872e84ac36740ce80b866b480738a661ff708b1` adds only native acceptance changes after e7 and has no overlap with these files. Its refs and source are untouched.

The runtime dependency ledger is updated from the inspected source delta: two additional direct acyclic edges, organizations → support and support → access_control; the existing organizations → users source list gains the admin User-mutex import and its shifted identity-read line. access_control imports only Django/DRF. Expected totals are 131 direct edges, 64 delayed edges, zero direct cyclic edges and 36 combined cyclic edges. **The Python generator has not been executed in this environment.** Hosted strict ledger equality must confirm these source-derived values. No cycle baseline, allowlist, gate or threshold is relaxed.

## Verification to execute on the integrated head

The authored suite contains 23 real admin-route tests and nine PostgreSQL contention tests. This is an inventory of tests, not a pass count. PostgreSQL-only tests intentionally identify their SQLite non-applicability; they must execute on the PostgreSQL job.

```sh
python backend/manage.py test organizations.test_admin_authority organizations.test_membership_boundary support.test_domain_history support.test_domain_admin_routes core.test_admin_route_security --settings=core.contract_test_settings
python backend/manage.py test organizations.test_admin_authority organizations.test_admin_authority_postgres organizations.test_authority_mutation_postgres organizations.test_membership_boundary --settings=core.postgres_test_settings
python scripts/runtime_cycle_ledger.py --check
python scripts/module_import_graph.py --check --check-baseline
python backend/manage.py test core.test_backend_ownership_boundaries core.test_module_size_ratchet --settings=core.contract_test_settings
```

Both existing explicit cumulative PostgreSQL commands gain the two new organizations test labels; all earlier labels, run definitions, permissions, retries, environments and thresholds remain. Serializer discovery also includes these organizations modules.

The real-route controls cover required reasons, OTP/CSRF, invalid-form rendering without losing OTP identity, current permissions, legacy Explorer cleanup, foreign scope and invalid role rejection, stale and duplicate forms, owner-protected reassignments, inactive subject refusal, actual M2M before/after, ledger failure rollback, permanent sharing after grant deletion, cross-holder privacy, and pending/accepted membership preservation. The PostgreSQL controls exercise current actor/subject rechecks after wait, stale target replacement, fresh pharmacy ownership, mutex retention through audit commit, concurrent scope/revoke and admin-revoke versus API last-admin self-demotion.

## Open work and acceptance limits

The invitation/regrant API still has a separate identified last-Org-Admin bypass: InviteOrgUserView can overwrite an existing membership role without the update/delete count guard. Root assigned a separate narrow follow-up using the same policy helper and real HTTP controls. Do not mark the invariant complete until that writer is reconciled.

Pharmacy owner/organization foundation mutation history, organization/chain broader admin history, the unavailable financial-retention/private-erasure/global admin-guard slice, all remaining M8/M13/M16 implementation and final M17 obligations remain distinct. This document is not a complete GM26-Q38 closeout.

Full Senior Package Testing still requires accepted A+B and all Package C lanes on one frozen exact source; all 18 milestones and 379 answer dispositions; applicable roles/personas and ten UI states; Vite/Next/Expo/Windows kiosk; visual/browser/native accessibility; real PostgreSQL migrations/concurrency; financial/cancellation/attendance/payroll/recovery; native simulator and physical Android/iPhone/kiosk acceptance; authorized provider evidence; staging deployment, backup/restore, rollback and owner sign-off. No production-ready, final acceptance, main merge or deployment is authorized or claimed.


## Separate invitation/regrant follow-up

After the frozen adapter/test child `58dac3464255e9f102b66f4c64dd2dbd5c6f90b4`, root authorized a separate bounded correction of the invitation writer identified above. The new call to the same users-owned non-orphan helper runs after existing current actor/target User locking and delegation validation, before any existing grant mutation or notice callback. It retains existing invitation permissions, validation, consent and delivery behavior. The ordinary update/delete guards are unchanged.

Four additional actual HTTP tests cover refusal of sole-admin demotion through re-invitation with no deferred notice or state change; a valid multiple-admin demotion; a sole-admin invitation that retains the role; and an unrelated caller's permission denial. They live in the already registered organizations.test_admin_authority module. Separately, the deleted-staff route control expects the existing OTP site's login redirect (302); Explorer still expects the new adapter's403. All denial/no-write assertions remain.

B was rechecked immediately before this follow-up and remains `7872e84ac36740ce80b866b480738a661ff708b1`; no shared-file overlap was introduced. This follow-up changes only the C users API writer, its tests and this source/evidence note. **No test or provider execution is claimed.** The invitation bypass is corrected in source, but the complete invariant remains subject to independent review and exact-source hosted HTTP/PostgreSQL verification.


## Final bounded review correction: regional delegation

Independent review additionally confirmed that an organization's region field participates in delegation and target-member matching, even though selected pharmacies determine its pharmacy scope. An inaccessible historical subject therefore cannot change region. A real route control covers inactive, deleted and paused subjects and preserves the permitted job-title-only maintenance path. This adds one test to the endpoint module; no test has been executed here.

The separate **API-to-API** concurrent last-Org-Admin self-demotion race remains open at this source. Root assigned M08 a forward canonical mutex correction with genuine two-request PostgreSQL proof. The admin-to-API protections and invitation count correction in this chain do not establish that broader invariant.


## Separate canonical API mutex follow-up

The API-to-API race identified above is addressed by the forward M08 correction documented in [M17_ORGANIZATION_API_MUTEX_20261130.md](M17_ORGANIZATION_API_MUTEX_20261130.md). Membership update/delete and invitation/regrant take the existing parent foundation locks before their sorted User mutex and recheck the captured target after waiting. Four ordinary HTTP methods and ten PostgreSQL interleavings are authored; none is reported as executed here. The prior admin/API race observes the earlier Organization wait and retains its original assertions. Full source review and exact-source hosted gates are still required.


## Strict admin registry and creator provenance follow-up

The intentional Decision 61 / GM26-Q38 administration contract now uses the canonical PharmacyAdminGrantForm and makes created_by read-only. The strict registry fixture updates only those two expected values for client_profile.PharmacyAdmin. Every existing registry assertion and every other registered model's expected contract is preserved; this is not a relaxed discovery or comparison gate.

One additional actual OTP/CSRF route test submits a forged created_by through both add and change forms. It requires the persisted creator and both permanent action actors to remain the verified current staff account, and excludes the injected field from changed_fields. The route test module now contains 29 authored methods (including the four invitation controls); the original nine PostgreSQL methods and the separate API mutex module remain distinct cohorts. No test execution is claimed.

This forward test-only child follows independently source-reviewed API mutex commit de60db47535d6f18d730c9024f792828c9a16aa5. Exact-source hosted registry, route and PostgreSQL gates remain required. The separately identified region-only before/after history gap and broader foundation/global support guard obligations are not closed by these fixture controls.


## Regional scope facts without region plaintext

A further bounded audit correction records region-only delegation changes for REGION_ADMIN grants. The users-owned snapshot adds region_scope_sha256 using Django salted_hmac with SHA-256, the current application secret, an explicit versioned domain salt, the organization ID and the exact canonical region-comparison value. The API currently compares (region or '').strip().casefold() in both delegation and target-member matching; the fingerprint uses those same transformations. Internal spaces remain significant. Other organization roles do not emit a region fingerprint.

The value is a keyed equality fingerprint, not a stored region label or an unkeyed digest of a low-entropy label. The same canonical scope under the same application key has the same value, while different organizations or significant regional scope changes differ. Application secret rotation also changes newly recorded values; the permanent record must not interpret a digest difference across such a rotation as proof of a region change. Existing immutable records are not backfilled, and absence of the field means that this historical regional fact was not recorded.

Support permits this finite lowercase 64-hex field only in authority events. Generic domain projections cannot supply it; the existing affected-account projection shares only the current requested holder's own before/after snapshot. Reassignment therefore exposes neither another holder's fingerprint nor its region, account identifier or pharmacy scope. No plaintext region, new model, migration or competing history service is introduced.

Four additional authored methods exercise a real region-only OTP/CSRF change and export, real case/outer-space stability versus significant internal-space changes, organization/key separation and omission for non-regional roles, and malformed/category/generic-projection refusals. The existing cross-holder route test additionally proves that each recipient receives only its own distinct regional fingerprint. The endpoint module now contains 33 authored methods; none has been executed in this unavailable local runtime.

The region-fingerprint child follows registry/creator source 702a7ec3846b9f71e6d010c2a932c7652872baff. Independent review and exact-source hosted gates remain required. Root also identified an additional API proposed-pharmacy-scope race in de60; M08 owns its separate forward guard and real PostgreSQL regression. The captured-current-target checks alone do not close that issue. Broader pharmacy foundation history, global OTP/support eligibility and the remaining final acceptance obligations stay open.
