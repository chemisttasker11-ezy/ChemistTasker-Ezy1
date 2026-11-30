# M8 cancellation pay, authority and source-policy correction — 30 November 2026

## Scope and status

This slice corrects cancellation money policy, closes invoice authority races, and connects legitimate pharmacy-cancellation pay to the existing M6 Received invoices workspace. It is not M8 completion or cumulative acceptance. The subsequently recovered R04D requirement also requires a manager-approved worker request path; that correction is the next implementation slice. Until it is integrated, immediate worker release remains an identified implementation defect.

No source was pushed by the lane, no A/B branch was changed, and no real payment, refund, email provider or production data was used. Integration, independent review and publication belong to the isolated Package C candidate.

## Authoritative decisions

- Original PR184 owner register, commit `c786a4b8182ebf9b505d47cd81980eb3b9851ce3`, blob `71757ab6f54d3b40c59caa8e999c962efd2551a6`, Round 6: **no monetary penalty whatsoever for a worker**, including invoice debts for cancellation/no-show. The root retained this source in `orchestra/evidence/package-c-20261130/PR184_OWNER_DECISION_REGISTER.md` at `47765ab0`.
- `codex-handover/research/answers-all-379.txt`: FEES revises the pharmacy-side percentage schedule; GM15-04 uses the lower hour boundary; GM16-Q14 says the parties use invoices and the pharmacy reviews terms; GM17-Q05 says the worker invoices cancellation pay with no super; GM17-OD-12 requires both relevant invoice menus.
- The original GM15-10 question in `codex-handover/research/areas/GM-15-cancellation-disputes-ratings.md` concerns a **pharmacy emergency waiving the owner's fee**. Its selected answer does not authorize a worker fine. The same document's GM15-W01 explicitly carries NOPEN.
- GM15-23/24/25 and owner answer 368 require private evidence, support review and permanent decision history. Current account/pharmacy authority is required; preparing a pharmacy-related invoice must not convert it into a manager's permanently personal record.
- The root independently reconciled NOPEN with the later answers. This is correction of an implementation error, not a new commercial decision. The older P10 suspension ladder versus the later warning-at-three rule remains a separate unresolved mapping; this slice does not invent that mapping.

## Behavior implemented

### Worker cancellations and no-shows do not create monetary debts

New worker cancellations, no-show reports and mutual requests return zero fee, zero occurrence percentages and `fee_recipient: "none"`. Missing monetary rate data cannot prevent a worker from using a workflow that has no worker charge. Public-origin incident review, pharmacy platform refunds/reposts, original Pills return and the separate reliability record retain their existing canonical services.

Pharmacy-initiated cancellation continues to calculate cancellation pay from only the affected frozen occurrence wages, with exact 72/48/24-hour lower boundaries and the explicit at/after-start band. It produces one reviewed worker-issued M6 invoice with no super. The source snapshot links that invoice to its cancellation case; the canonical pharmacy relation is retained.

Earlier incorrectly produced pharmacy-beneficiary monetary records are not erased or relabelled. Current authorized readers can inspect their original financial history, but M6 revision, issue/send, reminder, payment and durable delivery publication gates reject collection. A worker monetary record stays marked for review even if an incident is upheld. Support may correct its disposition through the existing case history; it cannot silently rewrite its invoice/revisions/payments.

Each new case freezes `pharmacy_owner_user_id` in its original snapshot. This is historical attribution, not a permanent current-access grant after ownership changes.

### Canonical invoice access and both workspaces

The M6 policy port is bound through composition to M8 minimal facts; worker_finance does not import the shifts implementation. It returns current actor authority, fee state/amount, case state and whether the fee is collectible/receivable. No private case evidence or mutable case model crosses the port.

