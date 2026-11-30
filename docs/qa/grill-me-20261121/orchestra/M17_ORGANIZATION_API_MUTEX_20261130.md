# M17 organization API authority mutex — 30 November 2026

## Scope and source

This is a new forward Package C correction on immutable source `577452e97e7df83b1a352da6317d17f52e2727a8` (tree `cbf21067b282d25091a81cfdca2f26e5a94a1319`). It preserves the reviewed reasoned grant-history chain through that source. It does not reconstruct unavailable local work or claim its tests.

Independent review of the grant-history adapter identified a remaining API-to-API race: two organization admins could each demote themselves through separate HTTP requests, each see the other's previously committed role, and leave the organization without an Org Admin. The sequential last-admin policy already existed in membership update/delete and now invitation/regrant. This correction synchronizes those existing decisions; it introduces no new commercial or role policy.

The requirements are current account and organization isolation, transactional/concurrent permission changes, and preservation of the canonical organization administration policy. Decision 61 / GM26-Q38 governs the adjacent permanent support history; this patch preserves that adapter and its audited transitions rather than introducing another history service.

B was checked at `7872e84ac36740ce80b866b480738a661ff708b1`. Its two-commit delta from the already integrated e7 source affects native acceptance configuration, scripts, a React Native patch and documentation only. No B backend overlap was observed. No A/B reference, main reference, provider, production account or database has been changed.

## Canonical synchronization

The three users-owned HTTP writers now call the existing users-to-organizations foundation port before taking their existing sorted User mutex:

1. Sorted Organization parents, using the existing nondeleting lock.
2. Existing canonical Shift and Pharmacy scope locks for the target's prior and requested pharmacy scope.
3. Sorted current actor and affected User rows.
4. Fresh authorization, delegation, eligibility, scope and retained-admin checks, followed by the existing mutation and transaction commit.

This matches the grant-history adapter's parent-before-User ordering. It does not acquire additional parent or User locks after a higher-order lock. The organization mutex serializes the retained-admin count for API/API operations, while the existing User mutex continues to serialize actor revocation and affected-account changes.

A small users-owned scope record captures the original membership, organization, holder and locked pharmacies. After waiting, the caller rereads current authority and rejects a target that was removed, reassigned, reparented or moved outside the already locked scope. Such a stale request receives HTTP 409 and must refresh. Current scope denial can still return its established 403/404. The code never follows a newly discovered target by locking new parents or users late.

Invitation keeps the exact email-to-account identity selected before locking and rebinds validated pharmacy objects after the parent wait. A competing new-account registration cannot silently replace the locked target. The existing account creator still creates an ORG_STAFF account with an unusable password; a conflicting registration is refused for refresh. No successful invitation notice is emitted on refusal.

## Existing behavior retained

The original role/capability checks, delegation limits, Explorer restrictions, request validation, last-Org-Admin 403, self-delete 403, serializer field errors and successful response statuses remain. Raw invalid or foreign pharmacy IDs still reach the original serializer's 400 validation; they are not used to broaden the lock scope. No migration or payment, refund, booking or notification service is added.

The existing nine-test grant-history PostgreSQL module changes one observation point: admin revoke versus API self-demotion now waits first on Organization, before User. Its real waiting, no-write, refusal and final-role/history assertions are unchanged.

## Authored regression controls; execution pending

The new `organizations.test_org_admin_api_postgres` module contains four ordinary HTTP controls and ten PostgreSQL interleavings. Test counts describe authored methods, not passes.

The ordinary controls preserve malformed/missing/foreign pharmacy scope refusal, self-delete denial, unrelated-account denial, and successful creation of one exact invited account and grant with one deferred notice.

The PostgreSQL controls send actual requests on independent connections. A wrapper pauses the real retained-admin policy after its successful count; it does not replace authorization, row locks or persistence. A second request is observed executing its real parent-lock SQL and must remain blocked until the first commits.

| Interleaving | Required result |
| --- | --- |
| PATCH then PATCH self-demotion | First succeeds; second receives 403; one Org Admin remains. |
| Invitation then invitation self-demotion | First succeeds; second receives 403; no notice for refused request. |
| PATCH then invitation | Same invariant and delivery control. |
| Invitation then PATCH | Same invariant and delivery control. |
| Two demotions with a third Org Admin | Both succeed; the third remains. |
| API deletion then remaining admin's self-demotion | Deletion succeeds; demotion receives 403. |
| Actual OTP admin reparents the target during API wait | Stale API receives 409; new parent and permanent admin history remain. |
| Actual OTP admin changes the holder during API wait | Stale API receives 409; new holder and permanent admin history remain. |
| Actual OTP admin replaces a membership during invitation wait | No stale replacement grant or invitation notice is created. |
| Email identity changes during invitation wait | No grant is created for the newly discovered, unlocked account. |

