> **Current recovery continuation — 1 December 2026:** [RECOVERY_COMPLETION_20261201.md](RECOVERY_COMPLETION_20261201.md) records the recovered implementation, subsequent corrections, exact-source evidence and remaining acceptance. The six owner policies are approved in [OWNER_APPROVED_POLICIES_20261201.md](OWNER_APPROVED_POLICIES_20261201.md). Earlier status and HOLD entries below describe their historical checkpoints.

# Standalone leave recovery review — 1 December 2026

## Recovered implementation

Continue the preserved lane, without replacing its engine:

- `27ce1ce4be1bd11876b6d86caf1ec1193812b86d`: certified standalone accrual, chronological future funding, signed specific annual advances, source cutovers and taken settlement.
- `aa84b399a737e4036ef22407a55bd626d1c4fb19`: bounded accrual runner and source corrections.
- `9ab6621c04e2bfc991fc9e3560b5186b8949c17a`: web/Expo administration, scoped durable retry and command-specific receipt validation.

Current owner decisions are approved in `OWNER_APPROVED_POLICIES_20261201.md`. Earlier pending-decision documents are historical checkpoints. Payroll remains optional, and uninitialized balances and unsupported employment-law scope remain explicit.

## Independent review

Reviewed current owner/designated-administrator authority, revocation and ownership changes; immutable source/ledger receipts; worker, membership, policy and account lock order; exact accrual residuals; chronological funding; external-source cutovers; web/Expo command recovery and account/session scoping. No replacement entitlement engine is needed.

The original staffing and leave-versus-roster race fixtures predated the approved paid-leave source gate. They now explicitly provide employee terms and synthetic scoped opening/work evidence plus the current approval token. Their original staffing, immutable assignment and independent-connection lock assertions remain. The accepted outside-booking preservation case uses an explicit unpaid absence, since such a booking does not establish employee paid annual-leave entitlement.

These fixture quantities are synthetic and make no legal entitlement-calculation claim. The standalone catalog/ordinary-time tests provide that separate coverage.

## Fresh verification

- Shared-core: `env -u NODE_PATH npm run test:ci -- src/domains/workforce/leaveAdministration.test.ts src/domains/workforce/leaveAdministrationReceipts.test.ts src/domains/workforce/leavePendingStorage.test.ts src/domains/workforce/leaveBalance.test.ts` — **106 passed**, four files, zero failed (Vitest 4.1.11).
- Compiled web/Expo controls and native/browser recovery: `env -u NODE_PATH node --test scripts/standalone-leave-administration.test.cjs scripts/leave-pending-native.test.cjs scripts/leave-pending-web.test.cjs scripts/leave-balance-presentation.test.cjs scripts/profile-qr-pending.test.cjs scripts/profile-qr.test.cjs` — **95 passed**, zero skipped/failed. Raw output is retained alongside this review.
- The 120-test PostgreSQL review initially used production HTTPS redirection because `DEBUG` was not explicit; this run was interrupted. A subsequent `--keepdb` run exposed one retained fixture from that interruption and the legacy staffing fixtures described above. These runs are **not passing evidence**. The clean disposable PostgreSQL 16.14 run explicitly sets `DEBUG=true USE_REDIS_CHANNEL_LAYER=false`, keeps fsync enabled and rebuilds the disposable test database. Final output will be recorded in the follow-up evidence update.

## Verified legal source boundary

Independently opened the current official Fair Work Act compilation, C2026C00355 (compilation 73, 7 July 2026), and the current Pharmacy Industry Award MA000012 on 1 December 2026:

- https://www.legislation.gov.au/C2009A00028/latest/text
- https://www.legislation.gov.au/C2009A00028/2026-07-07/2026-07-07/text/original/epub/OEBPS/document_1/document_1.html
- https://awards.fairwork.gov.au/MA000012.html
- https://www.fairwork.gov.au/leave/annual-leave
- https://www.fairwork.gov.au/tools-and-resources/fact-sheets/minimum-workplace-entitlements/sick-and-carers-leave-and-compassionate-leave

The existing national-system catalog remains scoped to certified employee coverage. Annual leave uses ordinary service and four weeks (five for a verified qualifying shiftworker), shared personal/carer leave uses two ordinary weeks, and written Pharmacy Award annual advances require clause 23.4 evidence. This review does not create state-system or long-service rules. The existing explicit custom-policy/authority adapter seam is available for separately verified sources, without automatically certifying unsupported law.

## Remaining implementation and acceptance

Actual implementation follow-ups are canonical approved-leave withdrawal/correction (staffing, ledger, replay and concurrency together) and certified date-specific ordinary-time evidence. Recurring-pattern DST abstention must remain until such evidence exists. These follow-ups are separate from this recovery checkpoint.

Full D6 acceptance is not claimed here. Physical-device leave acceptance, production provider staging, operational source certification and the broader Phase 3 acceptance checklist remain distinct from focused automated checks. No production data, payroll provider, billing activation, main branch or remote is changed by this lane review.