Issuer reads, list/BAS projection, revisions/PDF, actual legacy PDF/send adapters, edits, duplicate/super attempts, payments and reminder/delivery claims now apply the same cancellation boundary. Generated cancellation-only live customer contacts are hidden from removed managers, including when a normal invoice had reused the customer. Financial snapshots do not grant reusable contact access.

Legitimate worker-issued cancellation pay appears in the existing Received invoices API for current authorized pharmacy managers after delivery. Unsent revisions remain private; earlier delivered revisions remain available. Existing approval, revision request, payment receipt and M14 payment-notice mechanisms are reused. `invoice_workspace: "issued" | "received" | null` and `invoice_id` are projected from current server authority and delivered-revision visibility, so clients do not infer finance permissions from a user's role.

The shared contract at `13d8ae1425b8650035ec0b02ea44fcd073194887` also adds minimal worker/pharmacy names without contact details, `fee_recipient: "none"`, and optional invoice workspace. Vite and Expo implementation belongs to their assigned lanes.

### Lock order and authority writers

Cancellation invoice commands acquire **Shift → Pharmacy → ordered User rows → Invoice → Delivery**. Ordinary M6 invoices retain their existing User → Invoice order. The final durable claim still commits before SMTP; receipt completion preserves actual provider outcomes without reacquiring authority in reverse order.

The same affected-user mutex is used by canonical pharmacy-admin revocation, self quit/reject, chain removal, admin invitation response/creation, organization membership edits/deletion and organization reinvitation. Actors are reloaded after waits. Root owns the corresponding Django admin writer changes; this lane does not claim those separate admin paths are already integrated.

`users.authority_lock.lock_authority_users(user_ids)` locks sorted IDs with `NO KEY UPDATE`; `current_authority_actor(locked, actor)` refuses inactive/deleted actors. `pharmacy_features().lock_pharmacy_booking_scope(pharmacy_ids, deleting=False)` acquires all current descendant Shift rows before Pharmacy. Deletion takes a strong parent lock and rechecks descendant IDs; a newly committed posting causes a 409 retry instead of taking a new Shift lock in reverse order. Canonical pharmacy edit/delete and organization deletion use this helper. Their existing booking-deletion protection is retained.

## Verification and reproducibility

All tests below ran on lane HEAD `13d8ae1425b8650035ec0b02ea44fcd073194887` plus the implementation delta recorded by the PostgreSQL runner. The passing PostgreSQL runs use delta SHA-256 `8543858675773e8778df9cd08556f051ee37fd534d2a3aa63b75dfce37005ba2`, and report `unchanged=True`. These are local source-attributed runs, not hosted exact-head CI evidence.

Environment: isolated PostgreSQL 16 at the lane-owned runtime, `fsync` and `synchronous_commit` enabled; Python runtime `/workspace/scratch/08e399605b90/runtime/backend/bin/python`; synthetic parties/provider objects and local test email only. Runner:

```text
/workspace/scratch/08e399605b90/runtime/backend/bin/python /workspace/scratch/edcae5380c29/runtime/run_pg.py --repo /workspace/scratch/edcae5380c29/lanes/m08 --lane m08 -- test <labels> --noinput --keepdb --verbosity=2
```

| Cohort | Evidence file under `/workspace/scratch/edcae5380c29/evidence/` | Result |
|---|---|---|
| M8 cancellation, billing remedy, invoice authority/recipient and PostgreSQL races; organization roles, M4 memberships and Explorer authority regression | `m08-nopen-finance-authority-pg-retry.log` | 143 passed, 75.972 seconds |
| Existing M6 invoice delivery, real PostgreSQL delivery, payment notices and concurrency, reminders, M4 presentation contract | `m08-nopen-canonical-finance-pg.log` | 78 passed, 122.408 seconds |
| Standalone M6 model/transport compatibility (`worker_finance.tests.settings`) | `m08-nopen-canonical-finance-standalone.log` | 57 discovered; 49 executed/passed, 8 existing production-model skips; 1.504 seconds |
| Shared cancellation controller + TypeScript | typecheck and `vitest run src/domains/shifts/cancellations.test.ts` at shared contract publication | 12 passed; typecheck passed |