Only email delivery is replaced with a synthetic test callback. OTP admin transitions use their actual forms, CSRF checks, current model-version validation, locks and permanent history writer. All fixtures are synthetic.

The new module is added to both existing cumulative PostgreSQL gate commands. All prior labels and conditions remain. It is also discoverable by the existing organizations serializer test cohort; its PostgreSQL-only class is explicitly skipped on SQLite.

Required exact-source gates after publication include:

```sh
python backend/manage.py test organizations.test_org_admin_api_postgres organizations.test_admin_authority organizations.test_admin_authority_postgres organizations.test_authority_mutation_postgres organizations.test_membership_boundary users.test_worker_organization_boundary --settings=core.postgres_test_settings
python scripts/runtime_cycle_ledger.py --check
python scripts/module_import_graph.py --check --check-baseline
python backend/manage.py test core.test_backend_ownership_boundaries core.test_module_size_ratchet --settings=core.contract_test_settings
```

The broad existing organizations/users cohorts must also retain their previous permission and delegation regressions. No local test, migration rehearsal, hosted pass, provider result or final acceptance is claimed here. The runtime is unavailable, and the artifact is prepared for independent source review and subsequent exact-source hosted execution.

## Remaining acceptance

This patch addresses the bounded canonical API writer race. Broader foundation administration history, unpublished original Package C work, final A+B acceptance, M8/M13/M16 completion, all 18 milestones, 379-answer evidence, device/provider/staging acceptance and owner release approval remain distinct outstanding work. No production-readiness or final milestone completion follows from this source change.


## Independent review correction: serializer's proposed scope

Root's independent source review of `de60db47535d6f18d730c9024f792828c9a16aa5` found one additional wait boundary: an initially foreign submitted pharmacy is deliberately omitted from the lock set so ordinary invalid input keeps the original serializer 400. If that pharmacy is reparented into the organization while the request waits, the original serializer can subsequently accept it. Checking only the current membership's old scope would not prove the proposed new scope was locked.

The view now retains its captured foundation scope and checks the serializer's actual validated pharmacy IDs against that set before any update. Newly admitted, previously unlocked scope receives 409; no additional lock is acquired after Users. Existing foreign/malformed input still fails the unchanged serializer with 400. Valid requested scope already included in the earlier foundation locks remains permitted.

Two additional PostgreSQL methods cover this exact boundary. One sends a real API update, observes its real Organization wait, moves the submitted foreign pharmacy through the actual OTP/CSRF Pharmacy admin route, and requires 409 with the original grant's fields and M2M scope unchanged. The other proves an already-covered requested pharmacy succeeds after the same parent wait. The separate module now has four ordinary HTTP methods and twelve PostgreSQL interleavings; these are authored counts, not execution results.

This correction follows the separately reviewed registry/creator and region-fingerprint children without altering their source or the earlier tests. No migration, runtime dependency edge, policy change, provider action, ref movement or execution claim is introduced. Exact-source hosted verification remains required.


### Existing foundation test ordering

Source review also identified a fixture-only lock cycle introduced by the stronger shared parent mutex. The existing organization-delete control held a synthetic Shift lock in its main connection, let deletion acquire Organization and wait on Shift, then called the real membership-revocation API from the main connection. That API now correctly waits on Organization, so the old fixture would construct a reverse-order cycle.

The organization-delete/refusal control now observes the earlier Organization wait, retaining its real API revocation, 204/403 and no-mutation assertions. The two pharmacy Shift-wait controls and the after-policy User wait control are unchanged. An additional real PostgreSQL control still holds Shift while organization deletion waits, changes the actor's active state under the canonical affected-User mutex, and requires 403 with the organization, pharmacy, shift and membership preserved. This explicitly keeps descendant-wait fresh-account protection as well as current role-permission protection. The foundation module has five authored methods; none is reported as executed.


### Existing financial interleaving observers

A final source compatibility check inspected the real M6 cancellation-invoice scope port and its composition binding. A received-invoice action holds the canonical Shift and Pharmacy scope before its User/Invoice locks. Four existing regional organization mutation controls (level change, pharmacy scope change, membership removal and invitation regrant) therefore now wait first on Shift when their shared API foundation callback runs.

Those four methods select a booking-scope SQL observer. The default User observer and the separate pharmacy-write observer remain for the other writer controls. All 107 assertion calls in the existing financial test module remain unchanged, including the after-policy-read pause, proof that the mutation cannot complete before the authorized financial action commits, exact HTTP results and subsequent current-access denial. No test method, production source, permission or financial gate is removed or changed. This is an authored fixture observation correction; exact-source PostgreSQL execution is still required.