The cohorts are listed separately, not combined into a product acceptance total. Failed evidence remains retained: `m08-nopen-finance-authority-pg-first.log` ran 67 tests with four failures. One old boundary test was still using the worker path; it now explicitly exercises the pharmacy's fee boundary. Three organization race fixtures omitted the required Region Admin job title. Fixing the fixtures preserved the actual validation gate, and the rerun passed. Earlier invoice-authority failure logs remain unchanged as well.

The new PostgreSQL regressions pause **after the actual policy read**, then invoke the real revocation/transfer endpoint on a separate connection. Revocation cannot commit inside an already authorized financial action. A negative test separately revokes while a recipient action waits for Invoice and proves authorization is checked again. Real pharmacy-claim transfer/rejection are covered. Parent-deletion tests demonstrate that waiting for Shift does not retain Pharmacy and deadlock a booking, and that a newly committed posting makes deletion retry safely. Valid worker invoice SMTP preparation tests prove later dispute/deactivation prevents delivery, while successful repeated Send remains one canonical invoice and one test email.

The module import gate reports 122 module edges, 59 delayed edges and zero unapproved mutual cycles. The source-derived runtime inventory was regenerated for the reviewed imports/line changes; the architecture baseline and enforcement were not weakened.

## Independent review and integration boundaries

Root independently identified the removed-manager retry/history boundaries and the need for a foundation lock. M13 independently reproduced the post-policy authority-revocation window and case-customer reuse exposure; this slice fixes both with genuine regression cases. A further bounded M13 review of the full patch is requested before root publication. The root will test the final merged admin paths and the cumulative migration/source candidate.

Outstanding work remains explicit: R04D manager approval/urgent request handling is the next slice; policy mapping for the historic restriction ladder remains unresolved; same-day replacement needs a canonical remaining-time booking contract rather than weakening the past-start gate; full device/visual/provider/staging acceptance and cumulative final testing have not been claimed. This document is a recoverable engineering checkpoint, not final release approval.

### Follow-up Light Review: foundation actor authority

M13's review of immutable commit `35204fb6be6e06ab2a31be0c6406e546f9c670ea` found a remaining parent-writer race. Organization deletion had only its initial view permission check, and pharmacy update/delete rechecked object permission without retaining the actor's authority mutex through commit. A concurrent organization revocation could therefore invalidate that earlier answer.

The foundation commands now acquire the current actor User after the existing Shift → Pharmacy locks, reload its account state, and recheck permissions while retaining the actor mutex through commit. Organization deletion reruns its actual **view-level** permission; substituting an object check would not enforce `OrganizationRolePermission`. The booking deletion guard is unchanged.

`organizations.test_authority_mutation_postgres` exercises real HTTP update/delete endpoints against a separate connection that revokes the actor during the Shift wait, and verifies no parent or booking mutation. Its complementary after-policy-read race proves revocation waits for an already-authorized pharmacy update, then proves subsequent updates are refused.

The local PostgreSQL 16 cohort (the new authority tests plus existing pharmacy access and Explorer admin tests) passed **35 tests in 13.016 seconds**, source HEAD `7d4c409a9b4b399d8f3b7ca9797cfdf3c8fea5f1` plus delta SHA-256 `47919965bbcbd234e2ea79413a9b278a6263d0da6f133bbb965180605fd13dbf`, `unchanged=True`. Evidence: `/workspace/scratch/edcae5380c29/evidence/m08-parent-authority-pg-retry.log`. The first run's retained `m08-parent-authority-pg.log` has one expected-status mismatch (actual 403 versus expected 404 after revocation), corrected to require either authorized denial form and unchanged pharmacy data. No authorization gate was relaxed. This is local patch evidence; final integrated exact-head testing remains required.
